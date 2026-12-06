// Runs the Next.js server on this machine only, like the backend. Studio has no login, so serving other
// machines is an explicit choice: PROJECTCRAFT_HOST=0.0.0.0.
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const cwd = fileURLToPath(new URL('../frontend', import.meta.url))
const next = createRequire(new URL('../frontend/package.json', import.meta.url)).resolve('next/dist/bin/next')
const [mode, ...rest] = process.argv.slice(2)
const hostGiven = rest.some(argument => /^(-H|--hostname)/.test(argument))
const host = hostGiven ? [] : ['-H', process.env.PROJECTCRAFT_HOST || '127.0.0.1']
const child = spawn(process.execPath, [next, mode, ...host, ...rest], { cwd, stdio: 'inherit' })
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
child.on('exit', code => process.exit(code ?? 1))
