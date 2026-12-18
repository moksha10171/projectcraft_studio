# Contributing

ProjectCraft focuses on the embedded workflow: code editor, compiler checks,
wiring visualization and optional AI for Arduino, Raspberry Pi and IoT devices.
Read the [README](README.md), the [roadmap](ROADMAP.md) (who it is for and what is planned) and the
[code of conduct](CODE_OF_CONDUCT.md).

## Setup and checks

```bash
git clone https://github.com/moksha10171/projectcraft_studio.git
cd projectcraft_studio
corepack enable
pnpm install --frozen-lockfile
pnpm bootstrap      # backend environment, frontend/.env.local and a report of what is ready
pnpm dev
```

Use Node.js 22, pnpm 10.13.1 and Python 3.12 to 3.14. Linux, macOS and Windows are supported. Configure your own AI models only
when needed; regression tests do not require live credentials.

Before a pull request:

```bash
pnpm check     # type-check, lint, frontend tests and backend tests
pnpm build
```

[TESTING.md](TESTING.md) lists what each suite covers and the manual scenarios to walk through before a release.

Lint reports existing warnings while blocking errors; the ESLint config documents
the incremental adoption of newer React compiler rules. Do not add broad ignores
to hide new correctness failures. ESLint 9 is retained for compatibility with the
Next.js React/import plugins; test plugin compatibility before a major upgrade.

## Changes

- Branch from `main` and use concise commit messages describing the behavior.
- Add a line under Unreleased in `CHANGELOG.md` for anything a user would notice.
- Keep PRs focused. Describe the bug/feature, the result and checks actually run.
- Test provider selection and tool argument contracts when changing AI code.
- Check compiler exit status, not AI assertions, when claiming a build works.
- Describe which hardware and libraries you actually tested. Do not claim
  emulation or physical hardware validation from visual animation.
- Add real downloadable source for catalog examples. Do not invent ratings,
  popularity, benchmark results, URLs or community adoption.
- Keep `.env*`, keys, databases, uploads, virtualenvs, node_modules, build output,
  screenshots and local test reports out of commits. Source tests belong in Git.

## Interface rules

- Studio styles use the tokens at the top of `workbench.css`: corner radius 4, 8,
  12, 16 or pill; spacing on a 4px grid; text of 11px or larger.
- Labels, buttons, tabs and headings use Title Case. Descriptions are sentences.
- Text fields use the helpers in `frontend/lib/text.ts` (no leading or double
  spaces in names, no spaces in identifiers, errors shown next to the field).
- Destructive actions need a second press (`ConfirmButton`) or an obvious undo.
- Run `pnpm test:ui` and `pnpm test:a11y` after changing the interface.

## Adding an assistant tool

Tools live in `backend/app/agent/session.py`. Add an entry to `TOOLS` with a
description that says when to use it, its JSON input schema and whether it
writes, then implement `_<tool_name>` on `ProjectSession`. Read-only tools are
available in explain mode automatically. Tools must never change the saved
project: write tools edit the session draft, which is verified and staged for
review. Return specific `ERROR:` text the model can act on, and add a test in
`backend/tests/test_agent_loop.py` driven by the scripted provider there.
Tools that need the browser (the simulators run there) send a `client_request`
event through `session.outbox` and wait on `app/agent/bridge.py`; see
`RUN_SIMULATION` and its tests, which play the browser's part.
Provider calls belong in backend adapters, not UI components.

## Reporting issues

Use [GitHub Issues](https://github.com/moksha10171/projectcraft_studio/issues).
Include reproduction steps, OS, Node/Python versions and sanitized errors.
Follow [SECURITY.md](SECURITY.md) for private vulnerability reports.
