// Command-line runner: pnpm projectcraft run <bundle.json | folder> [options]. See frontend/cli/projectcraft.ts.
// Runs the TypeScript entry point with the frontend's tsx, so the simulators are the same code Studio uses.
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(new URL('../frontend/package.json', import.meta.url))
let tsx
try { tsx = require.resolve('tsx/cli') } catch {
  console.error('The frontend dependencies are not installed. Run: pnpm install')
  process.exit(2)
}
const entry = fileURLToPath(new URL('../frontend/cli/projectcraft.ts', import.meta.url))
const child = spawn(process.execPath, [tsx, entry, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, INIT_CWD: process.env.INIT_CWD || process.cwd() },
})
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)))
