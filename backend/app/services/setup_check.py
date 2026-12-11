"""What this machine can do in Studio, and the exact step that fixes each gap.

Studio never runs these steps itself: installing software stays a decision for the person at the terminal, so each
gap comes with a command to copy, like the library hints in Problems.
"""
from app.domain.project import ProjectContent

AVR_CORE = 'arduino:avr'
CORE_VERSION = ProjectContent.model_fields['coreVersion'].default
SERVO = ('Servo', '1.3.0')
INSTALL_GUIDE = 'docs.arduino.cc/arduino-cli/installation'


def _cli_version(info: dict, found: bool) -> str | None:
    cli = info.get('arduinoCli')
    if isinstance(cli, dict) and cli.get('VersionString'):
        return f"Arduino CLI {cli['VersionString']}."
    # On the PATH but `arduino-cli version` timed out or printed something unexpected: present, version unknown.
    return 'Arduino CLI is on the PATH; its version could not be read.' if cli or found else None


def setup_report(info: dict, sandbox_mode: str, cli_found: bool = False) -> dict:
    """Items for the Setup section of Studio Settings, from toolchain_info(), sandbox.mode() and whether arduino-cli is on the PATH."""
    version = _cli_version(info, cli_found)
    items = [{'id': 'python', 'title': 'Raspberry Pi Simulation', 'status': 'ready',
              'detail': 'Runs in the browser, with a syntax check in the backend. Nothing to install.'}]

    if version:
        items.append({'id': 'arduino-cli', 'title': 'Arduino Compiler', 'status': 'ready', 'detail': version})
    else:
        items.append({'id': 'arduino-cli', 'title': 'Arduino Compiler', 'status': 'missing',
                      'detail': 'Arduino sketches cannot be built. Raspberry Pi projects work without it.',
                      'fix': {'summary': f'Install Arduino CLI (see {INSTALL_GUIDE}) and put it on the PATH of the process that '
                                         'runs the backend, then check again.'}})

    install_core = f'arduino-cli core install {AVR_CORE}@{CORE_VERSION}'
    cores = info.get('cores')
    installed = next((c.get('version') for c in cores or [] if isinstance(c, dict) and c.get('id') == AVR_CORE), None)
    if not version:
        items.append({'id': 'avr-core', 'title': 'Arduino AVR Core', 'status': 'blocked',
                      'detail': f'Needs the Arduino compiler first. Projects use {AVR_CORE} {CORE_VERSION}.'})
    elif cores is None:
        items.append({'id': 'avr-core', 'title': 'Arduino AVR Core', 'status': 'unknown',
                      'detail': 'Arduino CLI did not list its cores in time. A build will say if the core is missing.'})
    elif installed == CORE_VERSION:
        items.append({'id': 'avr-core', 'title': 'Arduino AVR Core', 'status': 'ready', 'detail': f'{AVR_CORE} {installed}.'})
    elif installed:
        items.append({'id': 'avr-core', 'title': 'Arduino AVR Core', 'status': 'mismatch',
                      'detail': f'{AVR_CORE} {installed} is installed, but projects pin {CORE_VERSION}, so builds are refused.',
                      'fix': {'summary': f'Install version {CORE_VERSION} alongside it.', 'command': install_core}})
    else:
        items.append({'id': 'avr-core', 'title': 'Arduino AVR Core', 'status': 'missing',
                      'detail': 'Uno, Nano and Mega sketches cannot be built without it.',
                      'fix': {'summary': 'Install the core the projects pin.', 'command': install_core}})

    name, wanted = SERVO
    libraries = info.get('libraries')
    servo = next((lib.get('version') for lib in libraries or [] if isinstance(lib, dict) and lib.get('name') == name), None)
    if not version:
        pass  # Libraries mean nothing without the compiler; the compiler item already says what to do.
    elif servo:
        items.append({'id': 'servo', 'title': 'Servo Library', 'status': 'ready', 'detail': f'{name} {servo}.'})
    elif libraries is not None:
        items.append({'id': 'servo', 'title': 'Servo Library', 'status': 'optional',
                      'detail': 'Only the Servo template needs it. Other missing libraries are named in Problems when a build needs them.',
                      'fix': {'summary': 'Install it if you use the Servo template.', 'command': f'arduino-cli lib install "{name}@{wanted}"'}})

    if sandbox_mode == 'landlock':
        items.append({'id': 'sandbox', 'title': 'Build Sandbox', 'status': 'ready',
                      'detail': 'Builds run under Landlock: the compiler reads only the toolchain and its build folder, and has no network.'})
    else:
        items.append({'id': 'sandbox', 'title': 'Build Sandbox', 'status': 'limited',
                      'detail': 'This system cannot confine the compiler (Landlock needs Linux), so only a source check runs. '
                                'Build your own sketches here, not code you do not trust.'})

    arduino_ready = all(item['status'] == 'ready' for item in items if item['id'] in ('arduino-cli', 'avr-core'))
    return {'arduinoReady': arduino_ready, 'items': items}
