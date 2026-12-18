"""Wiring check: static sketch-vs-circuit analysis. No compiler or model involved."""
import pytest
from app.domain.project import ProjectContent
from app.services.wiring import check_wiring, describe, strip_noise, split_arguments


def project(code: str, parts=None, nets=None, board='uno', name='sketch.ino') -> ProjectContent:
    return ProjectContent(name='t', boardId=board, files=[{'name': name, 'content': code}], circuit={'parts': parts or [], 'nets': nets or []})


def net(id, *terminals):
    return {'id': id, 'label': id, 'terminals': list(terminals)}


def codes(result):
    return sorted(f['code'] for f in result['findings'])


LED = {'id': 'led1', 'kind': 'led', 'label': 'LED'}
RESISTOR = {'id': 'r1', 'kind': 'resistor', 'label': 'Resistor', 'value': '330 Ω'}
BUTTON = {'id': 'btn1', 'kind': 'button', 'label': 'Push button'}
DRIVE_D8 = 'void setup(){ pinMode(8, OUTPUT); }\nvoid loop(){ digitalWrite(8, HIGH); }\n'


def test_default_blink_has_no_circuit_note_and_uses_builtin_led():
    result = check_wiring(project('void setup(){ pinMode(LED_BUILTIN, OUTPUT); }\nvoid loop(){ digitalWrite(LED_BUILTIN, HIGH); }'))
    assert result['supported'] and not result['hasCircuit']
    assert codes(result) == ['no-circuit']
    assert result['summary'].startswith('0 errors, 0 warnings, 1 note. ')
    assert [(u['terminal'], u['builtinLed']) for u in result['pinUsage']] == [('board:D13', True)]


def test_shipped_button_example_is_clean():
    code = 'void setup(){ pinMode(2, INPUT_PULLUP); pinMode(LED_BUILTIN, OUTPUT); }\nvoid loop(){ digitalWrite(LED_BUILTIN, digitalRead(2)==LOW); }'
    result = check_wiring(project(code, [BUTTON], [net('in', 'board:D2', 'btn1:1'), net('gnd', 'board:GND', 'btn1:2')]))
    assert result['findings'] == []
    assert 'No wiring issues' in result['summary']


def test_led_without_series_resistor_is_flagged_and_resistor_fixes_it():
    bare = check_wiring(project(DRIVE_D8, [LED], [net('a', 'board:D8', 'led1:A'), net('k', 'led1:K', 'board:GND')]))
    assert codes(bare) == ['led-no-resistor']
    assert bare['findings'][0]['terminals'][-1] == 'board:D8'
    fixed = check_wiring(project(DRIVE_D8, [LED, RESISTOR], [net('a', 'board:D8', 'r1:1'), net('b', 'r1:2', 'led1:A'), net('k', 'led1:K', 'board:GND')]))
    assert fixed['findings'] == []
    # A resistor on the cathode side protects the LED just as well.
    low_side = check_wiring(project(DRIVE_D8, [LED, RESISTOR], [net('a', 'board:D8', 'led1:A'), net('b', 'led1:K', 'r1:1'), net('c', 'r1:2', 'board:GND')]))
    assert low_side['findings'] == []


def test_button_without_pull_up_is_flagged():
    code = 'void setup(){ pinMode(2, INPUT); }\nvoid loop(){ digitalRead(2); }'
    nets = [net('in', 'board:D2', 'btn1:1'), net('gnd', 'board:GND', 'btn1:2')]
    result = check_wiring(project(code, [BUTTON], nets))
    assert codes(result) == ['floating-button']
    assert result['findings'][0]['line'] == 1
    assert 'INPUT_PULLUP' in result['findings'][0]['message']
    # An external resistor from the pin to 5 V is a valid pull-up.
    pulled = check_wiring(project(code, [BUTTON, RESISTOR], [net('in', 'board:D2', 'btn1:1', 'r1:1'), net('gnd', 'board:GND', 'btn1:2'), net('rail', 'r1:2', 'board:5V')]))
    assert pulled['findings'] == []
    # Default pinMode (none) also leaves the pin floating.
    assert codes(check_wiring(project('void loop(){ digitalRead(2); }', [BUTTON], nets))) == ['floating-button']


def test_used_but_unconnected_and_connected_but_unused_pins():
    code = 'void setup(){ pinMode(7, OUTPUT); }\nvoid loop(){ digitalWrite(7, HIGH); }'
    result = check_wiring(project(code, [LED, RESISTOR], [net('a', 'board:D8', 'r1:1'), net('b', 'r1:2', 'led1:A'), net('k', 'led1:K', 'board:GND')]))
    assert codes(result) == ['unconnected-pin', 'unused-connection']
    assert {f['code']: f['severity'] for f in result['findings']} == {'unconnected-pin': 'warning', 'unused-connection': 'info'}


def test_direction_mismatches():
    out = check_wiring(project('void setup(){ pinMode(2, OUTPUT); }', [BUTTON], [net('in', 'board:D2', 'btn1:1'), net('gnd', 'board:GND', 'btn1:2')]))
    assert 'output-on-button' in codes(out)
    inp = check_wiring(project('void setup(){ pinMode(8, INPUT); }', [LED, RESISTOR], [net('a', 'board:D8', 'r1:1'), net('b', 'r1:2', 'led1:A'), net('k', 'led1:K', 'board:GND')]))
    assert 'input-on-led' in codes(inp)


def test_constants_resolve_and_computed_pins_are_unresolved_with_line_numbers():
    code = '#define LED 9\nconst int BTN = 2; // button\nint pin = 4;\nvoid setup(){ pinMode(LED, OUTPUT); pinMode(BTN, INPUT_PULLUP); }\nvoid blink(int p){\n  digitalWrite(p, HIGH);\n}\n'
    result = check_wiring(project(code))
    assert [u['terminal'] for u in result['pinUsage']] == ['board:D2', 'board:D9']
    assert result['unresolved'] == [{'file': 'sketch.ino', 'line': 6, 'call': 'digitalWrite', 'expression': 'p'}]
    assert any(f['code'] == 'unresolved-pin' and f['line'] == 6 for f in result['findings'])


def test_comments_and_strings_are_ignored_but_line_numbers_survive():
    code = '// pinMode(5, OUTPUT);\n/* digitalWrite(6, HIGH);\n   pinMode(7, OUTPUT); */\nconst char* s = "digitalWrite(4, HIGH)";\nvoid setup(){ pinMode(3, OUTPUT); }\n'
    assert strip_noise(code).count('\n') == code.count('\n')
    result = check_wiring(project(code))
    assert [u['terminal'] for u in result['pinUsage']] == ['board:D3']
    assert result['pinUsage'][0]['calls'][0]['line'] == 5


def test_pwm_capability_and_pin_validity_depend_on_the_board():
    code = 'void loop(){ analogWrite(9, 128); analogWrite(8, 128); }'
    assert [f['code'] for f in check_wiring(project(code))['findings'] if f['code'] == 'no-pwm'] == ['no-pwm']
    assert 'D8' in [f for f in check_wiring(project(code))['findings'] if f['code'] == 'no-pwm'][0]['message']
    assert 'invalid-pin' in codes(check_wiring(project('void setup(){ pinMode(30, OUTPUT); }')))
    assert 'invalid-pin' not in codes(check_wiring(project('void setup(){ pinMode(30, OUTPUT); }', board='mega')))
    # A6/A7 exist on the classic Nano but not on an Uno.
    assert 'invalid-pin' in codes(check_wiring(project('int v = analogRead(A6);')))
    assert 'invalid-pin' not in codes(check_wiring(project('int v = analogRead(A6);', board='nano')))


def test_analog_pins_map_from_channels_and_names():
    result = check_wiring(project('int a = analogRead(0); int b = analogRead(A1); void setup(){ pinMode(A2, OUTPUT); pinMode(16, OUTPUT); }'))
    assert [u['terminal'] for u in result['pinUsage']] == ['board:A0', 'board:A1', 'board:A2']
    assert {u['terminal']: u['pin'] for u in result['pinUsage']}['board:A2'] == 16, 'A2 is pin 16; the numeric and named uses merge'


def test_interrupt_pins_and_nested_calls_parse():
    result = check_wiring(project('void setup(){ attachInterrupt(digitalPinToInterrupt(2), isr, FALLING); digitalWrite(constrain(3, 0, 5), HIGH); }'))
    assert [u['terminal'] for u in result['pinUsage']] == ['board:D2']
    assert any(item['call'] == 'digitalWrite' for item in result['unresolved'])
    assert split_arguments('f(a, g(b, c), d)', 1) == ['a', 'g(b, c)', 'd']
    assert split_arguments('f()', 1) == []
    assert split_arguments('f(a', 1) is None


def test_python_projects_are_not_analyzed_and_description_is_plain_text():
    pi = ProjectContent(name='p', boardId='pi4', files=[{'name': 'main.py', 'content': 'from gpiozero import LED'}])
    assert check_wiring(pi)['supported'] is False
    text = describe(check_wiring(project(DRIVE_D8, [LED], [net('a', 'board:D8', 'led1:A'), net('k', 'led1:K', 'board:GND')])))
    assert 'WARNING led-no-resistor' in text and 'board:D8' in text and 'not a simulation' in text


POT = {'id': 'pot1', 'kind': 'potentiometer', 'label': 'Potentiometer'}
READ_A0 = 'void loop(){ int v = analogRead(A0); }'


def test_potentiometer_needs_both_ends_on_different_rails():
    good = check_wiring(project(READ_A0, [POT], [net('w', 'board:A0', 'pot1:W'), net('v', 'board:5V', 'pot1:2'), net('g', 'board:GND', 'pot1:1')]))
    assert good['findings'] == []
    one_end = check_wiring(project(READ_A0, [POT], [net('w', 'board:A0', 'pot1:W'), net('v', 'board:5V', 'pot1:2')]))
    assert codes(one_end) == ['pot-unpowered'] and 'end 1: nothing' in one_end['findings'][0]['message']
    same_rail = check_wiring(project(READ_A0, [POT], [net('w', 'board:A0', 'pot1:W'), net('v', 'board:5V', 'pot1:1', 'pot1:2')]))
    assert codes(same_rail) == ['pot-unpowered']


def test_dimmer_template_is_clean_and_uses_named_constants():
    from app.routes.workbench import NewProject, template
    result = check_wiring(template(NewProject(name='dimmer', template='dimmer')))
    assert result['findings'] == []
    assert {u['terminal']: u['roles'] for u in result['pinUsage']} == {'board:A0': ['analog_read'], 'board:D9': ['output', 'pwm']}


SERVO = {'id': 'servo1', 'kind': 'servo', 'label': 'Servo'}
BUZZER = {'id': 'buzzer1', 'kind': 'buzzer', 'label': 'Buzzer'}
SERVO_CODE = '#include <Servo.h>\nServo arm;\nconst int PIN = 9;\nvoid setup(){ arm.attach(PIN); }\nvoid loop(){}\n'


def test_servo_attach_counts_as_pin_use_and_power_is_checked():
    powered = [net('v', 'board:5V', 'servo1:VCC'), net('g', 'board:GND', 'servo1:GND'), net('s', 'board:D9', 'servo1:SIG')]
    clean = check_wiring(project(SERVO_CODE, [SERVO], powered))
    assert clean['findings'] == []
    assert [(u['terminal'], u['calls'][0]['call'], u['calls'][0]['line']) for u in clean['pinUsage']] == [('board:D9', 'attach', 4)]
    unpowered = check_wiring(project(SERVO_CODE, [SERVO], [net('s', 'board:D9', 'servo1:SIG'), net('g', 'board:GND', 'servo1:GND')]))
    assert codes(unpowered) == ['servo-unpowered'] and 'VCC to 5V' in unpowered['findings'][0]['message']
    unconnected = check_wiring(project(SERVO_CODE, [SERVO], powered[:2]))
    assert 'unconnected-pin' in codes(unconnected)
    # attach() on some other object, without the Servo library, is not treated as a pin.
    other = check_wiring(project('Thing t;\nvoid setup(){ t.attach(9); }\nvoid loop(){}', [SERVO], powered))
    assert other['pinUsage'] == []


def test_buzzer_needs_a_ground_leg():
    code = 'void setup(){}\nvoid loop(){ tone(8, 440); }'
    ok = check_wiring(project(code, [BUZZER], [net('s', 'board:D8', 'buzzer1:+'), net('g', 'board:GND', 'buzzer1:-')]))
    assert ok['findings'] == []
    through_resistor = check_wiring(project(code, [BUZZER, RESISTOR], [net('s', 'board:D8', 'r1:1'), net('m', 'r1:2', 'buzzer1:+'), net('g', 'board:GND', 'buzzer1:-')]))
    assert through_resistor['findings'] == []
    open_leg = check_wiring(project(code, [BUZZER], [net('s', 'board:D8', 'buzzer1:+')]))
    assert codes(open_leg) == ['buzzer-open']


@pytest.mark.parametrize('name', ['servo', 'buzzer'])
def test_new_templates_are_clean(client, name):
    created = client.post('/api/workbench/projects', json={'name': name, 'template': name}).json()
    result = client.get(f'/api/workbench/projects/{created["id"]}/wiring-check').json()
    assert [f['code'] for f in result['findings']] == [], result['findings']
    assert created['dependencies'] == ([{'name': 'Servo', 'version': '1.3.0', 'source': 'arduino-library'}] if name == 'servo' else [])
    pi = client.post('/api/workbench/projects', json={'name': name, 'boardId': 'pi4', 'template': name}).json()
    assert [p['kind'] for p in pi['circuit']['parts']] == [name] and ('AngularServo' if name == 'servo' else 'TonalBuzzer') in pi['files'][0]['content']


LCD = {'id': 'lcd1', 'kind': 'lcd', 'label': 'LCD 16x2', 'value': '0x27'}
OLED = {'id': 'oled1', 'kind': 'oled', 'label': 'OLED', 'value': '0x3C'}
LCD_CODE = '#include <LiquidCrystal_I2C.h>\nLiquidCrystal_I2C lcd(0x27, 16, 2);\nvoid setup(){ lcd.init(); lcd.backlight(); lcd.print("Hi"); }\nvoid loop(){}\n'


def display_nets(part_id, sda='board:A4', scl='board:A5', power=True):
    nets = [net(f'{part_id}-sda', sda, f'{part_id}:SDA'), net(f'{part_id}-scl', scl, f'{part_id}:SCL')]
    return nets + ([net(f'{part_id}-v', 'board:5V', f'{part_id}:VCC'), net(f'{part_id}-g', 'board:GND', f'{part_id}:GND')] if power else [])


def test_i2c_display_wired_to_a4_a5_is_clean_and_not_called_unused():
    result = check_wiring(project(LCD_CODE, [LCD], display_nets('lcd1')))
    assert result['findings'] == [], result['findings']


def test_i2c_display_on_wrong_pins_or_unpowered_is_flagged():
    swapped = check_wiring(project(LCD_CODE, [LCD], display_nets('lcd1', sda='board:A5', scl='board:A4')))
    assert codes(swapped) == ['i2c-pins']
    message = swapped['findings'][0]['message']
    assert 'SDA to A4 (it goes to A5)' in message and 'SCL to A5 (it goes to A4)' in message
    unpowered = check_wiring(project(LCD_CODE, [LCD], display_nets('lcd1', power=False)))
    assert codes(unpowered) == ['i2c-unpowered'] and 'VCC to 5V and GND to GND' in unpowered['findings'][0]['message']
    mega = check_wiring(project(LCD_CODE, [LCD], display_nets('lcd1', sda='board:D20', scl='board:D21'), board='mega'))
    assert mega['findings'] == [], mega['findings']


def test_sketch_address_must_match_the_display_part():
    other = LCD_CODE.replace('0x27', '0x3F')
    result = check_wiring(project(other, [LCD], display_nets('lcd1')))
    assert codes(result) == ['i2c-address']
    finding = result['findings'][0]
    assert '0x3F' in finding['message'] and '0x27' in finding['message'] and finding['line'] == 2
    assert check_wiring(project(other, [{**LCD, 'value': '0x3F'}], display_nets('lcd1')))['findings'] == []
    # The Adafruit OLED examples name the address through a #define.
    oled_code = '#include <Adafruit_SSD1306.h>\n#define SCREEN_ADDRESS 0x3D // 0x3D for 128x64\nAdafruit_SSD1306 display(128, 64, &Wire, -1);\nvoid setup(){ display.begin(SSD1306_SWITCHCAPVCC, SCREEN_ADDRESS); }\nvoid loop(){}\n'
    oled = check_wiring(project(oled_code, [OLED], display_nets('oled1')))
    assert codes(oled) == ['i2c-address'] and oled['findings'][0]['line'] == 4
    assert check_wiring(project(oled_code.replace('0x3D', '0x3C'), [OLED], display_nets('oled1')))['findings'] == []
    # No display part: the sketch is not compared with anything.
    assert 'i2c-address' not in codes(check_wiring(project(other, [LED], [net('a', 'board:D8', 'led1:A')])))


def test_two_displays_on_one_address_clash():
    shared = [net('sda', 'board:A4', 'lcd1:SDA', 'lcd2:SDA'), net('scl', 'board:A5', 'lcd1:SCL', 'lcd2:SCL'),
              net('v', 'board:5V', 'lcd1:VCC', 'lcd2:VCC'), net('g', 'board:GND', 'lcd1:GND', 'lcd2:GND')]
    result = check_wiring(project(LCD_CODE, [LCD, {**LCD, 'id': 'lcd2'}], shared))
    assert codes(result) == ['i2c-address-clash']


LIGHT = {'id': 'ldr', 'kind': 'light', 'label': 'Light Sensor', 'value': '500 lux'}
TEMPERATURE = {'id': 'ntc', 'kind': 'temperature', 'label': 'Temperature Sensor', 'value': '24 °C'}
SENSOR_CODE = 'void setup(){ Serial.begin(9600); pinMode(2, INPUT); }\nvoid loop(){ Serial.println(analogRead(A0)); Serial.println(analogRead(A1)); Serial.println(digitalRead(2)); }\n'


def sensor_nets(power=True, light_out='board:A0'):
    nets = [net('a0', light_out, 'ldr:AO'), net('a1', 'board:A1', 'ntc:OUT'), net('d2', 'board:D2', 'ldr:DO')]
    return nets + ([net('v', 'board:5V', 'ldr:VCC', 'ntc:VCC'), net('g', 'board:GND', 'ldr:GND', 'ntc:GND')] if power else [])


def test_powered_sensors_on_analog_inputs_are_clean():
    result = check_wiring(project(SENSOR_CODE, [LIGHT, TEMPERATURE], sensor_nets()))
    assert result['findings'] == [], result['findings']


def test_an_unpowered_sensor_is_reported():
    result = check_wiring(project(SENSOR_CODE, [LIGHT, TEMPERATURE], sensor_nets(power=False)))
    assert codes(result) == ['sensor-unpowered', 'sensor-unpowered']
    light = next(f for f in result['findings'] if 'ldr' in f['message'])
    assert 'read on A0, D2' in light['message'] and 'VCC to 5V or 3V3 and GND to GND' in light['message']


def test_an_analog_sensor_output_on_a_digital_pin_is_reported():
    code = SENSOR_CODE.replace('analogRead(A0)', 'digitalRead(7)')
    result = check_wiring(project(code, [LIGHT, TEMPERATURE], sensor_nets(light_out='board:D7')))
    assert codes(result) == ['sensor-not-analog']
    assert 'AO goes to D7' in result['findings'][0]['message']


def test_an_unpowered_motion_sensor_is_reported():
    motion = {'id': 'pir', 'kind': 'motion', 'label': 'Motion Sensor'}
    code = 'void setup(){ pinMode(3, INPUT); }\nvoid loop(){ digitalRead(3); }\n'
    powered = [net('o', 'board:D3', 'pir:OUT'), net('v', 'board:5V', 'pir:VCC'), net('g', 'board:GND', 'pir:GND')]
    assert check_wiring(project(code, [motion], powered))['findings'] == []
    result = check_wiring(project(code, [motion], powered[:1]))
    assert codes(result) == ['sensor-unpowered'] and 'Motion Sensor (pir) is read on D3' in result['findings'][0]['message']


def test_a_distance_sensor_needs_power_and_digital_pins():
    sonar = {'id': 'sonar', 'kind': 'distance', 'label': 'Distance Sensor', 'value': '100 cm'}
    code = 'void setup(){ pinMode(9, OUTPUT); pinMode(8, INPUT); }\nvoid loop(){ digitalWrite(9, HIGH); delayMicroseconds(10); digitalWrite(9, LOW); pulseIn(8, HIGH); }\n'
    wired = [net('t', 'board:D9', 'sonar:TRIG'), net('e', 'board:D8', 'sonar:ECHO'), net('v', 'board:5V', 'sonar:VCC'), net('g', 'board:GND', 'sonar:GND')]
    assert check_wiring(project(code, [sonar], wired))['findings'] == []
    result = check_wiring(project(code, [sonar], wired[:2]))
    assert codes(result) == ['sensor-unpowered'] and 'Distance Sensor (sonar) is read on D8, D9' in result['findings'][0]['message']
    analog = [net('t', 'board:A0', 'sonar:TRIG'), *wired[1:]]
    result = check_wiring(project(code.replace('9', '14'), [sonar], analog))
    assert 'distance-not-digital' in codes(result) and 'TRIG or ECHO on A0' in next(f for f in result['findings'] if f['code'] == 'distance-not-digital')['message']


def test_a_dht_sensor_needs_power_and_its_data_line_on_a_digital_pin():
    air = {'id': 'air', 'kind': 'dht22', 'label': 'DHT22 Sensor', 'value': '24 °C, 40 %'}
    code = '#include <DHT.h>\nDHT dht(2, DHT22);\nvoid setup(){ dht.begin(); }\nvoid loop(){ dht.readTemperature(); }\n'
    wired = [net('d', 'board:D2', 'air:SDA'), net('v', 'board:5V', 'air:VCC'), net('g', 'board:GND', 'air:GND')]
    assert check_wiring(project(code, [air], wired))['findings'] == [], 'the library drives the pin, so no pinMode call is expected'
    result = check_wiring(project(code, [air], wired[:1]))
    assert codes(result) == ['sensor-unpowered'] and 'DHT22 Sensor (air) is read on D2' in result['findings'][0]['message']
    result = check_wiring(project(code.replace('(2,', '(A4,'), [air], [net('d', 'board:A4', 'air:SDA'), *wired[1:]]))
    assert 'dht-not-digital' in codes(result) and 'not I2C' in next(f for f in result['findings'] if f['code'] == 'dht-not-digital')['message']


def test_new_sensor_modules_and_a_joystick_follow_the_sensor_rules():
    gas = {'id': 'mq2', 'kind': 'gas', 'label': 'Gas Sensor', 'value': '0 %'}
    stick = {'id': 'joy', 'kind': 'joystick', 'label': 'Joystick', 'value': ''}
    code = 'void setup(){ pinMode(2, INPUT); pinMode(4, INPUT_PULLUP); }\nvoid loop(){ analogRead(A0); digitalRead(2); analogRead(A1); analogRead(A2); digitalRead(4); }\n'
    wired = [net('ao', 'board:A0', 'mq2:AO'), net('do', 'board:D2', 'mq2:DO'), net('h', 'board:A1', 'joy:HORZ'), net('vt', 'board:A2', 'joy:VERT'), net('sel', 'board:D4', 'joy:SEL'),
             net('v', 'board:5V', 'mq2:VCC', 'joy:VCC'), net('g', 'board:GND', 'mq2:GND', 'joy:GND')]
    assert check_wiring(project(code, [gas, stick], wired))['findings'] == []
    result = check_wiring(project(code, [gas, stick], wired[:5]))
    assert codes(result) == ['sensor-unpowered', 'sensor-unpowered']
    moved = [net('ao', 'board:D7', 'mq2:AO'), net('h', 'board:D8', 'joy:HORZ'), *wired[1:2], *wired[3:]]
    result = check_wiring(project(code.replace('analogRead(A0)', 'digitalRead(7)').replace('analogRead(A1)', 'digitalRead(8)'), [gas, stick], moved))
    assert codes(result) == ['sensor-not-analog', 'sensor-not-analog']
    assert any('AO goes to D7' in f['message'] for f in result['findings']) and any('Joystick (joy) gives a voltage on HORZ' in f['message'] for f in result['findings'])


def test_relay_and_encoder_parts_are_accepted():
    parts = [{'id': 'rly', 'kind': 'relay', 'label': 'Relay Module', 'value': ''}, {'id': 'knob', 'kind': 'encoder', 'label': 'Rotary Encoder', 'value': ''}]
    code = 'void setup(){ pinMode(7, OUTPUT); pinMode(2, INPUT); pinMode(3, INPUT); pinMode(4, INPUT_PULLUP); }\nvoid loop(){ digitalWrite(7, digitalRead(2)); digitalRead(3); digitalRead(4); }\n'
    wired = [net('in', 'board:D7', 'rly:IN'), net('c', 'board:D2', 'knob:CLK'), net('d', 'board:D3', 'knob:DT'), net('s', 'board:D4', 'knob:SW'),
             net('v', 'board:5V', 'rly:VCC', 'knob:VCC'), net('g', 'board:GND', 'rly:GND', 'knob:GND')]
    assert check_wiring(project(code, parts, wired))['findings'] == []


BME = {'id': 'env', 'kind': 'bme280', 'label': 'BME280 Sensor', 'value': '0x76'}
MPU = {'id': 'imu', 'kind': 'mpu6050', 'label': 'MPU-6050 Sensor', 'value': '0x68'}
BUS_CODE = ('#include <Adafruit_BME280.h>\n#include <Adafruit_MPU6050.h>\nAdafruit_BME280 bme;\nAdafruit_MPU6050 mpu;\n'
            'void setup(){ bme.begin(0x76); mpu.begin(); }\nvoid loop(){ bme.readTemperature(); }\n')


def bus_nets(*ids, sda='board:A4', scl='board:A5', power=True):
    """Parts sharing one I2C bus: a net each for SDA, SCL and, when powered, VCC and GND."""
    nets = [net('sda', sda, *(f'{i}:SDA' for i in ids)), net('scl', scl, *(f'{i}:SCL' for i in ids))]
    return nets + ([net('v', 'board:5V', *(f'{i}:VCC' for i in ids)), net('g', 'board:GND', *(f'{i}:GND' for i in ids))] if power else [])


def test_i2c_sensors_share_the_display_rules_and_their_begin_address_is_checked():
    nets = bus_nets('env', 'imu')
    assert check_wiring(project(BUS_CODE, [BME, MPU], nets))['findings'] == []
    # begin() with no address means 0x77 for the Adafruit BME280 library.
    result = check_wiring(project(BUS_CODE.replace('bme.begin(0x76)', 'bme.begin()'), [BME, MPU], nets))
    assert codes(result) == ['i2c-address']
    assert 'bme.begin() with no address, which means 0x77, uses address 0x77, but the BME280 in the circuit answers at 0x76' in result['findings'][0]['message']
    # AD0 on the supply moves the MPU-6050 to 0x69, so begin() with no address misses it.
    raised = check_wiring(project(BUS_CODE, [BME, MPU], nets[:2] + [net('v', 'board:5V', 'env:VCC', 'imu:VCC', 'imu:AD0'), nets[3]]))
    assert codes(raised) == ['i2c-address'] and 'answers at 0x69' in raised['findings'][0]['message']
    assert check_wiring(project(BUS_CODE.replace('mpu.begin()', 'mpu.begin(0x69)'), [BME, MPU], nets[:2] + [net('v', 'board:5V', 'env:VCC', 'imu:VCC', 'imu:AD0'), nets[3]]))['findings'] == []
    unpowered = check_wiring(project(BUS_CODE, [BME, MPU], display_nets('env', power=False)))
    assert set(codes(unpowered)) == {'i2c-pins', 'i2c-unpowered'}
    assert any(f['message'].startswith('MPU-6050 Sensor (imu) talks over I2C') for f in unpowered['findings'])
    assert any(f['message'].startswith('BME280 Sensor (env) is not powered') for f in unpowered['findings'])


def test_an_i2c_sensor_and_a_display_on_one_address_clash():
    lcd = {**LCD, 'value': '0x68'}
    result = check_wiring(project(BUS_CODE.replace('bme.begin(0x76); ', ''), [MPU, lcd], bus_nets('imu', 'lcd1')))
    clash = next(f for f in result['findings'] if f['code'] == 'i2c-address-clash')
    assert 'an MPU-6050 moves to 0x69 with AD0 on 5V' in clash['message'] and 'most LCD backpacks have A0-A2 pads' in clash['message']
