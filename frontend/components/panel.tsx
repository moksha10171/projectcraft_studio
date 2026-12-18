import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/** A titled card: the one container the example and part pages build their sections from. */
export function Panel({ title, children, className, as: Heading = "h2" }: { title: string; children: ReactNode; className?: string; as?: "h2" | "h3" }) {
  return (
    <section className={cn("space-y-4 rounded-xl border border-border bg-card p-6", className)}>
      <Heading className="text-lg font-semibold">{title}</Heading>
      {children}
    </section>
  )
}
