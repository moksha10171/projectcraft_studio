# Handoff

State of the work on branch `claude/pensive-noether-k3o31w` as of 2026-12-11. Pull request #1 passed all six CI jobs and was merged into `main` on 2026-12-11 (merge commit `081cedd`) at the owner's request. Pull request #10 (GitHub Action, button pull-up fix) passed all seven CI jobs and was merged on 2026-12-11 (`f22f960`). Work after that is on the same branch in pull request #15 (display examples), opened at the owner's request; all seven CI jobs passed on `732f91c`.
Delete or update this file when the work is picked up.

## Done

| Commit | What |
| --- | --- |
| `fa296cb` | **Setup.** `scripts/backend.mjs` finds a supported Python (3.12 to 3.14 or `PROJECTCRAFT_PYTHON`), uses the `py` launcher on Windows, rebuilds a broken `.venv`, and also runs `--test` and `--mcp`. `check-setup` checks the venv's Python version and all four server AI keys. `BACKEND_URL` defaults to `127.0.0.1`. Telemetry and the generated `AGENTS.md` are off. Removed `format` and `analyze` scripts (tools not installed). pnpm no longer warns about esbuild. Added `.gitattributes` (LF, needed for the Dockerfile heredoc) and `.editorconfig`. |
| `7a1248b` | **Studio features.** Settings dialog (theme, font size, tab size, word wrap, minimap, default board, shortcuts). Export menu (bundle, Wokwi `diagram.json`, open file). Import of a Wokwi `diagram.json` with its `.ino` chosen alongside. New Project picks the Raspberry Pi when no compiler is installed and offers "Use Raspberry Pi Instead". Browser checks accept `PLAYWRIGHT_EXECUTABLE_PATH`. |
| `62f9012` | **MCP server** `backend/app/mcp_server.py` (`pnpm mcp`): list_boards, list_projects, get_project, create_project, write_file, build_project, check_wiring, list_runs. Python syntax errors now carry file, line and column. `pnpm test:backend` accepts test paths. |
| `3df523a` | **Project files.** Issue forms (bug, feature, board or part request, config with blank issues off), PR template, Dependabot, `CHANGELOG.md`, `ROADMAP.md`, a `portable` CI job (Linux with Python 3.14, macOS and Windows with 3.12), README Troubleshooting, MCP and Wokwi sections. **Correction:** `ROADMAP.md` was written under `docs/`, which `.gitignore` excludes (`/docs/*.md`, "internal notes remain local"), so it was missing from `3df523a` and `0baab06` even though their messages mention it. It now lives at the repo root, where the README, CONTRIBUTING and the feature form link to it. |
| `0baab06` | **Performance.** Content-hashed Monaco files get a one-year immutable cache. Measured load times recorded in the roadmap. |
| `aca1957` | Moved `ROADMAP.md` to the repo root (see the correction above). |
| `c2e750d` | **Library hints.** `backend/app/services/libraries.py` maps about 20 common headers to their Library Manager names. A build that fails on a missing header gets a `fix` on its diagnostic: the install command for a known library, a `lib search` command for an unknown one, `core install` for a broken core, or "add the file" for a project header that was never added. Problems shows it with a Copy Command button (`DiagnosticFixHint.tsx`); MCP clients get it too. |
| `c4dc8dc` | **Command-line runner.** `pnpm projectcraft run <bundle or folder>` (`frontend/cli/`, `scripts/projectcraft.mjs`, `backend/app/cli_checks.py`, `scripts/backend.mjs --checks`). Builds and wiring-checks through the backend code without a server or database, runs the Uno firmware in avr8js in-process and Python in a confined child Node process (`frontend/cli/sandbox.ts`), then checks `--expect-serial` and `--challenge`. Exit 0, 1 or 2; `--json`, `--vcd`, `--press`, `--pot`. |
| `9b0b18c` | **MCP `run_project`.** Exports the saved project, runs it through the runner (`scripts/backend.mjs` passes its Node.js as `PROJECTCRAFT_NODE`) and returns checks, serial output and per-pin timing (frequency, period, duty), which the runner now also prints. Runs are not stored in Studio's run history. |
| `df9dc51` | **MCP bundles.** `export_project` writes a project's bundle to an absolute `.json` path (refuses to replace a file unless `overwrite` is set, writes through a temporary file); `import_project` creates a project from a bundle file or object, with the same 2 MB limit as Studio. Paths with leading or trailing spaces, relative paths and Wokwi files are refused with a clear message. |
| `c1135fa` | **Setup check.** `GET /api/workbench/setup` (`backend/app/services/setup_check.py`) reports the Raspberry Pi simulation, Arduino CLI, the pinned `arduino:avr` core (a different version is flagged, since builds refuse it), the Servo library and the build sandbox, each with a status and, for a gap, a command to copy. Studio Settings shows it first (`SetupSection.tsx`) with Check Again; the compiler notice has a Check Setup button, and a ready compiler clears it. Studio never runs the installs. `ui-check` drives the flow with mocked reports; `a11y-check` scans the dialog. |
| `2ce3b53` | **I2C, step 1.** `frontend/features/execution/i2c.ts`: the Uno engine now has avr8js's TWI peripheral with a bus (`I2CBus`), so `Wire` no longer hangs; an absent address gets a NACK. Display models: `Lcd1602` (HD44780 behind a PCF8574 at 0x27, as LiquidCrystal_I2C drives it: 4-bit init, clear, cursor, scrolling, custom characters) and `Ssd1306` (128x64 or 128x32 at 0x3C: command and data streams, horizontal, vertical and page addressing, remap, invert). `tests/i2c.test.ts` drives them with the libraries' byte sequences and with hand-assembled firmware that uses the TWI registers. Commits from here on are authored as Mokshagna, with no co-author line. |
| `50f891a` | **I2C, step 2: display parts.** Part kinds `lcd` (ports GND, VCC, SDA, SCL) and `oled` (GND, VCC, SCL, SDA) in the backend and frontend; the address goes in the part's value (0x27 and 0x3C by default; `128x32` in an OLED's value makes it 32 rows). `graph.ts displayWiring` says whether each display is on the bus (Uno only; SDA on A4, SCL on A5, power, no address clash) and `displaySpecs` gives the worker the ones that are. `sim.worker.ts` puts them on the bus and sends a display snapshot only when one changes. `PartVisuals.tsx DisplayScreen` draws the LCD characters and the OLED pixels (`oledPath`, runs of lit pixels) inside the part; an unwired display shows how to wire it. Wiring check (`wiring.py display_findings`): `i2c-pins`, `i2c-unpowered`, `i2c-address-clash`, and `i2c-address` when `LiquidCrystal_I2C lcd(0x3F, …)` or `display.begin(SSD1306_SWITCHCAPVCC, ADDR)` (through a `#define` or const) names another address. Runner and MCP `run_project` report each display (`displays`) and `--expect-lcd` / `expect_lcd` checks LCD text; the assistant's RUN_SIMULATION gets the display text. Wokwi: `wokwi-lcd1602` with `pins: i2c` and `board-ssd1306`, with `i2cAddress`; a parallel LCD is listed as skipped. `ui-check` adds both parts and scans the circuit. |
| `4848399` | **Ranked backlog** in `ROADMAP.md` from the owner's wish list. |
| after the merge | **GitHub Action** (`action.yml`): installs ProjectCraft (pnpm 10.13.1 through `npm exec`), runs `scripts/backend.mjs --setup`, installs Arduino CLI 1.5.1 (checksum checked, Linux x64 only), the AVR core and any `libraries`, then runs `pnpm projectcraft batch` on the `projects` input and appends the report to `$GITHUB_STEP_SUMMARY`; output `result`. `frontend/cli/batch.ts` splits each line into arguments without a shell; `frontend/cli/markdown.ts` writes the summary and escapes project text (HTML, pipes, code fences). `.github/workflows/projects.yml` runs the action on the four examples. |
| `8621c33` | **Pull-ups in the Uno simulation.** An input with its pull-up on (`INPUT_PULLUP`) reads HIGH until a part drives it, as on the chip; before, it read LOW, so the button example printed "Pressed" with nothing pressed. `avr-engine.ts` keeps a set of driven pins. |
| after `f22f960` | **Display examples.** `examples/arduino-lcd-hello` and `examples/arduino-oled-hello`, each a Wokwi folder with `sketch.ino` and `diagram.json`. The runner reads a folder's `diagram.json` (board and circuit through `wokwi.ts`; `--board` must match; unsupported parts are listed in notes). `--expect-display <id>` (MCP `expect_display`) fails unless that LCD or OLED is on and shows something at the end. `projects.yml` installs `LiquidCrystal I2C@1.1.2` and `Adafruit SSD1306@2.5.18` and runs both examples, so the display models are checked against the real libraries. |

Key new code: `frontend/features/project/wokwi.ts` (converter), `frontend/features/workspace/{settings.ts,SettingsDialog.tsx,ExportMenu.tsx}`, `backend/app/mcp_server.py`.

## What was checked

Second session (2026-12-11):
- `pnpm check` after each commit: 80 frontend tests (70 pass, 10 skipped), 148 backend tests (13 skipped). `pnpm build` passes.
- New tests: `backend/tests/test_libraries.py` (7), `backend/tests/test_cli_checks.py` (4), `frontend/tests/cli.test.ts` (8). The runner tests drive the Uno emulator with a hand-assembled firmware, run real Python through the confined process, and try seven ways out of the Python sandbox (Function constructor, `pyodide_js`, `run_js`, HTTP, sockets, a host file, environment variables); all are blocked.
- The runner by hand: passing and failing Pi scripts, a challenge, a VCD file, JSON output, a sketch with no compiler installed (exit 2), Mega (simulation skipped), and bad options (exit 2 with a message).

First session:

- `pnpm check` (type-check, lint, 62 frontend tests with 10 skipped, 137 backend tests with 13 skipped): passing. New tests: `frontend/tests/wokwi.test.ts` (6) and `backend/tests/test_mcp_server.py` (6).
- Fresh setup and recovery from a broken `.venv` on Linux with Python 3.13; `python 3.11` confirmed unable to parse the backend.
- Browser, by hand against a dev build: first-run flow, Raspberry Pi run, Settings changes applying to the editor, Export menu, Wokwi export then re-import with a sketch, mobile header.
- `pnpm test:a11y` (axe, no serious or critical findings) and `pnpm test:ui` (layout at 1440, 1024, 768, 390, 320 px, Title Case labels, keyboard order): passing after the New Project change. They were not re-run after the later commits, which touched only backend, config and docs.
- `pnpm mcp` driven over real stdio against a running backend, and from another working directory.
- Production build; load times measured with throttled Chromium (single runs).
- YAML of CI, Dependabot and issue forms parses.

## CI on the pull request

The first CI run found three problems, now fixed: the runner's confined Python could not start on macOS (its temp folder is a symlink and Node's permission model compares real paths); a sandbox test did not allow a venv's base installation on Python 3.14; and the browser smoke test still pressed Export as a button after it became a menu. The browser test also timed out once waiting for the build that Ctrl/⌘ + Enter starts; it now waits until the edit shows as unbuilt before pressing the shortcut and reports focus and status if no build is asked for, and it passed on the next run. All six jobs (frontend, backend with real Arduino builds and browser checks, containers, and Linux Python 3.14, macOS and Windows) pass on `24882b8`, `9b0b18c` and `c1135fa`.

## Not verified

- **The display examples on a computer.** They were not compiled here (no Arduino CLI; downloads.arduino.cc is blocked in this environment), but CI's `examples` job on pull request #15 built both with `LiquidCrystal I2C@1.1.2` and `Adafruit SSD1306@2.5.18` and ran them: the LCD showed "Hello, world!" and "Uptime: 1 s", and the OLED drew its frame and text. Adafruit SSD1306 pulls in Adafruit GFX and BusIO, which install unpinned (CI got GFX 2.0.0 and BusIO 1.17.4).

- **The Setup section in the browser.** Type-check, lint, unit tests and the build pass, and the browser checks now cover it, but it was not looked at here (no Chromium). CI's backend job runs those checks.
- **The LCD and OLED with real libraries.** The models follow the byte sequences of `LiquidCrystal_I2C` and Adafruit SSD1306 (as read from their sources) and pass hand-made firmware through the TWI registers, but no sketch compiled against those libraries was run here (no toolchain). Worth a CI end-to-end test once the fixtures install the two libraries. The screens were not looked at in a browser either; `ui-check` covers that they draw.
- **The library hint in the browser.** The Problems panel change passed type-check, lint and the build but was not looked at: Chromium could not be downloaded here, so `pnpm test:a11y` and `pnpm test:ui` were not run on it.
- **The runner's Uno path with real firmware.** Only a hand-made hex was run; `arduino-cli` and the AVR core could not be downloaded here. The Arduino examples need CI or a machine with the toolchain.
- **The runner's command on Windows and macOS.** CI runs its tests there (they pass), but `pnpm projectcraft run` itself was only run by hand on Linux.

- **Issue forms and Dependabot** were validated only as YAML, not by GitHub. Labels `triage` and `hardware` may need creating.
- Wokwi import was tested against pin names read from Wokwi's docs source, not against files exported by Wokwi itself. The Raspberry Pi 4 has no Wokwi board, so Pi projects cannot be exported.
- Performance numbers are single runs; the cache change is a small gain (about 2.7 s to 2.2 s on a repeat visit, slow link).
- The MCP server was tested against this backend only, not through a real client such as Claude Code or Cursor.

## Next

In order (details in `ROADMAP.md`):

1. ~~Command-line runner~~ and ~~library install hints~~: done (see above).
2. **First-load time:** the planned fix does not pay. Of the editor's 1.06 MB (gzip), the core is 0.94 MB and the stylesheet 0.10 MB; languages already load only when used, so trimming them saves about 22 KB. Options with real gains: a smaller Monaco build bundled with Studio, Brotli from a proxy, or a lighter editor on phones. All need a browser to measure (Chromium could not be downloaded here), so this waits for a machine that has one.
3. ~~First-run guide in Studio~~: done (Setup in Studio Settings, see above).
4. ~~I2C devices~~: LCD and OLED done (see above). Next on this line: I2C sensors (temperature, IMU) with values set from the circuit, and a starter template for the LCD once the CI fixtures install `LiquidCrystal_I2C`.
5. ~~More MCP tools~~: done (`run_project`, `export_project`, `import_project`).
6. ~~GitHub Action~~: done (see above). The rest of the work is the ranked backlog in `ROADMAP.md`; item 2 (display examples tested against the real libraries) passed CI in pull request #15; item 3 (simulator speed and memory) is next.

Labels `triage` and `hardware`, used by the issue forms, do not exist in the repository (checked through the API); create them or drop them from the forms.

First thing to do when picking up: check whether a pull request is open for the work after the merge, and its CI. Opening and merging pull requests is the owner's decision.
