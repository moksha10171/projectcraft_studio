/// <reference lib="webworker" />
import type { Engine } from './engine'
import { UnoEngine } from './avr-engine'
import { PythonEngine, type PyodideLike } from './python-engine'
import { runBatch } from './batch'
import { BLOCKED_NAVIGATOR, lockdown } from './lockdown'
import { createDisplay, type Display, type DisplayState } from './i2c'
import { createBusSensor, setReadings, type BusSensor } from './i2c-sensors'
import type { BusSensorSpec, Climate, DisplaySpec, Ranger, Encoder } from '../circuit/graph'

let engine: Engine | null = null
let timer: ReturnType<typeof setTimeout> | undefined
let running = false
// Inputs that arrive while an engine is still starting (the Python interpreter takes seconds) are applied once it is ready.
const waitingInputs = new Map<number, [boolean, boolean]>(), waitingAnalog = new Map<number, number>(), waitingRangers = new Map<number, Ranger>(), waitingClimates = new Map<number, Climate>(), waitingEncoders = new Map<number, Encoder>()
const waitingText: string[] = []
// I2C sensors in the circuit by part id; a slider change before the engine starts waits in waitingBus.
let probes = new Map<string, BusSensor>()
const waitingBus = new Map<string, number[]>()
// I2C displays in the circuit, with the version each one last sent, so a frame carries only what changed.
let screens: { id: string; display: Display; sent: number }[] = []
function changedScreens(all = false): Record<string, DisplayState> | undefined {
  const changed = screens.filter(s => all || s.display.version !== s.sent)
  if (!changed.length) return undefined
  for (const s of changed) s.sent = s.display.version
  return Object.fromEntries(changed.map(s => [s.id, s.display.state()]))
}
let generation = 0 // Bumped on every load/stop so a slow interpreter start cannot resurrect a stopped run.
function stop() { running = false; generation++; if (timer) clearTimeout(timer); timer = undefined }
function tick() {
  if (!running || !engine) return
  try {
    const started = performance.now()
    engine.run(10_000) // Simulation advances by simulated time, never React frames.
    postMessage({ type: 'frame', timeUs: engine.timeUs, states: engine.states, levels: engine.levels(), events: engine.drain(), dropped: engine.dropped, notice: engine.notice, waiting: Boolean(engine.waitingForInput), displays: changedScreens() })
    timer = setTimeout(tick, Math.max(0, 10 - (performance.now() - started)))
  } catch (error) { stop(); postMessage({ type: 'error', message: error instanceof Error ? error.message : 'Emulation failed' }) }
}
/** Pyodide is served from /pyodide (copied from the npm package at build time), not bundled into the worker. */
async function loadInterpreter(): Promise<PyodideLike> {
  const url = `${self.location.origin}/pyodide/pyodide.mjs`
  const indexURL = `${self.location.origin}/pyodide/`
  const runtime = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url)
  const interpreter = await runtime.loadPyodide({ indexURL })
  lockdown(self) // The interpreter has everything it needs; user code gets no network or storage.
  lockdown(self.navigator, BLOCKED_NAVIGATOR)
  return interpreter
}
async function create(data: { board?: string; hex?: string; displays?: DisplaySpec[]; files?: { name: string; content: string }[]; inputs?: Record<string, boolean>; driven?: number[]; rangers?: Ranger[]; climates?: Climate[]; encoders?: Encoder[]; sensors?: BusSensorSpec[] }): Promise<Engine> {
  if (data.board === 'pi4') {
    postMessage({ type: 'status', message: 'Starting the Python interpreter…' })
    const inputs = Object.fromEntries(Object.entries(data.inputs || {}).map(([pin, high]) => [pin, Boolean(high)]))
    return PythonEngine.create(data.files || [], loadInterpreter, inputs, undefined, data.driven || [], data.rangers || [])
  }
  screens = (data.displays || []).map(spec => ({ id: spec.id, display: createDisplay(spec), sent: -1 }))
  probes = new Map((data.sensors || []).map(spec => [spec.id, createBusSensor(spec)]))
  const uno = new UnoEngine(data.hex || '', screens.map(s => s.display), [...probes.values()])
  for (const [pin, high] of Object.entries(data.inputs || {})) uno.input(Number(pin), Boolean(high))
  for (const { trig, echo, cm } of data.rangers || []) uno.ranger(trig, echo, cm)
  for (const { pin, kind, celsius, humidity } of data.climates || []) uno.climate(pin, kind, celsius, humidity)
  for (const { clk, dt, steps } of data.encoders || []) uno.encoder(clk, dt, steps)
  return uno
}
function type(text: string) {
  if (engine && !engine.serial(text)) postMessage({ type: 'status', message: 'The program has not read the earlier input yet, so that line was not sent.' })
}
self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') {
      stop(); engine = null; screens = []; waitingInputs.clear(); waitingAnalog.clear(); waitingRangers.clear(); waitingClimates.clear(); waitingEncoders.clear(); waitingBus.clear(); probes = new Map(); waitingText.length = 0; const mine = generation
      const created = await create(data)
      if (mine !== generation) return // Stopped while starting.
      engine = created
      for (const [pin, [high, driven]] of waitingInputs) engine.input(pin, high, driven)
      waitingInputs.clear()
      for (const [channel, volts] of Object.entries(data.analog || {})) engine.analog?.(Number(channel), Number(volts))
      for (const [channel, volts] of waitingAnalog) engine.analog?.(channel, volts)
      waitingAnalog.clear()
      for (const { trig, echo, cm } of waitingRangers.values()) engine.ranger?.(trig, echo, cm)
      waitingRangers.clear()
      for (const { pin, kind, celsius, humidity } of waitingClimates.values()) engine.climate?.(pin, kind, celsius, humidity)
      waitingClimates.clear()
      for (const { clk, dt, steps } of waitingEncoders.values()) engine.encoder?.(clk, dt, steps)
      waitingEncoders.clear()
      for (const [id, readings] of waitingBus) { const probe = probes.get(id); if (probe) setReadings(probe, readings) }
      waitingBus.clear()
      waitingText.splice(0).forEach(type)
      if (typeof data.batchSeconds === 'number') { // Headless run for the assistant: no pacing, one result message.
        postMessage({ type: 'batch', ...runBatch(engine, data.batchSeconds), displays: changedScreens(true) ?? {} }); engine = null; return
      }
      running = true; postMessage({ type: 'started' }); tick()
    } else if (data.type === 'input') { if (engine) engine.input(data.pin, data.high, Boolean(data.driven)); else waitingInputs.set(data.pin, [data.high, Boolean(data.driven)]) }
    else if (data.type === 'analog') { if (engine) engine.analog?.(data.channel, data.volts); else waitingAnalog.set(data.channel, data.volts) }
    else if (data.type === 'ranger') { if (engine) engine.ranger?.(data.trig, data.echo, data.cm); else waitingRangers.set(data.trig, { trig: data.trig, echo: data.echo, cm: data.cm }) }
    else if (data.type === 'climate') { if (engine) engine.climate?.(data.pin, data.kind, data.celsius, data.humidity); else waitingClimates.set(data.pin, { pin: data.pin, kind: data.kind, celsius: data.celsius, humidity: data.humidity }) }
    else if (data.type === 'encoder') { if (engine) engine.encoder?.(data.clk, data.dt, data.steps); else waitingEncoders.set(data.clk, { clk: data.clk, dt: data.dt, steps: data.steps }) }
    else if (data.type === 'bus') { const probe = engine && probes.get(data.id); if (probe) setReadings(probe, data.readings); else if (!engine) waitingBus.set(data.id, data.readings) }
    else if (data.type === 'serial') { if (engine) type(data.text); else waitingText.push(data.text) }
    else if (data.type === 'pause') stop()
    else if (data.type === 'resume' && engine && !running) { running = true; tick() }
    else if (data.type === 'stop') { stop(); engine = null; postMessage({ type: 'stopped' }) }
  } catch (error) { stop(); postMessage({ type: 'error', message: error instanceof Error ? error.message : 'Invalid firmware' }) }
}
