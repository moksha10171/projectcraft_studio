import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

// Reports what works on this machine and the exact command for anything missing. It changes nothing.
const root = new URL('../', import.meta.url)
const file = relative => fileURLToPath(new URL(relative, root))
const read = (command, args) => {
  const result = spawnSync(command, args, { encoding: 'utf8', timeout: 60_000 })
  return result.status === 0 ? result.stdout : null
}
// ./run.sh keeps its Arduino compiler in .tools/arduino-cli; the backend puts it on PATH the same way.
const tools = file('.tools/arduino-cli')
if (existsSync(tools)) process.env.PATH = `${tools}${path.delimiter}${process.env.PATH}`
const json = text => { try { return JSON.parse(text) } catch { return null } }

let blocked = false
const report = (ok, label, fix, required = false) => {
  console.log(`${ok ? 'ok     ' : required ? 'MISSING' : 'skip   '}  ${label}${ok || !fix ? '' : `\n         ${fix}`}`)
  if (!ok && required) blocked = true
}

console.log('Needed to start the Studio')
report(Number(process.versions.node.split('.')[0]) >= 22, `Node.js ${process.versions.node}`, 'Install Node.js 22 LTS.', true)
const python = file(process.platform === 'win32' ? 'backend/.venv/Scripts/python.exe' : 'backend/.venv/bin/python')
const venvVersion = existsSync(python) ? read(python, ['-c', 'import sys; print("%d.%d" % sys.version_info[:2])'])?.trim() : null
const [, minor] = (venvVersion || '0.0').split('.').map(Number)
report(minor >= 12 && minor <= 14, `Python ${venvVersion || '(none)'} in backend/.venv`, venvVersion ? 'Python 3.12 to 3.14 is needed. Delete backend/.venv, then run: pnpm setup:backend' : 'Run: pnpm setup:backend', true)
report(existsSync(python) && read(python, ['-c', 'import fastapi, uvicorn, httpx']) !== null, 'Backend dependencies', 'Run: pnpm setup:backend', true)

console.log('\nNeeded to build and run Arduino sketches (Raspberry Pi Python works without these)')
const hasCli = read('arduino-cli', ['version']) !== null
report(hasCli, 'arduino-cli on PATH', 'Install it: https://docs.arduino.cc/arduino-cli/installation/')
const platforms = hasCli ? json(read('arduino-cli', ['core', 'list', '--format', 'json'])) : null
const core = (platforms?.platforms ?? platforms ?? []).find?.(item => item.id === 'arduino:avr')
const coreVersion = core?.installed_version ?? core?.installed
report(coreVersion === '1.8.8', `arduino:avr core 1.8.8${coreVersion && coreVersion !== '1.8.8' ? ` (found ${coreVersion})` : ''}`, 'Run: arduino-cli core update-index && arduino-cli core install arduino:avr@1.8.8')
const libraries = hasCli ? json(read('arduino-cli', ['lib', 'list', '--format', 'json'])) : null
const servo = (libraries?.installed_libraries ?? libraries ?? []).find?.(item => (item.library ?? item).name === 'Servo')
report(!!servo, 'Servo library (used by the servo template)', 'Run: arduino-cli lib install "Servo@1.3.0"')

console.log('\nOptional')
let environment = ''
try { environment = readFileSync(file('frontend/.env.local'), 'utf8') } catch { /* Reported below. */ }
report(!!environment, 'frontend/.env.local', 'Run: pnpm env:init')
const hasKey = ['GEMINI_API_KEY', 'GROQ_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY'].some(name => process.env[name] || new RegExp(`^${name}=\\S+`, 'm').test(environment))
report(hasKey, 'Server AI key', 'Not required. Add a provider in Studio > Assistant, or set GEMINI_API_KEY, GROQ_API_KEY, OPENAI_API_KEY or ANTHROPIC_API_KEY in frontend/.env.local.')

// ./run.sh starts the Studio itself after this report, so it needs no closing hint.
if (!process.env.PROJECTCRAFT_LAUNCHER) console.log(blocked ? '\nFix the MISSING items, then run: pnpm dev' : '\nReady. Start with: pnpm dev, then open http://localhost:3000/studio')
process.exit(blocked ? 1 : 0)
