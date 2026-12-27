'use client'
import { useEffect, useState } from 'react'
import { Eye, EyeOff, Loader2, Plus, Trash2 } from 'lucide-react'
import { createModelSection, DEFAULT_MAX_TOKENS, PROVIDER_BASE_URLS, PROVIDER_DEFAULT_MODELS, PROVIDER_LABELS, PROVIDER_MODEL_SUGGESTIONS, type AIProvider, type ModelSection } from '@/lib/arduino-studio/agent-types'
import { baseUrlError, cleanName, cleanToken, integerError, nameError, typingName } from '@/lib/text'
import { ConfirmButton } from '@/features/workspace/ConfirmButton'
import { Select } from '../ui/Select'

const MIN_TOKENS = 512, MAX_TOKENS = 32768
const PROVIDERS = Object.keys(PROVIDER_LABELS) as AIProvider[]
export const CUSTOM_OFF = 'Custom AI addresses are turned off on this site. Choose another provider.'

/** Whether this server lets a visitor point the assistant at an address of their own. A public site does not. */
function useCustomAllowed() {
  const [allowed, setAllowed] = useState(true)
  useEffect(() => {
    let active = true
    fetch('/api/agent/info').then(r => r.ok ? r.json() : null).then(body => { if (active && body?.data?.customProvider === false) setAllowed(false) }).catch(() => { /* The server refuses it anyway. */ })
    return () => { active = false }
  }, [])
  return allowed
}

interface TestResult { state: 'idle' | 'testing' | 'ok' | 'warning' | 'failed'; message: string }
const UNTESTED: TestResult = { state: 'idle', message: '' }

/** Problems that would make a request fail, keyed by field. An empty key is allowed: the server may hold one. */
export function modelErrors(model: ModelSection) {
  return {
    name: nameError(model.name, 'Display name'),
    model: cleanToken(model.model) ? null : 'Model ID is required.',
    baseUrl: model.provider === 'custom' ? baseUrlError(model.baseUrl || '') : null,
  }
}

function ModelCard({ model, onActivate, onUpdate, onRemove, startOpen, customAllowed }: { model: ModelSection; onActivate: () => void; onUpdate: (changes: Partial<ModelSection>) => void; onRemove: () => void; startOpen: boolean; customAllowed: boolean }) {
  const [open, setOpen] = useState(startOpen)
  const [showKey, setShowKey] = useState(false)
  const [tokens, setTokens] = useState(String(model.maxTokens ?? DEFAULT_MAX_TOKENS))
  const [tested, setTest] = useState<TestResult & { settings: string }>({ ...UNTESTED, settings: '' })
  const errors = modelErrors(model), tokenError = integerError(tokens, 'Max tokens', MIN_TOKENS, MAX_TOKENS)
  const invalid = !!(errors.name || errors.model || errors.baseUrl || tokenError)
  const native = model.supportsNativeTools ?? model.provider !== 'custom'
  const id = (field: string) => `${model.id}-${field}`
  // A result describes the settings it was asked with; after any change it no longer applies.
  const settings = JSON.stringify([model.provider, model.apiKey, model.baseUrl, model.model, model.temperature, native])
  const test = tested.settings === settings ? tested : UNTESTED
  const update = onUpdate
  // A loaded list belongs to the provider, key and address it was asked with.
  const account = `${model.provider}\n${model.apiKey}\n${model.baseUrl || ''}`
  const [catalog, setCatalog] = useState<{ account: string; loading: boolean; models: string[]; message: string; failed?: boolean }>({ account: '', loading: false, models: [], message: '' })
  const current = catalog.account === account ? catalog : null
  const available = current?.models.length ? current.models : PROVIDER_MODEL_SUGGESTIONS[model.provider]
  const loadModels = async () => {
    setCatalog({ account, loading: true, models: [], message: 'Asking the provider for its models…' })
    const finish = (models: string[], message: string, failed = false) => setCatalog(previous => previous.account === account ? { account, loading: false, models, message, failed } : previous)
    try {
      const response = await fetch('/api/agent/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: model.provider, apiKey: model.apiKey, baseUrl: model.provider === 'custom' ? model.baseUrl || '' : '' }) })
      const body = await response.json().catch(() => null)
      if (!response.ok) return finish([], typeof body?.detail === 'string' ? body.detail : `The server answered HTTP ${response.status}.`, true)
      finish(body.models, body.models.length ? `${body.models.length} model${body.models.length === 1 ? '' : 's'} available to this account.` : 'The provider listed no usable models.', !body.models.length)
    } catch (error) { finish([], error instanceof Error ? error.message : 'Network error', true) }
  }

  const runTest = async () => {
    const finish = (result: TestResult) => setTest({ ...result, settings })
    finish({ state: 'testing', message: 'Asking the model to use one of the assistant\u2019s tools\u2026' })
    try {
      const response = await fetch('/api/agent/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        provider: model.provider, apiKey: model.apiKey, baseUrl: model.provider === 'custom' ? model.baseUrl || '' : '', model: model.model, temperature: model.temperature ?? 0.2, supportsNativeTools: native,
      }) })
      const body = await response.json().catch(() => null)
      if (!response.ok || !body) return finish({ state: 'failed', message: typeof body?.detail === 'string' ? body.detail : `The server answered HTTP ${response.status}.` })
      const took = `(${(body.durationMs / 1000).toFixed(1)} s)`
      finish({ state: !body.ok ? 'failed' : body.tools === false ? 'warning' : 'ok', message: `${body.message} ${took}` })
    } catch (error) { finish({ state: 'failed', message: error instanceof Error ? error.message : 'Network error' }) }
  }

  return <li className={`model-card ${model.isActive ? 'active' : ''}`}>
    <div className="model-card-head">
      <label><input type="radio" name="active-model" checked={model.isActive} onChange={onActivate} />
        <span><span className="model-name">{model.name || 'Unnamed provider'}</span><span className="model-meta">{PROVIDER_LABELS[model.provider]} · {model.model || 'no model ID'}{model.isActive ? ' · in use' : ''}</span></span></label>
      <button type="button" className="secondary" aria-expanded={open} aria-controls={id('fields')} onClick={() => setOpen(value => !value)}>{open ? 'Close' : 'Edit'}</button>
    </div>
    {open && <div className="model-fields" id={id('fields')}>
      <label className="field"><span>Display Name</span><input id={id('name')} value={model.name} maxLength={100} aria-invalid={!!errors.name} aria-describedby={errors.name ? id('name-error') : undefined} onChange={e => update({ name: typingName(e.target.value) })} onBlur={() => update({ name: cleanName(model.name) })} />{errors.name && <span className="field-error" id={id('name-error')}>{errors.name}</span>}</label>
      <label className="field"><span>Provider</span><Select aria-label="Provider" value={model.provider} options={PROVIDERS.filter(p => customAllowed || p !== 'custom' || model.provider === 'custom').map(p => ({ value: p, label: PROVIDER_LABELS[p] }))} onChange={provider => { update({ provider, model: PROVIDER_DEFAULT_MODELS[provider], baseUrl: PROVIDER_BASE_URLS[provider], supportsNativeTools: provider !== 'custom' }) }} />{!customAllowed && model.provider === 'custom' && <span className="field-error">{CUSTOM_OFF}</span>}</label>
      <div className="field"><label htmlFor={id('model')}><span>Model ID</span></label><div className="input-with-action"><input id={id('model')} value={model.model} maxLength={200} spellCheck={false} autoCapitalize="none" placeholder={PROVIDER_DEFAULT_MODELS[model.provider]} aria-invalid={!!errors.model} onChange={e => update({ model: cleanToken(e.target.value) })} /><button type="button" disabled={!!errors.baseUrl || current?.loading} onClick={() => void loadModels()}>{current?.loading && <Loader2 size={14} className="spin" />}Load Models</button></div>
        {available.length > 0 && <Select aria-label="Available Models" value={available.includes(model.model) ? model.model : ''} placeholder={current?.models.length ? 'Choose an Available Model' : 'Choose a Suggested Model'} options={available.map(name => ({ value: name, label: name }))} onChange={name => update({ model: name })} />}
        {errors.model && <span className="field-error">{errors.model}</span>}<span role="status" className={current?.failed ? 'field-error' : 'field-hint'}>{current?.message || 'Type any model ID, or load the list your key can use.'}</span></div>
      <div className="field"><label htmlFor={id('key')}><span>API Key</span></label><div className="input-with-action"><input id={id('key')} type={showKey ? 'text' : 'password'} value={model.apiKey} autoComplete="off" spellCheck={false} autoCapitalize="none" placeholder={model.provider === 'custom' ? 'Optional for local servers' : 'Leave empty to use the server key'} onChange={e => update({ apiKey: cleanToken(e.target.value) })} /><button type="button" className="icon-button" aria-label={showKey ? 'Hide API Key' : 'Show API Key'} aria-pressed={showKey} onClick={() => setShowKey(value => !value)}>{showKey ? <EyeOff size={15} /> : <Eye size={15} />}</button></div><span className="field-hint">Stored in this browser; sent to your backend when you use the assistant.</span></div>
      {model.provider === 'custom' && <label className="field"><span>Base URL</span><input type="url" value={model.baseUrl || ''} maxLength={300} spellCheck={false} autoCapitalize="none" placeholder="http://localhost:11434/v1" aria-invalid={!!errors.baseUrl} onChange={e => update({ baseUrl: cleanToken(e.target.value) })} />{errors.baseUrl && <span className="field-error">{errors.baseUrl}</span>}</label>}
      <label className="field"><span>Temperature: {(model.temperature ?? 0.2).toFixed(1)}</span><input type="range" min="0" max="1" step="0.1" value={model.temperature ?? 0.2} onChange={e => update({ temperature: Number(e.target.value) })} /><span className="field-hint">Low values keep code edits predictable.</span></label>
      <label className="field"><span>Max Tokens</span><input inputMode="numeric" value={tokens} maxLength={5} aria-invalid={!!tokenError} onChange={e => { const text = cleanToken(e.target.value); setTokens(text); if (!integerError(text, 'Max tokens', MIN_TOKENS, MAX_TOKENS)) update({ maxTokens: Number(text) }) }} />{tokenError && <span className="field-error">{tokenError}</span>}</label>
      <label className="check-row"><input type="checkbox" checked={native} onChange={e => update({ supportsNativeTools: e.target.checked })} /><span>Native Tool Calling<br /><span className="field-hint">Turn off if a local model cannot call tools itself.</span></span></label>
      <label className="field"><span>System Prompt Override</span><textarea rows={3} maxLength={20_000} value={model.systemPromptOverride || ''} placeholder="Optional. Leave empty to use the built-in instructions." onChange={e => update({ systemPromptOverride: e.target.value })} /></label>
      <div className="test-row"><button type="button" disabled={invalid || test.state === 'testing'} onClick={() => void runTest()}>{test.state === 'testing' && <Loader2 size={14} className="spin" />}Test Connection</button>
        <ConfirmButton label="Remove" confirmLabel="Confirm Remove" icon={<Trash2 size={14} />} onConfirm={onRemove} /></div>
      <p role="status" className={`test-result ${test.state}`}>{test.message}</p>
    </div>}
  </li>
}

export function ModelSettings({ models, onChange }: { models: ModelSection[]; onChange: (models: ModelSection[]) => void }) {
  const [provider, setProvider] = useState<AIProvider>('gemini')
  const [added, setAdded] = useState('')
  const customAllowed = useCustomAllowed()
  const offered = PROVIDERS.filter(p => customAllowed || p !== 'custom')
  const add = () => {
    const model = createModelSection(provider)
    model.isActive = !models.some(m => m.isActive)
    setAdded(model.id); onChange([...models, model])
  }
  const remove = (id: string) => {
    const rest = models.filter(m => m.id !== id)
    // Keep one provider in use if the active one was removed.
    onChange(rest.some(m => m.isActive) || !rest.length ? rest : rest.map((m, i) => ({ ...m, isActive: i === 0 })))
  }
  return <div className="model-settings">
    <h2>AI Providers</h2>
    <p>{models.length ? 'The selected provider answers the assistant. AI is optional; everything else works without it.' : 'No provider added. The assistant then uses a key configured on the server, if there is one.'}</p>
    <ul className="model-list">{models.map(model => <ModelCard key={model.id} model={model} startOpen={model.id === added} customAllowed={customAllowed}
      onActivate={() => onChange(models.map(m => ({ ...m, isActive: m.id === model.id })))}
      onUpdate={changes => onChange(models.map(m => m.id === model.id ? { ...m, ...changes } : m))}
      onRemove={() => remove(model.id)} />)}</ul>
    <div className="model-add">
      <label className="field"><span>New Provider</span><Select aria-label="New Provider" value={provider} options={offered.map(p => ({ value: p, label: PROVIDER_LABELS[p] }))} onChange={setProvider} /></label>
      <button type="button" onClick={add}><Plus size={15} />Add Provider</button>
    </div>
  </div>
}
