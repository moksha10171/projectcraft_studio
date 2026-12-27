"""A public site (PROJECTCRAFT_PUBLIC=1): projects are private to the browser that made them,
custom AI addresses are off, and the costly routes have limits."""
import pytest
from fastapi.testclient import TestClient

from app import access, limits
from app.main import app


@pytest.fixture
def public(client, monkeypatch):
    monkeypatch.setenv('PROJECTCRAFT_PUBLIC', '1')
    limits.reset()
    yield
    limits.reset()


def browser():
    return TestClient(app)


def new(c, name='Mine'):
    response = c.post('/api/workbench/projects', json={'name': name})
    assert response.status_code == 200, response.text
    return response.json()


def test_each_browser_gets_a_private_key_cookie(public):
    c = browser()
    response = c.get('/api/workbench/boards')
    cookie = response.headers['set-cookie']
    assert cookie.startswith('pc_owner=') and 'HttpOnly' in cookie and 'SameSite=Lax' in cookie
    assert response.json()['publicSite'] is True
    # The key is kept, not replaced, on the next request.
    assert 'set-cookie' not in c.get('/api/workbench/boards').headers


def test_another_browser_cannot_see_or_touch_a_project(public):
    a, b = browser(), browser()
    project = new(a)
    pid = project['id']
    assert [p['id'] for p in a.get('/api/workbench/projects').json()] == [pid]
    assert b.get('/api/workbench/projects').json() == []
    assert b.get(f'/api/workbench/projects/{pid}').status_code == 404
    assert b.put(f'/api/workbench/projects/{pid}', json={'baseRevision': 1, 'content': {**{k: project[k] for k in ('name', 'boardId', 'files', 'circuit', 'notes', 'dependencies', 'coreVersion')}, 'name': 'Taken'}}).status_code == 404
    assert b.post(f'/api/workbench/projects/{pid}/build', json={'revision': 1}).status_code == 404
    assert b.get(f'/api/workbench/projects/{pid}/export').status_code == 404
    assert b.delete(f'/api/workbench/projects/{pid}').status_code == 404
    assert b.get(f'/api/studio/workspace?workspaceId={pid}&section=chat').status_code == 404
    assert b.put('/api/studio/workspace', json={'workspaceId': pid, 'section': 'chat', 'data': {'messages': []}}).status_code == 404
    assert b.post('/api/agent', json={'workspaceId': pid, 'message': 'hello'}).status_code == 404
    # The owner still has it, unchanged.
    assert a.get(f'/api/workbench/projects/{pid}').json()['name'] == 'Mine'
    assert a.delete(f'/api/workbench/projects/{pid}').status_code == 200
    assert a.get('/api/workbench/projects').json() == []


def test_a_made_up_workspace_cannot_be_written_or_turned_into_a_project(public):
    b = browser()
    assert b.put('/api/studio/workspace', json={'workspaceId': 'stray', 'section': 'codebase', 'data': {'files': [{'name': 'a.ino', 'content': ''}]}}).status_code == 404
    assert b.get('/api/workbench/projects').json() == []


def test_examples_and_imports_belong_to_the_browser_that_opened_them(public):
    a, b = browser(), browser()
    opened = a.post('/api/workbench/examples/arduino-led-blink', json={})
    assert opened.status_code == 200
    bundle = a.get(f"/api/workbench/projects/{opened.json()['id']}/export").json()
    imported = a.post('/api/workbench/import', json=bundle)
    assert imported.status_code == 200
    assert len(a.get('/api/workbench/projects').json()) == 2
    assert b.get('/api/workbench/projects').json() == []


def test_projects_saved_before_the_switch_belong_to_no_browser(client, monkeypatch):
    old = client.post('/api/workbench/projects', json={'name': 'Before'}).json()
    monkeypatch.setenv('PROJECTCRAFT_PUBLIC', '1')
    limits.reset()
    c = browser()
    assert c.get('/api/workbench/projects').json() == []
    assert c.get(f"/api/workbench/projects/{old['id']}").status_code == 404
    monkeypatch.delenv('PROJECTCRAFT_PUBLIC')
    assert client.get(f"/api/workbench/projects/{old['id']}").status_code == 200  # Kept, not deleted.


def test_a_browser_holds_at_most_the_project_limit(public, monkeypatch):
    monkeypatch.setattr(access, 'MAX_PROJECTS', 2)
    c = browser()
    new(c, 'One'), new(c, 'Two')
    response = c.post('/api/workbench/projects', json={'name': 'Three'})
    assert response.status_code == 409 and 'Delete one' in response.json()['detail']


def test_new_projects_are_limited_per_minute(public):
    c = browser()
    for n in range(10):
        new(c, f'P{n}')
    response = c.post('/api/workbench/projects', json={'name': 'Eleven'})
    assert response.status_code == 429 and int(response.headers['retry-after']) > 0
    assert new(browser(), 'Someone else')  # Another browser is not held up.


def test_one_build_at_a_time_per_browser(public):
    c = browser()
    project = new(c)
    c.get('/api/workbench/boards')
    owner = c.cookies['pc_owner']
    limits._building.add(owner)
    response = c.post(f"/api/workbench/projects/{project['id']}/build", json={'revision': 1})
    assert response.status_code == 429 and 'still running' in response.json()['detail']


def test_custom_ai_addresses_are_off(public):
    c = browser()
    for path, extra in (('/api/agent/models', {}), ('/api/agent/test', {'model': 'x'})):
        response = c.post(path, json={'provider': 'custom', 'baseUrl': 'http://127.0.0.1:8080/v1', **extra})
        assert response.status_code == 400 and 'turned off on this site' in response.json()['detail']
    assert c.get('/api/agent/info').json()['data']['customProvider'] is False


def test_assistant_messages_are_limited(public):
    c = browser()
    project = new(c)
    codes = [c.post('/api/agent', json={'workspaceId': project['id'], 'message': 'hi', 'modelConfig': {'provider': 'custom', 'baseUrl': 'http://127.0.0.1:1/v1'}}).status_code for _ in range(11)]
    assert codes[-1] == 429 and 429 not in codes[:10]


def test_self_hosted_studio_is_unchanged(client):
    limits.reset()
    response = client.get('/api/workbench/boards')
    assert 'set-cookie' not in response.headers and response.json()['publicSite'] is False
    pid = client.post('/api/workbench/projects', json={'name': 'Shared'}).json()['id']
    other = browser()
    assert other.get(f'/api/workbench/projects/{pid}').status_code == 200
    assert client.get('/api/agent/info').json()['data']['customProvider'] is True
