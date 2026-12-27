'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, Bot, Check, ChevronDown, CircuitBoard, House, Code2, Cpu, Expand, FileCode2, FolderOpen, History, Loader2, Moon, MoreHorizontal, Package, Play, Plus, RotateCcw, RotateCw, Save, Settings, Shrink, Square, Sun, Upload, X, Trash2, Lock } from 'lucide-react'
import { useTheme } from 'next-themes'
import type { OnMount } from '@monaco-editor/react'
import { loader } from '@monaco-editor/react'
import type { editor } from 'monaco-editor'
import { request, contentOf, type Board, type Circuit, type Project, type ProjectContent, type Patch, type Run, type TraceEvent, type WiringReport } from '../project/types'
import { CircuitCanvas } from '../circuit/CircuitCanvas'
import { WiringCheck } from '../circuit/WiringCheck'
import { analogInputs, busSensorSpecs, climates, digitalInputs, displaySpecs, drivenPins, encoders, rangers } from '../circuit/graph'
import type { DisplayState } from '../execution/i2c'
import { Plotter } from '../execution/Plotter'
import { Signals } from '../execution/Signals'
import { trackTiming, type Timing } from '../execution/pulses'
import { CompareRuns } from '../execution/CompareRuns'
import { Assistant } from '../assistant/Assistant'
import { contextItems } from '../assistant/context'
import { ComposerMenu, MenuRow } from '../assistant/ComposerMenu'
import { SerialMonitor } from './SerialMonitor'
import { CodeKeys } from './CodeKeys'
import { useVisualViewport } from './useVisualViewport'
import { usePhone } from './usePhone'
import { Challenges } from '../lessons/Challenges'
import { ConfirmButton } from './ConfirmButton'
import { ResultsPanel } from './ResultsPanel'
import { COMPILER_HELP, NewProjectDialog } from './NewProjectDialog'
import { FileSection } from './FileSection'
import { ExportMenu, type ExportKind } from './ExportMenu'
import { SettingsDialog } from './SettingsDialog'
import type { SetupReport } from './SetupSection'
import { ProblemList } from './ProblemList'
import { useStudioSettings } from './settings'
import { fromWokwiDiagram, isWokwiDiagram, toWokwiDiagram, wokwiSupported } from '../project/wokwi'
import { cleanName, nameError, typingName } from '@/lib/text'
import { Select } from '../ui/Select'
import './workbench.css'

loader.config({ paths: { vs: '/monaco/vs' } })
// Browser storage is a recovery aid; server-backed editing also works when storage is blocked.
const cache = {
  get(key: string) { try { return localStorage.getItem(key) } catch { return null } },
  set(key: string, value: string) { try { localStorage.setItem(key, value) } catch { /* Server save remains available. */ } },
  remove(key: string) { try { localStorage.removeItem(key) } catch { /* Best-effort recovery cache. */ } },
}
const Editor = dynamic(() => import('@monaco-editor/react').then(m => m.default), { ssr: false, loading: () => <div className="editor-loading"><Loader2 className="spin" size={20} />Loading local editor…</div> })

/** Whether an edit changes what the simulator executes. Part positions are layout only. */
function changesExecution(before: ProjectContent, after: ProjectContent): boolean {
  const wiring = ({ circuit }: ProjectContent) => JSON.stringify([circuit.parts.map(p => [p.id, p.kind, p.value]), circuit.nets.map(n => n.terminals)])
  return before.files !== after.files || before.boardId !== after.boardId || (before.circuit !== after.circuit && wiring(before) !== wiring(after))
}

const connectivity = (circuit: Circuit) => JSON.stringify([circuit.parts.map(p => p.id).sort(), circuit.nets.map(n => [...n.terminals].sort().join(' ')).sort()])

/** What an edit took away, or null. Merging two connections is not a removal. */
function removalText(before: Circuit, after: Circuit): string | null {
  const part = before.parts.find(p => !after.parts.some(q => q.id === p.id))
  if (part) return `Removed ${part.label} and its connections.`
  const kept = new Set(after.nets.flatMap(n => n.terminals))
  return before.nets.some(n => n.terminals.some(t => !kept.has(t))) ? 'Removed a connection.' : null
}

/** Per-frame duty ripples when a PWM period does not divide the 10 ms frame; an exponential average steadies the LED glow. */
function smoothLevels(previous: Record<string, number>, next: Record<string, number>, alpha = 0.3): Record<string, number> {
  const result: Record<string, number> = {}
  for (const [pin, level] of Object.entries(next)) result[pin] = pin in previous ? previous[pin] + (level - previous[pin]) * alpha : level
  return result
}

/** Saves text as a file through the browser's download. */
function download(name: string, text: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}
const fileStem = (name: string) => name.replace(/[^a-z0-9_-]/gi, '-')

/** Today's runs show the time; older ones the date as well. */
function formatWhen(iso: string) {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return ''
  const time = at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  return at.toDateString() === new Date().toDateString() ? time : `${at.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${time}`
}

export default function Workbench() {
  const { resolvedTheme, setTheme } = useTheme()
  const [projects, setProjects] = useState<Project[]>([]), [boards, setBoards] = useState<Board[]>([]), [publicSite, setPublicSite] = useState(false)
  const [project, setProject] = useState<Project | null>(null), [draft, setDraft] = useState<ProjectContent | null>(null)
  const projectRef = useRef<Project | null>(null), draftRef = useRef<ProjectContent | null>(null)
  const saveTask = useRef<Promise<Project> | null>(null)
  const stopTask = useRef<Promise<void> | null>(null)
  const [saveState, setSaveState] = useState('Saved'), [error, setError] = useState(''), [loading, setLoading] = useState(true)
  const [activeFile, setActiveFile] = useState('sketch.ino'), [runs, setRuns] = useState<Run[]>([]), [patches, setPatches] = useState<Patch[]>([])
  const [run, setRun] = useState<Run | null>(null), [builder, setBuilder] = useState<'build' | 'run' | null>(null), [buildSeconds, setBuildSeconds] = useState(0)
  const [removed, setRemoved] = useState<{ projectId: string; text: string; before: Circuit; after: string } | null>(null)
  const [surface, setSurface] = useState<'code' | 'circuit' | 'results'>('code'), [results, setResults] = useState('problems'), [assistant, setAssistant] = useState(false)
  // The circuit takes the editor's place on wide screens; Escape gives the editor back.
  const [circuitExpanded, setCircuitExpanded] = useState(false)
  useEffect(() => {
    if (!circuitExpanded) return
    const leave = (event: KeyboardEvent) => { if (event.key === 'Escape' && !(event.target as Element | null)?.closest('[role=dialog]')) setCircuitExpanded(false) }
    window.addEventListener('keydown', leave)
    return () => window.removeEventListener('keydown', leave)
  }, [circuitExpanded])
  const [railOpen, setRailOpen] = useState(false)
  const [wiring, setWiring] = useState<WiringReport | null>(null), [wiringError, setWiringError] = useState('')
  const [dialog, setDialog] = useState(false), [settingsOpen, setSettingsOpen] = useState(false)
  const [settings, updateSettings] = useStudioSettings()
  const [nameEdit, setNameEdit] = useState<string | null>(null) // Text in the header field while it is being edited.
  const [running, setRunning] = useState(false), [events, setEvents] = useState<TraceEvent[]>([]), [timeUs, setTimeUs] = useState(0), [states, setStates] = useState<Record<string, number>>({}), [levels, setLevels] = useState<Record<string, number>>({}), [dropped, setDropped] = useState(0), [notice, setNotice] = useState(''), [timing, setTiming] = useState<Timing>({}), timingRef = useRef<Timing>({})
  const [displays, setDisplays] = useState<Record<string, DisplayState>>({})
  const [waiting, setWaiting] = useState(false)
  const worker = useRef<Worker | null>(null), trace = useRef<TraceEvent[]>([]), clock = useRef(0), lost = useRef(0), executing = useRef<{ projectId: string; buildId: string } | null>(null)
  const pressed = useRef(new Set<string>())
  const building = builder !== null
  const buildingRef = useRef(false), shortcut = useRef<() => void>(() => {})
  const [compilerMissing, setCompilerMissing] = useState(false)
  const [pots, setPots] = useState<Record<string, number>>({}), potsRef = useRef<Record<string, number>>({})
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null), monacoRef = useRef<Parameters<OnMount>[1] | null>(null)
  const [typing, setTyping] = useState(false)
  // Phones keep one header row: Board, Undo, Redo and the rest of the header live in these sheets.
  const [sheet, setSheet] = useState<'more' | 'board' | null>(null), moreButton = useRef<HTMLButtonElement>(null)
  const router = useRouter(), phone = usePhone()
  useVisualViewport()
  const importInput = useRef<HTMLInputElement>(null)
  const currentFile = draft?.files.find(f => f.name === activeFile) || draft?.files[0]
  const nameProblem = nameEdit === null ? null : nameError(nameEdit, 'Project name')
  const board = boards.find(b => b.id === draft?.boardId)
  const dirty = !!project && !!draft && JSON.stringify(contentOf(project)) !== JSON.stringify(draft)
  const stale = !!run && (dirty || run.sourceRevision !== project?.revision || run.origin === 'imported')
  const simulated = draft?.boardId === 'uno' || draft?.boardId === 'pi4'
  const activeBuild = run?.origin === 'compiler' && run.valid && !stale && (draft?.boardId === 'pi4' || !!run.artifact)

  const refreshRecords = useCallback(async (id: string) => {
    const [nextRuns, nextPatches] = await Promise.all([request<Run[]>(`/projects/${id}/runs`), request<Patch[]>(`/projects/${id}/patches`)])
    if (projectRef.current?.id === id) { setRuns(nextRuns); setPatches(nextPatches); setRun(current => current || nextRuns.find(r => r.origin === 'compiler') || nextRuns[0] || null) }
  }, [])

  const stop = useCallback(async () => {
    if (stopTask.current) return stopTask.current
    worker.current?.terminate(); worker.current = null; setRunning(false); setWaiting(false); setStates({}); setLevels({}); setDisplays({}); setNotice('')
    const execution = executing.current; executing.current = null
    const recording = { events: [...trace.current], durationUs: clock.current, dropped: lost.current }
    const task = (async () => {
      if (execution && recording.events.length) {
        try {
          await request(`/projects/${execution.projectId}/recordings`, { method: 'POST', body: JSON.stringify({ buildId: execution.buildId, ...recording }) })
          await refreshRecords(execution.projectId)
        } catch (e) { setError(e instanceof Error ? e.message : 'Recording could not be saved') }
      }
    })()
    stopTask.current = task
    try { await task } finally { stopTask.current = null }
  }, [refreshRecords])

  const activate = useCallback(async (next: Project, keepDialog = false) => {
    await stop()
    projectRef.current = next; draftRef.current = contentOf(next)
    setProject(next); setDraft(contentOf(next)); setActiveFile(next.files[0].name); setRun(null); setEvents([]); setTimeUs(0); setStates({}); setLevels({}); setDisplays({}); potsRef.current = {}; setPots({}); setSaveState('Saved'); setError(''); setNameEdit(null); if (!keepDialog) setDialog(false); setAssistant(false); setRailOpen(false)
    const cached = cache.get(`projectcraft:draft:${next.id}`)
    if (cached) {
      try {
        const recovery = JSON.parse(cached)
        if (recovery.baseRevision === next.revision && recovery.content?.files?.length) {
          draftRef.current = recovery.content; setDraft(recovery.content); setSaveState('Recovered Local Draft')
        } else if (recovery.baseRevision) setError('A local draft from an earlier revision exists. Export the local draft before discarding it.')
      } catch { /* Ignore malformed browser cache, preserve server project. */ }
    }
    cache.set('projectcraft:last-project', next.id)
    await refreshRecords(next.id)
  }, [stop, refreshRecords])

  const load = useCallback(async () => {
    try {
      setLoading(true); setError('')
      const [catalog, list] = await Promise.all([request<{ boards: Board[]; publicSite?: boolean }>('/boards'), request<Project[]>('/projects')])
      setBoards(catalog.boards); setPublicSite(!!catalog.publicSite); setProjects(current => [...list, ...current.filter(p => !list.some(item => item.id === p.id))])
      const last = cache.get('projectcraft:last-project')
      const next = list.find(p => p.id === last) || list[0]
      // The user may have opened or created something while this was loading: never undo that.
      if (!next) setDialog(true)
      else if (!projectRef.current) await activate(next, true)
    } catch (e) { setError(e instanceof Error ? e.message : 'Local backend is unavailable') }
    finally { setLoading(false) }
  }, [activate])
  useEffect(() => { void load(); return () => { worker.current?.terminate() } }, [load])
  // The report describes the saved revision; refetch whenever a new revision is stored.
  const savedId = project?.id, savedRevision = project?.revision
  useEffect(() => {
    if (!savedId) { setWiring(null); return }
    let current = true
    setWiringError('')
    request<WiringReport>(`/projects/${savedId}/wiring-check`).then(report => { if (current) setWiring(report) }).catch(e => { if (current) { setWiring(null); setWiringError(e instanceof Error ? e.message : 'Wiring check unavailable') } })
    return () => { current = false }
  }, [savedId, savedRevision])

  const persist = useCallback(async (): Promise<Project> => {
    if (saveTask.current) return saveTask.current
    const task: Promise<Project> = (async (): Promise<Project> => {
      if (!projectRef.current || !draftRef.current) throw new Error('Open a project first')
      while (JSON.stringify(contentOf(projectRef.current!)) !== JSON.stringify(draftRef.current)) {
        const previous: Project = projectRef.current!, content = draftRef.current!
        setSaveState('Saving…')
        try {
          const saved: Project = await request<Project>(`/projects/${previous.id}`, { method: 'PUT', body: JSON.stringify({ baseRevision: previous.revision, content }) })
          projectRef.current = saved; setProject(saved); setProjects(list => list.map(p => p.id === saved.id ? saved : p)); setSaveState('Saved')
          if (JSON.stringify(draftRef.current) === JSON.stringify(content)) {
            cache.remove(`projectcraft:draft:${saved.id}`)
            // The server may normalise values (extra spaces in names); adopt its copy so the editor and server agree.
            draftRef.current = contentOf(saved); setDraft(contentOf(saved))
          }
        } catch (e) { setSaveState('Not Saved'); throw e }
      }
      return projectRef.current!
    })()
    saveTask.current = task
    try { return await task } finally { saveTask.current = null }
  }, [])

  // Settings checks the toolchain again on request, so an install made since startup clears the compiler notice.
  const setupChecked = useCallback((report: SetupReport) => setCompilerMissing(!report.items.some(item => item.id === 'arduino-cli' && item.status === 'ready')), [])

  // Asked once, without delaying startup: querying the toolchain can take a few seconds.
  useEffect(() => { void fetch('/api/compile/info').then(r => r.ok ? r.json() : null).then(info => setCompilerMissing(info?.arduinoCli === false)).catch(() => { /* The build itself still explains the problem. */ }) }, [])

  const change = useCallback((next: ProjectContent) => {
    // Renaming, notes or moving a part must not interrupt a running simulation; changing what runs must.
    const previous = draftRef.current
    if (worker.current && (!previous || changesExecution(previous, next))) {
      void stop()
      setNotice('Simulation stopped because the code or wiring changed. Press Run to try again.')
    }
    draftRef.current = next; setDraft(next); setSaveState('Unsaved')
    if (projectRef.current) cache.set(`projectcraft:draft:${projectRef.current.id}`, JSON.stringify({ baseRevision: projectRef.current.revision, content: next }))
  }, [stop])

  useEffect(() => {
    if (!draft || !dirty) return
    const timer = setTimeout(() => { void persist().catch(e => setError(e.message)) }, 700)
    return () => clearTimeout(timer)
  }, [draft, dirty, persist])
  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => { if (draftRef.current && projectRef.current && JSON.stringify(draftRef.current) !== JSON.stringify(contentOf(projectRef.current))) { event.preventDefault(); event.returnValue = '' } }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [])

  /** Compiles the saved project. `forRun` keeps the current results tab, because the simulation chooses its own. */
  const build = useCallback(async (forRun = false): Promise<Run | null> => {
    if (buildingRef.current) return null
    try {
      buildingRef.current = true; setBuilder(forRun ? 'run' : 'build'); setError(''); await stop()
      const saved = await persist()
      const result = await request<Run>(`/projects/${saved.id}/build`, { method: 'POST', body: JSON.stringify({ revision: saved.revision }) })
      if (projectRef.current?.id !== saved.id) return null
      setRun(result)
      // A failure without source locations (a missing tool, core or library) is explained in the output.
      if (!result.valid) { setResults(result.diagnostics.length ? 'problems' : 'output'); setSurface('results') }
      else if (!forRun) setResults('output')
      await refreshRecords(saved.id)
      return result
    } catch (e) { setError(e instanceof Error ? e.message : 'Build failed'); return null }
    finally { buildingRef.current = false; setBuilder(null) }
  }, [stop, persist, refreshRecords])

  // A compile can take a while: show that it is still working, and for how long.
  useEffect(() => {
    if (!building) return
    setBuildSeconds(0)
    const started = Date.now(), timer = setInterval(() => setBuildSeconds(Math.floor((Date.now() - started) / 1000)), 500)
    return () => clearInterval(timer)
  }, [building])

  /** Run is one step: it builds first whenever the current source has no passing build. */
  const start = async () => {
    if (running) { await stop(); return }
    if (!project || !simulated) return
    await stop()
    const target = activeBuild && run ? run : await build(true)
    if (!target?.valid) return
    const current = projectRef.current, content = draftRef.current
    // Never execute a build of code that was edited, or swapped for another project, while the compiler worked.
    if (!current || !content || current.id !== target.projectId || current.revision !== target.sourceRevision || JSON.stringify(contentOf(current)) !== JSON.stringify(content)) { setNotice('The project changed while it was building. Press Run again.'); return }
    if (content.boardId === 'uno' && !target.artifact) return
    setError(''); trace.current = []; clock.current = 0; lost.current = 0; pressed.current.clear()
    setEvents([]); setDropped(0); setTimeUs(0); setStates({}); setLevels({}); setDisplays({}); timingRef.current = {}; setTiming({})
    // Stay on a live view the user already chose; otherwise show text output if the program prints any.
    const prints = content.files.some(f => /\bSerial\.(?:print|read|available|parse)|\bprint\(|\binput\(/.test(f.content))
    setResults(tab => ['serial', 'plotter', 'signals', 'challenges'].includes(tab) ? tab : prints ? 'serial' : 'signals')
    setSurface(view => view === 'code' ? 'circuit' : view) // On a phone, show the parts that are about to change.
    const instance = new Worker(new URL('../execution/sim.worker.ts', import.meta.url), { type: 'module' })
    worker.current = instance; executing.current = { projectId: current.id, buildId: target.id }; setRunning(true)
    instance.onmessage = ({ data }) => {
      if (data.type === 'error') { setError(data.message); void stop(); return }
      if (data.type === 'status') setNotice(data.message)
      if (data.type === 'started') setNotice('')
      if (data.type === 'frame') {
        if (data.notice) setNotice(data.notice)
        if (data.displays) setDisplays(previous => ({ ...previous, ...data.displays }))
        const capacity = Math.max(0, 10_000 - trace.current.length)
        trace.current.push(...data.events.slice(0, capacity)); lost.current = Math.max(lost.current, data.dropped || 0) + Math.max(0, data.events.length - capacity)
        clock.current = data.timeUs; setTimeUs(data.timeUs); setStates(data.states); setLevels(previous => smoothLevels(previous, data.levels || {})); const nextTiming = trackTiming(timingRef.current, data.events); if (nextTiming !== timingRef.current) { timingRef.current = nextTiming; setTiming(nextTiming) } setDropped(lost.current); setEvents([...trace.current]); setWaiting(Boolean(data.waiting))
      }
    }
    instance.onerror = () => { setError('The emulator worker stopped unexpectedly'); void stop() }
    instance.postMessage({ type: 'load', board: content.boardId, hex: target.artifact?.content, files: content.files.filter(f => f.name.endsWith('.py')), inputs: digitalInputs(content.circuit, pressed.current, potsRef.current), driven: drivenPins(content.circuit, potsRef.current), analog: analogInputs(content.circuit, potsRef.current), rangers: rangers(content.circuit, potsRef.current), climates: climates(content.circuit, potsRef.current), encoders: encoders(content.circuit, potsRef.current), displays: displaySpecs(content.circuit, content.boardId), sensors: busSensorSpecs(content.circuit, content.boardId, potsRef.current) })
  }

  /** Every digital input to the running program, with the pins that a sensor drives marked as such. */
  const sendInputs = () => {
    if (!draftRef.current) return
    const driven = drivenPins(draftRef.current.circuit, potsRef.current)
    for (const [pin, high] of Object.entries(digitalInputs(draftRef.current.circuit, pressed.current, potsRef.current))) worker.current?.postMessage({ type: 'input', pin: Number(pin), high, driven: driven.includes(Number(pin)) })
  }

  const button = (id: string, down: boolean) => {
    if (!draftRef.current) return
    if (down) pressed.current.add(id); else pressed.current.delete(id)
    sendInputs()
  }

  const pot = (id: string, position: number) => {
    potsRef.current = { ...potsRef.current, [id]: position }; setPots(potsRef.current)
    if (!draftRef.current) return
    for (const [channel, volts] of Object.entries(analogInputs(draftRef.current.circuit, potsRef.current))) worker.current?.postMessage({ type: 'analog', channel: Number(channel), volts })
    for (const ranger of rangers(draftRef.current.circuit, potsRef.current)) worker.current?.postMessage({ type: 'ranger', ...ranger })
    for (const climate of climates(draftRef.current.circuit, potsRef.current)) worker.current?.postMessage({ type: 'climate', ...climate })
    for (const encoder of encoders(draftRef.current.circuit, potsRef.current)) worker.current?.postMessage({ type: 'encoder', ...encoder })
    for (const { id: part, readings } of busSensorSpecs(draftRef.current.circuit, draftRef.current.boardId, potsRef.current)) if (id === part || id.startsWith(`${part}:`)) worker.current?.postMessage({ type: 'bus', id: part, readings })
    sendInputs()
  }

  const removeProject = async () => {
    const doomed = projectRef.current
    if (!doomed) return
    try {
      await stop(); await persist().catch(() => { /* It is being deleted either way. */ })
      await request(`/projects/${doomed.id}`, { method: 'DELETE' })
      cache.remove(`projectcraft:draft:${doomed.id}`); cache.remove('projectcraft:last-project')
      const rest = projects.filter(p => p.id !== doomed.id)
      projectRef.current = null; draftRef.current = null
      setProjects(rest); setProject(null); setDraft(null); setRuns([]); setPatches([]); setRun(null); setEvents([]); setTimeUs(0); setRemoved(null); setError(''); setAssistant(false); setRailOpen(false)
      if (rest.length) await activate(await request<Project>(`/projects/${rest[0].id}`))
      else setDialog(true)
    } catch (e) { setError(e instanceof Error ? e.message : 'The project could not be deleted') }
  }
  const downloadDraft = () => {
    if (!projectRef.current || !draftRef.current) return
    const raw = cache.get(`projectcraft:draft:${projectRef.current.id}`)
    const recovered = raw ? JSON.parse(raw).content : draftRef.current
    download('recovered-draft.projectcraft.json', JSON.stringify({ format: 'projectcraft-experiment', schemaVersion: 1, project: recovered, runs: [] }, null, 2))
  }
  const create = async (input: { name: string; boardId: ProjectContent['boardId']; template: string }) => {
    if (projectRef.current) await persist()
    const next = await request<Project>('/projects', { method: 'POST', body: JSON.stringify(input) })
    setProjects(list => [...list, next]); await activate(next)
  }
  /** A new project from a Wokwi diagram.json, with the sketch if one was chosen alongside it. */
  const importWokwi = async (diagram: unknown, sketch: File | undefined, fallbackName: string): Promise<{ project: Project; message: string }> => {
    const pins = Object.fromEntries(boards.filter(b => wokwiSupported(b.id)).map(b => [b.id, b.pins])) as Record<'uno' | 'nano' | 'mega', string[]>
    const imported = fromWokwiDiagram(diagram, pins)
    const name = cleanName((sketch?.name || fallbackName).replace(/\.[^.]+$/, '')).slice(0, 100) || 'Wokwi Project'
    const initial = await request<Project>('/projects', { method: 'POST', body: JSON.stringify({ name: name === 'diagram' ? 'Wokwi Project' : name, boardId: imported.boardId, template: 'empty' }) })
    const files = sketch ? [{ name: sketch.name.endsWith('.ino') ? sketch.name : 'sketch.ino', content: await sketch.text(), type: 'code' as const }] : initial.files
    const next = await request<Project>(`/projects/${initial.id}`, { method: 'PUT', body: JSON.stringify({ baseRevision: initial.revision, content: { ...contentOf(initial), files, circuit: imported.circuit } }) })
    const parts = `${imported.circuit.parts.length} part${imported.circuit.parts.length === 1 ? '' : 's'} and ${imported.circuit.nets.length} connection${imported.circuit.nets.length === 1 ? '' : 's'}`
    return { project: next, message: `Imported ${parts} from Wokwi${sketch ? '' : ' (choose the .ino together with diagram.json to bring the sketch too)'}.${imported.skipped.length ? ` Not imported: ${imported.skipped.join(', ')}.` : ''}` }
  }
  const importFiles = async (chosen: File[]) => {
    try {
      if (!chosen.length) return
      if (chosen.some(f => f.size > 2_000_000)) throw new Error('Import must be smaller than 2 MB')
      if (projectRef.current) await persist()
      const json = chosen.find(f => f.name.endsWith('.json')), sketch = chosen.find(f => f.name.endsWith('.ino'))
      let next: Project, message = ''
      const raw = json ? await json.text() : ''
      let data: unknown = null
      if (json) { try { data = JSON.parse(raw) } catch { throw new Error(`${json.name} is not valid JSON`) } }
      if (json && isWokwiDiagram(data) && (data as { format?: string }).format !== 'projectcraft-experiment') ({ project: next, message } = await importWokwi(data, sketch, json.name))
      else if (json) next = await request<Project>('/import', { method: 'POST', body: raw })
      else {
        const file = chosen[0]
        if (!/\.(ino|py)$/.test(file.name)) throw new Error('Import a ProjectCraft bundle, a Wokwi diagram.json (with its .ino), a .ino sketch or a .py file')
        const initial = await request<Project>('/projects', { method: 'POST', body: JSON.stringify({ name: cleanName(file.name.replace(/\.[^.]+$/, '')).slice(0, 100) || 'Imported Project', boardId: file.name.endsWith('.py') ? 'pi4' : 'uno', template: 'empty' }) })
        next = await request<Project>(`/projects/${initial.id}`, { method: 'PUT', body: JSON.stringify({ baseRevision: initial.revision, content: { ...contentOf(initial), files: [{ name: file.name, content: await file.text(), type: 'code' }] } }) })
      }
      setProjects(list => [...list, next]); await activate(next)
      if (message) setNotice(message) // After activate, which clears notices from the previous project.
    } catch (e) { setError(e instanceof Error ? e.message : 'Import failed') }
  }
  const exportProject = async (kind: ExportKind = 'bundle') => {
    try {
      await stop(); const saved = await persist()
      if (kind === 'wokwi') {
        download('diagram.json', JSON.stringify(toWokwiDiagram(contentOf(saved)), null, 2))
        setNotice('Saved diagram.json. In Wokwi, start a project for the same board, paste it into the diagram.json tab and copy your sketch into sketch.ino.')
      } else if (kind === 'source') {
        const file = saved.files.find(f => f.name === activeFile) || saved.files[0]
        download(file.name.split('/').pop() || file.name, file.content, 'text/plain')
      } else download(`${fileStem(saved.name)}.projectcraft.json`, JSON.stringify(await request(`/projects/${saved.id}/export`), null, 2))
    } catch (e) { setError(e instanceof Error ? e.message : 'Export failed') }
  }
  /** Undo and redo step through saved revisions without disturbing the open file, results or panels. */
  const step = async (direction: 'undo' | 'redo') => {
    try {
      await stop(); const saved = await persist()
      const next = await request<Project>(`/projects/${saved.id}/${direction}`, { method: 'POST', body: JSON.stringify({ baseRevision: saved.revision }) })
      if (projectRef.current?.id !== next.id) return
      projectRef.current = next; draftRef.current = contentOf(next); setProject(next); setDraft(contentOf(next)); setProjects(list => list.map(p => p.id === next.id ? next : p))
      setSaveState('Saved'); setError(''); setNameEdit(null); setRemoved(null)
    } catch (e) { setError(e instanceof Error ? e.message : `Cannot ${direction}`) }
  }
  const editCircuit = (circuit: Circuit) => {
    if (!draftRef.current || !projectRef.current) return
    const before = draftRef.current.circuit, text = removalText(before, circuit)
    change({ ...draftRef.current, circuit })
    setRemoved(text ? { projectId: projectRef.current.id, text, before, after: connectivity(circuit) } : null)
  }
  const restoreRemoved = () => { if (removed && draftRef.current) change({ ...draftRef.current, circuit: removed.before }); setRemoved(null) }
  const decide = async (patch: Patch, action: 'apply' | 'reject') => {
    if (action === 'apply') await stop()
    const saved = await persist()
    const next = await request<Project>(`/projects/${saved.id}/patches/${patch.id}/${action}`, { method: 'POST' })
    if (action === 'apply') { projectRef.current = next; draftRef.current = contentOf(next); setProject(next); setDraft(contentOf(next)); setProjects(list => list.map(p => p.id === next.id ? next : p)) }
    await refreshRecords(saved.id)
  }
  const jump = (file?: string, line = 1, column = 1) => { if (file) setActiveFile(file); setSurface('code'); setTimeout(() => { editorRef.current?.revealLineInCenter(line); editorRef.current?.setPosition({ lineNumber: line, column }); editorRef.current?.focus() }, 100) }
  useEffect(() => {
    const instance = editorRef.current, monaco = monacoRef.current, model = instance?.getModel()
    if (!model || !monaco) return
    const markers = !stale ? (run?.diagnostics || []).filter(d => d.file === currentFile?.name && d.line).map(d => ({ startLineNumber: d.line!, endLineNumber: d.line!, startColumn: d.column || 1, endColumn: (d.column || 1) + 1, severity: d.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning, message: d.message })) : []
    monaco.editor.setModelMarkers(model, 'projectcraft-build', markers)
  }, [run, stale, currentFile])
  const chooseBoard = (boardId: string) => {
    if (!draft) return
    const nextBoard = boards.find(b => b.id === boardId)!
    const unknown = draft.circuit.nets.flatMap(n => n.terminals).filter(t => t.startsWith('board:') && !nextBoard.pins.includes(t.slice(6)))
    if (unknown.length) { setError(`Remove incompatible connections first: ${unknown.join(', ')}`); return }
    change({ ...draft, boardId: nextBoard.id, coreVersion: nextBoard.id === 'pi4' ? null : draft.coreVersion || '1.8.8' })
  }
  const closeSheet = () => { setSheet(null); moreButton.current?.focus() }
  const fromSheet = (action: () => void) => () => { setSheet(null); action() }
  const toggleAssistant = () => { if (!assistant && project) void refreshRecords(project.id); setAssistant(!assistant) }
  const buildLabel = builder === 'build' ? 'Building…' : draft?.boardId === 'pi4' ? 'Check Syntax' : 'Build'
  const runLabel = running ? 'Stop' : builder === 'run' ? 'Building…' : 'Run'
  const buildIcon = builder === 'build' ? <Loader2 className="spin" size={15} /> : <Check size={16} />
  const runIcon = running ? <Square size={14} /> : builder === 'run' ? <Loader2 className="spin" size={14} /> : <Play size={14} />
  const runDisabled = !running && (!project || !simulated || building)
  const runTitle = !simulated ? 'Only the Arduino Uno and Raspberry Pi Python are simulated; other targets compile only' : draft?.boardId === 'pi4' ? 'Run the script in the Python GPIO simulation (Ctrl/⌘ + Enter)' : 'Build if needed, then run the firmware in AVR8js (Ctrl/⌘ + Enter)'
  const undoDisabled = !project || running || building || (!dirty && (project.restoredFrom ?? project.revision) < 2)
  const redoDisabled = !project?.redoTo || dirty || running || building
  shortcut.current = () => { if (running || building) return; if (simulated) void start(); else void build() }
  useEffect(() => {
    // Capture phase, so the code editor does not consume Ctrl/⌘ + Enter by inserting a line first.
    const handler = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return
      if (e.key === 's') { e.preventDefault(); void persist().catch(error => setError(error.message)) }
      // The assistant composer and dialogs have their own meaning for Ctrl/⌘ + Enter.
      if (e.key === 'Enter' && !(e.target as Element | null)?.closest?.('.assistant-drawer, dialog')) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) shortcut.current() }
    }
    window.addEventListener('keydown', handler, true); return () => window.removeEventListener('keydown', handler, true)
  }, [persist])

  // On narrow screens the project rail is a drawer: move focus into it, and let Escape close it.
  useEffect(() => {
    if (!railOpen) return
    const opener = document.activeElement as HTMLElement | null
    document.querySelector<HTMLElement>('#project-navigation button')?.focus()
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setRailOpen(false) }
    window.addEventListener('keydown', close)
    return () => { window.removeEventListener('keydown', close); if (opener?.isConnected) opener.focus() }
  }, [railOpen])

  return <div className={`workbench${typing ? ' is-typing' : ''}`} data-theme={resolvedTheme === 'light' ? 'light' : 'dark'}>
    <a className="wb-skip" href="#workbench-editor">Skip to code editor</a>
    <header className="workbench-header"><button type="button" className="mobile-project-menu" aria-label="Open Workspace Navigation" aria-expanded={railOpen} aria-controls="project-navigation" onClick={() => setRailOpen(!railOpen)}><FolderOpen size={17} /></button><Link href="/" className="workbench-brand"><span><CircuitBoard size={21} /></span><strong>ProjectCraft</strong><span className="brand-sub">STUDIO</span></Link>
      <span className="header-divider" />
      <div className="project-name"><input aria-label="Project name" placeholder="Your Workbench" maxLength={100} spellCheck={false} value={nameEdit ?? draft?.name ?? ''} disabled={!draft} aria-invalid={!!nameProblem} aria-describedby={nameProblem ? 'project-name-error' : undefined}
        onChange={e => { const typed = typingName(e.target.value); setNameEdit(typed); if (draftRef.current && !nameError(typed, 'Project name')) change({ ...draftRef.current, name: cleanName(typed) }) }}
        onBlur={() => setNameEdit(null)}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setNameEdit(null) }} />
        {nameProblem && <span id="project-name-error" role="alert" className="field-error">{nameProblem}</span>}
        {draft && <button type="button" className="phone-board" aria-haspopup="menu" aria-label={`Board: ${board?.name || draft.boardId}. Change Board`} disabled={running} onClick={() => setSheet('board')}><span>{board?.name || draft.boardId}</span><span aria-hidden="true" className="dot" /><span>{saveState}</span><ChevronDown size={12} aria-hidden /></button>}</div>
      <span className={`save-status ${dirty ? 'dirty' : ''}`}><span />{saveState}</span>
      <div className="header-actions"><button className="icon-button" aria-label="Toggle Color Theme" title="Toggle Color Theme" onClick={() => setTheme(resolvedTheme === 'light' ? 'dark' : 'light')}>{resolvedTheme === 'light' ? <Moon size={17} /> : <Sun size={17} />}</button><button className="icon-button" aria-label="Studio Settings" title="Studio Settings" onClick={() => setSettingsOpen(true)}><Settings size={17} /></button><ExportMenu disabled={!project} wokwi={!!draft && wokwiSupported(draft.boardId)} onExport={kind => void exportProject(kind)} /><button aria-label="Assistant" aria-pressed={assistant} onClick={toggleAssistant} disabled={!project} title="Project Assistant"><Bot size={16} /><span>Assistant</span></button>
        <button type="button" className="phone-build" onClick={() => void build()} disabled={!project || building}>{buildIcon}{builder === 'build' ? 'Building…' : draft?.boardId === 'pi4' ? 'Check' : 'Build'}</button>
        <button type="button" className="primary phone-run" disabled={runDisabled} onClick={() => void start()} title={runTitle}>{runIcon}{runLabel}</button>
        <button ref={moreButton} type="button" className="icon-button phone-more" aria-label="More Actions" aria-haspopup="menu" aria-expanded={sheet === 'more'} title="More Actions" onClick={() => setSheet('more')}><MoreHorizontal size={18} /></button></div>
    </header>
    {notice && <div role="status" className="workbench-notice">{notice}</div>}
    {removed && removed.projectId === project?.id && draft && connectivity(draft.circuit) === removed.after && <div role="status" className="workbench-notice"><span>{removed.text}</span><button type="button" className="small-button" onClick={restoreRemoved}>Restore</button><button type="button" className="icon-button" aria-label="Dismiss Removal Notice" onClick={() => setRemoved(null)}><X size={14} /></button></div>}
    {compilerMissing && draft && draft.boardId !== 'pi4' && <div role="note" className="workbench-notice"><span>{COMPILER_HELP}</span><button type="button" className="small-button" onClick={() => setSettingsOpen(true)}>Check Setup</button></div>}
    {error && <div role="alert" className="workbench-error"><span>{error}</span><button onClick={() => project ? void persist().then(() => setError('')).catch(e => setError(e.message)) : void load()}>{project ? 'Retry Save' : 'Retry Connection'}</button>{project && <button onClick={downloadDraft}>Export Local Draft</button>}<button className="icon-button" aria-label="Dismiss Message" onClick={() => setError('')}><X size={14} /></button></div>}
    <div className="workbench-body">
      <aside id="project-navigation" aria-label="Workspace" className={`project-rail ${railOpen ? 'is-open' : ''}`}><div className="mobile-rail-title"><h2>Projects</h2><button type="button" className="icon-button" aria-label="Close Workspace Navigation" onClick={() => setRailOpen(false)}><X size={18} /></button></div>
        <div className="rail-section"><div className="rail-heading"><span>Project</span></div>
          <label className="sr-only" htmlFor="project-switcher">Open Project</label><Select id="project-switcher" aria-label="Open Project" value={project?.id || ''} placeholder="Open a Project" options={projects.map(p => ({ value: p.id, label: p.name }))} onChange={async id => { try { await persist(); const selected = await request<Project>(`/projects/${id}`); await activate(selected) } catch (err) { setError(err instanceof Error ? err.message : 'Could not open project') } }} />
          {publicSite && <p className="rail-note"><Lock size={13} aria-hidden="true" />Only you can see these projects. They are kept for this browser.</p>}
          <button type="button" className="rail-action" onClick={() => { setRailOpen(false); setDialog(true) }}><Plus size={15} />New Project</button>
          <button type="button" className="rail-action" onClick={() => importInput.current?.click()}><Upload size={15} />Import Project</button>
          <button type="button" className="rail-action" disabled={!project} onClick={() => { setRailOpen(false); setResults('runs'); setSurface('results') }}><History size={15} />Run History<span className="count">{runs.length}</span></button>
          {project && <ConfirmButton key={project.id} className="rail-action" label="Delete Project" confirmLabel="Confirm Delete" accessibleName={project.name} icon={<Trash2 size={15} />} disabled={building} onConfirm={() => void removeProject()} />}
        </div>
        <FileSection key={project?.id} draft={draft} activeFile={currentFile?.name} onOpen={name => { setActiveFile(name); setSurface('code'); setRailOpen(false) }} onChange={(files, active) => { if (draftRef.current) { change({ ...draftRef.current, files }); setActiveFile(active) } }} />
        </aside>
      {railOpen && <button className="mobile-rail-backdrop" aria-label="Dismiss Workspace Navigation" tabIndex={-1} onClick={() => setRailOpen(false)} />}<main className="workbench-main">
        <div className="workbench-toolbar"><div className="board-picker"><Cpu size={16} /><label className="sr-only" htmlFor="board-profile">Board Profile</label><Select id="board-profile" aria-label="Board Profile" value={draft?.boardId || 'uno'} disabled={!draft || running} options={boards.map(b => ({ value: b.id, label: b.name, group: b.mode === 'raspberry-pi' ? 'Raspberry Pi' : 'Arduino' }))} onChange={chooseBoard} /></div><span className="target-capability">{board?.fqbn || 'Python syntax check'}</span><div className="build-controls"><button className="quiet-button" aria-label="Undo" onClick={() => void step('undo')} disabled={undoDisabled} title="Undo the last saved change to this project"><RotateCcw size={15} /><span>Undo</span></button><button className="quiet-button" aria-label="Redo" onClick={() => void step('redo')} disabled={redoDisabled} title="Redo the change you undid"><RotateCw size={15} /><span>Redo</span></button><button className="build-button" onClick={() => void build()} disabled={!project || building}>{buildIcon}{buildLabel}</button><button className="primary" disabled={runDisabled} onClick={() => void start()} title={runTitle}>{runIcon}{runLabel}</button></div></div>
        {building && <div className="build-progress" role="progressbar" aria-label="Build in progress" />}
        <div className="mobile-surfaces" role="tablist" aria-label="Work Surface">{([['code', 'Code', Code2], ['circuit', 'Circuit', CircuitBoard], ['results', 'Results', History]] as const).map(([id, label, Icon]) => <button key={id} type="button" role="tab" aria-selected={surface === id} onClick={() => setSurface(id)}><Icon size={15} />{label}</button>)}</div>
        {loading ? <div className="workbench-empty"><Loader2 className="spin" />Opening your local workspace…</div> : !draft ? <div className="workbench-empty"><div className="welcome-mark"><CircuitBoard size={40} /></div><span className="eyebrow">A Workbench for Curious Minds</span><h1>Build Something.<br />Understand How It Works.</h1><p>Code, connect and inspect real firmware.<br />Start from a template. No AI key required.</p><button className="primary" onClick={() => setDialog(true)}>Create a Project<ArrowRight size={16} /></button></div> : <>
          <div className={`work-surfaces surface-${surface}${circuitExpanded ? ' circuit-expanded' : ''}`}>
            <section className="code-surface" id="workbench-editor" aria-label="Code Editor" tabIndex={-1}><div className="surface-title"><span><Code2 size={15} />{currentFile?.name}</span><span>{currentFile?.name.endsWith('.py') ? 'Python' : 'Arduino C++'} · Revision {project?.revision}</span></div>
              <div className="monaco-wrap"><Editor height="100%" path={`${project?.id}/${currentFile?.name}`} value={currentFile?.content || ''} language={currentFile?.name.endsWith('.py') ? 'python' : currentFile?.name.endsWith('.md') ? 'markdown' : 'cpp'} theme={resolvedTheme === 'light' ? 'vs' : 'vs-dark'} onChange={value => currentFile && change({ ...draft, files: draft.files.map(f => f.name === currentFile.name ? { ...f, content: value || '' } : f) })} onMount={(instance, monaco) => { editorRef.current = instance; monacoRef.current = monaco; instance.onDidFocusEditorText(() => setTyping(true)); instance.onDidBlurEditorText(() => setTyping(false)) }} options={{ fontSize: settings.fontSize, lineHeight: Math.round(settings.fontSize * (phone ? 1.6 : 1.75)), tabSize: settings.tabSize, insertSpaces: true, detectIndentation: false, minimap: { enabled: settings.minimap && !phone }, padding: { top: phone ? 8 : 18 }, ...(phone ? { lineNumbersMinChars: 2, lineDecorationsWidth: 8, folding: false, glyphMargin: false } : {}), scrollBeyondLastLine: false, automaticLayout: true, wordWrap: settings.wordWrap ? 'on' : 'off', fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace' }} /></div>
              <CodeKeys editor={() => editorRef.current} />
              <div className="editor-footer"><span className="footer-file">{currentFile?.name}</span><span>{currentFile?.content.split('\n').length || 0} Lines</span><span className="footer-encoding">UTF-8</span><span className="editor-hint">Ctrl + M lets Tab leave the editor</span><button title="Save now (Ctrl/⌘ + S)" onClick={() => void persist().catch(e => setError(e.message))}><Save size={12} />{saveState}</button></div>
            </section>
            <section className="circuit-surface" aria-label="Circuit"><div className="surface-title"><span><CircuitBoard size={15} />Circuit{running && <span className="execution-label">● Simulating</span>}</span><button type="button" className="icon-button surface-expand" aria-pressed={circuitExpanded} aria-label={circuitExpanded ? 'Show the Code Editor' : 'Expand Circuit'} title={circuitExpanded ? 'Show the code editor again (Esc)' : 'Give the circuit the full width'} onClick={() => setCircuitExpanded(value => !value)}>{circuitExpanded ? <Shrink size={15} /> : <Expand size={15} />}</button></div>{board && <CircuitCanvas circuit={draft.circuit} board={board} states={states} levels={levels} timing={timing} timeUs={timeUs} running={running} displays={displays} onButton={button} controls={pots} onControl={pot} onChange={editCircuit} />}</section>
          </div>
          <ResultsPanel tab={results} onTab={setResults} counts={{ problems: run?.diagnostics.length || 0, wiring: wiring?.findings.filter(f => f.severity !== 'info').length || 0 }}
            status={building ? `Building… ${buildSeconds} s` : stale ? 'Edited since the last build' : run ? `${run.status} · ${run.engine}` : 'No checks run yet'} statusTone={stale ? 'stale' : run?.valid ? 'passed' : ''}>
              {results === 'problems' && stale && !!run?.diagnostics.length && <p className="result-caption">From the last build, before your latest edits. Build again to check them.</p>}
              {results === 'problems' && (run?.diagnostics.length ? <ProblemList diagnostics={run.diagnostics} onJump={jump} /> : <p className="empty-result">{run?.valid ? stale ? `Showing a saved result from revision ${run.sourceRevision}. Run or build to check the current source.` : 'This revision passed its compiler check.' : simulated ? 'Press Run (Ctrl/⌘ + Enter) to build and simulate. Compiler problems appear here; select one to jump to its source.' : 'Press Build (Ctrl/⌘ + Enter) to compile. Select a problem to jump to its source.'}</p>)}
              {results === 'output' && <pre className="build-output">{run ? `Run ${run.id}\nRevision ${run.sourceRevision} · ${run.boardId} · ${run.durationMs} ms\n\n${run.output}` : 'No build output yet. Press Run or Build; AI is not required.'}</pre>}
              {results === 'plotter' && <Plotter events={events} timeUs={timeUs} />}
              {results === 'serial' && <SerialMonitor events={events} running={running} waiting={waiting} starting={running && !!notice && timeUs === 0} python={draft.boardId === 'pi4'} onSend={line => worker.current?.postMessage({ type: 'serial', text: `${line}\n` })} />}
              {results === 'signals' && <Signals events={events} timeUs={timeUs} dropped={dropped} />}
              {results === 'runs' && <div className="run-list">{!runs.length && <p className="empty-result">Every build and saved recording appears here with its source revision.</p>}{runs.map(item => <button key={item.id} onClick={() => { setRun(item); if (item.trace) { setEvents(item.trace); setTimeUs(item.durationMs * 1000); setDropped(item.dropped || 0); setResults('signals') } else setResults('output') }}><span className={`run-dot ${item.valid ? 'passed' : ''}`} /><strong>{item.engine}</strong><span>{item.origin}</span><span>rev {item.sourceRevision}</span><span>{item.status}</span>{item.startedAt && <time dateTime={item.startedAt}>{formatWhen(item.startedAt)}</time>}<code>{item.id.slice(0, 8)}</code></button>)}</div>}
              {results === 'compare' && <CompareRuns runs={runs} />}
              {results === 'wiring' && <WiringCheck report={wiring} error={wiringError} savedRevision={project?.revision} dirty={dirty} onJump={(file, line) => jump(file, line)} />}
              {results === 'challenges' && <Challenges boardId={draft.boardId} events={events} />}
              {results === 'notes' && <label className="experiment-notes"><span>Prediction, observations and limitations</span><textarea aria-label="Project notes" maxLength={20_000} value={draft.notes} onChange={e => change({ ...draft, notes: e.target.value })} placeholder="What do you expect to happen? What did you observe?" /></label>}
          </ResultsPanel>
        </>}
        <footer className="workbench-status"><span><span className="status-dot" />{project ? `Connected · ${project.name}` : 'Connected'}</span><span>{running ? `${(timeUs / 1e6).toFixed(2)} s simulated` : building ? `${draft?.boardId === 'pi4' ? 'Checking' : 'Compiling'}… ${buildSeconds} s${buildSeconds >= 10 ? ' · a first build can take a while' : ''}` : 'Run builds first when needed'}</span><span><kbd>Ctrl/⌘</kbd><kbd>Enter</kbd> {simulated ? 'Run' : 'Build'}</span></footer>
      </main>
      {assistant && project && <Assistant key={project.id} project={project} patches={patches} beforeSend={persist} onPatch={patch => setPatches(list => [...list, patch])} onDecision={decide} onClose={() => setAssistant(false)} context={() => contextItems({ file: currentFile, diagnostics: run?.diagnostics, events, wiring })} />}
    </div>
    <input type="file" ref={importInput} className="sr-only" aria-label="Import project file" tabIndex={-1} accept=".json,.ino,.py" multiple onChange={e => { const files = [...(e.target.files || [])]; if (files.length) void importFiles(files); e.target.value = '' }} />
    {sheet === 'more' && <ComposerMenu label="More" onClose={closeSheet}>
      <MenuRow role="menuitem" icon={<Cpu size={18} />} name="Board" detail={board?.name} disabled={!draft || running} onSelect={() => setSheet('board')} />
      <MenuRow role="menuitem" icon={<RotateCcw size={18} />} name="Undo" disabled={undoDisabled} onSelect={fromSheet(() => void step('undo'))} />
      <MenuRow role="menuitem" icon={<RotateCw size={18} />} name="Redo" disabled={redoDisabled} onSelect={fromSheet(() => void step('redo'))} />
      <MenuRow role="menuitem" icon={<Bot size={18} />} name="Assistant" disabled={!project} onSelect={fromSheet(toggleAssistant)} />
      <MenuRow role="menuitem" icon={<Package size={18} />} name="Export Project" detail="ProjectCraft bundle" disabled={!project} onSelect={fromSheet(() => void exportProject('bundle'))} />
      <MenuRow role="menuitem" icon={<FileCode2 size={18} />} name="Download Open File" detail={currentFile?.name} disabled={!project} onSelect={fromSheet(() => void exportProject('source'))} />
      <MenuRow role="menuitem" icon={resolvedTheme === 'light' ? <Moon size={18} /> : <Sun size={18} />} name={resolvedTheme === 'light' ? 'Dark Theme' : 'Light Theme'} onSelect={fromSheet(() => setTheme(resolvedTheme === 'light' ? 'dark' : 'light'))} />
      <MenuRow role="menuitem" icon={<Settings size={18} />} name="Studio Settings" onSelect={fromSheet(() => setSettingsOpen(true))} />
      <MenuRow role="menuitem" icon={<House size={18} />} name="ProjectCraft Home" onSelect={fromSheet(() => router.push('/'))} />
    </ComposerMenu>}
    {sheet === 'board' && <ComposerMenu label="Board" onClose={closeSheet}>
      {boards.map(b => <MenuRow key={b.id} role="menuitemradio" checked={b.id === draft?.boardId} name={b.name} detail={b.id === 'uno' ? 'Build And Simulate' : b.id === 'pi4' ? 'Python Simulation' : 'Build Only'} onSelect={() => { chooseBoard(b.id); closeSheet() }} />)}
    </ComposerMenu>}
    {settingsOpen && <SettingsDialog settings={settings} boards={boards} onChange={updateSettings} onClose={() => setSettingsOpen(false)} onSetup={setupChecked} />}
    {dialog && <NewProjectDialog compilerMissing={compilerMissing} defaultBoard={settings.defaultBoard} existingNames={projects.map(p => p.name)} boards={boards} canClose={!!project} onClose={() => setDialog(false)} onCreate={create} onImport={() => importInput.current?.click()} />}
  </div>
}
