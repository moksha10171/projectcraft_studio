"""Build and wiring-check a project bundle without a server, for the command-line runner (`pnpm projectcraft run`).

Reads a ProjectCraft bundle (the file Studio exports) as JSON on stdin and writes one JSON object to stdout:

    {"project": {...}, "build": {...}, "wiring": {...}}

or, when the bundle cannot be used, {"error": "..."} with exit status 2. Nothing is stored: the database is not
opened, and the compiler runs under the same confinement as in Studio (see app/services/sandbox.py).
"""
from __future__ import annotations

import asyncio
import json
import sys

from pydantic import ValidationError

from app.routes.workbench import Bundle
from app.services.builds import compile_content
from app.services.wiring import check_wiring


def describe_validation(error: ValidationError) -> str:
    first = error.errors()[0]
    where = '.'.join(str(part) for part in first['loc'])
    return f'The bundle is not valid: {where}: {first["msg"]}' + (f' (and {error.error_count() - 1} more)' if error.error_count() > 1 else '')


async def check(document: dict) -> dict:
    content = Bundle.model_validate(document).project
    build = await compile_content(content)
    # The toolchain listing can hold every installed library; the runner needs only what identifies the build.
    toolchain = build.pop('toolchain', {}) or {}
    build['toolchain'] = {'arduinoCli': (toolchain.get('arduinoCli') or {}).get('VersionString') if isinstance(toolchain.get('arduinoCli'), dict) else None,
                          'cores': toolchain.get('cores') or [], 'python': toolchain.get('python')}
    return {'project': content.model_dump(), 'build': build, 'wiring': check_wiring(content)}


def main() -> int:
    try:
        document = json.loads(sys.stdin.read())
    except ValueError as error:
        print(json.dumps({'error': f'The bundle is not JSON: {error}'}))
        return 2
    if not isinstance(document, dict):
        print(json.dumps({'error': 'The bundle must be a JSON object exported by ProjectCraft Studio.'}))
        return 2
    try:
        result = asyncio.run(check(document))
    except ValidationError as error:
        print(json.dumps({'error': describe_validation(error)}))
        return 2
    print(json.dumps(result))
    return 0


if __name__ == '__main__':
    sys.exit(main())
