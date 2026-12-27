# ProjectCraft Studio

[![CI](https://github.com/moksha10171/projectcraft_studio/actions/workflows/ci.yml/badge.svg)](https://github.com/moksha10171/projectcraft_studio/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A self-hosted, open-source workbench for **Arduino, Raspberry Pi and IoT learning**.
Write embedded code, build it with the real Arduino toolchain, run Uno firmware in
the browser, measure what every pin did, and check the sketch against the circuit.
An optional AI assistant explains, debugs and drafts changes that it compiles
before you review them. Designed for students, educators and makers.

## What works

- **Project workspace:** named experiments, board profiles, a local Monaco editor,
  revision history, undo and browser draft recovery. No account required.
- **Real builds:** Arduino CLI with a pinned `arduino:avr` core compiles Uno, classic
  Nano and Mega sketches; diagnostics link to the file and line. Raspberry Pi
  Python gets a syntax check.
- **Uno execution:** [AVR8js](https://github.com/wokwi/avr8js) runs the compiled HEX
  in a browser worker: GPIO, timers (`millis`, `delay`, PWM), the ADC
  (`analogRead`), UART output and the I2C bus (`Wire`), with a 16x2 character LCD
  (I2C backpack, as `LiquidCrystal_I2C` drives it) and an SSD1306 OLED that show
  what the sketch draws. Press a wired push button, turn a potentiometer or set a
  light, temperature, motion, distance, DHT, BME280, MPU-6050, gas, flame, sound, soil moisture or rain sensor's reading,
  move a joystick or turn a rotary encoder while the firmware runs.
- **Raspberry Pi Python simulation:** scripts run in the browser ([Pyodide](https://pyodide.org))
  against a simulated `RPi.GPIO` and `gpiozero` (LED, PWMLED, Buzzer, Button, MotionSensor, DistanceSensor,
  Servo, AngularServo, TonalBuzzer, OutputDevice, DigitalOutputDevice, DigitalInputDevice) on a virtual clock, so `time.sleep(1)` costs no real time and runs are deterministic.
  Pin activity feeds the same analyzer, plotter and circuit view; hold a button in
  the circuit and callbacks fire. Errors show a Python traceback. This is not a
  Raspberry Pi: no Linux, threads, I2C/SPI or other libraries' hardware access, and
  scripts are cut off at 30 simulated seconds.
- **Signal analyzer:** multi-pin waveforms with zoom, pan and A/B cursors;
  per-pin frequency, period, duty cycle and pulse widths; analog input lanes;
  Value Change Dump export for GTKWave or PulseView.
- **Serial plotter:** numbers printed over UART (`raw=512 duty=127`, `temp:23.5`,
  or bare values, as in the Arduino Serial Plotter) become live series against
  emulated time, with a crosshair readout, table view and CSV export.
- **Live circuit:** while a program runs, a connected LED lights by the measured
  share of time its pin is on, a servo's horn turns to the angle its pulse width
  commands (544-2400 µs for 0-180°, on a 20 ms frame), and a passive buzzer shows
  its pitch and can play it. An LCD or OLED on A4 and A5 shows its text or pixels. Wires are coloured by role and the view fits the
  circuit.
- **Circuit and wiring check:** parts (LED, resistor, button, potentiometer, servo,
  passive buzzer, relay module, joystick, rotary encoder, I2C LCD and OLED, light, temperature, motion and ultrasonic distance sensors, DHT11 and DHT22, the I2C BME280 and MPU-6050, and gas, flame, sound, soil moisture and rain modules) joined by named nets, with a keyboard-accessible inspector. Each part card shows its icon; Delete or Backspace removes the selected part or wire (Restore brings it back), and the zoom buttons, the + and − keys and Ctrl/⌘ with the wheel or a pinch zoom without losing your place. The wiring check compares
  the pins the sketch uses with the connections and flags unconnected pins, LEDs
  without resistors, floating inputs, unpowered servos, `analogWrite` on non-PWM
  pins, displays off the I2C pins or at a different address from the sketch, unpowered sensors, an analog sensor
  read on a digital-only pin, and more. The light, temperature, motion and distance sensors follow Wokwi's photoresistor, NTC,
  PIR and HC-SR04 modules, so a sketch written for Wokwi reads the same values here. A motion sensor's output stays high
  while its Motion switch is on, rather than for the module's delay time. The distance sensor answers a TRIG pulse of
  10 µs or more with an ECHO pulse 58 µs long per centimetre, on the Uno and on the Pi, where gpiozero's
  `DistanceSensor` reads it in metres. On a real Pi, an HC-SR04 powered from 5V needs a voltage divider on ECHO.
  The DHT11 and DHT22 answer the board's start signal on their data line with 40 bits timed as their datasheets give,
  so the Adafruit DHT sensor library reads them unchanged; each has a temperature and a humidity slider. They run on
  the Uno only, and Wokwi import and export carry the DHT22 (Wokwi has no DHT11).
  The BME280 (temperature, humidity and pressure, at 0x76 or 0x77) and the MPU-6050 (tilt, held still, at 0x68, or 0x69
  with AD0 on 5V) answer on the I2C bus with the registers the Adafruit libraries read, so those libraries work
  unchanged; each reading has its own slider. They run on the Uno only. Wokwi import and export carry the MPU-6050
  (Wokwi has no BME280).
  The gas, flame, sound, soil moisture and rain modules are set from 0 to 100 %. AO rises with gas and loudness and
  falls with flame, moisture and wetness; DO is high at rest and goes low past 50 %, as on common LM393 modules. The
  joystick follows Wokwi's analog joystick (about half the supply at rest, SEL to GND when pressed). The rotary encoder
  follows Wokwi's KY-040: each click plays CLK and DT edges 1 ms apart, CLK first when turned right; it turns on the Uno
  only. The relay module shows whether it is on; set its Value to Active Low for a module that switches on with LOW.
  Wokwi import and export carry the relay, joystick, encoder and gas module (Wokwi has no flame, sound, soil or rain module).
- **Optional assistant:** explains, debugs and drafts edits, compiles and
  wiring-checks its own draft, and hands over one proposal with a line diff and
  its verification results. Nothing changes until you apply it. Works with Gemini,
  Groq, OpenAI, Anthropic and OpenAI-compatible local servers.
- **Portable experiments:** export and re-import source, board, core version,
  connections, notes and recordings as one JSON bundle; compare saved runs.
- **Wokwi interchange:** Export → Wokwi diagram.json writes your circuit in
  [Wokwi's open format](https://docs.wokwi.com/diagram-format); importing a
  `diagram.json` (choose its `.ino` with it) brings in the parts and wires Studio
  models and lists what it could not. Arduino Uno, Nano and Mega only.
- **For AI coding agents:** an [MCP server](#use-it-from-an-ai-coding-agent-mcp)
  lets Claude Code, Cursor, VS Code or Zed list, read, edit, build and
  wiring-check your projects.
- **Studio Settings:** theme, editor font size, tab size, word wrap, minimap and
  the default board for new projects, saved in your browser.
- **Starter experiments:** blink, button input, analog dimmer, servo control and
  buzzer melody templates, plus catalog [Arduino and Raspberry Pi examples](examples/README.md)
  that you can open directly as Studio projects or download.

**Current limits:** the Uno (AVR8js) and Raspberry Pi Python (GPIO simulation) are
the only executed targets. The Uno models four I2C devices (the LCD, OLED, BME280
and MPU-6050 above) and no SPI devices; the Raspberry Pi models neither. Other devices are
limited to the parts above (buttons, potentiometers and light, temperature, motion, distance, DHT, BME280 and MPU-6050 sensors as inputs; LED, servo
and buzzer behaviour read from pin timing, with no motor load, current or
acoustic model). Nano and Mega compile only.
ESP32/Pico execution, flashing and physical serial capture are not implemented. The circuit is a logical connection view, not
physical placement or an analog solver: a potentiometer supplies a voltage to the
ADC, and LED glow reflects pin duty cycle, but current and forward voltage are not simulated. A successful build or
emulator run is not hardware validation. AI features need a configured provider.

## Quick start

Install [Node.js](https://nodejs.org/) 22 or newer and [Python](https://www.python.org/downloads/) 3.12 to 3.14,
then run one command in the project folder:

```bash
git clone https://github.com/moksha10171/projectcraft_studio.git
cd projectcraft_studio
./run.sh          # Linux and macOS
run.cmd           # Windows (or double-click run.cmd)
```

The first run installs the Studio's packages, sets up the Python backend, creates `frontend/.env.local`, downloads
the Arduino compiler into `.tools/` inside this folder with the Uno board support and the Servo library, then opens
[Studio](http://localhost:3000/studio). Nothing is installed system-wide and no admin rights are needed. Later runs
skip what is done and just start. Press Ctrl+C to stop.

| Option | What it does |
| --- | --- |
| `--production` | Builds the Studio and serves it without auto-reload, for faster pages |
| `--skip-arduino` | Leaves out the Arduino compiler; Raspberry Pi projects still work |
| `--setup-only` | Sets everything up without starting |
| `--no-open` | Doesn't open the browser |

If Node.js or Python is missing, the command says how to install it for your system. It uses an
`arduino-cli` already on your `PATH` instead of downloading one.

### Manual setup

Use Node.js 22 LTS, pnpm 10.13.1 and Python 3.12 to 3.14 (the setup script finds a
suitable one, or use `PROJECTCRAFT_PYTHON`). Native development works on Linux,
macOS and Windows with these installed. Docker is an alternative.

```bash
git clone https://github.com/moksha10171/projectcraft_studio.git
cd projectcraft_studio
corepack enable
corepack prepare pnpm@10.13.1 --activate
pnpm install --frozen-lockfile
pnpm bootstrap   # Python environment, .env.local and a report of what is ready
pnpm dev
```

`pnpm check:setup` repeats that report at any time and prints the exact command for
anything missing. To try the Studio without installing a compiler, create a
Raspberry Pi project: its Python simulation runs in the browser.

Open [Studio](http://localhost:3000/studio). Configure **Studio → Assistant → Configure AI providers** (then press
**Test Connection**, which makes a real request with the assistant's tools) or set `GEMINI_API_KEY`, `GROQ_API_KEY`,
`OPENAI_API_KEY` or `ANTHROPIC_API_KEY` in `frontend/.env.local` and restart the backend.
Editing, examples and Python syntax checks work without AI credentials. Cloud
providers may charge for usage. Local models need their model files downloaded first.

For real Arduino compilation without `./run.sh`, install [Arduino CLI](https://docs.arduino.cc/arduino-cli/installation/),
put `arduino-cli` on the backend process's `PATH`, then run:

```bash
arduino-cli core update-index
arduino-cli core install arduino:avr@1.8.8
arduino-cli lib install "Servo@1.3.0"   # needed by the servo template
```

The Studio Build button records the current project revision and compiler result. Missing tools or board cores
produce actionable errors. Select Uno, classic Nano or Mega 2560 in the Studio
header. New AVR projects pin core 1.8.8 and build results record the installed
toolchain. Install any declared libraries at their specified versions, for example
`arduino-cli lib install "Servo@1.3.0"`. Compilation does not flash hardware.

## Working with an experiment

1. Open Studio and choose a starting point (blink, button, dimmer on Arduino,
   servo, buzzer or empty), or import an `.ino`, `.py` or ProjectCraft JSON
   bundle. No AI setup is needed.
2. Edit and select the board. Changes save as revisions; a conflicting session is
   reported instead of overwriting its work. Unsaved drafts can be exported.
   In the editor, Ctrl + M switches Tab between indenting and moving focus. Drag
   the bar above the results, or focus it and use the arrow keys, to resize them.
Undo and Redo step through saved revisions, and removing a part offers to
   restore it.
3. Press Run, or Ctrl/⌘ + Enter. It builds first (checks syntax for Python) when
   the source has changed, then simulates. Build only compiles. Click a diagnostic
   to reach its file and line.
4. On Uno, Run executes the compiled HEX in a worker; on Raspberry Pi, Run
   simulates the Python script (the first run downloads the interpreter, about
   13 MB). Press buttons and move
   potentiometer and sensor sliders in the circuit view while it runs; connected LEDs glow
   with their pin's duty cycle. Serial shows the emulated UART output, and while a program runs you can type a line
   to it (it arrives on `Serial` in a sketch, or from `input()` in a script). Plotter graphs the numbers in it. Signals measures each pin; click the
   waveform to place A/B cursors, and export VCD. Stop saves a recording (at
   most 10,000 events; dropped events are reported). Compare saved runs.
   The Challenges tab sets small tasks (blink at a given rate, print a sequence) that are judged
   by what your program did in the simulator.
5. Open Wiring check to compare the sketch's pin usage with the circuit.
6. Export preserves the experiment and run metadata. Re-importing creates a new
   project; imported recordings stay labelled as imported, not freshly executed.
7. Open the assistant when it helps. Applying a stale proposal is rejected, and
   Undo restores the previous saved revision. Hosted providers can charge for
   usage; local models need their own downloads and compute.

## AI configuration

| Provider | Configuration |
| --- | --- |
| Gemini | Assistant → Configure AI providers; or server `GEMINI_API_KEY`, optional `GEMINI_MODEL` |
| Groq | Assistant → Configure AI providers; or server `GROQ_API_KEY`, optional `GROQ_MODEL` |
| OpenAI | Assistant → Configure AI providers; enter your API key and an available model ID |
| Anthropic | Assistant → Configure AI providers; enter your API key and an available model ID |
| Ollama / LM Studio / compatible servers | Custom provider; base URL including `/v1`, downloaded model ID; key optional for local servers |

Defaults: `gemini-flash-latest` (follows Google's newest Flash model),
`openai/gpt-oss-120b` (Groq), `gpt-5.4-mini` (OpenAI) and `claude-haiku-5-5`
(Anthropic). Model names change often, so the Model ID field also suggests the
previous release for each provider and accepts any ID the provider offers.
**Load Models** asks the provider which models your key can use.
Choose a model your account/server actually provides. Hosted providers require
credentials. Custom servers can use native tools or the documented text tool-call
fallback; model support varies. For native Ollama use
`http://localhost:11434/v1` and the exact model ID from `ollama list`. Inside a
container, use a reachable host/service address instead of container localhost.
Docker Desktop commonly provides `host.docker.internal`; Linux can configure
`extra_hosts: ["host.docker.internal:host-gateway"]` for the backend. Keep local
model servers restricted to trusted clients.

Browser-entered keys are stored in localStorage and sent to **your backend**, which
makes provider requests. They are not confined to the browser during use. Server
keys stay on the server; never put them in `NEXT_PUBLIC_*` variables or commit them.
Workspace code and prompts go to the chosen provider when AI features are used.

### How the assistant works

The assistant runs on your backend as a tool-using loop over the open project:

1. Each request includes a short project snapshot: board, files, the latest build
   of this revision, wiring-check findings and the latest recording's measurements.
2. It inspects with read-only tools: `LIST_FILES`, `READ_FILE` (line-numbered),
   `CHECK_WIRING`, `INSPECT_RECORDING`, `BOARD_INFO` (pin capabilities and
   electrical limits), `RUN_SIMULATION` and `WEB_SEARCH` when `SERPER_API_KEY` or
   `BRAVE_SEARCH_API_KEY` is set. `RUN_SIMULATION` runs your open project (or the
   assistant's draft) in the simulator for a few simulated seconds, optionally with
   potentiometer positions, sensor readings or held buttons, and returns measured frequency, duty
   cycle and printed text, so it can check behaviour and not only that code
   compiles. The simulation runs in your open Studio tab, which must stay open.
3. In debug and modify modes it edits a **draft** with `EDIT_FILE` (exact text
   replacement) or `WRITE_FILE`. `CHECK_PROJECT` compiles the draft with the
   real toolchain without saving it, so the assistant can fix its own errors.
4. When it finishes, the draft becomes one proposal. If the assistant did not
   check its final draft, the backend builds and wiring-checks it first. The
   review panel shows the diff and those results; you apply or reject it.

Explain mode only has the read-only tools. Tool errors (text not found, ambiguous
match, invalid path) go back to the model so it can correct itself. Every step is
listed in the panel and stored with the project's chat history.

## Self-hosting and customization

```bash
docker compose up --build
```

The UI listens at `http://localhost:3000`; Python runs on the private Compose
network. The optional `frontend/.env.local` supplies backend credentials. Data
persists under `./data`. Use Compose v2.24 or newer. The default backend image
bundles checksum-verified Arduino CLI 1.5.1 and AVR core 1.8.8 for Linux amd64/arm64.
The container build downloads these once. Set `PROJECTCRAFT_BACKEND_TARGET=runtime`
for a lighter image without the compiler; Build then explains the missing tool.
Additional libraries must be installed explicitly. No API key is needed for
editing, compilation, supported Uno execution or experiment export.

Configure the app name, public URL and repository link with build-time
`NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_GITHUB_URL`. Theme tokens
live in `frontend/app/globals.css`. Supply public settings through Compose build
arguments or `frontend/.env.local` before a native build, then rebuild. For native
production, run `pnpm build`, start FastAPI from `backend/` with
`.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000`, then run
`pnpm start` from the repository root. Windows uses `.venv\Scripts\python.exe`.
The full app requires Node, Python and writable persistent storage.

Workspaces use `data/projectcraft.db`.
Stop the backend before backing up these files, or use SQLite's online backup API.
`PROJECTCRAFT_DATA_PATH` selects a studio directory; its parent holds runtime data.
The versioned project catalog remains in `data/projects/`.

This is a trusted single-user application without built-in login. Both servers listen on `127.0.0.1`; set
`PROJECTCRAFT_HOST=0.0.0.0` to serve other machines, and add `PROJECTCRAFT_ALLOWED_HOSTS=your.domain` when it is
reached by a name. Use authentication at your reverse proxy or a VPN for remote access. See [SECURITY.md](SECURITY.md).

To open Studio to the public, also set `PROJECTCRAFT_PUBLIC=1`. Each browser then sees only the projects it made
(kept by a cookie, at most 50), custom AI addresses are turned off, and builds, new projects and assistant messages are
limited per browser and for the whole site. Projects saved before you turn it on are kept but no browser can open them.

## Development

```bash
pnpm type-check
pnpm lint
pnpm test
pnpm test:backend
pnpm build
```

Tests use temporary databases and scripted provider responses; they do not call a
hosted model or spend API credits. With Arduino CLI and `arduino:avr` on PATH, backend tests compile
actual Uno/Nano/Mega examples; otherwise those integration tests skip. For browser
checks, start both services against disposable workspace data, run
`pnpm exec playwright install chromium`, then `pnpm test:e2e`. The browser check
drives the assistant with a local scripted OpenAI-compatible endpoint, so it tests
the loop, real draft builds and the review UI without an AI service. `pnpm test:a11y`
runs axe-core's WCAG 2.1 A/AA rules over the main pages and Studio states and
fails on serious or critical findings. Automated rules cover only part of
accessibility, so keyboard and screen-reader testing are still needed. `pnpm test:ui`
checks the interface rules at 1440, 1024, 768, 390 and 320 px: no sideways
scrolling, pointer cursors, 8px control corners, text of at least 11px, Title
Case labels, input spacing and validation, tab and Shift+Tab order and visible
focus. Studio's design tokens are listed at the top of
`frontend/features/workspace/workbench.css`; use them for new UI. Use `STUDIO_ORIGIN`
for a different URL, or `PLAYWRIGHT_CHANNEL=chrome` to use an installed Google
Chrome (also used by CI). `PLAYWRIGHT_BROWSER=firefox` or `webkit` runs the same
three checks on Firefox or on WebKit, Safari's engine (install it first with
`pnpm exec playwright install firefox` or `webkit`); CI runs all three engines. On Windows, run backend tests with
`pnpm test:backend` (it finds the right Python on every system; pass test paths to run only those).
`pnpm check` runs type-check, lint and both test suites in one go.

## Run a project from the command line

`pnpm projectcraft run` builds, wiring-checks and simulates a project without a browser, and
exits with 0 when every check passed, 1 when one failed and 2 when the project could not be run.
It takes a bundle exported from Studio or a folder of `.ino` or `.py` files. A folder that also has a
Wokwi `diagram.json` runs with that circuit and board.

```sh
pnpm projectcraft run examples/arduino-led-blink --seconds 3 --vcd blink.vcd
pnpm projectcraft run my-pi-project --expect-serial "ready" --challenge pi-faster
pnpm projectcraft run dimmer.json --press btn1 --pot pot1=0.8 --json
```

`--expect-serial` fails the run unless the program prints that text, and `--challenge` checks one
of Studio's challenges (`uno-faster`, `uno-flash`, `uno-count`, `pi-faster`; the Night Light and Humidity Alarm challenges need
a slider moved while they run, so they are checked in Studio only). `--sensor ldr=20` sets a light sensor to
20 lux, `--sensor ntc=30` a temperature sensor to 30 °C `--sensor pir=1` a motion sensor to motion and `--sensor sonar=12` a distance
sensor's object to 12 cm, for the whole run. A gas, flame, sound, soil moisture or rain module takes a percentage, such as `--sensor mq1=80`, and `--press` also holds a joystick or an encoder's knob. A DHT11 or DHT22 takes its temperature the same way and its humidity as
`--sensor air:humidity=65`. A BME280 takes `--sensor env=<°C>`, `--sensor env:humidity=<%>` and
`--sensor env:pressure=<hPa>`; an MPU-6050 takes its pitch as `--sensor imu=<degrees>` and its roll as
`--sensor imu:roll=<degrees>`. Uno projects need
`arduino-cli` and its AVR core, as in Studio; Nano and Mega projects are built but not simulated.
`--expect-display lcd1` fails unless that LCD or OLED shows something at the end of the run. Every report says
how fast the simulation ran (simulated seconds per real second) and how much memory it used; `--min-speed 1` and
`--max-memory 512` turn those into checks.
`pnpm projectcraft --help` lists every option.

To run several projects, list them in a file, one per line, written as the arguments of `run`, and use
`pnpm projectcraft batch projects.txt`. `--summary report.md` on `run` or `batch` appends the results as Markdown.

### In GitHub Actions

The repository is also a GitHub Action. It installs ProjectCraft, Arduino CLI and the AVR core on a Linux runner,
runs each project, and shows every project's checks in the job summary; the step fails when a check fails.

```yaml
jobs:
  projects:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: moksha10171/projectcraft_studio@main
        with:
          projects: |
            firmware/blink --seconds 3 --challenge uno-faster
            exports/thermostat.json --expect-serial "ready"
            pi/traffic-light --seconds 5
          libraries: |
            LiquidCrystal I2C@1.1.2
```

Set `arduino: false` when every project is a Raspberry Pi project. The `result` output is `passed`, `failed` or
`not-run`. [`.github/workflows/projects.yml`](.github/workflows/projects.yml) runs it on the bundled examples.

## Use it from an AI coding agent (MCP)

`pnpm mcp` starts a [Model Context Protocol](https://modelcontextprotocol.io) server over stdio
that drives your running backend (`pnpm dev`; set `PROJECTCRAFT_URL` if it is not on
`http://127.0.0.1:8000`). Tools: `list_boards`, `list_projects`, `get_project`,
`create_project`, `write_file`, `build_project`, `check_wiring`, `list_runs`, `run_project`, `export_project` and
`import_project`. Edits are saved as
revisions you can Undo in Studio, and a write based on an out-of-date revision is refused.
`run_project` runs the saved project in the simulator through the command-line runner and returns its checks,
serial output and the measured frequency and duty of each pin; it needs `pnpm install`, and its runs are not added
to the Studio run history. `export_project` and `import_project` write and read the same bundle files as Studio's
Export and Import, at an absolute path on your machine; an existing file is only replaced when the agent asks to overwrite it.

```json
{ "mcpServers": { "projectcraft": { "command": "node", "args": ["/path/to/projectcraft_studio/scripts/backend.mjs", "--mcp"] } } }
```

With Claude Code: `claude mcp add projectcraft -- node /path/to/projectcraft_studio/scripts/backend.mjs --mcp`.
Like the Studio, it has no login: only connect agents you trust to a workspace you trust.

## Troubleshooting

Run `pnpm check:setup` first: it lists what is ready and the exact command for anything missing.

| Symptom | Fix |
| --- | --- |
| `pnpm setup:backend` says no supported Python | Install Python 3.12 to 3.14, or set `PROJECTCRAFT_PYTHON` to its path. 3.11 and older cannot run the backend. |
| `venv` fails on Debian or Ubuntu | `sudo apt install python3-venv` (or `python3.12-venv`). |
| Build returns 503 or "Arduino compiler not found" | Open Studio Settings: Setup lists what is missing with the command for each. Install Arduino CLI and put it on the backend's `PATH`, then `arduino-cli core install arduino:avr@1.8.8`. Raspberry Pi projects run without it. |
| A sketch fails on `#include <Servo.h>` or another library | Problems names the library and shows its install command, such as `arduino-cli lib install "Servo@1.3.0"` for the servo template. |
| The first build takes minutes | The toolchain is warming up; later builds are quick. |
| Studio says the backend is unavailable | Check `pnpm dev` is running the backend on port 8000 and `BACKEND_URL` matches. |
| "Requests for … are not accepted" | You reached it by a name other than `localhost`. Add it to `PROJECTCRAFT_ALLOWED_HOSTS` and restart. |
| The assistant says no provider | Studio → Assistant → Configure AI providers, or set a key in `frontend/.env.local` and restart the backend. |
| Docker build fails on a Windows checkout | Update to a version with `.gitattributes` (LF line endings), then re-clone. |
| Browser checks cannot find a browser | `pnpm exec playwright install chromium` (or `firefox`, `webkit` to match `PLAYWRIGHT_BROWSER`), or set `PLAYWRIGHT_CHANNEL=chrome` or `PLAYWRIGHT_EXECUTABLE_PATH`. |

Health reporting `needs_config` means no server AI key is set; browser-configured models and non-AI features still work.

```text
frontend/      Next.js UI, workbench, circuit editor, signal analyzer and AVR worker
backend/       FastAPI, project revisions, builds, wiring check, assistant loop, SQLite
examples/      Downloadable hardware source files
data/          Hardware references and project catalog (runtime data ignored)
```


## Third-party components

The Uno engine uses [AVR8js](https://github.com/wokwi/avr8js) 0.21.1, licensed MIT,
by Uri Shaked and contributors. Raspberry Pi Python runs on [Pyodide](https://pyodide.org) (MPL-2.0). Monaco and other dependencies retain their own
licenses. The bundled [Arduino CLI](https://github.com/arduino/arduino-cli/tree/v1.5.1)
and AVR toolchain/core have their own terms; the compiler image retains CLI license
text and source references under `/usr/share/licenses/arduino-cli` and upstream
core/tool files under `/root/.arduino15`. ProjectCraft's MIT license does not
replace the licenses of those tools. Browser graphics are a custom logical view.

## License

Licensed under [MIT](LICENSE). Maintained by B Mokshagna Reddy and contributors.

[Contributing](CONTRIBUTING.md) · [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md)
