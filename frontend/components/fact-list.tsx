import type { Fact } from "@/lib/part-detail"

/** Label and value pairs, one per row, as a description list. */
export function FactList({ facts, label }: { facts: Fact[]; label?: string }) {
  if (!facts.length) return null
  return (
    <dl aria-label={label} className="divide-y divide-border text-[14px]">
      {facts.map((fact) => (
        <div key={fact.label} className="flex justify-between gap-6 py-2.5 first:pt-0 last:pb-0">
          <dt className="shrink-0 text-muted-foreground">{fact.label}</dt>
          <dd className="min-w-0 text-right break-words">{fact.value}</dd>
        </div>
      ))}
    </dl>
  )
}
