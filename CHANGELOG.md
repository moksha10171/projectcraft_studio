# Changelog

All notable changes to ProjectCraft Studio. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
The project is pre-1.0: minor versions may change behaviour, and each such change is listed here.

## Unreleased

### Added
- One-command local start: `./run.sh` on Linux and macOS, `run.cmd` on Windows. The first run installs the packages, sets up the Python backend and `.env.local`, downloads Arduino CLI 1.5.1 (checksum-pinned) into `.tools/` with the AVR core 1.8.8 and Servo 1.3.0, then starts the Studio and opens it; later runs skip what is done. `--production` serves a built Studio without auto-reload, `--skip-arduino`, `--setup-only` and `--no-open` are the other options. Nothing is installed system-wide.
- Studio Settings: color theme, editor font size, tab size, word wrap, minimap, default board and a shortcut reference.
- Export menu with three choices: ProjectCraft bundle, Wokwi `diagram.json` (Arduino boards) or the open file.
- Import of a Wokwi `diagram.json`, with its `.ino` chosen alongside. Parts and connections Studio cannot model are listed.
- MCP server (`pnpm mcp`) so AI coding agents can list, read, edit, build, wiring-check and simulate projects. `run_project` returns the checks, serial output and pin timing of a simulated run; `export_project` and `import_project` save and open bundle files.
- Issue forms for bugs, features and board or part requests; Dependabot; a changelog and a roadmap.
- A build that fails on a missing header now says which library provides it and shows the exact `arduino-cli lib install` command, with a Copy Command button in Problems. Unknown headers get a Library Manager search command; a project header that was never added and a broken core are told apart from a missing library. MCP clients receive the same fix with each diagnostic.
- Setup check in Studio Settings: whether the Arduino compiler, the pinned AVR core, the Servo library and the build sandbox are ready, with the exact command to copy for each gap and Check Again after an install. The "Arduino compiler not found" notice has a Check Setup button.
- Command-line runner: `pnpm projectcraft run <bundle | folder>` builds a project with the real toolchain, checks its wiring, runs it in the Uno emulator or the Raspberry Pi Python simulation, and checks expected serial output (`--expect-serial`) and challenges (`--challenge`). It can hold buttons, set potentiometers, write a VCD file and print JSON, and it reports the measured frequency and duty of every pin that changed. Exit status 0 means every check passed, 1 that one failed, 2 that the project could not be run, so it fits in CI.

- I2C displays in the circuit: a 16x2 LCD (PCF8574 backpack, the `LiquidCrystal_I2C` wiring) and an SSD1306 OLED (128x64 or 128x32). On the Uno they show what the sketch sends over `Wire` while it runs; the module's address goes in the part's value (0x27 and 0x3C by default). The wiring check flags a display that is not on the I2C pins or not powered, two displays at one address, and a sketch that talks to a different address from the module. The command-line runner and MCP `run_project` report what each display showed at the end of the run, `--expect-lcd` (MCP `expect_lcd`) checks LCD text, and the assistant's simulation tool reports display contents. Wokwi import and export carry both modules (the LCD only in its I2C version).
- GitHub Action (`action.yml` at the repository root): runs a list of projects with the command-line runner on a Linux runner, installs Arduino CLI, the AVR core and any libraries you name, and shows each project's checks, pin timing, display contents and serial output in the job summary. The step fails when a check fails. `.github/workflows/projects.yml` runs it on the bundled examples.
- The command-line runner reports how fast each simulation ran, how much memory it used and, on the Raspberry Pi, how long Python took to start, in the text, JSON and Markdown reports (with Speed and Memory columns in a batch summary). `--min-speed` and `--max-memory` fail a run that is too slow or too large; CI runs every example with both.
- LCD and OLED examples (`examples/arduino-lcd-hello`, `examples/arduino-oled-hello`), built in CI against the real `LiquidCrystal_I2C` and Adafruit SSD1306 libraries and checked in the simulator.
- The command-line runner reads a Wokwi `diagram.json` in a project folder, so a Wokwi project folder runs with its circuit. `--expect-display <id>` (MCP `expect_display`) fails unless that LCD or OLED shows something at the end of the run.
- Starter-kit sensors that follow Wokwi's modules, so a Wokwi sketch and diagram work unchanged: a light sensor (photoresistor module, AO and DO), a temperature sensor (NTC module), a motion sensor (PIR module) and an ultrasonic distance sensor (HC-SR04). Each reads only when VCC and GND are wired, and its outputs scale with a 5V or 3V3 supply. Set a reading with the part's slider or Motion switch while the program runs, with `--sensor <part>=<reading>` on the command line, or through the assistant's simulation tool. On the Pi, gpiozero's `MotionSensor` and `DistanceSensor` work, and a hand-written RPi.GPIO ping is answered. The wiring check flags an unpowered sensor, an analog output on a digital-only pin and a distance sensor on analog pins. New examples `examples/arduino-light-and-temperature` and `examples/arduino-distance`, run in CI, and a Night Light challenge.
- DHT11 and DHT22 temperature and humidity sensors. On the Uno the sensor answers the board's start signal on its data line with its 40 bits, timed as the datasheets give, so the Adafruit DHT sensor library reads it unchanged. Each has a temperature and a humidity slider, `--sensor <part>=<°C>` and `--sensor <part>:humidity=<%>` on the command line, and both readings in the assistant's simulation tool. The wiring check flags an unpowered DHT and a data line on an analog pin (labelled SDA, but not I2C). Wokwi import and export carry the DHT22; a DHT11 cannot go to Wokwi, which has none. New example `examples/arduino-dht22`, built in CI against the pinned DHT sensor library 1.4.7, and a Humidity Alarm challenge that reads each reading back from the run.
- BME280 (temperature, humidity and pressure) and MPU-6050 (tilt, held still) sensors on the Uno's I2C bus. Each answers with the registers, calibration and reset behaviour that the Adafruit BME280 and MPU6050 libraries read, so those libraries work unchanged: a BME280 reading round-trips through the library's own compensation formulas, and the datasheet's worked example gives the datasheet's answer. Each reading has its own slider and `--sensor` key (`env`, `env:humidity`, `env:pressure`; `imu`, `imu:roll`), and the assistant's simulation tool sets them. The wiring check knows their addresses (0x76 or 0x77; 0x68, or 0x69 with AD0 on 5V), flags an address that clashes with a display or differs from the sketch's `begin()`, and an unpowered or unwired sensor. Wokwi import and export carry the MPU-6050 as `wokwi-mpu6050`; Wokwi has no BME280. New examples `examples/arduino-bme280` (a ProjectCraft bundle) and `examples/arduino-mpu6050`, run in CI against the pinned libraries.
- `pnpm projectcraft batch <list>` runs every project in a list (one per line, written as the arguments of `run`) and gives one exit status; `--summary <file>` on `run` and `batch` appends the report as Markdown.
- All 11 examples are in the catalog: the LCD, OLED, light and temperature, distance, DHT22, BME280 and MPU-6050 examples join the first four. Open in Studio brings each one's circuit along (read from its Wokwi `diagram.json` with the same code as Import, or from the BME280's bundle) and declares the libraries it needs, so Compile names any that are missing.

### Changed
- The Docker image runs on Node.js 26 (long-term support until April 2029) instead of 22. Node 25 and newer ship without Corepack, so the image installs pnpm 10.13.1 from npm. Local development and CI still accept Node.js 22 or newer.
- Circuit visualizer redesign: an Add a Part tray with search, groups and icons; drag from one pin to another to wire; part settings, pins and wires in a side panel; each part says Simulated or Drawn Only; a floating toolbar for zoom, Fit to View, Wires and Info.
- Every dropdown in Studio is now one searchable, keyboard-friendly Select with groups.
- Expand Circuit now gives the circuit the full width.
- New Project preselects the Raspberry Pi when no Arduino compiler is installed, and offers a one-click switch.
- Python syntax errors carry file, line and column, so Studio marks the line and Problems jumps to it.
- `pnpm test:backend` accepts test paths. `pnpm check` runs type-check, lint and both test suites.
- The browser checks (`test:e2e`, `test:a11y`, `test:ui`) run on Firefox or WebKit with `PLAYWRIGHT_BROWSER`; CI runs them on Firefox and WebKit as well as Chrome.

### Performance
- Uno simulation: a sketch that switches pins very often (a pin toggled in a tight loop) runs about three times faster, in Studio and in the runner. It fell to about a third of real time before.
- The code editor's content-hashed files are cached for a year, so repeat visits no longer revalidate each of them. On a throttled 1.6 Mbit / 300 ms link a repeat visit measured about 2.2 s against 2.7 s before.

### Security
- Development tools no longer pull in `cross-spawn` versions with Windows command-injection advisories (GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f) or `minimatch` versions with denial-of-service and escaping advisories (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4): `pnpm.overrides` lifts them to `cross-spawn` 7.1.2 and `minimatch` 11.0.12. Both came in through ESLint only, not through Studio or the runner. `pnpm audit` reports no known vulnerabilities.
- A `Secret scan` workflow runs gitleaks on every pull request and push to `main`.

### Fixed
- Uno simulation: a pin set to `INPUT_PULLUP` with nothing connected now reads HIGH, as on the chip. Before, it read LOW, so a button sketch with no button wired saw it as pressed.
- A Uno sketch that uses `Wire` (I2C) no longer stops forever at its first transfer in the simulator: the TWI peripheral is now emulated, and an address with no device is not acknowledged, as on real hardware.
- Setup finds a supported Python (3.12 to 3.14) instead of whichever `python3` is first, rebuilds a broken virtual environment and explains what to install. Python 3.11 is refused with a clear message because the backend cannot parse on it.
- Backend tests and scripts run on Windows. `.gitattributes` keeps LF line endings so the Docker build works from a Windows checkout.
- The backend address defaults to `127.0.0.1`, where it listens.
- `pnpm install` no longer warns about ignored build scripts; the unused `format` and `analyze` scripts are gone.
- VCD files from a Raspberry Pi run no longer say they were recorded by the Uno emulator.
- Next.js telemetry is off by default and `next dev` no longer writes `AGENTS.md` into the source tree.
