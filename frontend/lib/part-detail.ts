import type { Metadata } from "next"
import { PART_FAMILIES, type PartFamily } from "@/lib/parts"
import { get3DData } from "@/lib/arduino-3d-models"
import { getESP323DData } from "@/lib/esp32-3d-models"
import { getRaspberryPi3DData } from "@/lib/raspberry-pi-3d-models"
import studioParts from "@/data/resources/studio-parts.json"
import type { Circuit, Dependency } from "@/features/project/types"

/** A part as the four resource files store it. Every field past the first four is optional in some file. */
interface RawPart {
  slug: string
  name: string
  category: string
  shortDesc: string
  fullDescription?: string
  pricing?: string
  specifications?: Record<string, unknown>
  pinout?: Record<string, string> | null
  wiring?: Record<string, string> | null
  useCases?: string[]
  codeSnippet?: { language: string; title?: string; code: string }
  compatibleBoards?: string[]
  relatedComponents?: string[]
  tutorials?: { title: string; url: string }[]
  gpioRequirements?: Record<string, string> | null
  identification?: Record<string, string> | null
  safetyNotes?: string
}

export interface Fact { label: string; value: string }
export interface PinRow { pin: string; role: string; connect: string }
export interface RelatedPart { family: PartFamily; slug: string; name: string; type: string; shortDesc: string }

/** What Run in Studio needs to open the part's code sample with the part already wired. */
export interface StudioSetup { board: "uno"; circuit: Circuit; libraries: Dependency[]; example: string | null }

/** One simulated run of the part's code: what it was set to, and what the Serial Monitor or LCD showed. */
export interface ExpectedRun { label: string; output: { source: "Serial Monitor" | "LCD"; lines: string[] } | null }
export interface Expected { summary: string; runs: ExpectedRun[] }

/** Everything one part page shows, in one shape for all four families. */
export interface PartDetail {
  family: PartFamily
  familyLabel: string
  slug: string
  name: string
  type: string
  shortDesc: string
  description: string
  price: string | null
  keySpecs: Fact[]
  moreSpecs: Fact[]
  pins: PinRow[]
  /** Wiring lines whose names do not match any pin, kept as their own list. */
  wiring: Fact[]
  gpio: Fact[]
  identification: Fact[]
  safety: string | null
  uses: string[]
  code: { language: string; title: string; code: string; fileName: string } | null
  worksWith: string[]
  links: { title: string; url: string }[]
  related: RelatedPart[]
  modelId: string | undefined
  studio: StudioSetup | null
  /** What the code sample does when it runs; every line is checked in the simulator by scripts/part-runs.py. */
  expected: Expected | null
  /** A problem people meet with the part, and its fix. */
  troubleshooting: Fact[]
}

const MODELS: Record<PartFamily, (slug: string) => string | undefined> = {
  arduino: (slug) => get3DData(slug).sketchfabId,
  esp32: (slug) => getESP323DData(slug).sketchfabId,
  "raspberry-pi": (slug) => getRaspberryPi3DData(slug).sketchfabId,
  components: () => undefined,
}

const FILE_EXTENSION: Record<string, string> = { cpp: "ino", python: "py", bash: "sh" }

/** Specs people compare first; the rest fold away behind All Specifications. */
const KEY_SPEC = /voltage|interface|address|range|accuracy|current|resolution|processor|cpu|memory|ram|flash|gpio|wireless|wi-?fi|display|resistance|capacitance|power/i
const KEY_SPEC_COUNT = 4

interface StudioRun { label: string; seconds: number; set: Record<string, number>; serial?: string[]; lcd?: string[]; display?: string[] }
interface StudioEntry extends Circuit {
  board: "uno"
  libraries: { name: string; version: string }[]
  example: string | null
  see: string
  runs: StudioRun[]
  troubleshooting: { problem: string; fix: string }[]
}

// The test in tests/part-detail.test.ts checks every entry's kinds, pins and slugs against the Studio and the catalog.
const STUDIO = studioParts.parts as unknown as Record<string, StudioEntry>

function familyOf(id: PartFamily) {
  const family = PART_FAMILIES.find((f) => f.id === id)
  if (!family) throw new Error(`Unknown part family ${id}`)
  return family
}

function rawParts(id: PartFamily) {
  return familyOf(id).parts as RawPart[]
}

function facts(record: Record<string, unknown> | null | undefined): Fact[] {
  return Object.entries(record ?? {})
    .map(([label, value]) => ({ label: label.trim(), value: String(value ?? "").trim() }))
    .filter((f) => f.label && f.value)
}

function splitSpecs(specs: Fact[]) {
  const key = specs.filter((s) => KEY_SPEC.test(s.label)).slice(0, KEY_SPEC_COUNT)
  for (const s of specs) if (key.length < KEY_SPEC_COUNT && !key.includes(s)) key.push(s)
  return { keySpecs: key, moreSpecs: specs.filter((s) => !key.includes(s)) }
}

/** One table of pins: each pin's job, and where it connects when the wiring names the same pin. */
function pinTable(pinout: RawPart["pinout"], wiring: RawPart["wiring"]) {
  const lines = facts(wiring)
  const byName = new Map(lines.map((w) => [w.label.toLowerCase(), w]))
  const pins = facts(pinout).map((p) => {
    const line = byName.get(p.label.toLowerCase())
    if (line) byName.delete(p.label.toLowerCase())
    return { pin: p.label, role: p.value, connect: line?.value ?? "" }
  })
  return { pins, wiring: lines.filter((w) => byName.has(w.label.toLowerCase())) }
}

function findRelated(family: PartFamily, slugs: string[] = []): RelatedPart[] {
  return slugs.flatMap((slug) => {
    // The same family first: two parts exist in both the Arduino and the Components lists.
    const home = PART_FAMILIES.find((f) => f.id === family)
    const owner = home && (home.parts as RawPart[]).some((p) => p.slug === slug) ? home : PART_FAMILIES.find((f) => (f.parts as RawPart[]).some((p) => p.slug === slug))
    const part = owner && (owner.parts as RawPart[]).find((p) => p.slug === slug)
    return owner && part ? [{ family: owner.id, slug, name: part.name, type: part.category, shortDesc: part.shortDesc }] : []
  })
}

function studioSetup(family: PartFamily, slug: string): StudioSetup | null {
  const entry = STUDIO[`${family}/${slug}`]
  if (!entry) return null
  return { board: entry.board, circuit: { parts: entry.parts, nets: entry.nets }, libraries: entry.libraries.map((l) => ({ ...l, source: "arduino-library" })), example: entry.example }
}

function expected(family: PartFamily, slug: string): Expected | null {
  const entry = STUDIO[`${family}/${slug}`]
  if (!entry) return null
  const runs = entry.runs.map((run) => ({
    label: run.label,
    output: run.serial?.length ? { source: "Serial Monitor" as const, lines: run.serial } : run.lcd?.length ? { source: "LCD" as const, lines: run.lcd } : null,
  }))
  return { summary: entry.see, runs }
}

const troubleshooting = (family: PartFamily, slug: string): Fact[] =>
  (STUDIO[`${family}/${slug}`]?.troubleshooting ?? []).map((t) => ({ label: t.problem, value: t.fix }))

export function partSlugs(family: PartFamily) {
  return rawParts(family).map((p) => ({ slug: p.slug }))
}

export function getPartDetail(family: PartFamily, slug: string): PartDetail | null {
  const raw = rawParts(family).find((p) => p.slug === slug)
  if (!raw) return null
  const { pins, wiring } = pinTable(raw.pinout, raw.wiring)
  const snippet = raw.codeSnippet?.code?.trim() ? raw.codeSnippet : undefined
  return {
    family,
    familyLabel: familyOf(family).label,
    slug: raw.slug,
    name: raw.name,
    type: raw.category,
    shortDesc: raw.shortDesc,
    description: raw.fullDescription?.trim() || raw.shortDesc,
    price: raw.pricing?.trim() || null,
    ...splitSpecs(facts(raw.specifications)),
    pins,
    wiring,
    gpio: facts(raw.gpioRequirements),
    identification: facts(raw.identification),
    safety: raw.safetyNotes?.trim() || null,
    uses: (raw.useCases ?? []).map((u) => u.trim()).filter(Boolean),
    code: snippet
      ? { language: snippet.language, title: snippet.title?.trim() || "Code Example", code: snippet.code.replace(/\s+$/, ""), fileName: `${raw.slug}.${FILE_EXTENSION[snippet.language] ?? "txt"}` }
      : null,
    worksWith: raw.compatibleBoards ?? [],
    links: (raw.tutorials ?? []).filter((t) => t.title?.trim() && /^https:\/\//.test(t.url)),
    related: findRelated(family, raw.relatedComponents),
    modelId: MODELS[family](raw.slug),
    studio: studioSetup(family, raw.slug),
    expected: expected(family, raw.slug),
    troubleshooting: troubleshooting(family, raw.slug),
  }
}

export function partMetadata(family: PartFamily, slug: string): Metadata {
  const part = getPartDetail(family, slug)
  if (!part) return { title: "Part Not Found" }
  // The layout adds "| ProjectCraft" to every title; the short description may end without a full stop.
  const lead = /[.!?]$/.test(part.shortDesc.trim()) ? part.shortDesc.trim() : `${part.shortDesc.trim()}.`
  const description = part.studio ? `${lead} Wiring, code and specs, and its code runs in ProjectCraft Studio.` : `${lead} Wiring, code and specs.`
  const path = `/resources/${family}/${slug}`
  return {
    title: `${part.name} | ${part.familyLabel} Parts`,
    description,
    alternates: { canonical: path },
    openGraph: { title: part.name, description, type: "article", url: path },
  }
}
