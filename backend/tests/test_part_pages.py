"""The parts whose code runs in Studio: their circuits are valid projects and pass the wiring check with no findings."""
import json
from pathlib import Path
import pytest
from app.domain.project import ProjectContent
from app.services.wiring import check_wiring

DATA = Path(__file__).resolve().parents[2] / 'data/resources'
STUDIO = json.loads((DATA / 'studio-parts.json').read_text(encoding='utf-8'))['parts']


def snippet(key: str) -> str:
    family, slug = key.split('/')
    groups = json.loads((DATA / f'{family}-resources.json').read_text(encoding='utf-8'))
    part = next(p for group in groups.values() if isinstance(group, list) for p in group if p['slug'] == slug)
    return part['codeSnippet']['code']


def content(key: str) -> ProjectContent:
    entry = STUDIO[key]
    return ProjectContent(name=key.split('/')[1], boardId=entry['board'], files=[{'name': 'sketch.ino', 'content': snippet(key)}],
                          circuit={'parts': entry['parts'], 'nets': entry['nets']}, dependencies=entry['libraries'])


@pytest.mark.parametrize('key', sorted(STUDIO))
def test_part_circuit_matches_its_code(key):
    result = check_wiring(content(key))
    assert result['supported'] and result['findings'] == [], result['summary']


def test_run_in_studio_imports_a_part_project(client):
    project = content('arduino/lcd-16x2')
    response = client.post('/api/workbench/import', json={'format': 'projectcraft-experiment', 'schemaVersion': 1, 'project': project.model_dump()})
    assert response.status_code == 200, response.text
    created = response.json()
    assert created['circuit']['parts'][0]['kind'] == 'lcd'
    assert created['dependencies'][0]['name'] == 'LiquidCrystal I2C'
