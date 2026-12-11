'use client'
import { useEffect, useMemo } from 'react'
import { CheckCircle2, Circle } from 'lucide-react'
import { useLocalStorage } from '@/hooks/useLocalStorage'
import type { ProjectContent, TraceEvent } from '../project/types'
import { CHALLENGES } from './challenges'

/** The challenges for this board, each judged against the run on screen. Passed ones are remembered in this browser. */
export function Challenges({ boardId, events }: { boardId: ProjectContent['boardId']; events: TraceEvent[] }) {
  const [passed, setPassed] = useLocalStorage<string[]>('projectcraft:challenges', [])
  const results = useMemo(() => CHALLENGES.filter(c => c.board === boardId).map(challenge => ({ challenge, outcome: events.length ? challenge.check(events) : null })), [boardId, events])
  const fresh = results.filter(r => r.outcome?.done && !passed.includes(r.challenge.id)).map(r => r.challenge.id).join(',')
  useEffect(() => { if (fresh) setPassed(current => [...new Set([...current, ...fresh.split(',')])]) }, [fresh, passed, setPassed])

  if (!results.length) return <p className="empty-result">Challenges need a simulated board: Arduino Uno or Raspberry Pi.</p>
  return <ul className="challenges">{results.map(({ challenge, outcome }) => {
    const done = outcome?.done || passed.includes(challenge.id)
    return <li key={challenge.id}>
      {done ? <CheckCircle2 size={18} className="done" aria-label="Passed" /> : <Circle size={18} aria-label="Not passed yet" />}
      <div>
        <h3>{challenge.title}</h3>
        <p>{challenge.goal}</p>
        <p className={outcome?.done ? 'done' : ''}>{outcome ? `This run: ${outcome.detail}` : 'Change the code, press Run, and the result appears here.'}</p>
        <details><summary>Hint</summary><p>{challenge.hint}</p></details>
      </div>
    </li>
  })}</ul>
}
