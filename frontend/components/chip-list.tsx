import { cn } from "@/lib/utils"

/** Short facts shown as rounded chips. A tone of "positive" marks the one chip that says something good. */
export function ChipList({ items, label, className }: { items: { text: string; tone?: "positive" }[]; label: string; className?: string }) {
  if (!items.length) return null
  return (
    <ul className={cn("flex flex-wrap gap-2", className)} aria-label={label}>
      {items.map((item) => (
        <li
          key={item.text}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-[13px] font-medium",
            item.tone === "positive" ? "text-primary" : "text-foreground/80",
          )}
        >
          {item.tone === "positive" ? <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-primary" /> : null}
          {item.text}
        </li>
      ))}
    </ul>
  )
}
