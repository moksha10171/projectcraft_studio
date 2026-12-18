import type { Circuit, TraceEvent } from '../project/types'
import { analogInputs, busSensorSpecs, climates, digitalInputs, displaySpecs, drivenPins, encoders, rangers } from '../circuit/graph'
import type { DisplayState } from './i2c'

export interface SimulationRequest {
  board: 'uno' | 'pi4'
  seconds: number
  hex?: string
  files?: { name: string; content: string }[]
  circuit: Circuit
  /** Live controls by part id: a potentiometer's position (0–1) or a sensor's reading (lux, °C, motion 1 or 0, cm). */
  pots: Record<string, number>
  hold: string[]
}
export interface SimulationResult { events: TraceEvent[]; durationUs: number; dropped: number; notice?: string; displays: Record<string, DisplayState> }

/** Run a project in a throwaway worker, faster than real time, and return its trace. Used by the assistant's RUN_SIMULATION tool. */
export function simulateHeadless(request: SimulationRequest, timeoutMs = 80_000): Promise<SimulationResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' })
    const finish = (action: () => void) => { clearTimeout(timer); worker.terminate(); action() }
    const timer = setTimeout(() => finish(() => reject(new Error('The simulation did not finish in time'))), timeoutMs)
    worker.onmessage = ({ data }) => {
      if (data.type === 'batch') finish(() => resolve({ events: data.events, durationUs: data.durationUs, dropped: data.dropped, notice: data.notice, displays: data.displays || {} }))
      else if (data.type === 'error') finish(() => reject(new Error(data.message)))
    }
    worker.onerror = () => finish(() => reject(new Error('The simulation worker stopped unexpectedly')))
    worker.postMessage({
      type: 'load', board: request.board, hex: request.hex, files: request.files, batchSeconds: request.seconds,
      displays: displaySpecs(request.circuit, request.board), sensors: busSensorSpecs(request.circuit, request.board, request.pots),
      inputs: digitalInputs(request.circuit, new Set(request.hold), request.pots), driven: drivenPins(request.circuit, request.pots), analog: analogInputs(request.circuit, request.pots), rangers: rangers(request.circuit, request.pots), climates: climates(request.circuit, request.pots), encoders: encoders(request.circuit, request.pots),
    })
  })
}
