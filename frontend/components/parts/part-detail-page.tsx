import type { ReactNode } from "react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowUpRight } from "lucide-react"
import { Header } from "@/components/header"
import { Footer } from "@/components/footer"
import { BottomNavigation } from "@/components/bottom-navigation"
import { Button } from "@/components/ui/button"
import { Panel } from "@/components/panel"
import { ChipList } from "@/components/chip-list"
import { FactList } from "@/components/fact-list"
import { CodeBlock } from "@/components/code-block"
import { OutputBlock } from "@/components/output-block"
import { ModelViewer } from "@/components/model-viewer"
import { ArticleSchema, BreadcrumbListSchema } from "@/components/seo/json-ld-schemas"
import { RunInStudio } from "@/components/parts/run-in-studio"
import { getPartDetail, type PartDetail } from "@/lib/part-detail"
import type { PartFamily } from "@/lib/parts"
import { partSimulation } from "@/features/circuit/parts"
import { APP_CONFIG } from "@/lib/config"

const SECTION = "mx-auto w-full max-w-6xl px-4 sm:px-8"
const UNO = { id: "uno", emulator: "avr8js-atmega328p", mode: "arduino" } as const

/** What happens to the code when Studio cannot run it, said once under the code. */
function offStudioNote(part: PartDetail) {
  const language = part.code?.language
  if (language === "text") return null
  if (language === "python") return "Run it with Python on your Raspberry Pi."
  if (language === "bash") return "Run it in a terminal on your Raspberry Pi."
  if (part.family === "esp32") return "Studio does not run ESP32 boards yet. Copy the code into the Arduino IDE to try it on your board."
  return "Studio does not simulate this part yet. Copy the code into the Arduino IDE to try it on your board."
}

function Step({ index, title, children }: { index: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-4">
      <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-border text-[13px] font-semibold text-primary">{index}</span>
      <div className="min-w-0 flex-1 space-y-3">
        <h3 className="pt-0.5 text-base font-semibold">{title}</h3>
        {children}
      </div>
    </li>
  )
}

function PinTable({ part }: { part: PartDetail }) {
  const connect = part.pins.some((p) => p.connect)
  return (
    <div className="space-y-4">
      {part.pins.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[14px]">
            <thead>
              <tr className="border-b border-border text-[13px] text-muted-foreground">
                <th scope="col" className="pb-2 pr-4 font-medium">Pin</th>
                <th scope="col" className="pb-2 pr-4 font-medium">What It Does</th>
                {connect ? <th scope="col" className="pb-2 font-medium">Connect To</th> : null}
              </tr>
            </thead>
            <tbody>
              {part.pins.map((pin) => (
                <tr key={pin.pin} className="border-b border-border align-top last:border-0">
                  <td className="py-2.5 pr-4 font-mono text-[13px] font-medium">{pin.pin}</td>
                  <td className="py-2.5 pr-4 text-foreground/85">{pin.role}</td>
                  {connect ? <td className="py-2.5 text-primary">{pin.connect}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {part.wiring.length ? <FactList facts={part.wiring} label="Wiring" /> : null}
    </div>
  )
}

/** One template for every part page: the data decides which steps and cards appear. */
export function PartDetailPage({ family, slug }: { family: PartFamily; slug: string }) {
  const part = getPartDetail(family, slug)
  if (!part) notFound()

  const url = `${APP_CONFIG.url}/resources/${family}/${slug}`
  const breadcrumbs = [
    { name: "Home", url: APP_CONFIG.url },
    { name: "Parts", url: `${APP_CONFIG.url}/resources` },
    { name: part.familyLabel, url: `${APP_CONFIG.url}/resources/${family}` },
    { name: part.name, url },
  ]
  const studio = part.studio && part.code ? part.studio : null
  const simulated = studio ? partSimulation(studio.circuit.parts[0].kind, UNO).note : ""
  const studioNotes = `Opened from the ${part.name} page. ${simulated}`.trim()
  const hasPins = part.pins.length > 0 || part.wiring.length > 0
  const exampleHref = studio?.example ? `/projects/${studio.example}` : null
  const chips = [{ text: part.type }, ...(part.price ? [{ text: part.price }] : []), ...(studio ? [{ text: "Runs in Studio", tone: "positive" as const }] : [])]

  const hasLibraries = !!studio?.libraries.length
  const wireStep = hasPins ? 1 : 0
  const libraryStep = wireStep + (hasLibraries ? 1 : 0)
  const codeStep = libraryStep + 1
  return (
    <>
      <BreadcrumbListSchema items={breadcrumbs} />
      <ArticleSchema headline={part.name} description={part.shortDesc} url={url} keywords={[part.familyLabel, part.type, part.name, ...part.uses.slice(0, 3)]} />
      <Header />

      <main id="main-content" className="min-h-screen pb-24 md:pb-0">
        <div className={`${SECTION} space-y-10 py-10 md:py-14`}>
          <nav aria-label="Breadcrumb">
            <ol className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <li><Link href="/resources" className="hover:text-foreground hover:underline">Parts</Link></li>
              <li aria-hidden="true">/</li>
              <li><Link href={`/resources/${family}`} className="hover:text-foreground hover:underline">{part.familyLabel}</Link></li>
              <li aria-hidden="true">/</li>
              <li aria-current="page" className="text-foreground">{part.name}</li>
            </ol>
          </nav>

          <header className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-3xl space-y-4">
              <h1 className="text-3xl font-bold tracking-tight md:text-4xl">{part.name}</h1>
              <p className="text-base leading-relaxed text-foreground/85">{part.shortDesc}</p>
              <ChipList items={chips} label="At a Glance" />
            </div>
            <div className="flex flex-wrap items-start gap-3">
              {studio && part.code ? <RunInStudio partName={part.name} code={part.code.code} setup={studio} notes={studioNotes} /> : null}
              {part.code ? (
                <Button variant="outline" size="lg" asChild>
                  <a href="#code">See the Code</a>
                </Button>
              ) : null}
            </div>
          </header>

          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <div className="min-w-0 space-y-6">
              {hasPins || part.code ? (
                <Panel title="Get It Working">
                  <ol className="space-y-7">
                    {hasPins ? <Step index={wireStep} title="Wire It"><PinTable part={part} /></Step> : null}
                    {studio && hasLibraries ? (
                      <Step index={libraryStep} title="Add the Library">
                        <ul className="space-y-2">
                          {studio.libraries.map((lib) => (
                            <li key={lib.name} className="rounded-lg border border-border bg-muted/40 px-4 py-2.5 font-mono text-[13px]">
                              arduino-cli lib install &quot;{lib.name}@{lib.version}&quot;
                            </li>
                          ))}
                        </ul>
                        <p className="text-[13px] text-muted-foreground">Studio lists it in the project, so a build tells you if it is missing.</p>
                      </Step>
                    ) : null}
                    {part.code ? (
                      <Step index={codeStep} title={part.code.language === "text" ? "Work It Out" : "Upload the Code"}>
                        <div id="code" className="scroll-mt-24">
                          <CodeBlock code={part.code.code} fileName={part.code.fileName} label={`${part.code.title} for ${part.name}`} />
                        </div>
                        {studio ? (
                          <div className="flex flex-wrap items-center gap-3 pt-1">
                            <RunInStudio partName={part.name} code={part.code.code} setup={studio} notes={studioNotes} label="Run This in Studio" variant="outline" size="default" />
                            <span className="text-[13px] text-muted-foreground">Opens with the part already wired to the Uno.</span>
                          </div>
                        ) : offStudioNote(part) ? (
                          <p className="text-[13px] text-muted-foreground">{offStudioNote(part)}</p>
                        ) : null}
                      </Step>
                    ) : null}
                  </ol>
                </Panel>
              ) : null}

              {part.expected ? (
                <Panel title="What You Should See">
                  <p className="text-[15px] leading-relaxed">{part.expected.summary}</p>
                  {part.expected.runs.some((run) => run.output) ? (
                    <>
                      <div className="space-y-3">
                        {part.expected.runs.map((run) => (run.output ? <OutputBlock key={run.label} title={run.label} source={run.output.source} lines={run.output.lines} /> : null))}
                      </div>
                      <p className="text-[13px] text-muted-foreground">Checked by running this code in the ProjectCraft simulator.</p>
                    </>
                  ) : null}
                </Panel>
              ) : null}

              {part.troubleshooting.length ? (
                <Panel title="If It Does Not Work">
                  <FactList facts={part.troubleshooting} label={`Problems and fixes for ${part.name}`} layout="stacked" />
                </Panel>
              ) : null}

              {part.description !== part.shortDesc ? (
                <Panel title="About">
                  <p className="text-[15px] leading-relaxed text-foreground/85">{part.description}</p>
                </Panel>
              ) : null}

              {part.gpio.length ? <Panel title="GPIO Needs"><FactList facts={part.gpio} /></Panel> : null}
              {part.identification.length ? <Panel title="How to Identify It"><FactList facts={part.identification} /></Panel> : null}
              {part.safety ? (
                <Panel title="Safety Notes">
                  <p className="text-[15px] leading-relaxed text-foreground/85">{part.safety}</p>
                </Panel>
              ) : null}

              {part.uses.length ? (
                <Panel title="Good For">
                  <ul className="grid gap-2.5 sm:grid-cols-2">
                    {part.uses.map((use) => (
                      <li key={use} className="rounded-lg border border-border px-4 py-3 text-[15px]">{use}</li>
                    ))}
                  </ul>
                </Panel>
              ) : null}
            </div>

            <aside className="min-w-0 space-y-6" aria-label="Part Facts">
              {studio ? (
                <Panel title="In Studio">
                  <p className="text-[14px] leading-relaxed text-foreground/85">{simulated}</p>
                  {exampleHref ? (
                    <Button variant="outline" asChild className="w-full">
                      <Link href={exampleHref}>Open the Example</Link>
                    </Button>
                  ) : null}
                </Panel>
              ) : null}

              {part.keySpecs.length ? (
                <Panel title="Key Specs">
                  <FactList facts={part.keySpecs} />
                  {part.moreSpecs.length ? (
                    <details className="group">
                      <summary className="flex min-h-11 cursor-pointer list-none items-center text-[14px] font-medium text-primary focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                        <span className="group-open:hidden">All Specifications ({part.moreSpecs.length} More)</span>
                        <span className="hidden group-open:inline">Fewer Specifications</span>
                      </summary>
                      <FactList facts={part.moreSpecs} />
                    </details>
                  ) : null}
                </Panel>
              ) : null}

              {part.modelId ? <ModelViewer name={part.name} modelId={part.modelId} compact /> : null}

              {part.worksWith.length ? (
                <Panel title="Works With">
                  <ChipList items={part.worksWith.map((text) => ({ text }))} label="Works With" />
                </Panel>
              ) : null}

              {part.links.length ? (
                <Panel title="Learn More">
                  <ul className="divide-y divide-border">
                    {part.links.map((link) => (
                      <li key={link.url}>
                        <a href={link.url} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center justify-between gap-3 py-2 text-[14px] hover:text-primary focus-visible:outline-2 focus-visible:outline-ring">
                          <span>{link.title}</span>
                          <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                          <span className="sr-only"> (opens in new tab)</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </Panel>
              ) : null}
            </aside>
          </div>

          {part.related.length ? (
            <section aria-labelledby="related-heading" className="space-y-4">
              <h2 id="related-heading" className="text-xl font-semibold">Related Parts</h2>
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {part.related.map((r) => (
                  <li key={`${r.family}/${r.slug}`}>
                    <Link href={`/resources/${r.family}/${r.slug}`} className="flex h-full flex-col gap-2 rounded-xl border border-border bg-card p-5 transition-colors hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-ring">
                      <span className="text-xs font-medium text-muted-foreground">{r.type}</span>
                      <span className="font-semibold">{r.name}</span>
                      <span className="text-[13px] leading-relaxed text-muted-foreground">{r.shortDesc}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </main>

      <Footer />
      <BottomNavigation />
    </>
  )
}
