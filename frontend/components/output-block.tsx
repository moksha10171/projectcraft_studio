/** What a program printed or showed, as plain lines under a small header: the run on the left, where it appeared on the right. */
export function OutputBlock({ title, source, lines }: { title: string; source: string; lines: string[] }) {
  return (
    <figure className="min-w-0 overflow-hidden rounded-xl border border-border bg-muted/40">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2 text-[13px]">
        <span className="font-medium">{title}</span>
        <span className="text-muted-foreground">{source}</span>
      </figcaption>
      <pre tabIndex={0} aria-label={`${source}: ${title}`} className="overflow-x-auto px-4 py-3 font-mono text-[12.5px] leading-relaxed focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
        <code>{lines.join("\n")}</code>
      </pre>
    </figure>
  )
}
