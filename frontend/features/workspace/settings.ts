'use client'
import { useCallback, useEffect, useState } from 'react'
import type { ProjectContent } from '../project/types'

/** Preferences for this browser. Projects themselves live on the backend. */
export interface StudioSettings {
  fontSize: number
  tabSize: 2 | 4
  wordWrap: boolean
  minimap: boolean
  /** Board preselected in New Project; null follows the toolchain (Uno, or Raspberry Pi without a compiler). */
  defaultBoard: ProjectContent['boardId'] | null
}

export const DEFAULT_SETTINGS: StudioSettings = { fontSize: 13, tabSize: 2, wordWrap: true, minimap: false, defaultBoard: null }
const KEY = 'projectcraft:settings'
const EVENT = 'projectcraft:settings'

/** Keeps only known keys with valid values, so an old or hand-edited entry cannot break the editor. */
export function parseSettings(raw: string | null): StudioSettings {
  let value: Partial<StudioSettings> = {}
  try { value = raw ? JSON.parse(raw) : {} } catch { /* Defaults. */ }
  if (!value || typeof value !== 'object') value = {}
  const fontSize = Number(value.fontSize)
  return {
    fontSize: Number.isInteger(fontSize) && fontSize >= 11 && fontSize <= 24 ? fontSize : DEFAULT_SETTINGS.fontSize,
    tabSize: value.tabSize === 4 ? 4 : 2,
    wordWrap: typeof value.wordWrap === 'boolean' ? value.wordWrap : DEFAULT_SETTINGS.wordWrap,
    minimap: typeof value.minimap === 'boolean' ? value.minimap : DEFAULT_SETTINGS.minimap,
    defaultBoard: ['uno', 'nano', 'mega', 'pi4'].includes(value.defaultBoard as string) ? value.defaultBoard as StudioSettings['defaultBoard'] : null,
  }
}

function read(): StudioSettings {
  try { return parseSettings(localStorage.getItem(KEY)) } catch { return DEFAULT_SETTINGS }
}

/** Settings shared by every component that uses them, kept in step across tabs. */
export function useStudioSettings(): [StudioSettings, (patch: Partial<StudioSettings> | null) => void] {
  // Defaults on the first render match the server; stored values apply right after mounting.
  const [settings, setSettings] = useState<StudioSettings>(DEFAULT_SETTINGS)
  useEffect(() => {
    const sync = () => setSettings(read())
    sync()
    const onStorage = (event: StorageEvent) => { if (event.key === KEY) sync() }
    window.addEventListener(EVENT, sync); window.addEventListener('storage', onStorage)
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener('storage', onStorage) }
  }, [])
  const update = useCallback((patch: Partial<StudioSettings> | null) => {
    const next = patch === null ? DEFAULT_SETTINGS : parseSettings(JSON.stringify({ ...read(), ...patch }))
    try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* Applies to this page only. */ }
    setSettings(next)
    window.dispatchEvent(new Event(EVENT))
  }, [])
  return [settings, update]
}

export const SHORTCUTS: [string, string][] = [
  ['Ctrl/⌘ + Enter', 'Run (Build on boards that are not simulated)'],
  ['Ctrl/⌘ + S', 'Save now'],
  ['Ctrl + M', 'Let Tab move focus out of the editor'],
  ['Ctrl/⌘ + F', 'Find in the open file'],
  ['F1', 'Editor command palette'],
  ['Escape', 'Close a dialog or the project drawer'],
  ['Delete', 'Remove the selected part or wire'],
  ['Ctrl/⌘ + Scroll', 'Zoom the circuit about the pointer'],
]
