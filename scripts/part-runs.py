"""Write a Studio bundle for every run listed in data/resources/studio-parts.json, and a list that the command-line runner
checks them with: python scripts/part-runs.py <folder>, then pnpm projectcraft batch <folder>/runs.txt.

Each run opens the part's code sample with the circuit Run in Studio wires, sets the readings the run names, and fails
unless the program prints every serial line, the LCD shows every lcd line and every named display shows something.
So the What You Should See text on a part page is what the simulator shows for that code."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'data/resources'


def snippet(key: str) -> str:
    family, slug = key.split('/')
    groups = json.loads((DATA / f'{family}-resources.json').read_text(encoding='utf-8'))
    return next(p for group in groups.values() if isinstance(group, list) for p in group if p['slug'] == slug)['codeSnippet']['code']


def quoted(text: str) -> str:
    return '"' + text.replace('\\', '\\\\').replace('"', '\\"') + '"'


def main(folder: Path):
    folder.mkdir(parents=True, exist_ok=True)
    parts = json.loads((DATA / 'studio-parts.json').read_text(encoding='utf-8'))['parts']
    lines = []
    for key in sorted(parts):
        entry = parts[key]
        kinds = {part['id']: part['kind'] for part in entry['parts']}
        for number, run in enumerate(entry['runs'], start=1):
            bundle = folder / f"{key.replace('/', '-')}-{number}.projectcraft.json"
            project = {
                'name': f"{key.split('/')[1]} ({run['label']})",
                'boardId': entry['board'],
                'files': [{'name': 'sketch.ino', 'content': snippet(key)}],
                'circuit': {'parts': entry['parts'], 'nets': entry['nets']},
                'dependencies': [{**library, 'source': 'arduino-library'} for library in entry['libraries']],
            }
            bundle.write_text(json.dumps({'format': 'projectcraft-experiment', 'schemaVersion': 1, 'project': project}, ensure_ascii=False), encoding='utf-8')
            args = [quoted(str(bundle)), '--seconds', str(run['seconds'])]
            for control, reading in run['set'].items():
                option = '--pot' if kinds[control.split(':')[0]] == 'potentiometer' else '--sensor'
                args += [option, f'{control}={reading}']
            args += [arg for text in run.get('serial', []) for arg in ('--expect-serial', quoted(text))]
            args += [arg for text in run.get('lcd', []) for arg in ('--expect-lcd', quoted(text))]
            args += [arg for display in run.get('display', []) for arg in ('--expect-display', display)]
            lines.append(' '.join(args + ['--min-speed', '1', '--max-memory', '512']))
    (folder / 'runs.txt').write_text('\n'.join(lines) + '\n', encoding='utf-8')
    print(f'Wrote {len(lines)} runs to {folder / "runs.txt"}')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('Usage: python scripts/part-runs.py <folder>')
    main(Path(sys.argv[1]).resolve())
