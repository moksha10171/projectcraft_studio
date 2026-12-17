'use client'
import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { useTheme } from 'next-themes'
import type { Board, ProjectContent } from '../project/types'
import { DEFAULT_SETTINGS, SHORTCUTS, type StudioSettings } from './settings'
import { SetupSection, type SetupReport } from './SetupSection'
import { Select } from '../ui/Select'

/** What this machine can build, then preferences for this browser: appearance, the code editor and new projects, plus the keyboard shortcuts. */
export function SettingsDialog({ settings, boards, onChange, onClose, onSetup }: { settings: StudioSettings; boards: Board[]; onChange: (patch: Partial<StudioSettings> | null) => void; onClose: () => void; onSetup?: (report: SetupReport) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { theme, setTheme } = useTheme()
  useEffect(() => { if (dialog.current && !dialog.current.open) dialog.current.showModal() }, [])
  const changed = JSON.stringify(settings) !== JSON.stringify(DEFAULT_SETTINGS)

  return <dialog ref={dialog} className="settings-dialog" aria-labelledby="settings-title" onCancel={event => { event.preventDefault(); onClose() }} onClick={event => { if (event.target === dialog.current) onClose() }}>
    <header><h2 id="settings-title">Studio Settings</h2><button type="button" className="icon-button" aria-label="Close Settings" onClick={onClose}><X size={18} /></button></header>
    <p className="settings-intro">Saved in this browser. Projects, revisions and runs stay in your local backend.</p>

    <SetupSection onReport={onSetup} />

    <section aria-labelledby="settings-appearance"><h3 id="settings-appearance">Appearance</h3>
      <label className="setting-row"><span>Color Theme<small>System follows your operating system.</small></span>
        <Select aria-label="Color Theme" value={theme || 'system'} options={[{ value: 'system', label: 'System' }, { value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]} onChange={setTheme} /></label>
    </section>

    <section aria-labelledby="settings-editor"><h3 id="settings-editor">Editor</h3>
      <label className="setting-row"><span>Font Size<small>{settings.fontSize} px</small></span>
        <input type="range" aria-label="Editor font size" min={11} max={24} step={1} value={settings.fontSize} aria-valuetext={`${settings.fontSize} pixels`} onChange={event => onChange({ fontSize: Number(event.target.value) })} /></label>
      <label className="setting-row"><span>Tab Size<small>Spaces inserted by Tab.</small></span>
        <Select aria-label="Tab Size" value={String(settings.tabSize) as '2' | '4'} options={[{ value: '2', label: '2 Spaces' }, { value: '4', label: '4 Spaces' }]} onChange={size => onChange({ tabSize: Number(size) as 2 | 4 })} /></label>
      <label className="setting-row"><span>Word Wrap<small>Wrap long lines instead of scrolling sideways.</small></span>
        <input type="checkbox" aria-label="Word wrap" checked={settings.wordWrap} onChange={event => onChange({ wordWrap: event.target.checked })} /></label>
      <label className="setting-row"><span>Minimap<small>A code overview beside the scroll bar.</small></span>
        <input type="checkbox" aria-label="Minimap" checked={settings.minimap} onChange={event => onChange({ minimap: event.target.checked })} /></label>
    </section>

    <section aria-labelledby="settings-projects"><h3 id="settings-projects">New Projects</h3>
      <label className="setting-row"><span>Default Board<small>Automatic picks the Uno, or the Raspberry Pi when no Arduino compiler is installed.</small></span>
        <Select aria-label="Default Board" value={settings.defaultBoard ?? 'auto'} options={[{ value: 'auto', label: 'Automatic' }, ...boards.map(board => ({ value: board.id, label: board.name }))]} onChange={id => onChange({ defaultBoard: id === 'auto' ? null : id as ProjectContent['boardId'] })} /></label>
    </section>

    <section aria-labelledby="settings-keys"><h3 id="settings-keys">Keyboard Shortcuts</h3>
      <dl className="shortcut-list">{SHORTCUTS.map(([keys, action]) => <div key={keys}><dt>{keys.split(' + ').map((key, i) => <span key={key}>{i > 0 && ' + '}<kbd>{key}</kbd></span>)}</dt><dd>{action}</dd></div>)}</dl>
    </section>

    <div className="dialog-actions"><button type="button" disabled={!changed} onClick={() => onChange(null)}>Restore Defaults</button><button type="button" className="primary" onClick={onClose}>Done</button></div>
  </dialog>
}
