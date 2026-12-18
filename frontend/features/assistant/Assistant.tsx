'use client'
import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { Bot, ArrowUp, Square, X, ChevronLeft, ChevronDown, Check, FileDiff, Loader2, AlertTriangle, ShieldCheck, ShieldAlert, ShieldQuestion, Plus, BookOpen, Bug, PencilLine, FileCode2, Terminal, CircuitBoard } from 'lucide-react'
import { useAgentEngine, type ChatMessage, type ToolCallEntry } from '@/hooks/useAgentEngine'
import type { ModelConfig } from '@/hooks/useAgentEngine'
import type { ModelSection } from '@/lib/arduino-studio/agent-types'
import { ModelSettings } from './ModelSettings'
import { ConfirmButton } from '../workspace/ConfirmButton'
import { useLocalStorage } from '@/hooks/useLocalStorage'
import type { Project, Patch, Verification } from '../project/types'
import { Markdown } from './Markdown'
import { diffLines, diffStats, hunks } from './diff'
import { simulateHeadless, type SimulationRequest } from '../execution/headless'
import { displayLines, displaySummary } from '../execution/i2c'
import { ComposerMenu, MenuRow } from './ComposerMenu'
import { withContext, type ContextItem, type ContextKind } from './context'

const STARTERS = {
  explain: ['Check my wiring against the sketch', 'What does my latest recording show?', 'Which pins on this board support PWM?'],
  debug: ['Why does my build fail?', 'Why is my LED not behaving as expected?'],
  modify: ['Make the LED blink twice per second', 'Print the button state only when it changes'],
} as const

type Intent = 'explain' | 'debug' | 'modify'
const INTENTS: { id: Intent; name: string; detail: string; icon: typeof BookOpen }[] = [
  { id: 'explain', name: 'Explain', detail: 'Reads your project, changes nothing', icon: BookOpen },
  { id: 'debug', name: 'Debug', detail: 'Finds the cause and drafts a fix', icon: Bug },
  { id: 'modify', name: 'Modify', detail: 'Drafts the change you describe', icon: PencilLine },
]
const CONTEXT_ICONS: Record<ContextKind, typeof BookOpen> = { file: FileCode2, problems: AlertTriangle, serial: Terminal, wiring: CircuitBoard }
const PLACEHOLDERS: Record<Intent, string> = { explain: 'Ask about your project…', debug: 'Describe what goes wrong…', modify: 'Describe the change you want…' }
/** Six lines of 24 px; past that the box scrolls without showing a bar. */
const COMPOSER_MAX = 144

const WELCOME = 'Ask about this experiment. **Explain** reads your project without changing it; **debug** and **modify** can draft edits, which I compile and wiring-check before you review them. Your files, builds and emulator work without AI.'

function argHint(call: ToolCallEntry) {
  const value = call.args?.path ?? call.args?.query
  return typeof value === 'string' ? value : ''
}

function ToolActivity({ calls }: { calls: ToolCallEntry[] }) {
  if (!calls.length) return null
  return <ol className="tool-activity" aria-label="Assistant steps">{calls.map(call => <li key={call.id} className={call.status}>
    <details>
      <summary>
        {call.status === 'running' ? <Loader2 size={12} className="spin" aria-label="Running" /> : call.status === 'error' ? <AlertTriangle size={12} aria-label="Failed" /> : <Check size={12} aria-label="Done" />}
        <span>{call.label}</span>{argHint(call) && <code>{argHint(call)}</code>}
        {call.elapsedMs != null && <small>{call.elapsedMs < 1000 ? `${call.elapsedMs} ms` : `${(call.elapsedMs / 1000).toFixed(1)} s`}</small>}
      </summary>
      {call.result && <pre>{call.result}</pre>}
    </details>
  </li>)}</ol>
}

function Message({ message }: { message: ChatMessage }) {
  const isUser = message.role === 'user'
  return <div className={`assistant-message ${message.role} ${message.type === 'error' ? 'error' : ''}`}>
    <span>{isUser ? 'You' : 'Assistant'}</span>
    {message.thinking && <details className="assistant-thinking"><summary>Reasoning</summary><p>{message.thinking}</p></details>}
    <ToolActivity calls={message.toolCalls ?? []} />
    {isUser || message.type === 'error' ? <p>{message.content}</p> : message.content && <Markdown text={message.content} />}
  </div>
}

function VerificationBadges({ verification }: { verification?: Verification }) {
  if (!verification) return <p className="verify-row unknown"><ShieldQuestion size={14} />Not verified by the assistant. Build it yourself after applying.</p>
  const { build, wiring } = verification
  const size = build.summary.split('\n').find(line => line.startsWith('Sketch uses'))
  const issues = wiring?.findings.filter(f => f.severity !== 'info') ?? []
  return <div className="verify">
    <p className={`verify-row ${build.status}`}>{build.status === 'passed' ? <ShieldCheck size={14} /> : <ShieldAlert size={14} />}
      <span>Draft build {build.status} <small>({build.engine === 'python-ast' ? 'Python syntax check' : `Arduino CLI, ${build.boardId}`})</small>{size && <small> · {size.replace(/ Maximum is.*$/, '')}</small>}</span></p>
    {build.status !== 'passed' && <pre className="verify-detail">{build.summary}</pre>}
    {wiring && <p className={`verify-row ${issues.length ? 'warn' : 'passed'}`}>{issues.length ? <ShieldAlert size={14} /> : <ShieldCheck size={14} />}
      <span>{issues.length ? `${issues.length} wiring ${issues.length === 1 ? 'finding' : 'findings'}` : 'Wiring check clean'}</span></p>}
    {issues.length > 0 && <ul className="verify-findings">{issues.map((f, i) => <li key={i}><code>{f.code}</code>{f.line ? ` ${f.file}:${f.line}` : ''} — {f.message}</li>)}</ul>}
  </div>
}

function FileDiffView({ name, before, after }: { name: string; before: string | undefined; after: string }) {
  const lines = diffLines(before ?? '', after)
  const { added, removed } = diffStats(lines)
  return <details open className="file-diff"><summary><code>{name}</code>{before === undefined && <small> new file</small>}<span className="diff-stat"><ins>+{added}</ins> <del>−{removed}</del></span></summary>
    <div className="unified-diff" role="table" aria-label={`Changes to ${name}`}>{hunks(lines).map((hunk, h) => <div key={h} role="rowgroup">
      <div className="hunk-head" role="row"><span role="cell">@@ line {hunk.oldStart} → {hunk.newStart}</span></div>
      {hunk.lines.map((line, i) => <div key={i} role="row" className={`diff-line ${line.kind}`}>
        <span role="cell" className="ln">{line.oldNo ?? ''}</span><span role="cell" className="ln">{line.newNo ?? ''}</span>
        <span role="cell" className="mark" aria-label={line.kind === 'add' ? 'added' : line.kind === 'del' ? 'removed' : undefined}>{line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' '}</span>
        <code role="cell">{line.text || ' '}</code></div>)}
    </div>)}</div>
  </details>
}

function Proposal({ patch, project, busy, onDecision, onError }: { patch: Patch; project: Project; busy: boolean; onDecision: (patch: Patch, action: 'apply' | 'reject') => Promise<void>; onError: (message: string) => void }) {
  const stale = patch.baseRevision !== project.revision
  const changed = patch.after.files.filter(file => patch.before.files.find(f => f.name === file.name)?.content !== file.content)
  return <section className="proposal" aria-label="Proposed changes">
    <h3><FileDiff size={16} />Proposed Changes <small>{changed.length} {changed.length === 1 ? 'file' : 'files'} · from revision {patch.baseRevision}</small></h3>
    <VerificationBadges verification={patch.verification} />
    {patch.explanation && <details className="proposal-why"><summary>Explanation</summary><Markdown text={patch.explanation} /></details>}
    {changed.map(file => <FileDiffView key={file.name} name={file.name} before={patch.before.files.find(f => f.name === file.name)?.content} after={file.content} />)}
    {stale && <p className="proposal-stale">The project changed after this proposal was made. Reject it and ask again.</p>}
    <div className="proposal-actions">
      <button className="primary" disabled={stale || busy} onClick={() => onDecision(patch, 'apply').catch(e => onError(e.message))}>Apply Changes</button>
      <button onClick={() => onDecision(patch, 'reject').catch(e => onError(e.message))}>Reject</button>
    </div>
  </section>
}

export function Assistant({ project, patches, beforeSend, onPatch, onDecision, onClose, context }: { project: Project; patches: Patch[]; beforeSend: () => Promise<Project>; onPatch: (patch: Patch) => void; onDecision: (patch: Patch, action: 'apply' | 'reject') => Promise<void>; onClose: () => void; context?: () => ContextItem[] }) {
  const [models, setModels] = useLocalStorage<ModelSection[]>('studio-model-sections', [])
  const [settings, setSettings] = useState(false), [input, setInput] = useState(''), [error, setError] = useState('')
  const [history, setHistory] = useState<ChatMessage[]>([])
  useEffect(() => { let active = true; fetch(`/api/studio/workspace?workspaceId=${project.id}&section=chat`).then(r => r.json()).then(body => { if (active && body.success) setHistory(body.data.messages || []) }).catch(() => {}); return () => { active = false } }, [project.id])
  const [intent, setIntent] = useState<Intent>('explain')
  const [menu, setMenu] = useState<'mode' | 'context' | null>(null)
  const [attached, setAttached] = useState<ContextKind[]>([])
  const active = models.find(m => m.isActive)
  const config: ModelConfig | undefined = active ? { ...active, model: active.model, provider: active.provider } : undefined
  const agent = useAgentEngine(undefined, { workspaceId: project.id, skipLegacySync: true, intent,
    getContext: () => ({ files: project.files, deviceMode: project.boardId === 'pi4' ? 'raspberry-pi' : 'arduino' }),
    modelConfig: config, onPatch, initialMessages: history, welcomeMessage: WELCOME,
    // RUN_SIMULATION runs here, in the browser, with the same engines as the Run button; the backend waits for this POST.
    onClientRequest: request => {
      void (async () => {
        let body: Record<string, unknown>
        try {
          const result = await simulateHeadless(request.payload as unknown as SimulationRequest)
          body = { trace: result.events, durationUs: result.durationUs, dropped: result.dropped, notice: result.notice, screens: Object.entries(result.displays).map(([id, state]) => ({ id, summary: displaySummary(state), lines: displayLines(state) })) }
        } catch (e) { body = { error: (e instanceof Error ? e.message : 'Simulation failed').slice(0, 500) } }
        await fetch(`/api/agent/client-results/${request.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {})
      })()
    } })
  const busy = ['thinking', 'streaming', 'calling_tool'].includes(agent.status)
  const scroll = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const modeButton = useRef<HTMLButtonElement>(null), contextButton = useRef<HTMLButtonElement>(null)
  // Opening the drawer moves focus into it; closing returns focus to whatever opened it.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    composer.current?.focus()
    return () => { if (opener?.isConnected) opener.focus() }
  }, [])
  // The box grows with the message up to six lines.
  useLayoutEffect(() => {
    const box = composer.current
    if (!box) return
    box.style.height = 'auto'
    box.style.height = `${Math.min(box.scrollHeight, COMPOSER_MAX)}px`
  }, [input, settings])
  const pending = patches.filter(p => p.status === 'proposed')
  const talked = agent.messages.some(message => message.role === 'user')
  const available = menu === 'context' || attached.length ? context?.() ?? [] : []
  const chips = available.filter(item => attached.includes(item.kind))
  const closeMenu = () => { const opener = menu === 'mode' ? modeButton.current : contextButton.current; setMenu(null); opener?.focus() }
  const newConversation = async () => {
    try {
      const response = await fetch(`/api/studio/workspace?workspaceId=${project.id}&section=chat`, { method: 'DELETE' })
      if (!response.ok) throw new Error('The conversation could not be cleared')
      setError(''); setHistory([]); agent.clearHistory(); composer.current?.focus()
    } catch (e) { setError(e instanceof Error ? e.message : 'The conversation could not be cleared') }
  }
  useEffect(() => { const el = scroll.current; if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 160) el.scrollTop = el.scrollHeight }, [agent.messages, pending.length])
  const send = async () => {
    if (!input.trim() || busy) return
    try {
      setError(''); await beforeSend()
      // Read the items again at send time so a rebuild or new output since they were added is what goes.
      const items = (context?.() ?? []).filter(item => attached.includes(item.kind))
      const text = withContext(input.trim(), items)
      setInput(''); setAttached([])
      await agent.sendMessage(text)
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not sync project') }
  }
  const close = () => { if (settings) { setSettings(false); return } agent.stopGeneration(); onClose() }
  const mode = INTENTS.find(item => item.id === intent)!
  return <aside className="assistant-drawer" aria-label="Project Assistant" onKeyDown={event => { if (event.key === 'Escape' && !event.defaultPrevented) close() }}>
    <header><div><Bot size={18} /><strong>{settings ? 'AI Providers' : 'Assistant'}</strong></div>
      {!settings && <ConfirmButton className="small-button new-chat" label="New Chat" confirmLabel="Confirm Clear" icon={<Plus size={14} />} disabled={busy || !talked} onConfirm={() => void newConversation()} />}
      <button type="button" className="icon-button" title={settings ? 'Back to the Assistant' : 'Close Assistant (Esc)'} aria-label={settings ? 'Back To Assistant' : 'Close Assistant'} onClick={close}>{settings ? <ChevronLeft size={20} /> : <><X size={18} className="close-x" /><ChevronLeft size={20} className="close-back" /></>}</button></header>
    {settings ? <ModelSettings models={models} onChange={setModels} /> : <>
      <div className="assistant-scroll" ref={scroll} aria-live="polite" tabIndex={0} aria-label="Conversation">
        {agent.messages.length <= 1 && !busy && !pending.length ? <div className="assistant-empty">
          <h2>What Should We Look At?</h2>
          <div className="assistant-starters" role="group" aria-label="Suggested Questions">{STARTERS[intent].map(text => <button type="button" key={text} onClick={() => { setInput(text); composer.current?.focus() }}>{text}</button>)}</div>
        </div> : agent.messages.map(message => <Message key={message.id} message={message} />)}
        {busy && agent.status === 'thinking' && <p className="assistant-working"><Loader2 size={12} className="spin" />Working…</p>}
        {pending.map(patch => <Proposal key={patch.id} patch={patch} project={project} busy={busy} onDecision={onDecision} onError={setError} />)}
      </div>
      {error && <p role="alert" className="error-note">{error}</p>}
      <form className="assistant-composer" onSubmit={event => { event.preventDefault(); void send() }}>
        <div className="composer-box">
          {chips.length > 0 && <ul className="composer-chips" aria-label="Added Context">{chips.map(item => { const Icon = CONTEXT_ICONS[item.kind]; return <li key={item.kind}><Icon size={14} aria-hidden="true" /><span>{item.label}</span><button type="button" aria-label={`Remove ${item.label}`} title={`Remove ${item.label}`} onClick={() => { setAttached(list => list.filter(kind => kind !== item.kind)); composer.current?.focus() }}><X size={14} /></button></li> })}</ul>}
          <label className="sr-only" htmlFor="assistant-input">Message the Assistant</label>
          <textarea ref={composer} id="assistant-input" rows={1} maxLength={20_000} value={input} placeholder={PLACEHOLDERS[intent]}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send() } }} />
          <div className="composer-bar">
            <button type="button" ref={contextButton} className="composer-plus" aria-label="Add Context" title="Add Context" aria-haspopup="menu" aria-expanded={menu === 'context'} disabled={!context} onClick={() => setMenu(menu === 'context' ? null : 'context')}><Plus size={20} /></button>
            <button type="button" ref={modeButton} className="composer-chip" aria-label={`Mode: ${mode.name}`} title="Change Mode" aria-haspopup="menu" aria-expanded={menu === 'mode'} disabled={busy} onClick={() => setMenu(menu === 'mode' ? null : 'mode')}>{mode.name}<ChevronDown size={15} /></button>
            <span className="composer-spacer" />
            <button type="button" className="composer-model" aria-label={`AI Model: ${active?.name || 'Server Default'}`} title="Change AI Model" onClick={() => setSettings(true)}><span>{active?.name || 'Server Default'}</span><ChevronDown size={14} /></button>
            {busy ? <button type="button" className="composer-send" aria-label="Stop Assistant" title="Stop" onClick={agent.stopGeneration}><Square size={14} /></button>
              : <button className="composer-send primary" aria-label="Send Message" title="Send (Ctrl + Enter)" disabled={!input.trim()}><ArrowUp size={18} /></button>}
          </div>
          {menu === 'mode' && <ComposerMenu label="Mode" onClose={closeMenu}>{INTENTS.map(item => <MenuRow key={item.id} role="menuitemradio" checked={intent === item.id} icon={<item.icon size={18} />} name={item.name} detail={item.detail} onSelect={() => { setIntent(item.id); closeMenu() }} />)}</ComposerMenu>}
          {menu === 'context' && <ComposerMenu label="Add Context" onClose={closeMenu}>{available.length ? available.map(item => { const Icon = CONTEXT_ICONS[item.kind]; return <MenuRow key={item.kind} role="menuitemcheckbox" checked={attached.includes(item.kind)} icon={<Icon size={18} />} name={item.kind === 'file' ? 'Open File' : item.label} detail={item.kind === 'file' ? item.label : item.detail} onSelect={() => { setAttached(list => list.includes(item.kind) ? list.filter(kind => kind !== item.kind) : [...list, item.kind]); closeMenu() }} /> }) : <MenuRow role="menuitemcheckbox" checked={false} disabled icon={<Plus size={18} />} name="Nothing To Add Yet" detail="Build, run or check the wiring first" onSelect={() => {}} />}</ComposerMenu>}
        </div>
      </form>
    </>}
  </aside>
}
