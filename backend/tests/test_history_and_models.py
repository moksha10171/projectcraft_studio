from app.agent import streaming
import asyncio
import contextlib

import httpx
import pytest

from app.agent.model_list import parse_models
from app.agent.providers import resolve_provider
from app.agent.streaming import _stream_gemini
from tests.test_workbench import content, create


def rename(client, url, project, name):
    response = client.put(url, json={'baseRevision': project['revision'], 'content': {**content(project), 'name': name}})
    assert response.status_code == 200, response.text
    return response.json()


def step(client, url, project, direction):
    return client.post(f'{url}/{direction}', json={'baseRevision': project['revision']})


def test_undo_walks_back_through_every_change_and_redo_returns(client):
    first = create(client, name='A')
    url = '/api/workbench/projects/' + first['id']
    third = rename(client, url, rename(client, url, first, 'B'), 'C')

    back = step(client, url, third, 'undo').json()
    assert back['name'] == 'B'
    start = step(client, url, back, 'undo').json()
    assert start['name'] == 'A', 'a second undo goes further back instead of flipping to C'
    assert step(client, url, start, 'undo').status_code == 409

    forward = step(client, url, start, 'redo').json()
    assert forward['name'] == 'B'
    again = step(client, url, forward, 'redo').json()
    assert again['name'] == 'C' and again['redoTo'] is None
    assert step(client, url, again, 'redo').status_code == 409
    assert step(client, url, again, 'undo').json()['name'] == 'B'


def test_editing_after_undo_drops_redo_and_keeps_older_history(client):
    first = create(client, name='A')
    url = '/api/workbench/projects/' + first['id']
    back = step(client, url, rename(client, url, first, 'B'), 'undo').json()
    changed = rename(client, url, back, 'D')
    assert changed['redoTo'] is None and changed['restoredFrom'] is None
    previous = step(client, url, changed, 'undo').json()
    assert previous['name'] == 'A'
    assert step(client, url, previous, 'undo').status_code == 409
    assert step(client, url, first, 'undo').status_code == 409, 'a stale session cannot undo'


@pytest.mark.parametrize('provider', ['gemini', 'groq', 'openai', 'anthropic'])
def test_hosted_providers_never_send_a_server_key_to_a_requested_address(monkeypatch, provider):
    monkeypatch.setenv(f'{provider.upper()}_API_KEY', 'server-secret')
    resolved = resolve_provider({'provider': provider, 'baseUrl': 'http://attacker.example/v1', 'model': 'm'})
    assert resolved == (provider, 'server-secret', 'm', None)


def test_gemini_requests_send_the_key_in_a_header_not_the_url(monkeypatch):
    sent = {}
    original = httpx.AsyncClient

    def refuse(request):
        sent.update(url=str(request.url), key=request.headers.get('x-goog-api-key'))
        return httpx.Response(400, content=b'refused')

    monkeypatch.setattr(streaming.httpx, 'AsyncClient', lambda **kwargs: original(transport=httpx.MockTransport(refuse), **kwargs))

    async def drain():
        return [chunk async for chunk in _stream_gemini('g-private', 'gemini-flash-latest', [{'role': 'user', 'content': 'Hi'}], '')]

    chunks = asyncio.run(drain())
    assert sent['key'] == 'g-private'
    assert 'g-private' not in sent['url'] and b'g-private' not in b''.join(chunks)
    assert sent['url'].startswith('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:')


def test_model_lists_keep_chat_models():
    openai = {'data': [{'id': 'old-chat', 'created': 1}, {'id': 'new-chat', 'created': 5}, {'id': 'whisper-1', 'created': 9}]}
    assert parse_models('openai', openai) == ['new-chat', 'old-chat']
    gemini = {'models': [{'name': 'models/flash', 'supportedGenerationMethods': ['generateContent']},
                         {'name': 'models/vectors', 'supportedGenerationMethods': ['embedContent']}]}
    assert parse_models('gemini', gemini) == ['flash']
    assert parse_models('custom', {'data': [{'id': 'qwen2.5-coder:7b'}]}) == ['qwen2.5-coder:7b']


def test_model_list_endpoint_reports_problems_without_leaking_the_key(client, monkeypatch):
    sent = {}

    async def fake_get(self, url, headers=None):
        sent.update(url=url, headers=headers)
        return httpx.Response(401, json={'error': 'bad key sk-private'})

    monkeypatch.setattr(httpx.AsyncClient, 'get', fake_get)
    response = client.post('/api/agent/models', json={'provider': 'anthropic', 'apiKey': 'sk-private'})
    assert response.status_code == 502 and 'rejected the API key' in response.json()['detail']
    assert 'sk-private' not in response.text and 'sk-private' not in sent['url']
    assert sent['headers']['x-api-key'] == 'sk-private'
    assert client.post('/api/agent/models', json={'provider': 'custom', 'baseUrl': 'file:///etc/passwd'}).status_code == 400
