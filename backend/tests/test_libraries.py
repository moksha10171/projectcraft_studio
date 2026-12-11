from unittest.mock import patch

from app.services.libraries import add_fixes, fix_for, missing_header

SERVO = '#include <Servo.h>\nServo arm;\nvoid setup(){ arm.attach(9); }\nvoid loop(){}\n'


def test_missing_header_reads_only_missing_file_errors():
    assert missing_header('Servo.h: No such file or directory') == 'Servo.h'
    assert missing_header('  IRremote.hpp: No such file or directory') == 'IRremote.hpp'
    assert missing_header('avr/io.h: No such file or directory') == 'avr/io.h'
    assert missing_header("'arm' was not declared in this scope") is None
    assert missing_header('') is None


def test_known_library_gets_its_install_command():
    fix = fix_for('Servo.h', [('sketch.ino', SERVO)])
    assert fix['command'] == 'arduino-cli lib install "Servo"' and fix['library'] == 'Servo'
    assert fix_for('LiquidCrystal_I2C.h', [])['command'] == 'arduino-cli lib install "LiquidCrystal I2C"'


def test_unknown_library_gets_a_search_not_a_guess():
    fix = fix_for('SparkFun_Widget.h', [])
    assert fix['command'] == 'arduino-cli lib search "SparkFun_Widget"' and 'library' not in fix


def test_project_header_that_was_never_added_is_not_called_a_library():
    fix = fix_for('config.h', [('sketch.ino', '#include "config.h"\nvoid setup(){}\nvoid loop(){}')])
    assert 'command' not in fix and 'no file with that name' in fix['summary']


def test_core_header_points_at_the_core():
    assert fix_for('Wire.h', [])['command'] == 'arduino-cli core install arduino:avr'


def test_add_fixes_leaves_other_diagnostics_alone():
    diagnostics = [{'severity': 'error', 'message': 'Servo.h: No such file or directory', 'file': 'sketch.ino', 'line': 1},
                   {'severity': 'error', 'message': "expected ';' before '}' token", 'file': 'sketch.ino', 'line': 3}]
    add_fixes(diagnostics, [('sketch.ino', SERVO)])
    assert diagnostics[0]['fix']['library'] == 'Servo' and 'fix' not in diagnostics[1]


def test_compile_attaches_the_fix_to_the_compiler_diagnostic(client):
    async def fake_compiler(cli, arguments, temp):
        return 1, (f'{temp}/sketch/sketch.ino:1:10: fatal error: Servo.h: No such file or directory\n'
                   ' #include <Servo.h>\n          ^~~~~~~~~\ncompilation terminated.\n')
    with patch('app.routes.compile.shutil.which', return_value='/usr/bin/arduino-cli'), \
            patch('app.routes.compile._run_compiler', fake_compiler):
        result = client.post('/api/compile', json={'files': [{'name': 'sketch.ino', 'content': SERVO}]}).json()
    assert not result['valid']
    [diagnostic] = result['diagnostics']
    assert diagnostic['file'] == 'sketch.ino' and diagnostic['line'] == 1 and diagnostic['column'] == 10
    assert diagnostic['fix']['command'] == 'arduino-cli lib install "Servo"'
    assert '<build>' in result['output']
