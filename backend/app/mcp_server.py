"""ProjectCraft as an MCP server, so AI coding agents (Claude Code, Cursor, VS Code, Zed and others) can work with
Studio projects: read them, edit files, build with the real Arduino toolchain and run the wiring check.

It speaks the Model Context Protocol over stdio (newline-delimited JSON-RPC 2.0) and drives a running ProjectCraft
backend over HTTP, so every change goes through the same validation, revision history and compiler sandbox as the
Studio, and shows up there. Edits are saved as new revisions: Undo in Studio reverts them.

    pnpm mcp                                    # from the repository root, with `pnpm dev` running
    PROJECTCRAFT_URL=http://127.0.0.1:8000      # backend address (default)

export_project and import_project read and write the same bundle files as Studio's Export and Import, at absolute paths
on this machine. run_project runs the saved project in the simulator through the command-line runner (`pnpm projectcraft run`), which
needs Node.js and the frontend dependencies (`pnpm install`). Those runs are not added to the Studio run history.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Callable

import httpx

PROTOCOL_VERSIONS = ("2025-06-18", "2025-03-26", "2024-11-05")
SERVER_INFO = {"name": "projectcraft", "title": "ProjectCraft Studio", "version": "0.1.0"}
MAX_TEXT = 20_000
TEMPLATES = ["blink", "button", "dimmer", "servo", "buzzer", "empty"]
BOARDS = ["uno", "nano", "mega", "pi4"]
CHALLENGES = ["uno-faster", "uno-flash", "uno-count", "pi-faster"]
REPOSITORY = Path(__file__).resolve().parents[2]


class ToolError(Exception):
    """A problem the agent can act on; returned as a tool result with isError, not as a protocol error."""


class Backend:
    def __init__(self, base_url: str, client: httpx.Client | None = None):
        self.client = client or httpx.Client(base_url=base_url.rstrip("/"), timeout=httpx.Timeout(30, read=200))

    def call(self, method: str, path: str, body: Any = None) -> Any:
        try:
            response = self.client.request(method, f"/api/workbench{path}", json=body)
        except httpx.HTTPError as error:
            raise ToolError(f"The ProjectCraft backend is not reachable ({error.__class__.__name__}). Start it with `pnpm dev` "
                            f"or set PROJECTCRAFT_URL.") from error
        try:
            data = response.json()
        except ValueError:
            data = {"detail": response.text[:500]}
        if response.status_code >= 400:
            detail = data.get("detail") if isinstance(data, dict) else data
            if isinstance(detail, list):
                detail = "; ".join(str(item.get("msg", item)) for item in detail)
            raise ToolError(f"{response.status_code}: {detail}")
        return data


def _clip(text: str, limit: int = MAX_TEXT) -> str:
    return text if len(text) <= limit else text[:limit] + f"\n… ({len(text) - limit} more characters)"


def _summary(project: dict) -> dict:
    return {"id": project["id"], "name": project["name"], "boardId": project["boardId"], "revision": project["revision"],
            "files": [f["name"] for f in project["files"]], "updatedAt": project.get("updatedAt")}


def _content(project: dict) -> dict:
    keys = ("name", "boardId", "coreVersion", "files", "circuit", "dependencies", "notes")
    return {key: project[key] for key in keys if key in project}


def _object(properties: dict, required: list[str] | None = None) -> dict:
    return {"type": "object", "properties": properties, "required": required or [], "additionalProperties": False}


PROJECT_ID = {"type": "string", "description": "Project ID from list_projects."}
BUNDLE_PATH = {"type": "string", "description": "Absolute path of a .json file, e.g. /home/me/blink.projectcraft.json."}
MAX_BUNDLE_BYTES = 2_000_000  # The same limit as Import in Studio.


def _bundle_path(arguments: dict) -> Path:
    raw = arguments.get("path")
    if not isinstance(raw, str) or raw.strip() != raw or not raw:
        raise ToolError("path must be an absolute file path with no leading or trailing spaces")
    path = Path(raw).expanduser()
    if not path.is_absolute():
        raise ToolError(f"path must be absolute; {raw} would depend on where the MCP server was started")
    if path.suffix.lower() != ".json":
        raise ToolError("path must end in .json")
    return path


class Runner:
    """Runs a bundle through the command-line runner (frontend/cli) and returns its JSON report."""

    def __init__(self, node: str | None = None, timeout: float = 300):
        self.node, self.timeout = node, timeout

    def run(self, bundle: dict, options: list[str]) -> dict:
        # scripts/backend.mjs passes the Node.js that started it, so the MCP server works without node on PATH.
        node = self.node or os.environ.get("PROJECTCRAFT_NODE") or shutil.which("node")
        if not node:
            raise ToolError("Running a simulation needs Node.js. Install Node.js 22 and run pnpm install in the repository.")
        with tempfile.TemporaryDirectory(prefix="projectcraft-mcp-") as folder:
            path = Path(folder) / "project.projectcraft.json"
            path.write_text(json.dumps(bundle), encoding="utf-8")
            try:
                result = subprocess.run([node, str(REPOSITORY / "scripts" / "projectcraft.mjs"), "run", str(path), "--json", *options],
                                        cwd=REPOSITORY, env={**os.environ, "INIT_CWD": folder}, stdin=subprocess.DEVNULL,
                                        capture_output=True, text=True, encoding="utf-8", timeout=self.timeout)
            except subprocess.TimeoutExpired as error:
                raise ToolError(f"The simulation did not finish within {int(self.timeout)} s.") from error
        try:
            return json.loads(result.stdout)
        except ValueError:
            lines = [line for line in result.stderr.splitlines() if line.strip()]
            raise ToolError(lines[0] if lines else f"The runner exited with code {result.returncode} without a report.") from None


class Tools:
    def __init__(self, backend: Backend, runner: Runner | None = None):
        self.backend, self.runner = backend, runner or Runner()
        self.specs: dict[str, tuple[dict, Callable[[dict], Any]]] = {
            "list_boards": ({
                "description": "Boards ProjectCraft supports, with their pins and whether they are simulated.",
                "inputSchema": _object({}), "annotations": {"readOnlyHint": True}}, self.list_boards),
            "list_projects": ({
                "description": "Projects in the local ProjectCraft workspace: id, name, board, revision and file names.",
                "inputSchema": _object({}), "annotations": {"readOnlyHint": True}}, self.list_projects),
            "get_project": ({
                "description": "A project's files with their full source, its circuit (parts and the nets joining terminals such as "
                               "board:D13 or led1:A), dependencies and notes.",
                "inputSchema": _object({"project_id": PROJECT_ID}, ["project_id"]),
                "annotations": {"readOnlyHint": True}}, self.get_project),
            "create_project": ({
                "description": "Create a project from a starter template. Raspberry Pi (pi4) projects are Python; the others Arduino C++.",
                "inputSchema": _object({"name": {"type": "string", "minLength": 1, "maxLength": 100},
                                        "board_id": {"type": "string", "enum": BOARDS},
                                        "template": {"type": "string", "enum": TEMPLATES, "default": "empty"}}, ["name", "board_id"])},
                self.create_project),
            "write_file": ({
                "description": "Create or replace one source file. Saved as a new revision, which Undo in Studio reverts. "
                               "Fails if someone saved the project since you read it; read it again and retry.",
                "inputSchema": _object({"project_id": PROJECT_ID, "name": {"type": "string", "description": "File path, e.g. sketch.ino or main.py."},
                                        "content": {"type": "string"},
                                        "base_revision": {"type": "integer", "description": "Revision you read; omit to use the latest."}},
                                       ["project_id", "name", "content"])}, self.write_file),
            "build_project": ({
                "description": "Compile the saved project with the real Arduino CLI (Python syntax check for pi4) and return the "
                               "result, compiler diagnostics with file and line (and a fix, such as the command that installs a missing library, "
                               "where one is known), and output.",
                "inputSchema": _object({"project_id": PROJECT_ID}, ["project_id"])}, self.build_project),
            "check_wiring": ({
                "description": "Compare the pins the code uses with the circuit: unconnected pins, LEDs without resistors, floating "
                               "inputs, analogWrite on non-PWM pins and more.",
                "inputSchema": _object({"project_id": PROJECT_ID}, ["project_id"]),
                "annotations": {"readOnlyHint": True}}, self.check_wiring),
            "list_runs": ({
                "description": "Recent builds and simulator recordings for a project, newest first, with status and revision.",
                "inputSchema": _object({"project_id": PROJECT_ID}, ["project_id"]),
                "annotations": {"readOnlyHint": True}}, self.list_runs),
            "export_project": ({
                "description": "Save a project as a ProjectCraft bundle (.projectcraft.json): its files, circuit, notes and up to 20 "
                               "recent runs. Studio's Import and import_project read it back. Fails if the file exists, unless overwrite is set.",
                "inputSchema": _object({"project_id": PROJECT_ID, "path": BUNDLE_PATH,
                                        "overwrite": {"type": "boolean", "default": False}}, ["project_id", "path"])}, self.export_project),
            "import_project": ({
                "description": "Create a new project from a ProjectCraft bundle, read from a file or passed as an object. Runs in the "
                               "bundle are kept as reference recordings, marked as imported, not as runs made here.",
                "inputSchema": _object({"path": BUNDLE_PATH,
                                        "bundle": {"type": "object", "description": "The bundle itself, instead of path."}})}, self.import_project),
            "run_project": ({
                "description": "Build the saved project and run it in the simulator (AVR8js for the Uno, the Python GPIO simulation for "
                               "pi4) without a browser. Returns pass or fail for build, wiring, simulation and any expectations, the serial "
                               "output, the measured frequency, period and duty of every digital pin that changed, and what each I2C LCD or OLED in "
                               "the circuit shows at the end. Nano and Mega are "
                               "built but not simulated. Runs here are not added to the Studio run history.",
                "inputSchema": _object({
                    "project_id": PROJECT_ID,
                    "seconds": {"type": "number", "exclusiveMinimum": 0, "maximum": 60, "default": 5,
                                "description": "Simulated time to run (at most 60 on the Uno, 30 on the Raspberry Pi)."},
                    "expect_serial": {"type": "array", "items": {"type": "string", "minLength": 1}, "maxItems": 20,
                                      "description": "Text the program must print; the run fails if any is missing."},
                    "expect_lcd": {"type": "array", "items": {"type": "string", "minLength": 1}, "maxItems": 20,
                                   "description": "Text an LCD in the circuit must show at the end of the run (\\n spans both lines)."},
                    "expect_display": {"type": "array", "items": {"type": "string", "minLength": 1}, "maxItems": 20,
                                       "description": "Ids of LCD or OLED parts that must be on and show something at the end of the run."},
                    "challenges": {"type": "array", "items": {"type": "string", "enum": CHALLENGES}, "maxItems": 4,
                                   "description": "Studio challenges the run must complete."},
                    "press": {"type": "array", "items": {"type": "string"}, "maxItems": 20,
                              "description": "Ids of push-buttons in the circuit to hold down for the whole run."},
                    "pots": {"type": "object", "additionalProperties": {"type": "number", "minimum": 0, "maximum": 1},
                             "description": "Potentiometer positions by part id, 0 to 1 (default 0.5)."},
                }, ["project_id"]),
                "annotations": {"readOnlyHint": True}}, self.run_project),
        }

    def list(self) -> list[dict]:
        return [{"name": name, **spec} for name, (spec, _) in self.specs.items()]

    def call(self, name: str, arguments: dict) -> str:
        if name not in self.specs:
            raise ToolError(f"Unknown tool {name}. Available: {', '.join(self.specs)}")
        result = self.specs[name][1](arguments or {})
        return result if isinstance(result, str) else json.dumps(result, indent=2, ensure_ascii=False)

    @staticmethod
    def _need(arguments: dict, key: str) -> Any:
        value = arguments.get(key)
        if value in (None, ""):
            raise ToolError(f"{key} is required")
        return value

    def list_boards(self, _: dict):
        return [{"id": b["id"], "name": b["name"], "simulated": bool(b.get("emulator")), "fqbn": b.get("fqbn"), "pins": b["pins"]}
                for b in self.backend.call("GET", "/boards")["boards"]]

    def list_projects(self, _: dict):
        return [_summary(p) for p in self.backend.call("GET", "/projects")]

    def get_project(self, arguments: dict):
        project = self.backend.call("GET", f"/projects/{self._need(arguments, 'project_id')}")
        return {**_summary(project), **_content(project)}

    def create_project(self, arguments: dict):
        board = self._need(arguments, "board_id")
        template = arguments.get("template") or "empty"
        if board not in BOARDS or template not in TEMPLATES:
            raise ToolError(f"board_id must be one of {BOARDS} and template one of {TEMPLATES}")
        project = self.backend.call("POST", "/projects", {"name": self._need(arguments, "name"), "boardId": board, "template": template})
        return {**_summary(project), "files": project["files"]}

    def write_file(self, arguments: dict):
        project_id, name = self._need(arguments, "project_id"), self._need(arguments, "name")
        content = arguments.get("content")
        if not isinstance(content, str):
            raise ToolError("content must be a string")
        project = self.backend.call("GET", f"/projects/{project_id}")
        base = arguments.get("base_revision") or project["revision"]
        if base != project["revision"]:
            raise ToolError(f"The project is at revision {project['revision']}, not {base}. Read it again with get_project.")
        files = [f for f in project["files"] if f["name"] != name]
        existing = next((f for f in project["files"] if f["name"] == name), None)
        kind = existing["type"] if existing else ("doc" if name.endswith((".md", ".txt")) else "code")
        files.insert(project["files"].index(existing) if existing else len(files), {"name": name, "content": content, "type": kind})
        saved = self.backend.call("PUT", f"/projects/{project_id}", {"baseRevision": base, "content": {**_content(project), "files": files}})
        return {"saved": name, "created": existing is None, "revision": saved["revision"]}

    def build_project(self, arguments: dict):
        project = self.backend.call("GET", f"/projects/{self._need(arguments, 'project_id')}")
        run = self.backend.call("POST", f"/projects/{project['id']}/build", {"revision": project["revision"]})
        return {"valid": run["valid"], "status": run["status"], "engine": run["engine"], "revision": run["sourceRevision"],
                "durationMs": run.get("durationMs"), "diagnostics": run.get("diagnostics", []), "output": _clip(run.get("output", ""), 8000)}

    def check_wiring(self, arguments: dict):
        report = self.backend.call("GET", f"/projects/{self._need(arguments, 'project_id')}/wiring-check")
        return {key: report.get(key) for key in ("revision", "supported", "summary", "findings", "unresolved")}

    def run_project(self, arguments: dict):
        project = self.backend.call("GET", f"/projects/{self._need(arguments, 'project_id')}")
        bundle = self.backend.call("GET", f"/projects/{project['id']}/export")
        bundle["runs"] = []  # Earlier recordings are not needed to run, and can be large.
        options: list[str] = []
        if arguments.get("seconds") is not None:
            options += ["--seconds", str(arguments["seconds"])]
        for key, flag in (("expect_serial", "--expect-serial"), ("expect_lcd", "--expect-lcd"), ("expect_display", "--expect-display"), ("challenges", "--challenge"), ("press", "--press")):
            values = arguments.get(key) or []
            if not isinstance(values, list):
                raise ToolError(f"{key} must be a list")
            for value in values:
                options += [flag, str(value).replace("\n", "\\n")]  # The runner reads backslash-n as a line break.
        pots = arguments.get("pots") or {}
        if not isinstance(pots, dict):
            raise ToolError("pots must be an object of part id to position")
        for part, position in pots.items():
            options += ["--pot", f"{part}={position}"]
        report = self.runner.run(bundle, options)
        if "serial" in report:
            report["serial"] = _clip(report["serial"], 8000)
        return {"revision": project["revision"], **report}

    def export_project(self, arguments: dict):
        path = _bundle_path(arguments)
        project_id = self._need(arguments, "project_id")
        if not path.parent.is_dir():
            raise ToolError(f"The folder {path.parent} does not exist")
        if path.exists() and not arguments.get("overwrite"):
            raise ToolError(f"{path} already exists; set overwrite to replace it")
        project = self.backend.call("GET", f"/projects/{project_id}")
        bundle = self.backend.call("GET", f"/projects/{project_id}/export")
        text = json.dumps(bundle, indent=2, ensure_ascii=False) + "\n"
        partial = path.with_name(f".{path.name}.partial")
        try:
            partial.write_text(text, encoding="utf-8")
            partial.replace(path)  # A reader never sees a half-written bundle.
        except OSError as error:
            partial.unlink(missing_ok=True)
            raise ToolError(f"Could not write {path}: {error.strerror or error}") from error
        return {"saved": str(path), "bytes": len(text.encode("utf-8")), "revision": project["revision"],
                "files": [f["name"] for f in bundle["project"]["files"]], "runs": len(bundle.get("runs") or [])}

    def import_project(self, arguments: dict):
        if (arguments.get("path") is None) == (arguments.get("bundle") is None):
            raise ToolError("Give either path or bundle, not both")
        if arguments.get("bundle") is not None:
            bundle = arguments["bundle"]
        else:
            path = _bundle_path(arguments)
            try:
                if path.stat().st_size > MAX_BUNDLE_BYTES:
                    raise ToolError(f"{path} is larger than {MAX_BUNDLE_BYTES // 1_000_000} MB, too large for a bundle")
                bundle = json.loads(path.read_text(encoding="utf-8"))
            except FileNotFoundError:
                raise ToolError(f"{path} does not exist") from None
            except (OSError, UnicodeDecodeError) as error:
                raise ToolError(f"Could not read {path}: {getattr(error, 'strerror', None) or error}") from None
            except ValueError as error:
                raise ToolError(f"{path} is not valid JSON ({error})") from None
        if not isinstance(bundle, dict) or bundle.get("format") != "projectcraft-experiment":
            raise ToolError("This is not a ProjectCraft bundle (its format must be projectcraft-experiment). "
                            "Wokwi diagram.json files are imported in Studio, from New Project.")
        project = self.backend.call("POST", "/import", bundle)
        return {**_summary(project), "importedRuns": len(bundle.get("runs") or [])}

    def list_runs(self, arguments: dict):
        runs = self.backend.call("GET", f"/projects/{self._need(arguments, 'project_id')}/runs")
        return [{"id": r["id"], "origin": r.get("origin"), "engine": r.get("engine"), "status": r.get("status"), "valid": r.get("valid"),
                 "revision": r.get("sourceRevision"), "startedAt": r.get("startedAt"), "events": len(r.get("trace") or [])} for r in runs]


class Server:
    def __init__(self, tools: Tools):
        self.tools = tools

    def handle(self, message: dict) -> dict | None:
        """The response to one JSON-RPC message, or None for a notification."""
        method, request_id = message.get("method"), message.get("id")
        if request_id is None:
            return None  # Notifications such as notifications/initialized need no answer.

        def ok(result: Any) -> dict:
            return {"jsonrpc": "2.0", "id": request_id, "result": result}

        if method == "initialize":
            asked = (message.get("params") or {}).get("protocolVersion")
            return ok({"protocolVersion": asked if asked in PROTOCOL_VERSIONS else PROTOCOL_VERSIONS[0],
                       "capabilities": {"tools": {"listChanged": False}}, "serverInfo": SERVER_INFO,
                       "instructions": "Tools for a local ProjectCraft Studio workspace (Arduino and Raspberry Pi). Call list_projects, "
                                       "read with get_project, change files with write_file, then build_project and check_wiring. "
                                       "Changes appear in Studio as new revisions."})
        if method == "ping":
            return ok({})
        if method == "tools/list":
            return ok({"tools": self.tools.list()})
        if method == "tools/call":
            params = message.get("params") or {}
            try:
                text, failed = self.tools.call(params.get("name", ""), params.get("arguments") or {}), False
            except ToolError as error:
                text, failed = f"ERROR: {error}", True
            return ok({"content": [{"type": "text", "text": _clip(text)}], "isError": failed})
        return {"jsonrpc": "2.0", "id": request_id, "error": {"code": -32601, "message": f"Method not found: {method}"}}


def serve(server: Server, stdin=sys.stdin, stdout=sys.stdout) -> None:
    for line in stdin:
        if not line.strip():
            continue
        try:
            message = json.loads(line)
        except ValueError:
            response = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}}
        else:
            try:
                response = server.handle(message) if isinstance(message, dict) else {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid request"}}
            except Exception as error:  # Never let one bad call end the session.
                response = {"jsonrpc": "2.0", "id": message.get("id"), "error": {"code": -32603, "message": f"Internal error: {error}"}}
        if response is not None:
            stdout.write(json.dumps(response, ensure_ascii=False) + "\n")
            stdout.flush()


def main() -> None:
    url = os.environ.get("PROJECTCRAFT_URL", "http://127.0.0.1:8000")
    print(f"ProjectCraft MCP server: using the backend at {url}", file=sys.stderr)
    serve(Server(Tools(Backend(url))))


if __name__ == "__main__":
    main()
