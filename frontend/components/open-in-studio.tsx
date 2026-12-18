'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowRight, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { request, type Board } from '@/features/project/types'
import { fromWokwiDiagram, wokwiSupported } from '@/features/project/wokwi'

/** The circuit in an example's Wokwi diagram.json, read with the same code as Studio's Import. */
async function exampleCircuit(slug: string) {
  const [diagram, { boards }] = await Promise.all([
    request<unknown>(`/examples/${encodeURIComponent(slug)}/diagram`),
    request<{ boards: Board[] }>('/boards'),
  ])
  const pins = Object.fromEntries(boards.filter(b => wokwiSupported(b.id)).map(b => [b.id, b.pins])) as Record<'uno' | 'nano' | 'mega', string[]>
  return fromWokwiDiagram(diagram, pins).circuit
}

/** Turn a catalog example into a Studio project, then open it where it can be built, run and explained. */
export function OpenInStudio({ slug, diagram = false, className, variant = 'default', size = 'default' }: { slug: string; diagram?: boolean; className?: string; variant?: 'default' | 'outline'; size?: 'default' | 'lg' }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const open = async () => {
    setBusy(true); setError('')
    try {
      // An example kept as a Wokwi diagram.json brings its circuit along; the others carry theirs on the server.
      const circuit = diagram ? await exampleCircuit(slug) : undefined
      const response = await fetch(`/api/workbench/examples/${encodeURIComponent(slug)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(circuit ? { circuit } : {}) })
      if (!response.ok) throw new Error(response.status === 404 ? 'This example has no source file to open.' : 'The backend could not create the project.')
      const project = await response.json()
      try { localStorage.setItem('projectcraft:last-project', project.id) } catch { /* Studio then opens its most recent project. */ }
      router.push('/studio')
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not open the example'); setBusy(false) }
  }
  return <span className="inline-flex flex-col items-center gap-1">
    <Button type="button" variant={variant} size={size} className={className} onClick={() => void open()} disabled={busy}>
      {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}Open in Studio{!busy && <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />}
    </Button>
    {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
  </span>
}
