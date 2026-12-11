"""The command-line runner's backend step: a bundle in, build and wiring results out, nothing stored."""
import io
import json

from app import cli_checks


def run(monkeypatch, capsys, stdin: str) -> tuple[int, dict]:
    monkeypatch.setattr('sys.stdin', io.StringIO(stdin))
    code = cli_checks.main()
    return code, json.loads(capsys.readouterr().out)


def bundle(files, board='pi4'):
    return json.dumps({'format': 'projectcraft-experiment', 'schemaVersion': 1, 'runs': [],
                       'project': {'name': 'Blink', 'boardId': board, 'coreVersion': None, 'files': files,
                                   'circuit': {'parts': [], 'nets': []}, 'dependencies': [], 'notes': ''}})


def test_python_bundle_is_checked(monkeypatch, capsys):
    code, result = run(monkeypatch, capsys, bundle([{'name': 'main.py', 'content': 'print(1)\n'}]))
    assert code == 0
    assert result['build']['valid'] is True
    assert result['project']['name'] == 'Blink'
    assert 'summary' in result['wiring']
    assert set(result['build']['toolchain']) == {'arduinoCli', 'cores', 'python'}


def test_syntax_error_is_a_failed_build_not_an_error(monkeypatch, capsys):
    code, result = run(monkeypatch, capsys, bundle([{'name': 'main.py', 'content': 'def broken(:\n'}]))
    assert code == 0
    assert result['build']['valid'] is False
    assert result['build']['diagnostics']


def test_unusable_input_exits_2(monkeypatch, capsys):
    assert run(monkeypatch, capsys, 'not json')[0] == 2
    assert run(monkeypatch, capsys, '[]')[0] == 2
    code, result = run(monkeypatch, capsys, json.dumps({'format': 'projectcraft-experiment', 'schemaVersion': 1, 'project': {}}))
    assert code == 2
    assert result['error'].startswith('The bundle is not valid: project')


def test_nothing_is_written(monkeypatch, capsys, tmp_path):
    monkeypatch.chdir(tmp_path)
    run(monkeypatch, capsys, bundle([{'name': 'main.py', 'content': 'print(1)\n'}]))
    assert list(tmp_path.iterdir()) == []
