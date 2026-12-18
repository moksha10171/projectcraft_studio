"""Compile the code of every part that Run in Studio opens, with the libraries the part page names (Arduino CLI must be installed)."""
import asyncio
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'backend'))
from app.routes.compile import CompileRequest, compile_code

DATA = ROOT / 'data/resources'


def snippet(key: str) -> str:
    family, slug = key.split('/')
    groups = json.loads((DATA / f'{family}-resources.json').read_text(encoding='utf-8'))
    return next(p for group in groups.values() if isinstance(group, list) for p in group if p['slug'] == slug)['codeSnippet']['code']


async def main():
    parts = json.loads((DATA / 'studio-parts.json').read_text(encoding='utf-8'))['parts']
    libraries = sorted({f"{lib['name']}@{lib['version']}" for entry in parts.values() for lib in entry['libraries']})
    for library in libraries:
        subprocess.run(['arduino-cli', 'lib', 'install', library], check=True)
    failed = []
    for key in sorted(parts):
        result = await compile_code(CompileRequest(files=[{'name': 'sketch.ino', 'content': snippet(key)}]))
        print(('built ' if result['valid'] else 'FAILED ') + key)
        if not result['valid']:
            print(result['output'])
            failed.append(key)
    if failed:
        raise SystemExit(f'{len(failed)} part sketches do not build: {", ".join(failed)}')


asyncio.run(main())
