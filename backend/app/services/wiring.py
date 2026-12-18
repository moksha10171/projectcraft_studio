"""Static comparison of what a sketch does with pins and what the circuit connects.

This is a heuristic, not a simulator. Only literal and simple named-constant pin arguments are
resolved; computed pins are reported as unresolved and pins managed by libraries (Servo, LCD, ...)
are invisible to it. Findings state what was actually seen so a learner can verify them.
"""
from __future__ import annotations

import re
from collections import defaultdict, deque

from app.domain.project import BOARDS, PORTS as PORT_NAMES, ProjectContent

CODE_SUFFIXES = ('.ino', '.cpp', '.c', '.h', '.hpp')
# Board geometry for the AVR boards the Studio compiles. analog_base is the pin number of A0.
AVR_LAYOUT = {
    'uno': {'digital': 14, 'analog_base': 14, 'analog': 6, 'pwm': {3, 5, 6, 9, 10, 11}},
    'nano': {'digital': 14, 'analog_base': 14, 'analog': 8, 'pwm': {3, 5, 6, 9, 10, 11}},
    'mega': {'digital': 54, 'analog_base': 54, 'analog': 16, 'pwm': {*range(2, 14), 44, 45, 46}},
}
# Hardware I2C pins (SDA, SCL) and the usual address of each kind of display module.
I2C_PINS = {'uno': ('A4', 'A5'), 'nano': ('A4', 'A5'), 'mega': ('D20', 'D21')}
DISPLAY_NAMES = {'lcd': 'LCD', 'oled': 'OLED'}
# Every part on the I2C bus: the displays and the I2C sensors.
I2C_NAMES = {**DISPLAY_NAMES, 'bme280': 'BME280', 'mpu6050': 'MPU-6050'}
DEFAULT_ADDRESS = {'lcd': 0x27, 'oled': 0x3C, 'bme280': 0x76, 'mpu6050': 0x68}
# How to give a module another address.
ADDRESS_HINTS = {'lcd': 'most LCD backpacks have A0-A2 pads', 'oled': 'many OLEDs switch to 0x3D',
                 'bme280': 'a BME280 moves to 0x77 with SDO high', 'mpu6050': 'an MPU-6050 moves to 0x69 with AD0 on 5V'}
# Sensor libraries whose begin() takes the address, and the address begin() uses without one.
SENSOR_LIBRARIES = [('bme280', 'Adafruit_BME280', 0x77), ('mpu6050', 'Adafruit_MPU6050', 0x68)]
HEX_DEFINE = re.compile(r'^[ \t]*#[ \t]*define[ \t]+(\w+)[ \t]+\(?[ \t]*(0[xX][0-9a-fA-F]{1,2}|\d{1,3})\b', re.MULTILINE)
HEX_CONST = re.compile(r'\b(?:(?:const|constexpr|static)\s+)+(?:u?int8_t|uint16_t|int|byte|char|unsigned(?:\s+char)?)\s+(\w+)\s*=\s*(0[xX][0-9a-fA-F]{1,2}|\d{1,3})\s*;')
# Where a sketch names a display's address: the LiquidCrystal_I2C constructor and Adafruit_SSD1306 begin().
ADDRESS_USES = [('lcd', 'LiquidCrystal_I2C', re.compile(r'\bLiquidCrystal_I2C\s+\w+\s*\(\s*(\w+)')),
                ('oled', 'Adafruit_SSD1306 begin()', re.compile(r'\.begin\s*\(\s*SSD1306_\w+\s*,\s*(\w+)'))]


def display_address(kind: str, value: str) -> int:
    """The address a display part answers on: a 0x.. number in its value, or the module's usual default."""
    match = re.search(r'0x([0-9a-fA-F]{1,2})\b', value or '')
    address = int(match.group(1), 16) if match else -1
    if kind == 'bme280':
        return address if address in (0x76, 0x77) else DEFAULT_ADDRESS[kind]
    return address if 0x08 <= address <= 0x77 else DEFAULT_ADDRESS[kind]


def part_address(part, graph: 'Graph') -> int:
    """The address an I2C part answers on. An MPU-6050 takes it from AD0: 0x69 when AD0 is wired to the supply."""
    if part.kind == 'mpu6050':
        return 0x69 if {'board:5V', 'board:3V3'} & graph.reach(f'{part.id}:AD0', False) else 0x68
    return display_address(part.kind, part.value)


def sketch_addresses(files: list[dict]) -> list[dict]:
    """Display addresses a sketch names, resolved through simple #define and const declarations."""
    code = [(f['name'], strip_noise(f['content'])) for f in files if f['name'].lower().endswith(CODE_SUFFIXES)]
    constants: dict[str, str] = {}
    for _, text in code:
        constants.update(HEX_CONST.findall(text))
        constants.update(HEX_DEFINE.findall(text))
    found = []
    for name, text in code:
        for kind, call, pattern in ADDRESS_USES:
            for match in pattern.finditer(text):
                token = constants.get(match.group(1), match.group(1))
                try:
                    address = int(token, 0)
                except ValueError:
                    continue
                found.append({'kind': kind, 'call': call, 'address': address, 'file': name, 'line': line_of(text, match.start())})
        for kind, library, default in SENSOR_LIBRARIES:
            for declared in re.finditer(rf'\b{library}\s+(\w+)\s*[;=({{]', text):
                for match in re.finditer(rf'\b{declared.group(1)}\s*\.\s*begin\s*\(\s*(\w*)', text):
                    token = constants.get(match.group(1), match.group(1))
                    try:
                        address = int(token, 0) if token else default
                    except ValueError:
                        continue
                    call = f'{declared.group(1)}.begin({match.group(1)})' if token else f'{declared.group(1)}.begin() with no address, which means 0x{default:02X},'
                    found.append({'kind': kind, 'call': call, 'address': address, 'file': name, 'line': line_of(text, match.start())})
    return found


CALLS = {'pinMode', 'digitalWrite', 'digitalRead', 'analogWrite', 'analogRead', 'tone', 'noTone', 'pulseIn', 'attachInterrupt'}
POWER = {'5V', '3V3', 'GND'}
DECLARATION = re.compile(
    r'\b(?:(?:const|constexpr|static|volatile)\s+)*(?:u?int(?:8|16|32)?_t|int|byte|short|long|unsigned(?:\s+(?:int|char|long))?|char)\s+(\w+)\s*=\s*(A?\d+)\s*;')
DEFINE = re.compile(r'^[ \t]*#[ \t]*define[ \t]+(\w+)[ \t]+\(?[ \t]*(A?\d+)[ \t]*\)?[ \t]*(?://.*)?$', re.MULTILINE)


def strip_noise(source: str) -> str:
    """Blank out comments and string/char literals, keeping every newline so line numbers hold."""
    out, i, n = [], 0, len(source)
    while i < n:
        two = source[i:i + 2]
        if two == '//':
            while i < n and source[i] != '\n':
                out.append(' '); i += 1
        elif two == '/*':
            out.append('  '); i += 2
            while i < n and source[i:i + 2] != '*/':
                out.append('\n' if source[i] == '\n' else ' '); i += 1
            out.append('  '); i += 2
        elif source[i] in '"\'':
            quote = source[i]; out.append(quote); i += 1
            while i < n and source[i] != quote and source[i] != '\n':
                if source[i] == '\\' and i + 1 < n:
                    out.append('  '); i += 2; continue
                out.append(' '); i += 1
            if i < n and source[i] == quote:
                out.append(quote); i += 1
        else:
            out.append(source[i]); i += 1
    return ''.join(out)


def split_arguments(text: str, open_index: int) -> list[str] | None:
    """Arguments of the call whose '(' is at open_index, or None when the parenthesis never closes."""
    depth, args, current = 0, [], []
    for i in range(open_index, len(text)):
        ch = text[i]
        if ch in '([{':
            depth += 1
            if depth > 1:
                current.append(ch)
        elif ch in ')]}':
            depth -= 1
            if depth == 0:
                args.append(''.join(current).strip())
                return [] if args == [''] else args
            current.append(ch)
        elif ch == ',' and depth == 1:
            args.append(''.join(current).strip()); current = []
        else:
            current.append(ch)
    return None


def collect_constants(sources: list[str]) -> dict[str, str]:
    constants: dict[str, str] = {}
    for text in sources:
        for name, value in DEFINE.findall(text):
            constants[name] = value
        for name, value in DECLARATION.findall(text):
            constants.setdefault(name, value)
    return constants


class PinResolver:
    def __init__(self, board_id: str, constants: dict[str, str]):
        self.layout = AVR_LAYOUT[board_id]
        self.constants = constants

    def number(self, expression: str, depth: int = 0) -> int | None:
        text = expression.strip().strip('()').strip()
        if re.fullmatch(r'\d+', text):
            return int(text)
        analog = re.fullmatch(r'A(\d+)', text)
        if analog:
            return self.layout['analog_base'] + int(analog.group(1))
        if text == 'LED_BUILTIN':
            return 13
        if text in self.constants and depth < 3:
            return self.number(self.constants[text], depth + 1)
        return None

    def terminal(self, pin: int, analog_channel: bool = False) -> str | None:
        layout = self.layout
        if analog_channel and pin < layout['analog']:
            return f'A{pin}'
        if 0 <= pin < layout['digital']:
            return f'D{pin}'
        if layout['analog_base'] <= pin < layout['analog_base'] + layout['analog']:
            return f'A{pin - layout["analog_base"]}'
        return None


def line_of(text: str, index: int) -> int:
    return text.count('\n', 0, index) + 1


def analyze_sketch(files: list[dict], board_id: str) -> tuple[dict, list[dict], list[dict]]:
    """Return (usage by board terminal, unresolved calls, invalid-pin findings)."""
    code = [(f['name'], strip_noise(f['content'])) for f in files if f['name'].lower().endswith(CODE_SUFFIXES)]
    resolver = PinResolver(board_id, collect_constants([text for _, text in code]))
    usage: dict[str, dict] = {}
    unresolved: list[dict] = []
    invalid: list[dict] = []
    pattern = re.compile(r'\b(' + '|'.join(sorted(CALLS)) + r')\s*\(')
    for name, text in code:
        for match in pattern.finditer(text):
            call = match.group(1)
            args = split_arguments(text, match.end() - 1)
            if not args:
                continue
            first = args[0]
            if call == 'attachInterrupt':
                inner = re.fullmatch(r'digitalPinToInterrupt\s*\((.*)\)', first, re.DOTALL)
                if not inner:
                    continue
                first = inner.group(1).strip()
            line = line_of(text, match.start())
            number = resolver.number(first)
            if number is None:
                unresolved.append({'file': name, 'line': line, 'call': call, 'expression': first[:60]})
                continue
            terminal = resolver.terminal(number, analog_channel=call == 'analogRead')
            if terminal is None or terminal not in BOARDS[board_id]['pins']:
                invalid.append({'file': name, 'line': line, 'call': call, 'pin': number})
                continue
            entry = usage.setdefault(terminal, {'terminal': f'board:{terminal}', 'pin': number, 'roles': set(), 'modes': set(), 'calls': []})
            entry['calls'].append({'file': name, 'line': line, 'call': call})
            if call == 'pinMode':
                mode = args[1].strip() if len(args) > 1 else ''
                if mode in ('OUTPUT', 'INPUT', 'INPUT_PULLUP'):
                    entry['modes'].add(mode)
                    entry['roles'].add('output' if mode == 'OUTPUT' else 'input')
            elif call in ('digitalWrite', 'tone', 'noTone'):
                entry['roles'].add('writes')
            elif call in ('digitalRead', 'pulseIn', 'attachInterrupt'):
                entry['roles'].add('reads')
            elif call == 'analogWrite':
                entry['roles'].add('pwm')
            elif call == 'analogRead':
                entry['roles'].add('analog_read')
    # Libraries drive pins without pinMode(); recognise the Servo library's attach(pin).
    if any(re.search(r'^[ \t]*#[ \t]*include[ \t]*[<"]Servo\.h[>"]', f['content'], re.MULTILINE) for f in files):
        for name, text in code:
            for match in re.finditer(r'\b\w+(?:\s*\[[^\]]*\])?\s*\.\s*attach\s*\(', text):
                args = split_arguments(text, match.end() - 1)
                if not args:
                    continue
                line = line_of(text, match.start())
                number = resolver.number(args[0])
                if number is None:
                    unresolved.append({'file': name, 'line': line, 'call': 'attach', 'expression': args[0][:60]})
                    continue
                terminal = resolver.terminal(number)
                if terminal is None or terminal not in BOARDS[board_id]['pins']:
                    invalid.append({'file': name, 'line': line, 'call': 'attach', 'pin': number})
                    continue
                entry = usage.setdefault(terminal, {'terminal': f'board:{terminal}', 'pin': number, 'roles': set(), 'modes': set(), 'calls': []})
                entry['calls'].append({'file': name, 'line': line, 'call': 'attach'})
                entry['roles'].add('writes')
    return usage, unresolved, invalid


class Graph:
    """Terminal connectivity: nets join terminals; a resistor joins its two ends only when allowed."""

    def __init__(self, circuit):
        self.net_of: dict[str, set[str]] = {}
        for net in circuit.nets:
            members = set(net.terminals)
            for terminal in members:
                self.net_of[terminal] = members
        self.parts = {p.id: p for p in circuit.parts}

    def connected(self, terminal: str) -> bool:
        return terminal in self.net_of

    def reach(self, start: str, through_resistors: bool) -> set[str]:
        seen, queue = {start}, deque([start])
        while queue:
            current = queue.popleft()
            neighbours = set(self.net_of.get(current, ()))
            owner, _, port = current.partition(':')
            part = self.parts.get(owner)
            if through_resistors and part is not None and part.kind == 'resistor' and port in ('1', '2'):
                neighbours.add(f'{owner}:{"2" if port == "1" else "1"}')
            for neighbour in neighbours - seen:
                seen.add(neighbour); queue.append(neighbour)
        return seen


def finding(code: str, severity: str, message: str, *, terminals: list[str] | None = None, file: str | None = None, line: int | None = None) -> dict:
    result = {'code': code, 'severity': severity, 'message': message, 'terminals': terminals or []}
    if file:
        result['file'] = file
    if line:
        result['line'] = line
    return result


def is_gpio(terminal: str) -> bool:
    return bool(re.fullmatch(r'board:(D\d+|A\d+)', terminal))


def check_wiring(content: ProjectContent) -> dict:
    board_id = content.boardId
    if board_id not in AVR_LAYOUT:
        return {'supported': False, 'boardId': board_id, 'pinUsage': [], 'unresolved': [], 'findings': [],
                'summary': 'Wiring checks cover Arduino C++ sketches for Uno, Nano and Mega. Python GPIO code is not analyzed.'}
    usage, unresolved, invalid = analyze_sketch([f.model_dump() for f in content.files], board_id)
    graph = Graph(content.circuit)
    has_circuit = bool(content.circuit.nets or content.circuit.parts)
    findings: list[dict] = []
    for item in invalid:
        findings.append(finding('invalid-pin', 'error', f'{item["call"]}({item["pin"]}, …) uses a pin that does not exist on {BOARDS[board_id]["name"]}.', file=item['file'], line=item['line']))
    for item in unresolved:
        findings.append(finding('unresolved-pin', 'info', f'{item["call"]}({item["expression"]}, …) uses a pin that is not a literal or simple constant, so it was not checked against the circuit.', file=item['file'], line=item['line']))
    # Pin capability: analogWrite on pins without hardware PWM only writes HIGH or LOW.
    pwm_pins = AVR_LAYOUT[board_id]['pwm']
    for entry in usage.values():
        if 'pwm' in entry['roles'] and entry['pin'] not in pwm_pins and entry['terminal'].startswith('board:D'):
            call = next(c for c in entry['calls'] if c['call'] == 'analogWrite')
            findings.append(finding('no-pwm', 'warning', f'analogWrite on {entry["terminal"][6:]}: this pin has no hardware PWM on {BOARDS[board_id]["name"]}, so it only writes fully HIGH or LOW. PWM pins: {", ".join("D" + str(p) for p in sorted(pwm_pins))}.', terminals=[entry['terminal']], file=call['file'], line=call['line']))
    if not has_circuit:
        pins = ', '.join(sorted(usage, key=lambda t: (t[0], int(t[1:])))) or 'none'
        findings.append(finding('no-circuit', 'info', f'No connections are defined, so the sketch was not compared with a circuit. Pins used by the sketch: {pins}. Add parts and connections in the Circuit panel to enable wiring checks.'))
    else:
        used_terminals = set()
        for terminal, entry in usage.items():
            used_terminals.add(entry['terminal'])
            builtin_led = terminal == 'D13' and bool(entry['roles'] & {'output', 'writes'})
            if not graph.connected(entry['terminal']) and not builtin_led and terminal not in ('D0', 'D1'):
                call = entry['calls'][0]
                findings.append(finding('unconnected-pin', 'warning', f'The sketch uses {terminal} ({call["call"]} at {call["file"]}:{call["line"]}) but nothing is connected to board:{terminal}. A pin that is read while unconnected floats.', terminals=[entry['terminal']], file=call['file'], line=call['line']))
        # Displays and DHT sensors are driven through libraries, so the sketch makes no pinMode call for their pins.
        display_ports = {f'{p.id}:{port}' for p in content.circuit.parts if p.kind in I2C_NAMES for port in ('SDA', 'SCL')} | {f'{p.id}:SDA' for p in content.circuit.parts if p.kind in CLIMATE_KINDS}
        for terminal in sorted(graph.net_of):
            if is_gpio(terminal) and terminal not in used_terminals and not graph.net_of[terminal] & display_ports:
                pin = terminal[6:]
                findings.append(finding('unused-connection', 'info', f'{terminal} is connected to {", ".join(sorted(t for t in graph.net_of[terminal] if t != terminal))}, but no pinMode/digital/analog call in the sketch references {pin}. Apart from Servo attach(), pins managed inside libraries (LiquidCrystal, for example) are not detected.', terminals=[terminal]))
        for terminal, entry in usage.items():
            node = entry['terminal']
            if not graph.connected(node):
                continue
            nearby = graph.reach(node, through_resistors=True)
            buttons = sorted(t for t in nearby if t.split(':')[0] in graph.parts and graph.parts[t.split(':')[0]].kind == 'button')
            leds_anode = sorted(t for t in nearby if t.endswith(':A') and t.split(':')[0] in graph.parts and graph.parts[t.split(':')[0]].kind == 'led')
            if 'output' in entry['roles'] and buttons:
                findings.append(finding('output-on-button', 'warning', f'{terminal} is set as OUTPUT but is wired to {buttons[0].split(":")[0]}. Pressing the button can short the output pin to the other side of the switch. Use INPUT or INPUT_PULLUP for a button.', terminals=[node, buttons[0]], file=entry['calls'][0]['file'], line=entry['calls'][0]['line']))
            if 'input' in entry['roles'] and 'output' not in entry['roles'] and leds_anode:
                findings.append(finding('input-on-led', 'warning', f'{terminal} is configured as an input but is wired to the anode of {leds_anode[0].split(":")[0]}. An input cannot light the LED; use OUTPUT.', terminals=[node, leds_anode[0]], file=entry['calls'][0]['file'], line=entry['calls'][0]['line']))
        for part in content.circuit.parts:
            if part.kind == 'led':
                anode, cathode = f'{part.id}:A', f'{part.id}:K'
                pins = sorted(t for t in graph.reach(anode, False) if is_gpio(t))
                grounded = 'board:GND' in graph.reach(cathode, False)
                if pins and grounded:
                    findings.append(finding('led-no-resistor', 'warning', f'{part.label} ({part.id}) is wired from {pins[0][6:]} to GND with no series resistor. Add a current-limiting resistor (commonly 220 Ω to 1 kΩ at 5 V) to protect the LED and the pin.', terminals=[anode, cathode, pins[0]]))
            elif part.kind == 'potentiometer':
                wiper_pins = sorted(t for t in graph.reach(f'{part.id}:W', False) if is_gpio(t))
                if not wiper_pins:
                    continue
                ends = [{t[6:] for t in graph.reach(f'{part.id}:{end}', False) if t in ('board:5V', 'board:3V3', 'board:GND')} for end in ('1', '2')]
                if not all(ends) or ends[0] == ends[1] or any(len(e) > 1 for e in ends):
                    findings.append(finding('pot-unpowered', 'warning', f'{part.label} ({part.id}) feeds {wiper_pins[0][6:]} but its two ends are not tied to different supply rails (end 1: {", ".join(sorted(ends[0])) or "nothing"}, end 2: {", ".join(sorted(ends[1])) or "nothing"}). Connect one end to 5V and the other to GND so the wiper sweeps 0-5 V.', terminals=[f'{part.id}:1', f'{part.id}:W', f'{part.id}:2', wiper_pins[0]]))
            elif part.kind == 'servo':
                signal = sorted(t for t in graph.reach(f'{part.id}:SIG', True) if is_gpio(t))
                missing = [name for name, port, rail in (('VCC to 5V', 'VCC', 'board:5V'), ('GND to GND', 'GND', 'board:GND')) if rail not in graph.reach(f'{part.id}:{port}', False)]
                if signal and missing:
                    findings.append(finding('servo-unpowered', 'warning', f'{part.label} ({part.id}) receives a signal on {signal[0][6:]} but is not powered: connect {" and ".join(missing)}. A real servo can draw hundreds of milliamps, so power it from a separate 5 V supply that shares GND when it moves a load.', terminals=[f'{part.id}:SIG', f'{part.id}:VCC', f'{part.id}:GND', signal[0]]))
            elif part.kind == 'buzzer':
                legs = [f'{part.id}:+', f'{part.id}:-']
                pins = [sorted(t for t in graph.reach(leg, True) if is_gpio(t)) for leg in legs]
                grounded = ['board:GND' in graph.reach(leg, True) for leg in legs]
                driven = [i for i in (0, 1) if pins[i]]
                if driven and not any(grounded[1 - i] for i in driven):
                    findings.append(finding('buzzer-open', 'warning', f'{part.label} ({part.id}) has one leg on {pins[driven[0]][0][6:]} but the other is not connected to GND, so it cannot sound.', terminals=[*legs, pins[driven[0]][0]]))
            elif part.kind == 'button':
                for side, other in ((f'{part.id}:1', f'{part.id}:2'), (f'{part.id}:2', f'{part.id}:1')):
                    pins = sorted(t for t in graph.reach(side, False) if is_gpio(t))
                    if not pins or 'board:GND' not in graph.reach(other, False):
                        continue
                    pin = pins[0]
                    entry = usage.get(pin[6:])
                    if entry is None or 'input_pullup' in entry['modes'] or 'INPUT_PULLUP' in entry['modes']:
                        break
                    if 'output' in entry['roles']:
                        break
                    pulled_up = '5V' in {t[6:] for t in graph.reach(pin, True) if t.startswith('board:')}
                    if not pulled_up:
                        call = entry['calls'][0]
                        findings.append(finding('floating-button', 'warning', f'{part.label} ({part.id}) connects {pin[6:]} to GND but the pin has no pull-up. While the button is open the input floats. Use pinMode({entry["pin"]}, INPUT_PULLUP) or add a resistor from {pin[6:]} to 5V.', terminals=[pin, f'{part.id}:1', f'{part.id}:2'], file=call['file'], line=call['line']))
                    break
    findings.extend(display_findings(content, graph))
    findings.extend(sensor_findings(content, graph))
    order = {'error': 0, 'warning': 1, 'info': 2}
    findings.sort(key=lambda f: (order[f['severity']], f['code'], f.get('file') or '', f.get('line') or 0))
    counts = defaultdict(int)
    for item in findings:
        counts[item['severity']] += 1
    def plural(n: int, word: str) -> str:
        return f'{n} {word}' + ('' if n == 1 else 's')
    summary = (f'{plural(counts["error"], "error")}, {plural(counts["warning"], "warning")}, {plural(counts["info"], "note")}. ' if findings else 'No wiring issues found. ') + \
        'Static analysis of literal and constant pin arguments; it is not a simulation and does not verify electrical correctness.'
    pin_usage = [{'terminal': e['terminal'], 'pin': e['pin'], 'roles': sorted(e['roles']), 'modes': sorted(e['modes']), 'calls': e['calls'],
                  'connected': graph.connected(e['terminal']), 'builtinLed': t == 'D13'}
                 for t, e in sorted(usage.items(), key=lambda kv: (kv[0][0], int(kv[0][1:])))]
    return {'supported': True, 'boardId': board_id, 'hasCircuit': has_circuit, 'pinUsage': pin_usage, 'unresolved': unresolved, 'findings': findings, 'summary': summary}


def display_findings(content: ProjectContent, graph: Graph) -> list[dict]:
    """I2C displays and sensors: data and clock on the board's I2C pins, power, and addresses that match the sketch."""
    board_id, findings = content.boardId, []
    displays = [p for p in content.circuit.parts if p.kind in I2C_NAMES]
    sda, scl = I2C_PINS[board_id]
    board_name = BOARDS[board_id]['name']
    taken: dict[int, str] = {}
    for part in displays:
        name = f'{part.label} ({part.id})'
        wrong = []
        for port, pin in (('SDA', sda), ('SCL', scl)):
            reached = graph.reach(f'{part.id}:{port}', False)
            if f'board:{pin}' not in reached:
                elsewhere = sorted(t[6:] for t in reached if t.startswith('board:'))
                wrong.append(f'{port} to {pin}' + (f' (it goes to {", ".join(elsewhere)})' if elsewhere else ''))
        if wrong:
            findings.append(finding('i2c-pins', 'warning', f'{name} talks over I2C, so connect {" and ".join(wrong)}. On {board_name} the I2C data line is {sda} (SDA) and the clock is {scl} (SCL).',
                                    terminals=[f'{part.id}:SDA', f'{part.id}:SCL', f'board:{sda}', f'board:{scl}']))
        missing = [label for label, port, rails in (('VCC to 5V', 'VCC', ('board:5V', 'board:3V3')), ('GND to GND', 'GND', ('board:GND',)))
                   if not set(rails) & graph.reach(f'{part.id}:{port}', False)]
        if missing:
            findings.append(finding('i2c-unpowered', 'warning', f'{name} is not powered: connect {" and ".join(missing)}.', terminals=[f'{part.id}:VCC', f'{part.id}:GND']))
        address = part_address(part, graph)
        if address in taken:
            hints = '; '.join(dict.fromkeys(ADDRESS_HINTS[k] for k in (taken[address][1], part.kind)))
            findings.append(finding('i2c-address-clash', 'warning', f'{name} and {taken[address][0]} both answer at address 0x{address:02X}, so they would talk over each other. Give one module another address ({hints}) and put it in the part\'s value.',
                                    terminals=[f'{part.id}:SDA']))
        taken.setdefault(address, (name, part.kind))
    addresses = {(p.kind, part_address(p, graph)) for p in displays}
    for use in sketch_addresses([f.model_dump() for f in content.files]):
        parts_of_kind = [p for p in displays if p.kind == use['kind']]
        if parts_of_kind and (use['kind'], use['address']) not in addresses:
            have = ', '.join(sorted({f'0x{part_address(p, graph):02X}' for p in parts_of_kind}))
            fix = 'wire AD0 to 5V for 0x69' if use['kind'] == 'mpu6050' else 'put the address in the part\'s value if the module is set differently'
            findings.append(finding('i2c-address', 'warning', f'{use["call"]} uses address 0x{use["address"]:02X}, but the {I2C_NAMES[use["kind"]]} in the circuit answers at {have}. Use the module\'s address in the sketch, or {fix}.',
                                    file=use['file'], line=use['line']))
    return findings


SENSOR_NAMES = {'light': ('light sensor', 'AO'), 'temperature': ('temperature sensor', 'OUT'), 'motion': ('motion sensor', None), 'distance': ('distance sensor', None),
                'dht11': ('DHT11 sensor', None), 'dht22': ('DHT22 sensor', None), 'gas': ('gas sensor', 'AO'), 'flame': ('flame sensor', 'AO'),
                'sound': ('sound sensor', 'AO'), 'soil': ('soil moisture sensor', 'AO'), 'rain': ('rain sensor', 'AO'), 'joystick': ('joystick', None)}
# A DHT's data pin is labelled SDA on many modules, but it is a single timed line, not I2C.
CLIMATE_KINDS = ('dht11', 'dht22')


def sensor_findings(content: ProjectContent, graph: Graph) -> list[dict]:
    """Sensor modules: power wired to the rails, a light or temperature module's analog output on an analog input, and a
    distance sensor's TRIG and ECHO or a DHT's data line on digital pins."""
    findings = []
    for part in content.circuit.parts:
        if part.kind not in SENSOR_NAMES:
            continue
        noun, analog_port = SENSOR_NAMES[part.kind]
        name = f'{part.label} ({part.id})'
        outputs = [port for port in ('AO', 'DO', 'OUT', 'TRIG', 'ECHO', 'SDA', 'VERT', 'HORZ') if port in PORT_NAMES[part.kind]]
        read_at = sorted({t[6:] for port in outputs for t in graph.reach(f'{part.id}:{port}', False) if is_gpio(t)})
        if not read_at:
            continue
        missing = [label for label, port, rails in (('VCC to 5V or 3V3', 'VCC', ('board:5V', 'board:3V3')), ('GND to GND', 'GND', ('board:GND',)))
                   if not set(rails) & graph.reach(f'{part.id}:{port}', False)]
        if missing:
            findings.append(finding('sensor-unpowered', 'warning', f'{name} is read on {", ".join(read_at)} but is not powered: connect {" and ".join(missing)}. Without power the pin floats and the readings are noise.',
                                    terminals=[f'{part.id}:VCC', f'{part.id}:GND']))
        axes = [port for port in ('VERT', 'HORZ') if part.kind == 'joystick' and any(re.fullmatch(r'board:D\d+', t) for t in graph.reach(f'{part.id}:{port}', False))]
        if axes:
            findings.append(finding('sensor-not-analog', 'warning', f'{name} gives a voltage on {" and ".join(axes)}, but {"they go" if len(axes) > 1 else "it goes"} to a digital pin, which reads only HIGH or LOW. Connect VERT and HORZ to analog inputs (A0-A5 on an Uno) and read them with analogRead().',
                                    terminals=[f'{part.id}:{port}' for port in axes]))
        digital_only = [] if analog_port is None else sorted(t[6:] for t in graph.reach(f'{part.id}:{analog_port}', False) if re.fullmatch(r'board:D\d+', t))
        if digital_only:
            findings.append(finding('sensor-not-analog', 'warning', f'{name} gives a voltage on {analog_port}, but {analog_port} goes to {", ".join(digital_only)}, which reads only HIGH or LOW. Connect {analog_port} to an analog input (A0-A5 on an Uno) and read it with analogRead().',
                                    terminals=[f'{part.id}:{analog_port}', *(f'board:{pin}' for pin in digital_only)]))
        on_analog = [] if part.kind != 'distance' else sorted({t[6:] for port in ('TRIG', 'ECHO') for t in graph.reach(f'{part.id}:{port}', False) if re.fullmatch(r'board:A\d+', t)})
        if on_analog:
            findings.append(finding('distance-not-digital', 'warning', f'{name} has TRIG or ECHO on {", ".join(on_analog)}. The simulator times the ping only on digital pins, so connect TRIG and ECHO to D2-D13.',
                                    terminals=[f'{part.id}:TRIG', f'{part.id}:ECHO', *(f'board:{pin}' for pin in on_analog)]))
        data_on_analog = [] if part.kind not in CLIMATE_KINDS else sorted(t[6:] for t in graph.reach(f'{part.id}:SDA', False) if re.fullmatch(r'board:A\d+', t))
        if data_on_analog:
            findings.append(finding('dht-not-digital', 'warning', f'{name} has its data line on {", ".join(data_on_analog)}. It is not I2C even where the module labels it SDA: the sensor sends on one timed line, and the simulator reads it only on digital pins, so connect it to D2-D13.',
                                    terminals=[f'{part.id}:SDA', *(f'board:{pin}' for pin in data_on_analog)]))
    return findings


def describe(result: dict) -> str:
    """Plain-text form for the assistant: facts first, each finding with its code and location."""
    if not result['supported']:
        return result['summary']
    lines = [result['summary']]
    for item in result['pinUsage']:
        where = ', '.join(f'{c["call"]}@{c["file"]}:{c["line"]}' for c in item['calls'][:4])
        built_in = ' (drives the on-board LED)' if item['builtinLed'] else ''
        lines.append(f'- {item["terminal"]} roles={",".join(item["roles"]) or "none"} connected={item["connected"]}{built_in} ({where})')
    for item in result['findings']:
        place = f' [{item["file"]}:{item["line"]}]' if item.get('file') else ''
        lines.append(f'* {item["severity"].upper()} {item["code"]}{place}: {item["message"]}')
    return '\n'.join(lines)
