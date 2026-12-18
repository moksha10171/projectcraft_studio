"use client"

import { useId, useMemo, useState } from "react"
import Link from "next/link"
import { Search } from "lucide-react"
import type { APIProject } from "@/lib/projectcraft-api"
import { OpenInStudio } from "@/components/open-in-studio"

const BOARDS = ["All", "Arduino", "Raspberry Pi"] as const
type BoardFilter = (typeof BOARDS)[number]

/** "Arduino" or "Raspberry Pi", from the catalog's board name or, for an older entry, its topic. */
export function boardFamily(example: APIProject): Exclude<BoardFilter, "All"> {
  const name = example.board || example.category?.name || example.topicSlug || ""
  return /raspberry|\bpi\b/i.test(name) ? "Raspberry Pi" : "Arduino"
}

/** Collapse runs of spaces and trim, so a stray space never hides a match. */
function cleanQuery(text: string) {
  return text.replace(/\s+/g, " ").trimStart()
}

export function ExampleGallery({ examples }: { examples: APIProject[] }) {
  const [board, setBoard] = useState<BoardFilter>("All")
  const [query, setQuery] = useState("")
  const searchId = useId()

  const shown = useMemo(() => {
    const words = query.trim().toLowerCase().split(" ").filter(Boolean)
    return examples.filter((example) => {
      if (board !== "All" && boardFamily(example) !== board) return false
      const text = [example.title, example.shortDescription, example.board, ...(example.parts || []), ...(example.tags || [])].join(" ").toLowerCase()
      return words.every((word) => text.includes(word))
    })
  }, [examples, board, query])

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="relative w-full md:max-w-sm">
          <label htmlFor={searchId} className="sr-only">Search Examples</label>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            id={searchId}
            type="search"
            value={query}
            onChange={(event) => setQuery(cleanQuery(event.target.value))}
            placeholder="Search Examples"
            maxLength={80}
            className="h-11 w-full rounded-lg border border-input bg-card pl-9 pr-3 text-[15px] placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Board">
          {BOARDS.map((label) => {
            const on = board === label
            return (
              <button
                key={label}
                type="button"
                aria-pressed={on}
                onClick={() => setBoard(label)}
                className={`inline-flex h-9 cursor-pointer items-center rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-muted"}`}
              >
                {label}
              </button>
            )
          })}
        </div>
      </div>

      <p className="text-sm font-medium text-muted-foreground" aria-live="polite">
        {shown.length} {shown.length === 1 ? "Example" : "Examples"}
      </p>

      {shown.length ? (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((example) => (
            <li key={example.slug} className="flex flex-col gap-4 rounded-xl border border-border bg-card p-6">
              <div className="flex flex-col gap-2">
                <span className="w-fit rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">{example.board || boardFamily(example)}</span>
                <h2 className="text-lg font-semibold leading-snug">
                  <Link href={`/projects/${example.slug}`} className="hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                    {example.title}
                  </Link>
                </h2>
                {example.parts?.length ? <p className="text-sm text-muted-foreground">{example.parts.join(", ")}</p> : null}
              </div>
              <p className="text-[15px] leading-relaxed text-foreground/85">{example.shortDescription}</p>
              <div className="mt-auto flex flex-wrap items-center gap-3 pt-2">
                <OpenInStudio slug={example.slug} diagram={!!example.diagramPath} />
                <Link
                  href={`/projects/${example.slug}`}
                  className="inline-flex min-h-10 items-center rounded-md px-3 text-sm font-semibold text-primary hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  aria-label={`Details for ${example.title}`}
                >
                  Details
                </Link>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="rounded-xl border border-border bg-card p-8 text-center">
          <p className="font-semibold">No Matching Examples</p>
          <p className="mt-2 text-sm text-muted-foreground">Try another word or board.</p>
        </div>
      )}
    </div>
  )
}
