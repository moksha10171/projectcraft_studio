/** Starts python-child.ts in a confined Node process and returns its result. See that file for what is confined. */
import { spawn } from 'node:child_process'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { PythonRequest, PythonResult } from './python-child'

const require = createRequire(import.meta.url)
const here = path.dirname(fileURLToPath(import.meta.url))

/** The permission model is stable from Node 22.13; earlier 22.x releases spell the flag `--experimental-permission`. */
function permissionFlag() {
  return process.allowedNodeEnvironmentFlags.has('--permission') ? '--permission' : '--experimental-permission'
}

/** esbuild comes with tsx, which runs this command, so no extra dependency is needed to bundle the child. */
interface Bundler { build(options: Record<string, unknown>): Promise<unknown> }
function esbuild(): Bundler {
  const fromTsx = createRequire(require.resolve('tsx/package.json'))
  return fromTsx(fromTsx.resolve('esbuild'))
}

export async function runPythonConfined(request: PythonRequest, timeoutMs = 120_000): Promise<PythonResult> {
  const pyodide = await realpath(path.dirname(require.resolve('pyodide/package.json')))
  // The permission model compares real paths, and macOS's temporary folder sits behind a symlink (/var -> /private/var).
  const folder = await realpath(await mkdtemp(path.join(os.tmpdir(), 'projectcraft-run-')))
  try {
    const script = path.join(folder, 'python-child.mjs')
    await esbuild().build({ entryPoints: [path.join(here, 'python-child.ts')], outfile: script, bundle: true, platform: 'node', format: 'esm', target: 'node22', logLevel: 'silent' })
    const flags = [permissionFlag(), `--allow-fs-read=${script}`, `--allow-fs-read=${pyodide}${path.sep}*`, '--disallow-code-generation-from-strings']
    const child = spawn(process.execPath, [...flags, script], {
      // Nothing from this environment (tokens in CI, API keys) reaches the script.
      env: { NODE_ENV: 'production', PROJECTCRAFT_PYODIDE: pyodide + path.sep },
      stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
    })
    const out: Buffer[] = [], err: Buffer[] = []
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk))
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs)
    child.stdin.end(JSON.stringify(request))
    const [code, signal] = await new Promise<[number | null, NodeJS.Signals | null]>((resolve, reject) => {
      child.on('error', reject)
      child.on('close', (exit, killed) => resolve([exit, killed]))
    }).finally(() => clearTimeout(timer))
    const text = Buffer.concat(out).toString('utf8')
    try { return JSON.parse(text) as PythonResult } catch {
      const reason = signal === 'SIGKILL' ? `did not finish within ${Math.round(timeoutMs / 1000)} s` : `exited with ${signal || `code ${code}`}`
      // Node ends a crash with a stack and its version; the line naming the error is the useful one.
      const lines = Buffer.concat(err).toString('utf8').split('\n').map(line => line.trim()).filter(Boolean)
      const detail = lines.find(line => /^[A-Za-z]*Error\b|ERR_/.test(line)) ?? lines.at(-1) ?? ''
      return { failure: `The Python simulator ${reason}.${detail ? ` ${detail}` : ''}` }
    }
  } finally { await rm(folder, { recursive: true, force: true }) }
}
