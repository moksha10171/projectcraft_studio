"use client"

import { useId, useMemo, useState } from "react"
import Link from "next/link"
import { Search } from "lucide-react"
import type { PartFamily, PartSummary } from "@/lib/parts"

const TABS: { id: PartFamily | "all"; label: string; href: string }[] = [
  { id: "all", label: "All Parts", href: "/resources" },
  { id: "arduino", label: "Arduino", href: "/resources/arduino" },
  { id: "esp32", label: "ESP32", href: "/resources/esp32" },
  { id: "raspberry-pi", label: "Raspberry Pi", href: "/resources/raspberry-pi" },
  { id: "components", label: "Components", href: "/resources/components" },
]

const FAMILY_LABEL: Record<PartFamily, string> = { arduino: "Arduino", esp32: "ESP32", "raspberry-pi": "Raspberry Pi", components: "Components" }

/** Collapse runs of spaces and trim the start, so a stray space never hides a match. */
function cleanQuery(text: string) {
  return text.replace(/\s+/g, " ").trimStart()
}

export function PartsLibrary({ parts, family }: { parts: PartSummary[]; family: PartFamily | "all" }) {
  const [query, setQuery] = useState("")
  const [type, setType] = useState("All Types")
  const searchId = useId()
  const typeId = useId()
  const types = useMemo(() => ["All Types", ...Array.from(new Set(parts.map((p) => p.type))).sort()], [parts])

  const shown = useMemo(() => {
    const words = query.trim().toLowerCase().split(" ").filter(Boolean)
    return parts.filter((part) => {
      if (type !== "All Types" && part.type !== type) return false
      const text = `${part.name} ${part.type} ${part.shortDesc}`.toLowerCase()
      return words.every((word) => text.includes(word))
    })
  }, [parts, query, type])

  return (
    <div className="space-y-8">
      <nav aria-label="Part Families" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <ul className="flex min-w-max gap-1 border-b border-border">
          {TABS.map((tab) => {
            const on = tab.id === family
            return (
              <li key={tab.id}>
                <Link
                  href={tab.href}
                  aria-current={on ? "page" : undefined}
                  className={`-mb-px inline-flex min-h-11 items-center border-b-2 px-4 text-[15px] font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring ${on ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
                >
                  {tab.label}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <label htmlFor={searchId} className="sr-only">Search Parts</label>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            id={searchId}
            type="search"
            value={query}
            onChange={(event) => setQuery(cleanQuery(event.target.value))}
            placeholder="Search Parts"
            maxLength={80}
            className="h-11 w-full rounded-lg border border-input bg-card pl-9 pr-3 text-[15px] placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          />
        </div>
        <div className="flex items-center gap-3">
          <label htmlFor={typeId} className="text-sm font-medium text-muted-foreground">Type</label>
          <select
            id={typeId}
            value={type}
            onChange={(event) => setType(event.target.value)}
            className="h-11 cursor-pointer rounded-lg border border-input bg-card px-3 text-[15px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {types.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
      </div>

      <p className="text-sm font-medium text-muted-foreground" aria-live="polite">
        {shown.length} {shown.length === 1 ? "Part" : "Parts"}
      </p>

      {shown.length ? (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shown.map((part) => (
            <li key={`${part.family}-${part.slug}`}>
              <Link
                href={`/resources/${part.family}/${part.slug}`}
                className="flex h-full flex-col gap-2 rounded-xl border border-border bg-card p-5 transition-colors hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <span className="flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground">
                  <span>{family === "all" ? `${FAMILY_LABEL[part.family]} · ${part.type}` : part.type}</span>
                  {part.has3D ? <span className="rounded-full bg-muted px-2 py-0.5 text-foreground/80">3D Model</span> : null}
                </span>
                <span className="text-[16px] font-semibold leading-snug">{part.name}</span>
                <span className="line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">{part.shortDesc}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="rounded-xl border border-border bg-card p-8 text-center">
          <p className="font-semibold">No Matching Parts</p>
          <p className="mt-2 text-sm text-muted-foreground">Try another word or type.</p>
        </div>
      )}
    </div>
  )
}
