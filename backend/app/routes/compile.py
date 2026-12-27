"""Local compiler checks. Submitted code is never executed or uploaded, and the compiler is confined (see sandbox)."""

import ast
import asyncio
import hashlib
import json
import logging
import os
import re
import shutil
import signal
import subprocess
import tempfile
from functools import lru_cache
from pathlib import Path, PurePosixPath
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.limits import limit
from app.services import sandbox
from app.services.libraries import add_fixes

router = APIRouter(prefix="/compile", tags=["compiler"])
log = logging.getLogger(__name__)

TIMEOUT_S = 120
PARALLEL_BUILDS = 2  # Compilers are heavy; further builds wait their turn.
_queue: tuple[asyncio.AbstractEventLoop, asyncio.Semaphore] | None = None


def _slots() -> asyncio.Semaphore:
    global _queue
    loop = asyncio.get_running_loop()
    if _queue is None or _queue[0] is not loop:
        _queue = (loop, asyncio.Semaphore(PARALLEL_BUILDS))
    return _queue[1]


@lru_cache(maxsize=4)
def _arduino_directory(cli: str, key: str, fallback: str) -> str:
    configured = os.environ.get(f"ARDUINO_DIRECTORIES_{key.upper()}", "").strip()
    if configured:
        return configured
    try:
        answer = subprocess.run([cli, "config", "get", f"directories.{key}", "--format", "json"], capture_output=True, text=True, timeout=20)
        value = json.loads(answer.stdout) if answer.returncode == 0 else None
    except (OSError, subprocess.SubprocessError, ValueError):
        value = None
    return value if isinstance(value, str) and value else os.path.expanduser(fallback)


def _compiler_command(cli: str, arguments: list[str], temp: str) -> list[str]:
    if sandbox.mode() != "landlock":
        return [cli, *arguments]
    data = _arduino_directory(cli, "data", "~/.arduino15")
    user = _arduino_directory(cli, "user", "~/Arduino")
    cache = os.environ.get("ARDUINO_BUILD_CACHE_PATH") or os.path.join(
        os.environ.get("XDG_CACHE_HOME") or os.path.expanduser("~/.cache"), "arduino")
    os.makedirs(cache, exist_ok=True)
    extra = [p for p in os.environ.get("PROJECTCRAFT_COMPILER_READ_PATHS", "").split(os.pathsep) if p]
    return sandbox.command(cli, arguments, read=[data, user, *extra], write=[temp, cache])


def _stop(process: asyncio.subprocess.Process) -> None:
    """End the compiler and the tools it started."""
    try:
        if os.name == "posix":
            os.killpg(process.pid, signal.SIGKILL)
        else:
            process.kill()
    except ProcessLookupError:
        pass


async def _run_compiler(cli: str, arguments: list[str], temp: str) -> tuple[int, str]:
    async with _slots():
        process = await asyncio.create_subprocess_exec(
            *_compiler_command(cli, arguments, temp), env=sandbox.clean_environment(temp),
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT, start_new_session=os.name == "posix",
        )
        try:
            output, _ = await asyncio.wait_for(process.communicate(), timeout=TIMEOUT_S)
        except asyncio.TimeoutError:
            _stop(process)
            await process.communicate()
            raise HTTPException(504, f"Compilation exceeded {TIMEOUT_S} seconds")
        finally:
            if process.returncode is None:
                _stop(process)
    return process.returncode, output.decode(errors="replace")


class SourceFile(BaseModel):
    name: str = Field(min_length=1, max_length=256)
    content: str = Field(max_length=500_000)


class CompileRequest(BaseModel):
    files: list[SourceFile] = Field(min_length=1, max_length=50)
    deviceMode: Literal["arduino", "raspberry-pi"] = "arduino"
    includeArtifact: bool = False
    board: Literal["arduino:avr:uno", "arduino:avr:nano", "arduino:avr:mega"] = "arduino:avr:uno"


@router.get("/info")
def compiler_info():
    return {"arduinoCli": shutil.which("arduino-cli") is not None, "pythonSyntax": True, "sandbox": sandbox.mode(),
            "boards": ["arduino:avr:uno", "arduino:avr:nano", "arduino:avr:mega"]}


@router.post("", dependencies=[Depends(limit("build"))])
async def compile_code(body: CompileRequest):
    if sum(len(f.content.encode()) for f in body.files) > 1_000_000:
        raise HTTPException(413, "Project exceeds the 1 MB compiler limit")
    names = set()
    for source in body.files:
        path = PurePosixPath(source.name)
        if str(path) == "." or path.is_absolute() or ".." in path.parts or "\\" in source.name or ":" in source.name or "\0" in source.name:
            raise HTTPException(400, "Use relative project file names without parent traversal")
        if str(path) in names:
            raise HTTPException(400, "Duplicate project file name")
        names.add(str(path))

    if body.deviceMode == "raspberry-pi":
        files = [f for f in body.files if f.name.endswith(".py")]
        if not files:
            raise HTTPException(400, "No Python files to check")
        errors, diagnostics = [], []
        for source in files:
            try:
                ast.parse(source.content, filename=source.name)
            except (SyntaxError, ValueError, RecursionError, MemoryError) as exc:
                line, message = getattr(exc, 'lineno', None) or 1, getattr(exc, 'msg', None) or str(exc) or type(exc).__name__
                errors.append(f"{source.name}:{line}: {message}")
                # File and line, like compiler diagnostics, so Studio can mark the line and jump to it.
                diagnostic = {"severity": "error", "message": message, "file": source.name, "line": line}
                if getattr(exc, 'offset', None):
                    diagnostic["column"] = exc.offset
                diagnostics.append(diagnostic)
        return {"valid": not errors, "errors": errors, "engine": "python-ast",
                "output": "Python syntax check only; imports and GPIO behavior are not executed.",
                "diagnostics": diagnostics}

    cli = shutil.which("arduino-cli")
    if not cli:
        raise HTTPException(503, "Arduino CLI is not installed. Follow README.md to install it and the arduino:avr core.")
    ino_files = [f for f in body.files if f.name.endswith(".ino")]
    if not ino_files:
        raise HTTPException(400, "No Arduino sketch (.ino) to compile")
    if sandbox.mode() != "landlock":
        for source in body.files:
            reason = sandbox.unsafe_source(source.name, source.content)
            if reason:
                return {"valid": False, "errors": [reason], "engine": "arduino-cli", "board": body.board, "output": reason,
                        "diagnostics": [{"severity": "error", "message": reason}]}
    # Arduino requires a primary .ino matching its enclosing directory.
    with tempfile.TemporaryDirectory(prefix="projectcraft-") as temp:
        sketch = Path(temp) / "sketch"
        sketch.mkdir()
        primary = next((f for f in ino_files if f.name == "sketch.ino"), ino_files[0])
        try:
            for source in body.files:
                if Path(source.name).suffix not in {".ino", ".h", ".hpp", ".c", ".cpp", ".S"}:
                    continue
                dest = sketch / ("sketch.ino" if source is primary else source.name)
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_text(source.content, encoding="utf-8")
        except (OSError, UnicodeError) as exc:
            raise HTTPException(400, f"The project files could not be written: {source.name}") from exc
        status, output = await _run_compiler(cli, ["compile", "--fqbn", body.board, "--build-path", str(Path(temp) / "build"), str(sketch)], temp)
        text = output[-20_000:]
        diagnostics = []
        for line in text.splitlines():
            match = re.search(r"(?:^|/)([^/:]+\.(?:ino|cpp|c|h|hpp)):(\d+)(?::(\d+))?:\s*(error|warning|fatal error):\s*(.*)", line)
            if match:
                name, number, column, severity, message = match.groups()
                diagnostics.append({"file": primary.name if name == 'sketch.ino' else name,
                                    "line": int(number), "column": int(column or 1),
                                    "severity": "warning" if severity == "warning" else "error", "message": message})
        text = text.replace(temp, '<build>')
        if status and not diagnostics:
            diagnostics.append({"severity": "error", "message": text or 'Compiler exited without diagnostics'})
        # A missing header is usually a library that is not installed: say which one and how to install it.
        add_fixes(diagnostics, [(f.name, f.content) for f in body.files])
        result = {"valid": status == 0, "errors": [] if status == 0 else [text],
                  "engine": "arduino-cli", "board": body.board, "output": text, "diagnostics": diagnostics}
        artifact = Path(temp) / 'build' / 'sketch.ino.hex'
        if body.includeArtifact and status == 0 and artifact.is_file():
            content = artifact.read_text()
            result['artifact'] = {"format": "intel-hex", "content": content,
                                  "sha256": hashlib.sha256(content.encode()).hexdigest()}
        return result
