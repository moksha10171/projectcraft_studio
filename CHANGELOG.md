# Changelog

All notable changes to ProjectCraft Studio. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
The project is pre-1.0: minor versions may change behaviour, and each such change is listed here.

## Unreleased

### Added
- Studio Settings: color theme, editor font size, tab size, word wrap, minimap, default board and a shortcut reference.
- Export menu with three choices: ProjectCraft bundle, Wokwi `diagram.json` (Arduino boards) or the open file.
- Import of a Wokwi `diagram.json`, with its `.ino` chosen alongside. Parts and connections Studio cannot model are listed.
- MCP server (`pnpm mcp`) so AI coding agents can list, read, edit, build, wiring-check and simulate projects. `run_project` returns the checks, serial output and pin timing of a simulated run; `export_project` and `import_project` save and open bundle files.
- Issue forms for bugs, features and board or part requests; Dependabot; a changelog and a roadmap.
- A build that fails on a missing header now says which library provides it and shows the exact `arduino-cli lib install` command, with a Copy Command button in Problems. Unknown headers get a Library Manager search command; a project header that was never added and a broken core are told apart from a missing library. MCP clients receive the same fix with each diagnostic.
- Setup check in Studio Settings: whether the Arduino compiler, the pinned AVR core, the Servo library and the build sandbox are ready, with the exact command to copy for each gap and Check Again after an install. The "Arduino compiler not found" notice has a Check Setup button.
- Command-line runner: `pnpm projectcraft run <bundle | folder>` builds a project with the real toolchain, checks its wiring, runs it in the Uno emulator or the Raspberry Pi Python simulation, and checks expected serial output (`--expect-serial`) and challenges (`--challenge`). It can hold buttons, set potentiometers, write a VCD file and print JSON, and it reports the measured frequency and duty of every pin that changed. Exit status 0 means every check passed, 1 that one failed, 2 that the project could not be run, so it fits in CI.

### Changed
- New Project preselects the Raspberry Pi when no Arduino compiler is installed, and offers a one-click switch.
- Python syntax errors carry file, line and column, so Studio marks the line and Problems jumps to it.
- `pnpm test:backend` accepts test paths. `pnpm check` runs type-check, lint and both test suites.

### Performance
- The code editor's content-hashed files are cached for a year, so repeat visits no longer revalidate each of them. On a throttled 1.6 Mbit / 300 ms link a repeat visit measured about 2.2 s against 2.7 s before.

### Fixed
- A Uno sketch that uses `Wire` (I2C) no longer stops forever at its first transfer in the simulator: the TWI peripheral is now emulated, and an address with no device is not acknowledged, as on real hardware.
- Setup finds a supported Python (3.12 to 3.14) instead of whichever `python3` is first, rebuilds a broken virtual environment and explains what to install. Python 3.11 is refused with a clear message because the backend cannot parse on it.
- Backend tests and scripts run on Windows. `.gitattributes` keeps LF line endings so the Docker build works from a Windows checkout.
- The backend address defaults to `127.0.0.1`, where it listens.
- `pnpm install` no longer warns about ignored build scripts; the unused `format` and `analyze` scripts are gone.
- VCD files from a Raspberry Pi run no longer say they were recorded by the Uno emulator.
- Next.js telemetry is off by default and `next dev` no longer writes `AGENTS.md` into the source tree.
