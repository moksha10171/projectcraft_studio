'use client'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, CircuitBoard, FileCode2, FolderOpen, Gauge, Lightbulb, Loader2, Music, RotateCw, ToggleLeft, X } from 'lucide-react'
import type { Board, ProjectContent } from '../project/types'
import { cleanName, nameError, typingName } from '@/lib/text'
import { Select } from '../ui/Select'

export const TEMPLATES = [
  { id: 'blink', title: 'Blink and Observe', text: 'Timing, GPIO and serial', icon: Lightbulb },
  { id: 'button', title: 'Button Input', text: 'Read a digital input', icon: ToggleLeft },
  { id: 'dimmer', title: 'Analog Dimmer', text: 'Potentiometer to PWM LED', icon: Gauge },
  { id: 'servo', title: 'Servo Control', text: 'Pulse width to angle', icon: RotateCw },
  { id: 'buzzer', title: 'Buzzer Melody', text: 'Frequencies you can hear', icon: Music },
  { id: 'empty', title: 'Empty Project', text: 'Start from nothing', icon: FileCode2 },
] as const

export const COMPILER_HELP = 'Arduino compiler not found, so Arduino sketches cannot be built here yet. Install arduino-cli (Check Setup in Settings gives the command), or use a Raspberry Pi project, which runs without it.'

/** A readable default name that does not repeat one already in use. */
export function suggestName(title: string, existing: string[]): string {
  const taken = new Set(existing.map(name => name.toLowerCase()))
  let candidate = title
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${title} ${n}`
  return candidate
}

export interface NewProjectInput { name: string; boardId: ProjectContent['boardId']; template: string }

export function NewProjectDialog({ boards, existingNames, compilerMissing, defaultBoard, canClose, onClose, onCreate, onImport }: { boards: Board[]; existingNames: string[]; compilerMissing: boolean; defaultBoard?: ProjectContent['boardId'] | null; canClose: boolean; onClose: () => void; onCreate: (input: NewProjectInput) => Promise<void>; onImport: () => void }) {
  const [typed, setTyped] = useState<string | null>(null) // Null while the suggested name is in use.
  // Until the person picks one: their preferred board, else one that can run here. Without a compiler only the
  // Raspberry Pi runs, and the compiler check answers after the dialog opens, so this is derived, not stored.
  const [picked, setBoard] = useState<ProjectContent['boardId'] | null>(null)
  const boardId = picked ?? defaultBoard ?? (compilerMissing ? 'pi4' : 'uno')
  const [template, setTemplate] = useState<string>('blink')
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const dialog = useRef<HTMLDialogElement>(null), field = useRef<HTMLInputElement>(null)
  // The analog dimmer needs an ADC, which the Raspberry Pi does not have.
  const choices = TEMPLATES.filter(item => boardId !== 'pi4' || item.id !== 'dimmer')
  const selected = choices.some(item => item.id === template) ? template : 'blink'
  const name = typed ?? suggestName(choices.find(item => item.id === selected)!.title, existingNames)
  const problem = nameError(name, 'Project name')

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal()
    field.current?.select()
  }, [])

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setTouched(true); setFailure('')
    if (problem) { field.current?.focus(); return }
    if (busy) return
    setBusy(true)
    try { await onCreate({ name: cleanName(name), boardId, template: selected }) }
    catch (error) { setFailure(error instanceof Error ? error.message : 'Could not create the project.'); setBusy(false) }
  }

  return <dialog ref={dialog} className="new-project-dialog" aria-labelledby="new-project-title" onCancel={event => { event.preventDefault(); if (canClose && !busy) onClose() }}>
    <header><span className="welcome-mark"><CircuitBoard size={24} /></span>{canClose && <button type="button" className="icon-button" aria-label="Close New Project" disabled={busy} onClick={onClose}><X size={18} /></button>}</header>
    <span className="eyebrow">Your Next Project</span><h1 id="new-project-title">Start a New Project</h1>
    <p>Code, connections and real results in a local workspace. No account, no paid compiler, AI optional.</p>
    <form onSubmit={submit} noValidate>
      <label className="field"><span>Project Name</span><input ref={field} aria-label="Project name" value={name} maxLength={100} required spellCheck={false} aria-invalid={touched && !!problem} aria-describedby={touched && problem ? 'new-name-error' : undefined} onChange={event => { setTyped(typingName(event.target.value)); setTouched(true) }} onBlur={() => { if (typed !== null) setTyped(cleanName(typed)) }} />{touched && problem && <span className="field-error" id="new-name-error" role="alert">{problem}</span>}</label>
      <label className="field"><span>Target Board</span><Select aria-label="Target Board" value={boardId} disabled={!boards.length} placeholder="Loading boards…" options={boards.map(board => ({ value: board.id, label: board.name, group: board.mode === 'raspberry-pi' ? 'Raspberry Pi' : 'Arduino' }))} onChange={setBoard} /></label>
      {compilerMissing && boardId !== 'pi4' && <div className="warning-note" role="note"><p>{COMPILER_HELP}</p><button type="button" className="small-button" onClick={() => setBoard('pi4')}>Use Raspberry Pi Instead</button></div>}
      <fieldset className="template-cards"><legend>Starting Point</legend>{choices.map(({ id, title, text, icon: Icon }) => <label key={id} className="template-card"><input type="radio" name="template" value={id} checked={selected === id} onChange={() => setTemplate(id)} /><Icon size={18} aria-hidden="true" /><strong>{title}</strong><span>{text}</span></label>)}</fieldset>
      {failure && <p className="field-error" role="alert">{failure}</p>}
      <button type="submit" className="primary create-project" disabled={busy || !boards.length}>{busy ? <><Loader2 className="spin" size={16} />Creating…</> : <>Create Project<ArrowRight size={16} /></>}</button>
    </form>
    <button type="button" className="import-link" disabled={busy} onClick={onImport}><FolderOpen size={15} />Import a .ino, .py, Wokwi diagram.json or Project Bundle</button>
  </dialog>
}
