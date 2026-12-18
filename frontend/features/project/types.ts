export interface SourceFile { name: string; content: string; type: 'code' | 'config' | 'doc' }
export interface Part { id: string; kind: 'led' | 'resistor' | 'button' | 'potentiometer' | 'servo' | 'buzzer' | 'lcd' | 'oled' | 'light' | 'temperature' | 'motion' | 'distance' | 'dht11' | 'dht22' | 'bme280' | 'mpu6050' | 'relay' | 'joystick' | 'encoder' | 'gas' | 'flame' | 'sound' | 'soil' | 'rain'; label: string; x: number; y: number; value: string }
export interface Net { id: string; label: string; terminals: string[] }
export interface Circuit { parts: Part[]; nets: Net[] }
export interface Dependency { name: string; version: string; source: string }
export interface ProjectContent { name: string; boardId: 'uno' | 'nano' | 'mega' | 'pi4'; coreVersion: string | null; files: SourceFile[]; circuit: Circuit; dependencies: Dependency[]; notes: string }
export interface Project extends ProjectContent { id: string; revision: number; schemaVersion: 1; updatedAt: string; sourceHash: string; restoredFrom?: number | null; redoTo?: number | null }
export interface Board { id: ProjectContent['boardId']; name: string; mode: 'arduino' | 'raspberry-pi'; fqbn: string | null; clockHz: number | null; emulator: string | null; pins: string[] }
/** A step that fixes the problem, such as installing the library that provides a missing header. */
export interface DiagnosticFix { summary: string; command?: string; library?: string }
export interface Diagnostic { severity: 'error' | 'warning' | 'info'; message: string; file?: string; line?: number; column?: number; fix?: DiagnosticFix }
/** A digital level (`value`), an analog input stimulus in volts (`volts`, A0–A5), UART text the program sent (`serial`) or text typed to it (`rx`). */
export interface TraceEvent { timeUs: number; pin?: string; value?: number; volts?: number; serial?: string; rx?: string }
export interface Run { id: string; projectId: string; sourceRevision: number; sourceHash: string; boardId: string; origin: string; engine: string; status: string; startedAt?: string; valid: boolean; output: string; diagnostics: Diagnostic[]; durationMs: number; dropped?: number; artifact?: { format: string; content: string; sha256: string }; trace?: TraceEvent[] }
/** Checks the assistant ran on the exact proposed content before handing it over. */
export interface Verification {
  build: { status: 'passed' | 'failed' | 'unavailable'; engine?: string; boardId: string; summary: string }
  wiring?: { summary: string; findings: { code: string; severity: 'error' | 'warning' | 'info'; message: string; file?: string | null; line?: number | null }[] }
}
export interface Patch { id: string; projectId: string; baseRevision: number; status: 'proposed' | 'applied' | 'rejected'; explanation: string; before: ProjectContent; after: ProjectContent; verification?: Verification }
export function contentOf(project: Project): ProjectContent {
  return { name: project.name, boardId: project.boardId, coreVersion: project.coreVersion, files: project.files, circuit: project.circuit, dependencies: project.dependencies, notes: project.notes }
}
export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api/workbench${path}`, { ...options, headers: { 'Content-Type': 'application/json', ...options?.headers } })
  const body = await response.json()
  if (!response.ok) {
    const detail = body.detail
    throw new Error(typeof detail === 'string' ? detail : Array.isArray(detail) ? detail.map(d => d.msg).join('; ') : 'Request failed')
  }
  return body as T
}
export interface WiringFinding { code: string; severity: 'error' | 'warning' | 'info'; message: string; terminals: string[]; file?: string; line?: number }
export interface WiringReport { revision: number; supported: boolean; hasCircuit?: boolean; summary: string; findings: WiringFinding[]; unresolved: { file: string; line: number; call: string; expression: string }[]; pinUsage: { terminal: string; pin: number; roles: string[]; modes: string[]; connected: boolean; builtinLed: boolean; calls: { file: string; line: number; call: string }[] }[] }
