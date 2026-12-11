# Handoff

State of the work on branch `claude/pensive-noether-k3o31w` (5 commits ahead of `main`, no pull request opened) as of 2026-12-11.
Delete or update this file when the work is picked up.

## Done

| Commit | What |
| --- | --- |
| `fa296cb` | **Setup.** `scripts/backend.mjs` finds a supported Python (3.12 to 3.14 or `PROJECTCRAFT_PYTHON`), uses the `py` launcher on Windows, rebuilds a broken `.venv`, and also runs `--test` and `--mcp`. `check-setup` checks the venv's Python version and all four server AI keys. `BACKEND_URL` defaults to `127.0.0.1`. Telemetry and the generated `AGENTS.md` are off. Removed `format` and `analyze` scripts (tools not installed). pnpm no longer warns about esbuild. Added `.gitattributes` (LF, needed for the Dockerfile heredoc) and `.editorconfig`. |
| `7a1248b` | **Studio features.** Settings dialog (theme, font size, tab size, word wrap, minimap, default board, shortcuts). Export menu (bundle, Wokwi `diagram.json`, open file). Import of a Wokwi `diagram.json` with its `.ino` chosen alongside. New Project picks the Raspberry Pi when no compiler is installed and offers "Use Raspberry Pi Instead". Browser checks accept `PLAYWRIGHT_EXECUTABLE_PATH`. |
| `62f9012` | **MCP server** `backend/app/mcp_server.py` (`pnpm mcp`): list_boards, list_projects, get_project, create_project, write_file, build_project, check_wiring, list_runs. Python syntax errors now carry file, line and column. `pnpm test:backend` accepts test paths. |
| `3df523a` | **Project files.** Issue forms (bug, feature, board or part request, config with blank issues off), PR template, Dependabot, `CHANGELOG.md`, `ROADMAP.md`, a `portable` CI job (Linux with Python 3.14, macOS and Windows with 3.12), README Troubleshooting, MCP and Wokwi sections. **Correction:** `ROADMAP.md` was written under `docs/`, which `.gitignore` excludes (`/docs/*.md`, "internal notes remain local"), so it was missing from `3df523a` and `0baab06` even though their messages mention it. It now lives at the repo root, where the README, CONTRIBUTING and the feature form link to it. |
| `0baab06` | **Performance.** Content-hashed Monaco files get a one-year immutable cache. Measured load times recorded in the roadmap. |

Key new code: `frontend/features/project/wokwi.ts` (converter), `frontend/features/workspace/{settings.ts,SettingsDialog.tsx,ExportMenu.tsx}`, `backend/app/mcp_server.py`.

## What was checked

- `pnpm check` (type-check, lint, 62 frontend tests with 10 skipped, 137 backend tests with 13 skipped): passing. New tests: `frontend/tests/wokwi.test.ts` (6) and `backend/tests/test_mcp_server.py` (6).
- Fresh setup and recovery from a broken `.venv` on Linux with Python 3.13; `python 3.11` confirmed unable to parse the backend.
- Browser, by hand against a dev build: first-run flow, Raspberry Pi run, Settings changes applying to the editor, Export menu, Wokwi export then re-import with a sketch, mobile header.
- `pnpm test:a11y` (axe, no serious or critical findings) and `pnpm test:ui` (layout at 1440, 1024, 768, 390, 320 px, Title Case labels, keyboard order): passing after the New Project change. They were not re-run after the later commits, which touched only backend, config and docs.
- `pnpm mcp` driven over real stdio against a running backend, and from another working directory.
- Production build; load times measured with throttled Chromium (single runs).
- YAML of CI, Dependabot and issue forms parses.

## Not verified

- **CI has not run** on any of these commits. The `portable` job (Windows, macOS, Python 3.14) is the first real test of those platforms; Windows handling comes from reading the code. `pnpm test` on Windows relies on Node expanding the `tests/*.test.ts` glob.
- **Python 3.14** could not be downloaded here (the sandbox blocks `releases.astral.sh`).
- **Real Arduino builds and Uno firmware tests** skip locally (`downloads.arduino.cc` is blocked). CI covers them.
- **Issue forms and Dependabot** were validated only as YAML, not by GitHub. Labels `triage` and `hardware` may need creating.
- Wokwi import was tested against pin names read from Wokwi's docs source, not against files exported by Wokwi itself. The Raspberry Pi 4 has no Wokwi board, so Pi projects cannot be exported.
- Performance numbers are single runs; the cache change is a small gain (about 2.7 s to 2.2 s on a repeat visit, slow link).
- The MCP server was tested against this backend only, not through a real client such as Claude Code or Cursor.

## Next

In order (details in `ROADMAP.md`):

1. **First-load time:** load only the Monaco languages Studio uses (C++, Python, Markdown), show the page before the editor arrives, cache the Python runtime. Re-measure with the same throttled profiles (9 Mbit / 80 ms and 1.6 Mbit / 300 ms).
2. **First-run guide in Studio:** show what is ready or missing (compiler, core, libraries) with the exact fix, and offer the install command when a build fails on a known library.
3. **I2C devices:** character LCD and SSD1306 OLED models in the circuit view and wiring check.
4. **Command-line runner** (`projectcraft run`) that builds, simulates and checks a bundle with exit codes for CI.
5. More MCP tools (run a simulation, import and export bundles) once a runner exists.

Note: the feature form links to `blob/main/ROADMAP.md`, which only resolves once this branch is merged.

First thing to do when picking up: open a pull request from this branch (none exists), let CI run, and fix whatever the Windows and macOS jobs find.
