'use client'
import { useEffect, useRef, useState } from 'react'
import { SendHorizontal } from 'lucide-react'
import type { TraceEvent } from '../project/types'
import { transcript } from '../execution/serial-plot'

export const SERIAL_MAX = 200

/** What the program printed, and a line to type back to it while it runs. */
export function SerialMonitor({ events, running, waiting, starting, python, onSend }: { events: TraceEvent[]; running: boolean; waiting: boolean; starting: boolean; python: boolean; onSend: (line: string) => void }) {
  const [text, setText] = useState('')
  const root = useRef<HTMLDivElement>(null), follow = useRef(true)
  const parts = transcript(events)
  const printed = parts.some(part => !part.typed)

  // Stay on the newest output unless the user has scrolled up to read.
  useEffect(() => {
    const box = root.current?.closest('.result-content')
    if (!box) return
    const track = () => { follow.current = box.scrollHeight - box.scrollTop - box.clientHeight < 32 }
    box.addEventListener('scroll', track)
    return () => box.removeEventListener('scroll', track)
  }, [])
  useEffect(() => {
    const box = root.current?.closest('.result-content')
    if (box && follow.current) box.scrollTop = box.scrollHeight
  }, [events])

  const send = (event: React.FormEvent) => {
    event.preventDefault()
    if (!running) return
    follow.current = true
    onSend(text.trim()); setText('')
  }
  const caption = waiting && running ? 'The script is waiting for input. Type a line below and press Enter.'
    : printed ? 'Serial output · simulated time'
    : starting ? 'Starting the simulation…'
    : running ? 'Running. Nothing has been printed yet.'
    : python ? 'No output yet. Run a script that calls print().' : 'No serial output yet. Run a sketch that calls Serial.print().'

  return <div className="serial-monitor" ref={root}>
    <div className={`result-caption ${waiting && running ? 'waiting' : ''}`} role="status">{caption}</div>
    <pre className="serial-output">{parts.map((part, i) => part.typed ? <span key={i} className="serial-typed">{part.text}</span> : part.text)}</pre>
    <form className="serial-input" onSubmit={send} noValidate>
      <input aria-label="Serial Input" aria-describedby="serial-input-hint" maxLength={SERIAL_MAX} spellCheck={false} autoComplete="off" autoCapitalize="none"
        placeholder={running ? 'Type a Line to Send' : 'Press Run to Send Input'} value={text} disabled={!running} onChange={event => setText(event.target.value)} />
      <button type="submit" disabled={!running} title="Send the line, followed by a newline"><SendHorizontal size={14} />Send</button>
      <span id="serial-input-hint" className="sr-only">{python ? 'The line is returned by input() in your script.' : 'The line and a newline arrive on Serial in your sketch.'}</span>
    </form>
  </div>
}
