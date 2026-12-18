import type { Fact } from "@/lib/part-detail"
import { cn } from "@/lib/utils"

/**
 * Label and value pairs as a description list. Side by side suits short values such as specs; stacked puts the value
 * under its label, for sentences such as a problem and its fix.
 */
export function FactList({ facts, label, layout = "inline" }: { facts: Fact[]; label?: string; layout?: "inline" | "stacked" }) {
  if (!facts.length) return null
  const stacked = layout === "stacked"
  return (
    <dl aria-label={label} className="divide-y divide-border text-[14px]">
      {facts.map((fact) => (
        <div key={fact.label} className={cn("py-2.5 first:pt-0 last:pb-0", stacked ? "space-y-1 py-3" : "flex justify-between gap-6")}>
          <dt className={stacked ? "font-medium" : "shrink-0 text-muted-foreground"}>{fact.label}</dt>
          <dd className={stacked ? "text-muted-foreground" : "min-w-0 text-right break-words"}>{fact.value}</dd>
        </div>
      ))}
    </dl>
  )
}
