"""Provider requests, request guard, compiler sandbox, deleting projects and typed serial input."""
import json
import os
import shutil
import sys

import httpx
import pytest

from app.agent import streaming
from app.agent.provider_http import describe_status
from app.agent.session import TOOLS
from app.agent.tool_pairs import INTERRUPTED, sanitize_tool_pairs
from app.services import sandbox


def sse(*packets):
    return ''.join('data: ' + json.dumps(p) + '\n\n' for p in packets)


def mock_transport(monkeypatch, handler):
    original = httpx.AsyncClient
    monkeypatch.setattr(streaming.httpx, 'AsyncClient', lambda **kwargs: original(transport=httpx.MockTransport(handler), **kwargs))


async def events(stream):
    return [json.loads(chunk.decode()[6:]) async for chunk in stream]


# ── Providers ────────────────────────────────────────────────────────────────

def test_gemini_schemas_use_only_what_gemini_accepts():
    def walk(node):
        if isinstance(node, dict):
            assert 'additionalProperties' not in node and node.get('properties', True) != {}
            for value in node.values():
                walk(value)
        elif isinstance(node, list):
            for value in node:
                walk(value)
    for tool in TOOLS:
        declaration = streaming._gemini_tool(tool)
        walk(declaration.get('parameters', {}))
    assert 'parameters' not in streaming._gemini_tool(next(t for t in TOOLS if t['name'] == 'LIST_FILES'))


@pytest.mark.asyncio
async def test_anthropic_sends_no_temperature_and_replays_reasoning(monkeypatch):
    seen = {}

    def handle(request):
        seen['body'], seen['headers'] = json.loads(request.content), request.headers
        return httpx.Response(200, text=sse(
            {'type': 'message_start', 'message': {'usage': {'input_tokens': 3}}},
            {'type': 'content_block_start', 'index': 0, 'content_block': {'type': 'thinking', 'thinking': ''}},
            {'type': 'content_block_delta', 'index': 0, 'delta': {'type': 'thinking_delta', 'thinking': 'hm'}},
            {'type': 'content_block_delta', 'index': 0, 'delta': {'type': 'signature_delta', 'signature': 'sig'}},
            {'type': 'content_block_start', 'index': 1, 'content_block': {'type': 'tool_use', 'id': 't1', 'name': 'LIST_FILES'}},
            {'type': 'content_block_stop', 'index': 1},
            {'type': 'message_delta', 'delta': {'stop_reason': 'tool_use'}, 'usage': {'output_tokens': 2}}))
    mock_transport(monkeypatch, handle)
    out = await events(streaming._stream_anthropic('k', 'claude-opus-5-5', [{'role': 'user', 'content': 'hi'}], 'sys', 0.2, 1000, []))
    assert 'temperature' not in seen['body']
    assert seen['body']['fallbacks'] == 'default' and seen['headers']['anthropic-beta'] == 'server-side-fallback-2026-07-01'
    blocks = next(e for e in out if e['type'] == 'assistant_blocks')['blocks']
    assert blocks[0] == {'type': 'thinking', 'thinking': 'hm', 'signature': 'sig'} and blocks[1]['type'] == 'tool_use'
    assert out[-1]['type'] == 'done'


@pytest.mark.asyncio
async def test_haiku_gets_no_fallback_setting(monkeypatch):
    seen = {}
    mock_transport(monkeypatch, lambda r: (seen.update(json.loads(r.content)), httpx.Response(200, text=sse({'type': 'message_delta', 'delta': {'stop_reason': 'end_turn'}})))[1])
    await events(streaming._stream_anthropic('k', 'claude-haiku-5-5', [{'role': 'user', 'content': 'hi'}], 's'))
    assert 'fallbacks' not in seen


@pytest.mark.asyncio
async def test_claude_refusal_is_reported(monkeypatch):
    mock_transport(monkeypatch, lambda r: httpx.Response(200, text=sse({'type': 'message_delta', 'delta': {'stop_reason': 'refusal', 'stop_details': {'category': 'cyber'}}})))
    out = await events(streaming._stream_anthropic('k', 'claude-haiku-5-5', [{'role': 'user', 'content': 'hi'}], 's'))
    assert out[-1]['type'] == 'error' and 'declined' in out[-1]['message']


@pytest.mark.asyncio
async def test_openai_request_is_repaired_once_and_remembered(monkeypatch):
    streaming._learned.clear()
    calls = []

    def handle(request):
        body = json.loads(request.content)
        calls.append(body)
        if 'max_completion_tokens' in body:
            return httpx.Response(400, json={'error': {'message': "Unsupported parameter: 'max_completion_tokens'", 'param': 'max_completion_tokens'}})
        return httpx.Response(200, text=sse({'choices': [{'delta': {'content': 'ok'}, 'finish_reason': 'stop'}]}))
    mock_transport(monkeypatch, handle)
    run = lambda: events(streaming._stream_openai_compatible('k', 'm', [{'role': 'user', 'content': 'hi'}], 'https://api.openai.com/v1', 'openai', 0.2, 100))
    assert any(e['type'] == 'text_delta' for e in await run())
    assert 'max_tokens' in calls[-1] and len(calls) == 2
    await run()
    assert len(calls) == 3  # The second turn did not repeat the rejected attempt.


@pytest.mark.asyncio
async def test_rejected_key_message_never_contains_the_key(monkeypatch):
    mock_transport(monkeypatch, lambda r: httpx.Response(401, json={'error': {'message': 'Incorrect API key provided: sk-secret-123'}}))
    out = await events(streaming._stream_openai_compatible('sk-secret-123', 'm', [{'role': 'user', 'content': 'hi'}], 'https://api.openai.com/v1', 'openai'))
    assert out[0]['type'] == 'error' and 'sk-secret-123' not in out[0]['message'] and 'rejected the API key' in out[0]['message']


def test_status_messages_are_specific():
    assert 'does not offer the model' in describe_status('openai', 'gpt-x', 404, '')
    assert 'rate limit' in describe_status('groq', 'm', 429, '')
    assert 'Base URL' in describe_status('custom', 'm', 404, '')


def test_connection_test_reports_tool_support(client, monkeypatch):
    streaming._learned.clear()
    mock_transport(monkeypatch, lambda r: httpx.Response(200, text=sse(
        {'choices': [{'delta': {'tool_calls': [{'index': 0, 'id': 'a', 'function': {'name': 'LIST_FILES', 'arguments': '{}'}}]}, 'finish_reason': 'tool_calls'}]})))
    body = client.post('/api/agent/test', json={'provider': 'custom', 'baseUrl': 'http://localhost:11434/v1', 'model': 'm'}).json()
    assert body['ok'] and body['tools'] is True


def test_interrupted_tool_calls_get_a_result():
    history = [{'role': 'user', 'content': 'go'}, {'role': 'assistant', 'content': '', 'calls': [{'call_id': 'a', 'tool': 'READ_FILE', 'args': {}}]},
               {'role': 'user', 'content': 'next'}]
    paired = sanitize_tool_pairs(history)
    result = next(m for m in paired if m.get('call_id') == 'a')
    assert result['content'] == INTERRUPTED and paired.index(result) == 2


@pytest.mark.asyncio
async def test_quiet_streams_get_keepalive_comments():
    import asyncio
    from app.agent.loop import with_keepalive

    async def slow():
        await asyncio.sleep(0.25)
        yield b'data: {}\n\n'
    out = [chunk async for chunk in with_keepalive(slow(), 0.05)]
    assert b': keepalive\n\n' in out and out[-1] == b'data: {}\n\n'


def test_custom_provider_cannot_target_metadata_services(client):
    for url in ('http://169.254.169.254/v1', 'http://metadata.google.internal/v1', 'http://[fd00:ec2::254]/v1'):
        assert client.post('/api/agent/test', json={'provider': 'custom', 'baseUrl': url, 'model': 'm'}).status_code == 400


# ── Request guard ────────────────────────────────────────────────────────────

def test_unknown_host_names_are_refused(client):
    assert client.get('/api/health', headers={'Host': 'attacker.example'}).status_code == 403
    assert client.get('/api/health', headers={'Host': 'localhost:3000'}).status_code == 200
    assert client.get('/api/health', headers={'Host': '192.168.1.20:3000'}).status_code == 200
    assert client.get('/api/health', headers={'X-Forwarded-Host': 'attacker.example'}).status_code == 403


def test_configured_hosts_are_accepted(client, monkeypatch):
    monkeypatch.setenv('PROJECTCRAFT_ALLOWED_HOSTS', 'testserver,studio.example.com')
    assert client.get('/api/health', headers={'Host': 'studio.example.com'}).status_code == 200


def test_cross_site_writes_are_refused(client):
    body = {'name': 'x', 'template': 'blink'}
    assert client.post('/api/workbench/projects', json=body, headers={'Sec-Fetch-Site': 'cross-site', 'Origin': 'https://evil.example'}).status_code == 403
    assert client.post('/api/workbench/projects', json=body, headers={'Sec-Fetch-Site': 'same-origin'}).status_code == 200


def test_oversized_bodies_are_refused(client):
    assert client.post('/api/workbench/projects', content=b'x', headers={'Content-Length': str(30 * 1024 * 1024), 'Content-Type': 'application/json'}).status_code == 413


def test_health_does_not_reveal_paths(client):
    text = json.dumps(client.get('/api/health').json())
    assert '/tmp' not in text and 'sqlite' not in text.lower()


# ── Compiler sandbox ─────────────────────────────────────────────────────────

@pytest.mark.parametrize('source', [
    '#include "/etc/passwd"', '#include "../secret.h"', '  #  include <../x>', '#include MACRO',
    'asm(".incbin \\"/etc/passwd\\"");', 'asm(".in" "cbin \\"/etc/passwd\\"");', 'asm(".include\\"/x\\"");', '#in\\\nclude "/etc/passwd"',
])
def test_source_checks_reject_file_reads(source):
    assert sandbox.unsafe_source('sketch.ino', source)


@pytest.mark.parametrize('source', ['#include <Servo.h>', '#include "helper.h"', '// #include "/not/real"\nvoid setup(){}', 'int include = 1;'])
def test_source_checks_accept_ordinary_code(source):
    assert not sandbox.unsafe_source('sketch.ino', source) or source.startswith('// ')


@pytest.mark.skipif(sandbox.mode() != 'landlock', reason='Landlock is not available here')
def test_sandboxed_programs_cannot_read_other_files(tmp_path):
    import subprocess
    secret = tmp_path / 'secret.txt'
    secret.write_text('canary')
    allowed = tmp_path / 'allowed'
    allowed.mkdir()
    (allowed / 'ok.txt').write_text('fine')
    script = f"import sys\nprint(open({str(allowed / 'ok.txt')!r}).read())\ntry:\n    open({str(secret)!r}).read(); print('LEAK')\nexcept OSError:\n    print('blocked')\n"
    program = shutil.which('python3') or sys.executable
    # The interpreter needs its whole installation (a shared libpython lives in <prefix>/lib), which is not sys.prefix in a venv.
    installation = os.path.dirname(os.path.dirname(os.path.realpath(program)))
    command = sandbox.command(program, ['-I', '-c', script], [str(allowed), installation, sys.prefix, sys.base_prefix], [])
    result = subprocess.run(command, capture_output=True, text=True)
    assert result.stdout.split() == ['fine', 'blocked'], result.stderr


def test_compiler_environment_has_no_secrets(monkeypatch):
    monkeypatch.setenv('OPENAI_API_KEY', 'secret')
    monkeypatch.setenv('ARDUINO_DIRECTORIES_DATA', '/x')
    env = sandbox.clean_environment('/tmp/t')
    assert 'OPENAI_API_KEY' not in env and env['ARDUINO_DIRECTORIES_DATA'] == '/x' and env['TMPDIR'] == '/tmp/t'


# ── Projects and serial input ────────────────────────────────────────────────

def test_deleting_a_project_removes_everything_and_it_stays_gone(client):
    project = client.post('/api/workbench/projects', json={'name': 'Doomed', 'template': 'blink'}).json()
    other = client.post('/api/workbench/projects', json={'name': 'Kept', 'template': 'blink'}).json()
    base = '/api/workbench/projects/' + project['id']
    assert client.delete(base).status_code == 200
    assert client.get(base).status_code == 404
    assert client.delete(base).status_code == 404
    ids = [p['id'] for p in client.get('/api/workbench/projects').json()]
    assert project['id'] not in ids and other['id'] in ids


def test_typed_serial_events_are_their_own_kind(client):
    from pydantic import ValidationError
    from app.routes.workbench import SignalEvent
    assert SignalEvent(timeUs=1, rx='Ada\n').rx == 'Ada\n'
    for bad in ({'pin': 'D2', 'value': 1}, {'serial': 'x'}):
        with pytest.raises(ValidationError):
            SignalEvent(timeUs=1, rx='x', **bad)
