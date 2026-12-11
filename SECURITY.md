# Security policy

Security fixes target `main`; there are no independently supported release lines.

## Trust model

ProjectCraft is a self-hosted, single-user workbench without built-in login. Both
servers listen on this machine only (`127.0.0.1`). To serve other machines, set
`PROJECTCRAFT_HOST=0.0.0.0` for the web server and put an authenticated TLS reverse
proxy or VPN in front: anyone who can reach the API can open workspaces and use
server-configured AI credits.

What the application defends against even on a private machine:

- **Hostile web pages.** The backend refuses requests whose `Host` or
  `X-Forwarded-Host` is not `localhost`, an IP address or a name you configured
  (DNS rebinding), and refuses writes that the browser marks cross-site. Serving
  under your own domain needs `PROJECTCRAFT_ALLOWED_HOSTS=studio.example.com`
  (comma separated). Bodies over 20 MB are refused. The page's Content Security
  Policy allows no framing, no plug-ins and no connections to other sites.
- **Hostile sketches.** The compiler can be told to read any file a sketch names
  (`#include "/path"`, `.incbin`), so on Linux it runs under Landlock: it can read
  the toolchain and its own build folder, write only its build folder, open no
  network connections, and does not receive the server's environment (so no API
  keys). `GET /api/compile/info` reports `sandbox: landlock` or `source-checks`.
  Without Landlock (older kernels, macOS, Windows) only a weaker source check
  runs, which rejects the obvious file-reading forms; do not compile code you do
  not trust there. `PROJECTCRAFT_COMPILER_SANDBOX=off` disables confinement,
  and `PROJECTCRAFT_COMPILER_READ_PATHS` (path-separated) grants it extra read
  access, for example a toolchain in an unusual place.
- **Hostile Python.** Scripts run in a browser worker. After the interpreter has
  loaded, `fetch`, `XMLHttpRequest`, `WebSocket`, nested workers, `indexedDB`,
  caches and similar are removed, so a script cannot call this application's API.
  The command-line runner runs Python in a separate Node process started with
  Node's permission model (it may read only its own script and the Python runtime,
  and may not start processes, load add-ons or use workers),
  `--disallow-code-generation-from-strings`, and an empty environment. The
  JavaScript bridge and network APIs are removed before the script starts.
  Node 22's permission model does not restrict network access, so do not run
  untrusted bundles on a machine whose local network you need to protect.
- **Provider addresses.** Hosted providers always use their official address, so a
  request cannot redirect a server-held key. A custom provider may point at a local
  or LAN model server but not at cloud metadata or link-local addresses. Web
  search fetches only public addresses and follows at most three redirects.
- **Assistant output.** The assistant drafts edits that you review before they are
  applied; chat text is rendered without raw HTML or images.

API keys live in server environment variables or browser localStorage. Browser
keys are sent to the instance backend and then the selected provider, and are
never written to logs. Prompts and source code are sent to that provider during AI
use. Never use `NEXT_PUBLIC_*` variables for credentials.

Workspace records use SQLite. Runtime files, credentials and local validation
reports are ignored by Git and Docker build contexts. There is no built-in
authentication or quota enforcement. No analytics integration is enabled.

## Reporting a vulnerability

Contact the maintainer at **moksha10171@gmail.com** with reproduction steps,
affected commit and sanitized logs. Do not include keys or private workspace
contents. Avoid public issues containing exploit details or secrets. GitHub's
private reporting feature may also be used if enabled for this repository.
There is no guaranteed response-time SLA.

## Credentials and backups

Rotate exposed provider keys, remove them from browser storage and environment
files, and restart the backend. Keep database/attachment backups private. See
[deployment](README.md) for SQLite backup guidance.
