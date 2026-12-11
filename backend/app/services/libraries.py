"""Turn a missing-header compiler error into the step that fixes it.

`arduino-cli compile` reports a library that is not installed as `fatal error: Servo.h: No such file or directory`.
That is accurate but leaves a beginner to work out which library provides the header and how to install it.
"""
import re

# Header -> name in the Arduino Library Manager, for libraries common in beginner kits and tutorials.
# Only headers whose providing library is unambiguous are listed; anything else gets a search command instead.
KNOWN_LIBRARIES: dict[str, str] = {
    'Servo.h': 'Servo',
    'Stepper.h': 'Stepper',
    'LiquidCrystal.h': 'LiquidCrystal',
    'LiquidCrystal_I2C.h': 'LiquidCrystal I2C',
    'Adafruit_SSD1306.h': 'Adafruit SSD1306',
    'Adafruit_GFX.h': 'Adafruit GFX Library',
    'Adafruit_NeoPixel.h': 'Adafruit NeoPixel',
    'DHT.h': 'DHT sensor library',
    'OneWire.h': 'OneWire',
    'DallasTemperature.h': 'DallasTemperature',
    'IRremote.h': 'IRremote',
    'IRremote.hpp': 'IRremote',
    'FastLED.h': 'FastLED',
    'NewPing.h': 'NewPing',
    'MFRC522.h': 'MFRC522',
    'RTClib.h': 'RTClib',
    'Keypad.h': 'Keypad',
    'ArduinoJson.h': 'ArduinoJson',
    'U8g2lib.h': 'U8g2',
    'AccelStepper.h': 'AccelStepper',
    'Bounce2.h': 'Bounce2',
    'SD.h': 'SD',
}
# Shipped with the arduino:avr core: when one is missing the core itself is broken, not a library.
CORE_HEADERS = {'Arduino.h', 'Wire.h', 'SPI.h', 'EEPROM.h', 'SoftwareSerial.h', 'avr/io.h', 'avr/interrupt.h', 'avr/pgmspace.h'}

_MISSING = re.compile(r'^(?P<header>[\w./+-]+\.(?:h|hh|hpp)): No such file or directory')


def missing_header(message: str) -> str | None:
    """The header named by a compiler's missing-file error, or None for any other message."""
    match = _MISSING.match(message.strip())
    return match.group('header') if match else None


def _quoted_include(header: str, sources: list[tuple[str, str]]) -> bool:
    pattern = re.compile(r'^\s*#\s*include\s*"' + re.escape(header) + '"', re.MULTILINE)
    return any(pattern.search(content) for _, content in sources)


def fix_for(header: str, sources: list[tuple[str, str]]) -> dict:
    """What to do about a missing header: a short explanation and, when one applies, the exact command to run.

    `sources` are the project's (name, content) pairs, used to tell a project file that was never added
    (`#include "config.h"`) from a library that is not installed (`#include <Servo.h>`).
    """
    if any(name == header for name, _ in sources):
        return {'summary': f'{header} is in the project but the compiler did not receive it. Check its file name and extension.'}
    if _quoted_include(header, sources):
        return {'summary': f'The sketch includes "{header}" from the project folder, but the project has no file with that name. Add it, or include a library header with angle brackets instead.'}
    if header in CORE_HEADERS:
        return {'summary': f'{header} comes with the Arduino AVR core, so the core installation is incomplete. Reinstall it.',
                'command': 'arduino-cli core install arduino:avr'}
    library = KNOWN_LIBRARIES.get(header)
    if library:
        return {'summary': f'{header} comes from the "{library}" library, which is not installed. Install it, then build again.',
                'command': f'arduino-cli lib install "{library}"', 'library': library}
    stem = header.rsplit('/', 1)[-1].rsplit('.', 1)[0]
    return {'summary': f'No installed library provides {header}. Search the Arduino Library Manager for the library that does, install it, then build again.',
            'command': f'arduino-cli lib search "{stem}"'}


def add_fixes(diagnostics: list[dict], sources: list[tuple[str, str]]) -> list[dict]:
    """Attach a `fix` to each missing-header diagnostic, in place, and return the list."""
    for diagnostic in diagnostics:
        header = missing_header(diagnostic.get('message', ''))
        if header and 'fix' not in diagnostic:
            diagnostic['fix'] = fix_for(header, sources)
    return diagnostics
