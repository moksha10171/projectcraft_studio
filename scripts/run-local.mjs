// Sets up and starts ProjectCraft on this computer with one command, on Linux, macOS and Windows.
// Started by ./run.sh or run.cmd; each step is skipped when it is already done, so the same command
// also starts the Studio every later time.
//   --production     build the Studio once and serve it without auto-reload (faster pages)
//   --skip-arduino   don't download the Arduino compiler (Raspberry Pi projects still work)
//   --setup-only     set everything up and stop without starting
//   --no-open        don't open the browser
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = fileURLToPath(new URL('..', import.meta.url))
const at = (...parts) => path.join(root, ...parts)
const windows = process.platform === 'win32'
const flags = new Set(process.argv.slice(2))
const STUDIO = 'http://localhost:3000/studio'
const AVR_CORE = '1.8.8', SERVO = '1.3.0'
let stopping = false

if (flags.has('--help') || flags.has('-h')) {
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\nimport')[0].replace(/^\/\/ ?/gm, ''))
  process.exit(0)
}
const unknown = [...flags].filter(flag => !['--production', '--skip-arduino', '--setup-only', '--no-open'].includes(flag))
if (unknown.length) fail(`Unknown option ${unknown.join(' ')}. Run with --help to see the options.`)

function step(text) { console.log(`\n▸ ${text}`) }
function fail(text) {
  console.error(`\n✗ ${text}`)
  process.exit(1)
}
/**
 * Runs a program from the repository root. On Windows, pnpm, npx and corepack are .cmd files that only start
 * through a shell, so those are given to it as one command line (their arguments never contain spaces).
 */
function spawnArgs(command, args, options) {
  const shell = options.shell ?? (windows && !command.endsWith('.exe'))
  return shell ? [[command, ...args].join(' '), [], { cwd: root, ...options, shell: true }] : [command, args, { cwd: root, ...options, shell: false }]
}
/** Exit code of a program whose messages go straight to the terminal. */
function run(command, args, options = {}) {
  const result = spawnSync(...spawnArgs(command, args, { stdio: 'inherit', ...options }))
  return result.error ? 1 : result.status ?? 1
}
/** What a program printed, or null if it failed. */
function output(command, args, options = {}) {
  const result = spawnSync(...spawnArgs(command, args, { encoding: 'utf8', timeout: 120_000, ...options }))
  return result.status === 0 ? result.stdout.trim() : null
}
const newer = (file, than) => existsSync(file) && (!existsSync(than) || statSync(file).mtimeMs > statSync(than).mtimeMs)

// 1. Node.js. run.sh and run.cmd check this before starting Node, so this only catches `node scripts/run-local.mjs`.
const major = Number(process.versions.node.split('.')[0])
if (major < 22) fail(`ProjectCraft needs Node.js 22 or newer, and this is ${process.versions.node}. Install it from https://nodejs.org/`)

// 2. pnpm, at the version package.json names. Corepack ships with Node.js 22 to 24; npx covers newer ones.
step('Checking pnpm')
const pnpmVersion = JSON.parse(readFileSync(at('package.json'), 'utf8')).packageManager.split('@')[1]
const env = { ...process.env, COREPACK_ENABLE_DOWNLOAD_PROMPT: '0', NEXT_TELEMETRY_DISABLED: process.env.NEXT_TELEMETRY_DISABLED ?? '1' }
const pnpm = [['pnpm', []], ['corepack', ['pnpm']], ['npx', ['--yes', `pnpm@${pnpmVersion}`]]].find(([command, args]) =>
  output(command, [...args, '--version'], { env })?.split('\n').pop().startsWith(`${pnpmVersion.split('.')[0]}.`))
if (!pnpm) fail(`Could not run pnpm ${pnpmVersion}. Check your internet connection, or install it: npm install -g pnpm@${pnpmVersion}`)
const runPnpm = args => run(pnpm[0], [...pnpm[1], ...args], { env })
console.log(`Using ${[pnpm[0], ...pnpm[1]].join(' ')} ${output(pnpm[0], [...pnpm[1], '--version'], { env })?.split('\n').pop()}`)

// 3. JavaScript packages, when the lockfile changed since the last install.
if (!existsSync(at('frontend', 'node_modules')) || newer(at('pnpm-lock.yaml'), at('node_modules', '.modules.yaml'))) {
  step('Installing the Studio packages (the first time takes a few minutes)')
  if (runPnpm(['install', '--frozen-lockfile'])) fail('Installing packages failed. The messages above say why.')
} else console.log('Studio packages are up to date')

// 4. Python backend: backend.mjs finds Python 3.12 to 3.14, makes backend/.venv and installs its packages.
// The stamp file records the last install, so a changed requirements file installs again.
const python = at('backend', '.venv', windows ? 'Scripts/python.exe' : 'bin/python')
const stamp = at('backend', '.venv', '.projectcraft-installed')
const backendReady = existsSync(python) && spawnSync(python, ['-c', 'import fastapi, uvicorn, httpx']).status === 0
  && existsSync(stamp) && !['requirements.txt', 'requirements-dev.txt'].some(file => newer(at('backend', file), stamp))
if (!backendReady) {
  step('Setting up the Python backend')
  if (run(process.execPath, [at('scripts', 'backend.mjs'), '--setup'])) fail('The backend could not be set up. Fix what the messages above say, then run this again.')
  writeFileSync(stamp, `${new Date().toISOString()}\n`)
} else console.log('Python backend is ready')

// 5. Settings file.
run(process.execPath, [at('scripts', 'init-env.mjs')])

// 6. Arduino compiler, kept inside this folder in .tools/arduino-cli unless one is already installed.
if (!flags.has('--skip-arduino')) setUpArduino()

// 7. Summary of what works on this machine.
step('Checking the setup')
if (run(process.execPath, [at('scripts', 'check-setup.mjs')], { env: { ...env, PROJECTCRAFT_LAUNCHER: '1' } })) fail('Something needed to start is missing (marked MISSING above).')
if (flags.has('--setup-only')) {
  console.log('\nSetup is done. Start ProjectCraft any time with the same command.')
  process.exit(0)
}
await start()

function setUpArduino() {
  step('Setting up the Arduino compiler')
  const local = at('.tools', 'arduino-cli', windows ? 'arduino-cli.exe' : 'arduino-cli')
  let cli = existsSync(local) ? local : output('arduino-cli', ['version'], { shell: false }) !== null ? 'arduino-cli' : null
  if (!cli) {
    if (run(python, ['-I', at('scripts', 'install-arduino-cli.py')])) {
      console.log('Skipping the Arduino compiler. Raspberry Pi projects still work; run this again to retry.')
      return
    }
    cli = local
  }
  const arduino = args => run(cli, args, { shell: false })
  const list = args => { try { return JSON.parse(output(cli, [...args, '--format', 'json'], { shell: false }) ?? 'null') } catch { return null } }
  const platforms = list(['core', 'list'])
  const core = (platforms?.platforms ?? platforms ?? []).find?.(item => item.id === 'arduino:avr')
  if ((core?.installed_version ?? core?.installed) !== AVR_CORE) {
    console.log(`Installing the Arduino Uno board support (arduino:avr ${AVR_CORE})`)
    if (arduino(['core', 'update-index']) || arduino(['core', 'install', `arduino:avr@${AVR_CORE}`])) {
      console.log('The Uno board support did not install. Raspberry Pi projects still work; run this again to retry.')
      return
    }
  }
  const libraries = list(['lib', 'list'])
  const servo = (libraries?.installed_libraries ?? libraries ?? []).find?.(item => (item.library ?? item).name === 'Servo')
  if (!servo && arduino(['lib', 'install', `Servo@${SERVO}`])) console.log('The Servo library did not install; only the servo template needs it.')
  console.log('Arduino compiler is ready')
}

function portFree(port) {
  return new Promise(resolve => {
    const server = createServer().once('error', () => resolve(false)).once('listening', () => server.close(() => resolve(true)))
    server.listen(port, '127.0.0.1')
  })
}

/** Runs one server with its name in front of each line, and stops everything when it exits. */
function serve(name, args, children) {
  const child = spawn(process.execPath, args, { cwd: root, env: { ...env, FORCE_COLOR: '1' }, stdio: ['ignore', 'pipe', 'pipe'] })
  for (const stream of [child.stdout, child.stderr]) {
    createInterface({ input: stream }).on('line', line => console.log(`[${name}] ${line}`))
  }
  child.on('exit', code => {
    if (stopping) return
    stopping = true
    console.error(`\n✗ The ${name} stopped${code ? ` (exit code ${code})` : ''}. Its messages above say why.`)
    for (const other of children) other.kill()
    process.exit(code || 1)
  })
  children.push(child)
}

async function start() {
  for (const [port, what] of [[3000, 'Studio'], [8000, 'backend']]) {
    if (!(await portFree(port))) fail(`Port ${port}, which the ${what} uses, is busy. ProjectCraft may already be running at ${STUDIO}; otherwise close the program using port ${port}.`)
  }
  const production = flags.has('--production')
  if (production) {
    step('Building the Studio (a few minutes)')
    if (runPnpm(['--dir', 'frontend', 'build'])) fail('The Studio build failed. The messages above say why.')
  } else run(process.execPath, [at('scripts', 'monaco-assets.mjs')])
  step(`Starting ProjectCraft${production ? '' : ' (the first page load compiles the Studio, so it takes a little longer)'}`)
  const children = []
  serve('backend', [at('scripts', 'backend.mjs'), ...(production ? ['--serve'] : [])], children)
  serve('studio', [at('scripts', 'frontend.mjs'), production ? 'start' : 'dev'], children)
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
    stopping = true
    for (const child of children) child.kill(signal)
    process.exit(0)
  })
  // Loading the page once also compiles it in development, so the browser opens on a ready Studio.
  const answers = async url => (await fetch(url, { signal: AbortSignal.timeout(120_000) })).ok
  for (let tries = 0; tries < 180 && !stopping; tries++) {
    try {
      if (await answers('http://127.0.0.1:8000/api/health') && await answers('http://127.0.0.1:3000/studio')) {
        console.log(`\n✓ ProjectCraft is running at ${STUDIO}\n  Press Ctrl+C to stop it.\n`)
        if (!flags.has('--no-open')) openBrowser()
        return
      }
    } catch { /* Not listening yet. */ }
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
}

function openBrowser() {
  const [command, args] = windows ? ['cmd', ['/c', 'start', '', STUDIO]] : process.platform === 'darwin' ? ['open', [STUDIO]] : ['xdg-open', [STUDIO]]
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => console.log(`Open ${STUDIO} in your browser.`)).unref()
}
