"""The Setup section of Studio Settings: what is ready, what is missing and the command that fixes it."""
from app.services.setup_check import CORE_VERSION, setup_report


def statuses(report):
    return {item['id']: item['status'] for item in report['items']}


def test_everything_installed():
    info = {'arduinoCli': {'VersionString': '1.5.1'}, 'cores': [{'id': 'arduino:avr', 'version': CORE_VERSION}],
            'libraries': [{'name': 'Servo', 'version': '1.3.0'}]}
    report = setup_report(info, 'landlock')
    assert report['arduinoReady'] is True
    assert statuses(report) == {'python': 'ready', 'arduino-cli': 'ready', 'avr-core': 'ready', 'servo': 'ready', 'sandbox': 'ready'}
    assert not any('fix' in item for item in report['items'])


def test_no_compiler_points_to_the_install_guide_and_skips_what_depends_on_it():
    report = setup_report({'arduinoCli': None, 'cores': [], 'libraries': []}, 'source-checks')
    assert report['arduinoReady'] is False
    assert statuses(report) == {'python': 'ready', 'arduino-cli': 'missing', 'avr-core': 'blocked', 'sandbox': 'limited'}
    compiler = next(item for item in report['items'] if item['id'] == 'arduino-cli')
    assert 'docs.arduino.cc' in compiler['fix']['summary'] and 'command' not in compiler['fix']


def test_missing_or_different_core_gets_the_pinned_install_command():
    missing = setup_report({'arduinoCli': {'VersionString': '1.5.1'}, 'cores': [], 'libraries': []}, 'landlock')
    core = next(item for item in missing['items'] if item['id'] == 'avr-core')
    assert core['status'] == 'missing' and core['fix']['command'] == f'arduino-cli core install arduino:avr@{CORE_VERSION}'
    assert missing['arduinoReady'] is False
    servo = next(item for item in missing['items'] if item['id'] == 'servo')
    assert servo['status'] == 'optional' and servo['fix']['command'] == 'arduino-cli lib install "Servo@1.3.0"'

    other = setup_report({'arduinoCli': {'VersionString': '1.5.1'}, 'cores': [{'id': 'arduino:avr', 'version': '1.8.6'}], 'libraries': None}, 'landlock')
    core = next(item for item in other['items'] if item['id'] == 'avr-core')
    assert core['status'] == 'mismatch' and '1.8.6' in core['detail'] and core['fix']['command'].endswith(f'@{CORE_VERSION}')
    assert 'servo' not in statuses(other)  # The library list timed out: say nothing rather than guess.


def test_core_list_that_timed_out_is_unknown_not_missing():
    report = setup_report({'arduinoCli': {'VersionString': '1.5.1'}, 'cores': None, 'libraries': []}, 'landlock')
    assert statuses(report)['avr-core'] == 'unknown' and report['arduinoReady'] is False


def test_a_compiler_whose_version_could_not_be_read_still_counts():
    report = setup_report({'arduinoCli': None, 'cores': [{'id': 'arduino:avr', 'version': CORE_VERSION}], 'libraries': []}, 'landlock', cli_found=True)
    assert statuses(report)['arduino-cli'] == 'ready' and report['arduinoReady'] is True


def test_the_endpoint_reports_this_machine(client):
    report = client.get('/api/workbench/setup').json()
    assert {'python', 'arduino-cli', 'sandbox'} <= set(statuses(report)) and isinstance(report['arduinoReady'], bool)
