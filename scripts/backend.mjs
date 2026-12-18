// Creates and runs the Python backend's virtual environment on Linux, macOS and Windows.
//   node scripts/backend.mjs            start the API with auto-reload (pnpm dev:backend)
//   node scripts/backend.mjs --serve    start the API without auto-reload (./run.sh --production)
//   node scripts/backend.mjs --setup    create backend/.venv and install dependencies (pnpm setup:backend)
//   node scripts/backend.mjs --test     run the backend tests (pnpm test:backend)
//   node scripts/backend.mjs --mcp      run the MCP server for AI coding agents (pnpm mcp)
//   node scripts/backend.mjs --checks   build and wiring-check a bundle read on stdin (used by pnpm projectcraft)
import { spawnSync, spawn } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const cwd = fileURLToPath(new URL('../backend', import.meta.url))
const windows = process.platform === 'win32'
const python = path.join(cwd, '.venv', windows ? 'Scripts/python.exe' : 'bin/python')
// Kept in step with the README and the CI matrix. 3.11 cannot parse the backend (PEP 701 f-strings).
const MIN = [3, 12], MAX = [3, 14]

const mode = process.argv.find(argument => ['--setup', '--serve', '--test', '--mcp', '--checks'].includes(argument))
// The Arduino compiler that ./run.sh keeps inside this checkout, found by builds the same way as one on PATH.
const tools = fileURLToPath(new URL('../.tools/arduino-cli', import.meta.url))
if (existsSync(tools)) process.env.PATH = `${tools}${path.delimiter}${process.env.PATH}`
// The MCP server and the checks write JSON on stdout, so in those modes everything else goes to stderr.
const machine = mode === '--mcp' || mode === '--checks'
const stdio = machine ? ['ignore', 2, 2] : 'inherit'
if (machine) console.log = console.error

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd, stdio, ...options })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status || 1)
}

/** "3.12" for an interpreter that runs, otherwise null. */
function versionOf(command, args = []) {
  const result = spawnSync(command, [...args, '-c', 'import sys; print("%d.%d" % sys.version_info[:2])'], { encoding: 'utf8', timeout: 20_000 })
  return result.status === 0 ? result.stdout.trim() : null
}
const supported = version => {
  if (!version) return false
  const [major, minor] = version.split('.').map(Number)
  return major === 3 && minor >= MIN[1] && minor <= MAX[1]
}

/**
 * The first supported interpreter. PROJECTCRAFT_PYTHON wins; then specific versions, so a machine whose
 * `python3` is too old or too new still works when a suitable one is installed. On Windows, `python` can be
 * the Microsoft Store placeholder, which prints nothing useful, so the `py` launcher is tried first.
 */
function findPython() {
  const candidates = []
  if (process.env.PROJECTCRAFT_PYTHON) candidates.push([process.env.PROJECTCRAFT_PYTHON, []])
  for (let minor = MAX[1]; minor >= MIN[1]; minor--) {
    if (windows) candidates.push(['py', [`-3.${minor}`]])
    else candidates.push([`python3.${minor}`, []])
  }
  candidates.push(...(windows ? [['python', []], ['python3', []]] : [['python3', []], ['python', []]]))
  const seen = []
  for (const [command, args] of candidates) {
    const version = versionOf(command, args)
    if (version) seen.push(`${[command, ...args].join(' ')} → ${version}`)
    if (supported(version)) return { command, args, version }
  }
  console.error(`ProjectCraft needs Python ${MIN.join('.')} to ${MAX.join('.')} for its backend.`)
  console.error(seen.length ? `Found: ${seen.join(', ')}` : 'No Python interpreter was found on PATH.')
  console.error(windows
    ? 'Install Python 3.12 from https://www.python.org/downloads/ (tick "Add python.exe to PATH"), then run: pnpm setup:backend'
    : process.platform === 'darwin'
      ? 'Install it with Homebrew (brew install python@3.12) or from https://www.python.org/downloads/, then run: pnpm setup:backend'
      : 'Install python3.12 and python3.12-venv with your package manager, then run: pnpm setup:backend')
  console.error('Or point PROJECTCRAFT_PYTHON at a suitable interpreter.')
  process.exit(1)
}

function ensureEnvironment() {
  const current = existsSync(python) ? versionOf(python) : null
  if (supported(current)) return
  if (existsSync(path.join(cwd, '.venv'))) {
    // A virtual environment from an interpreter that was removed or upgraded no longer starts.
    console.log(current ? `Replacing backend/.venv (Python ${current} is not supported).` : 'Replacing a broken backend/.venv.')
    rmSync(path.join(cwd, '.venv'), { recursive: true, force: true })
  }
  const found = findPython()
  console.log(`Creating backend/.venv with Python ${found.version}`)
  const created = spawnSync(found.command, [...found.args, '-m', 'venv', '.venv'], { cwd, stdio })
  if (created.status !== 0) {
    if (process.platform === 'linux') console.error('Creating the environment failed. On Debian and Ubuntu, install the venv module: sudo apt install python3-venv (or python3.12-venv).')
    process.exit(created.status || 1)
  }
  return true
}

const created = ensureEnvironment()
const needsInstall = created || spawnSync(python, ['-c', 'import fastapi, uvicorn, httpx'], { cwd }).status !== 0

if (mode === '--setup' || needsInstall) {
  if (mode !== '--setup') console.log('Installing backend dependencies (first start)…')
  run(python, ['-m', 'pip', 'install', '--disable-pip-version-check', '-r', mode === '--setup' || mode === '--test' ? 'requirements-dev.txt' : 'requirements.txt'])
  if (mode === '--setup') process.exit(0)
}

if (mode === '--test') {
  // Run from the repository root so pytest.ini and the paths in it apply.
  const extra = process.argv.slice(process.argv.indexOf('--test') + 1)
  // Paths given (pnpm test:backend backend/tests/test_api.py) replace the whole suite.
  run(python, ['-m', 'pytest', ...(extra.some(a => !a.startsWith('-')) ? [] : ['backend/tests']), '-q', ...extra], { cwd: path.dirname(cwd) })
  process.exit(0)
}

const args = mode === '--mcp'
  ? ['-m', 'app.mcp_server', ...process.argv.slice(process.argv.indexOf('--mcp') + 1)]
  : mode === '--checks'
    ? ['-m', 'app.cli_checks']
    : ['-m', 'uvicorn', 'app.main:app', ...(mode === '--serve' ? [] : ['--reload']), '--host', '127.0.0.1', '--port', '8000']
// The MCP server's run_project tool starts the command-line runner with this same Node.js.
const child = spawn(python, args, { cwd, stdio: 'inherit', env: { ...process.env, PROJECTCRAFT_NODE: process.execPath } })
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
child.on('exit', code => process.exit(code ?? 0))
