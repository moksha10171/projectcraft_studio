/**
 * Runs one Raspberry Pi Python simulation for the command-line runner, inside a confined Node process.
 *
 * In Studio, scripts run in a browser worker. Here they would otherwise run in Node with this user's rights, so
 * the parent (sandbox.ts) starts this file bundled, with Node's permission model (reads limited to the Pyodide
 * files, no writes, no child processes, workers or native add-ons), code generation from strings disabled, and an
 * empty environment. Before the script runs, this file also removes the remaining ways out that Pyodide offers:
 * the `js` module sees an empty object, `pyodide_js` (and its socket support) is unregistered, and network
 * globals are deleted.
 *
 * Protocol: one JSON request on stdin, one JSON result on stdout.
 */
import { constants } from 'node:fs'
import { pathToFileURL } from 'node:url'
import type { TraceEvent } from '../features/project/types'
import { PythonEngine, type PyodideLike } from '../features/execution/python-engine'
import { runBatch } from '../features/execution/batch'

export interface PythonRequest { files: { name: string; content: string }[]; seconds: number; inputs: Record<number, boolean>; /** Pins a sensor drives high rather than lets go. */ driven?: number[]; /** Ultrasonic distance sensors. */ rangers?: { trig: number; echo: number; cm: number }[] }
export type PythonResult = { events: TraceEvent[]; durationUs: number; dropped: number; notice?: string; error?: string; wallMs?: number; startMs?: number; memoryMb?: number } | { failure: string }

interface Pyodide extends PyodideLike { unregisterJsModule(name: string): void }

async function read(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

async function start(indexURL: string): Promise<Pyodide> {
  // Pyodide reads file-flag constants through process.binding, which the permission model refuses. Answer only
  // that question, and put the refusal back before any user code can ask for anything else.
  const process_ = process as unknown as { binding: (name: string) => unknown }
  const refuse = process_.binding
  process_.binding = name => name === 'constants' ? { fs: constants } : refuse(name)
  try {
    const { loadPyodide } = await import(/* webpackIgnore: true */ pathToFileURL(`${indexURL}pyodide.mjs`).href)
    return await loadPyodide({ indexURL, jsglobals: {}, stdout: () => {}, stderr: () => {} }) as Pyodide
  } finally { process_.binding = refuse }
}

function confine(pyodide: Pyodide) {
  // `pyodide_js` is the whole Pyodide API (file system mounts, Node sockets): drop it from the importer and the cache.
  pyodide.unregisterJsModule('pyodide_js')
  pyodide.runPython("import sys\nfor name in [n for n in sys.modules if n == 'pyodide_js' or n.startswith('pyodide_js.')]:\n    del sys.modules[name]\ndel sys")
  for (const name of ['fetch', 'WebSocket', 'EventSource', 'XMLHttpRequest', 'navigator', 'Worker', 'BroadcastChannel'])
    Reflect.deleteProperty(globalThis, name)
  const process_ = process as unknown as Record<string, unknown>
  for (const name of ['getBuiltinModule', 'dlopen', 'binding', '_linkedBinding'])
    try { process_[name] = undefined } catch { /* Not writable in this Node version: the permission model still refuses it. */ }
}

const megabytes = (bytes: number) => Math.round(bytes / 1048576)

async function main() {
  const indexURL = process.env.PROJECTCRAFT_PYODIDE
  if (!indexURL) throw new Error('PROJECTCRAFT_PYODIDE is not set')
  const request = JSON.parse(await read()) as PythonRequest
  const started = performance.now()
  const pyodide = await start(indexURL)
  confine(pyodide)
  const ready = performance.now()
  // The engine runs the whole script when it is created and replays the result as time advances, so the
  // simulation's time is creation and replay together.
  const engine = await PythonEngine.create(request.files, async () => pyodide, request.inputs, request.seconds, request.driven, request.rangers)
  const batch = runBatch(engine, request.seconds)
  // The child's own memory, with Pyodide loaded, is what a run costs on the Pi side.
  const result: PythonResult = { ...batch, error: engine.error, wallMs: performance.now() - ready, startMs: ready - started, memoryMb: megabytes(process.memoryUsage().rss) }
  process.stdout.write(JSON.stringify(result))
}

main().catch(error => {
  process.stdout.write(JSON.stringify({ failure: error instanceof Error ? error.message : String(error) } satisfies PythonResult))
  process.exitCode = 1
})
