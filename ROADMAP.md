# Roadmap

ProjectCraft Studio is a self-hosted workbench for learning and testing Arduino, Raspberry Pi and IoT code:
write it, build it with the real toolchain, run it in the browser, measure what every pin did, and check it
against the circuit. This page says who it is for, what works, what is missing and what comes next.
Nothing here is a promise of a date. Priorities change with feedback: open a [feature request](https://github.com/moksha10171/projectcraft_studio/issues/new?template=2-feature.yml)
or react to an existing one.

## Who it is for

| Person | What they need from Studio | Where it stands |
| --- | --- | --- |
| **Learner** | Start in a minute, see results, understand mistakes. No account, no paid compiler. | Starter templates, one-step Run, plain-language problems, Challenges. Needs the Arduino compiler for Uno; the Raspberry Pi path works with none. |
| **Teacher** | Hand the same starting point to a class, collect work, see who is stuck. | Export and import bundles. No classroom features yet. |
| **Maker** | Try a circuit before wiring it; check pins and timing. | Eight parts, including an I2C LCD and OLED on the Uno; a wiring check; signal analysis. No SPI devices and no I2C sensors yet, so many sensors cannot be tried. |
| **Firmware developer or tester** | Repeatable builds, measurements and a scriptable interface. | Recorded runs, VCD export, comparison of runs, an MCP server and a command-line runner with exit codes for CI. |
| **Self-hoster** | Install in one command, keep data, control access. | `pnpm bootstrap`, Docker Compose, local SQLite. No login, so it is single-user behind a VPN or proxy. |
| **AI agent or tool** | A stable way to read and change a project and get verified results. | Built-in assistant with tools, plus an MCP server for external agents. |

## Where it stands against other tools

Drawn from each tool's own documentation and public comparisons; check them for current details.

- **Wokwi** simulates many boards and peripherals (ESP32, Pico, STM32, displays, sensors) and is the de facto place to share simulated circuits. Studio does not try to match its part library. It reads and writes Wokwi's open `diagram.json`, so a circuit moves in either direction.
- **Tinkercad Circuits** is the classroom default for beginners, with a breadboard view and analog simulation. Studio has no breadboard and no analog solver; it favours real code, the real compiler and measured timing.
- **SimulIDE** runs offline with a circuit-level simulator. Studio is a web app you host yourself, with a code-first workflow.
- **Arduino IDE and PlatformIO** compile and upload to real boards. Studio compiles with the same CLI but does not flash hardware yet.

What is different here: it is open source and self-hosted, results come from the actual toolchain and a recorded run (not an animation),
it checks code against wiring, and AI help is optional and always reviewed before it changes anything.

## What works today

Uno execution (AVR8js), Raspberry Pi Python simulation, Nano and Mega compile, eight circuit parts (including an I2C character LCD and an SSD1306 OLED on the Uno), wiring check, signal analyzer with VCD export,
serial plotter, serial input, run history and comparison, challenges, an assistant with draft-verify-review, bundle export and import,
Wokwi `diagram.json` import and export, Studio settings, and an MCP server. See the [README](README.md).

## Known gaps

Found by using it, reading the code and comparing with the tools above. Roughly in order of how often a user will hit them.

1. **Peripheral buses.** The Uno has I2C with an LCD and an OLED; no I2C sensors (IMU, temperature, RTC) and no SPI yet, so sketches using most sensors cannot run in the simulator.
2. **Boards.** Nano and Mega only compile. ESP32 and Pico are not built or run, although the hardware reference pages cover them.
3. **Libraries.** Libraries are installed by hand. A build that fails on a missing header now names the library and gives its install command, but Studio does not install it.
4. **First build is slow.** A first compile can take minutes while the toolchain warms up; Studio shows elapsed time but cannot say what is happening.
5. **Hardware loop.** No flashing, and no live serial from a real board.
6. **Parts.** Eight parts and a logical (not physical) circuit. No breadboard, no custom parts, no current model.
7. **Sharing.** A bundle is a file; there is no link, no gallery and no classroom workspace.
8. **Access control.** No login. Safe on a private machine or behind a VPN, not on the open internet.
10. **Load time on slow networks.** Measured on a production build with Chromium throttled (single runs, so treat as indicative):
    Studio is about 1.4 MB over the wire (gzip), of which the code editor is about 0.9 MB. The editor is ready in about 0.9 s locally,
    2.4 s on a 9 Mbit / 80 ms link and 9 to 10 s on a 1.6 Mbit / 300 ms link (shared school wifi). A repeat visit on the slow link takes about 2.2 s.
    Simulator speed on a slow laptop has not been measured yet.

## Ranked backlog

The owner's wish list (December 2026), turned into work in the order that gives the most to the most people first.
Each item lists who it helps. Sizes are rough: S is a day or less, M a few days, L a sprint or more.

| # | Item | Helps | Size |
| --- | --- | --- | --- |
| 1 | ~~**GitHub Action** that runs `pnpm projectcraft run` on bundles in a pull request and posts the checks as a job summary.~~ Done: `action.yml`, `pnpm projectcraft batch` and `--summary`. | Developers, teachers grading by pull request | M |
| 2 | **Display examples and an end-to-end test** (examples and CI test done; lesson notes and catalog entries still to do): LCD and OLED starter examples with lesson notes, and a CI job that compiles them against the real `LiquidCrystal_I2C` and Adafruit SSD1306 libraries and checks the screen with `--expect-lcd`. | Learners, makers; proves the I2C models against real libraries | M |
| 3 | **Simulator speed and memory** (measurement, CI budget and the first fix done; see the handoff for numbers): a benchmark in CI (simulated seconds per real second for each template on the Uno and the Pi), a budget that fails CI on a large regression, then optimisation where it is slow. Trace memory is already capped at 10,000 events. | Everyone on a slow laptop; school machines | M |
| 4 | ~~**Cross-browser checks**: run the browser checks on Firefox and WebKit as well as Chromium.~~ Done: CI runs all three checks on Chrome, Firefox and WebKit. | Classrooms with Safari or Firefox | S |
| 5 | **I2C sensors**: a temperature and humidity sensor (BME280) and an IMU (MPU-6050) whose readings are set from the circuit, like the potentiometer. | Learners, R&D prototyping | L |
| 6 | **Teacher view**: a folder of student bundles graded by the runner into one table of which checks pass, exportable as CSV. | Teachers, professors | M |
| 7 | **Part graphics**: drawings that look like the real modules (LCD backpack, OLED, servo, potentiometer), keeping the logical view. | Learners recognising what is on their desk | M |
| 8 | **Assistant cost and quality**: measure tokens per task, cache stable context, and add a small set of recorded tasks that check the assistant's tool use does not get worse. | Anyone using the assistant; self-hosters paying for a model | M |
| 9 | **Boards**: compile for Raspberry Pi Pico and ESP32, then simulate. | Makers, IoT projects | L |
| 10 | **Hardware loop**: flash a real board and capture its serial output through Web Serial, where the browser supports it. | Everyone with a board | L |
| 11 | **User research**: a short in-app feedback link and a survey of students, researchers and teachers, so this list is re-ordered from what users say rather than guesses. | Everyone | S |
| 12 | **Hosting for groups**: optional accounts and per-user workspaces. | Schools and labs that host one copy | L |

Merging to `main` and any automatic merging of pull requests are the owner's decision; nothing here merges on its own.

## Sprints

Two-week sprints; each ends with something a person can use, a short written review and a changelog entry.
Items move when a sprint closes, not when they are started.

### Sprint 0 (done): Setup, settings and interchange
- Reliable setup on Windows, macOS and Linux across Python 3.12 to 3.14.
- Studio Settings, an Export menu and Wokwi `diagram.json` import and export.
- MCP server; issue forms; changelog; Dependabot.

### Sprint 1: Confidence in CI and first-run
- CI runs install, backend tests and frontend tests on Linux, macOS and Windows.
- Cut first-load time on slow networks. Measured on the files: almost all of the editor's 1.06 MB (gzip) is its core (0.94 MB) and stylesheet (0.10 MB); every language, Python and C++ included, already loads only when a file needs it, so dropping unused languages would save about 22 KB. The real options are a smaller editor build bundled with Studio (drop features Studio never shows), Brotli compression from a proxy (the Docker setup), or a lighter editor for phones. The page already shows before the editor arrives. Re-measure with the same throttled profiles above.
- First-run guide inside Studio (done): Setup in Studio Settings shows what is ready and what is missing (compiler, pinned core, Servo library, build sandbox), each gap with a command to copy. Studio does not run installs itself.
- Library prompts (done): when a build fails on a missing known library, Problems names it and offers the exact install command.

### Sprint 2: More of the circuit
- I2C (done): a 16x2 character LCD and an SSD1306 OLED, shown in the circuit view, checked by the wiring check and reported by the runner.
- I2C sensors next: a BME280-style temperature sensor and an MPU-6050 IMU with values set from the circuit, like the potentiometer.
- More parts: RGB LED, 7-segment display. Starter-kit sensors done: light, temperature (NTC), motion (PIR) and ultrasonic distance (HC-SR04), following Wokwi's modules.
- Wiring check understands the new parts.

### Sprint 3: Teaching
- Lessons that ship with checks (the Challenges mechanism), starting with ten for absolute beginners.
- A teacher view over exported bundles: a folder of student bundles, a table of which checks pass.
- Printable and shareable run reports.

### Sprint 4: Developers and automation
- A command-line runner (done: `pnpm projectcraft run`) that builds, simulates and checks a bundle without a browser, with exit codes for CI.
- GitHub Action that runs a bundle in the pull request.
- More MCP tools (done): run a simulation and return measurements (`run_project`), import and export bundles (`import_project`, `export_project`).

### Later, in no fixed order
- Pico and ESP32: compile first, then simulate.
- Flashing and real serial capture through the browser's Web Serial and WebUSB, where supported.
- Optional accounts for shared hosting, with per-user workspaces.
- Translations of the interface and lessons.

## How we decide and check quality

- **Every change** ships with a test, or says why it cannot. CI runs type-check, lint, unit tests, real-compiler tests, browser checks, accessibility (axe) and layout rules at five widths.
- **Claims match evidence.** A successful build or emulator run is not hardware validation, and the docs say so. No invented ratings, adoption or benchmarks.
- **Reviews.** After each sprint we write what shipped, what did not and what users told us, then re-order this page.
- **Feedback.** Bug reports ask for the output of `pnpm check:setup`, so most setup problems can be reproduced from the report.

## Contributing to the roadmap

Good first contributions: a starter example with a lesson note, a part model with its tests, a translation, a clearer error message, a failing-test bug report.
See [CONTRIBUTING.md](CONTRIBUTING.md).
