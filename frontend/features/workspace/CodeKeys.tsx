'use client'

import type { editor } from 'monaco-editor'

const KEYS: { text: string, label: string }[] = [
  { text: '\t', label: 'Tab' },
  { text: '{', label: 'Open Brace' },
  { text: '}', label: 'Close Brace' },
  { text: '(', label: 'Open Parenthesis' },
  { text: ')', label: 'Close Parenthesis' },
  { text: ';', label: 'Semicolon' },
  { text: '<', label: 'Less Than' },
  { text: '>', label: 'Greater Than' },
  { text: '"', label: 'Double Quote' },
  { text: '=', label: 'Equals' },
  { text: '[', label: 'Open Bracket' },
  { text: ']', label: 'Close Bracket' },
  { text: '#', label: 'Hash' },
]

/** Keys that phone keyboards bury, shown above the keyboard while code is being typed. */
export function CodeKeys({ editor }: { editor: () => editor.IStandaloneCodeEditor | null }) {
  const press = (text: string) => {
    const instance = editor()
    if (!instance) return
    if (text === '\t') instance.trigger('code-keys', 'tab', null)
    else instance.trigger('code-keys', 'type', { text })
    instance.focus()
  }
  // Pointer-down default would move focus off the editor and close the keyboard.
  const keep = (event: React.PointerEvent) => event.preventDefault()
  return <div className="code-keys" role="toolbar" aria-label="Code Keys">
    <div>{KEYS.map(key => <button key={key.label} type="button" tabIndex={-1} aria-label={key.label} onPointerDown={keep} onClick={() => press(key.text)}>{key.text === '\t' ? 'Tab' : key.text}</button>)}</div>
    <button type="button" tabIndex={-1} onPointerDown={keep} onClick={() => (document.activeElement as HTMLElement | null)?.blur()}>Done</button>
  </div>
}
