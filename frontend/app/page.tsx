import { Header } from "@/components/header"
import { Footer } from "@/components/footer"
import { BottomNavigation } from "@/components/bottom-navigation"
import { Button } from "@/components/ui/button"
import { fetchProjects } from "@/lib/projectcraft-api"
import { Activity, Bot, CircuitBoard, Hammer, PackageOpen, Play, Plus } from "lucide-react"
import Link from "next/link"
import type { Metadata } from "next"
import { generatePageMetadata } from "@/lib/metadata-utils"
import { BreadcrumbSchema } from "@/components/seo/breadcrumb-schema"
import { FAQSchema } from "@/components/seo/faq-schema"
import { StudioPreview } from "@/components/home/studio-preview"
import { SetupStatus } from "@/components/setup-status"
import { APP_CONFIG } from "@/lib/config"
import { ENV_SETUP_STEPS } from "@/lib/env"
import arduinoData from "@/data/resources/arduino-resources.json"
import esp32Data from "@/data/resources/esp32-resources.json"
import piData from "@/data/resources/raspberry-pi-resources.json"
import componentsData from "@/data/resources/components-resources.json"

export const metadata: Metadata = generatePageMetadata({
  title: "ProjectCraft Studio — Open-Source Arduino and Raspberry Pi Workbench",
  description: "Self-hosted, open-source workbench for learning electronics: build Arduino sketches with the real compiler, simulate the Uno and Raspberry Pi GPIO in the browser, inspect signals and share projects. AI optional.",
  path: "/",
  keywords: ["open source", "self-hosted", "arduino", "avr emulator", "logic analyzer", "raspberry pi", "embedded learning"],
})

const HOMEPAGE_FAQS = [
  {
    question: "What is ProjectCraft Studio?",
    answer: "A self-hosted workbench for small embedded projects. You edit code, build or check it, run it in the browser (Arduino Uno firmware or Raspberry Pi Python), inspect pin signals and output, and export the project so someone else can reproduce it.",
  },
  {
    question: "Do I need an account or an AI key?",
    answer: "No. There is no login, and the editor, compiler, simulators and export work without any AI provider. AI is an optional assistant that can explain, debug and propose changes you review before they are applied.",
  },
  {
    question: "Which boards are supported?",
    answer: "Arduino Uno, classic Nano and Mega 2560 compile with Arduino CLI. The Uno runs in an emulator (GPIO, timers, ADC and serial), and Raspberry Pi Python runs against a simulated RPi.GPIO and gpiozero. ESP32 and Pico are not simulated.",
  },
  {
    question: "Does a passing run prove my hardware will work?",
    answer: "No. A build proves the code compiles; a simulation shows how a model of the board behaves. Neither is a substitute for testing on physical hardware, and the circuit view does not solve analog voltage or current.",
  },
  {
    question: "Where is my data stored?",
    answer: "In a local SQLite database under ./data on the machine running the backend. Browser-entered AI keys live in your browser's localStorage and are sent to your own backend when you use the assistant.",
  },
] as const

const CAPABILITIES = [
  { icon: Hammer, title: "Real Builds", desc: "Arduino CLI compiles Uno, Nano and Mega sketches, and errors link to the source line." },
  { icon: Play, title: "Simulate Uno and Pi", desc: "Run Uno firmware, or Raspberry Pi Python with RPi.GPIO and gpiozero, in the browser." },
  { icon: CircuitBoard, title: "Live Circuit", desc: "Buttons, LEDs, a servo and a buzzer react to your program, and a wiring check compares them with your sketch." },
  { icon: Activity, title: "Signal Analysis", desc: "Waveforms with frequency, duty cycle and pulse widths, plus VCD export." },
  { icon: Bot, title: "Optional Assistant", desc: "Explains, debugs and proposes changes from real build results. You apply or reject each one." },
  { icon: PackageOpen, title: "Portable Projects", desc: "Source, board, core version, wiring and recordings in one bundle." },
] as const

const FACTS = [
  { title: "No Account", desc: "Nothing to sign up for, and nothing hosted." },
  { title: "Your Data", desc: "Projects live in a SQLite file under ./data." },
  { title: "Your Keys", desc: "The assistant uses only providers you add." },
] as const

const count = (items: unknown[] | undefined, one: string, many: string) =>
  items?.length ? `${items.length} ${items.length === 1 ? one : many}` : null

const PART_FAMILIES = [
  { href: "/resources/arduino", name: "Arduino", data: arduinoData as { boards?: unknown[]; components?: unknown[] } },
  { href: "/resources/esp32", name: "ESP32", data: esp32Data as { boards?: unknown[]; components?: unknown[] } },
  { href: "/resources/raspberry-pi", name: "Raspberry Pi", data: piData as { boards?: unknown[]; components?: unknown[] } },
  { href: "/resources/components", name: "Components", data: componentsData as { boards?: unknown[]; components?: unknown[] } },
].map(({ data, ...family }) => ({
  ...family,
  summary: [count(data.boards, "board", "boards"), count(data.components, "part", "parts")].filter(Boolean).join(", "),
}))

const SECTION = "mx-auto w-full max-w-6xl px-4 sm:px-8"

export default async function HomePage() {
  const examplesRes = await fetchProjects({ limit: 4 })
  const examples = examplesRes.success ? examplesRes.data : []
  const totalExamples = examplesRes.success ? examplesRes.pagination.total : 0

  return (
    <>
      <BreadcrumbSchema items={[{ name: "Home", url: APP_CONFIG.url }]} />
      <FAQSchema faqs={[...HOMEPAGE_FAQS]} pageTitle="ProjectCraft" />
      <Header />

      <main id="main-content" className="min-h-screen pb-20 md:pb-0">
        <section aria-labelledby="hero-heading" className={`${SECTION} flex flex-wrap items-center gap-10 py-14 md:gap-14 md:py-24`}>
          <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-7">
            <ul className="flex flex-wrap gap-2" aria-label="Highlights">
              {["Open Source", "Self-Hosted", "No Account"].map((label) => (
                <li key={label} className="rounded-full border border-border px-3 py-1.5 text-[13px] font-medium text-foreground/80">{label}</li>
              ))}
            </ul>
            <h1 id="hero-heading" className="text-balance text-4xl font-bold leading-[1.05] tracking-tight sm:text-5xl lg:text-[56px]">
              Build, Run and Inspect Arduino and Pi Projects
            </h1>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button size="lg" asChild>
                <Link href="/studio">Open Studio</Link>
              </Button>
              <Button size="lg" variant="outline" asChild>
                <a href="#setup-guide">Run It Yourself</a>
              </Button>
            </div>
          </div>
          <div className="min-w-0 flex-[1.4_1_520px]">
            <StudioPreview />
          </div>
        </section>

        <section aria-labelledby="studio-heading" className={`${SECTION} space-y-8 py-12 md:py-16`}>
          <h2 id="studio-heading" className="text-2xl font-bold tracking-tight md:text-3xl">What Studio Does</h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {CAPABILITIES.map(({ icon: Icon, title, desc }) => (
              <li key={title} className="flex flex-col gap-4 rounded-xl border border-border bg-card p-6">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted text-primary">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="space-y-1.5">
                  <h3 className="text-[17px] font-semibold">{title}</h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">{desc}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        {examples.length > 0 && (
          <section aria-labelledby="examples-heading" className={`${SECTION} space-y-8 py-12 md:py-16`}>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <h2 id="examples-heading" className="text-2xl font-bold tracking-tight md:text-3xl">Examples</h2>
              <Link href="/projects" className="inline-flex min-h-11 items-center text-[15px] font-semibold text-primary hover:underline">
                See All {totalExamples} Examples
              </Link>
            </div>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {examples.map((example) => (
                <li key={example.slug}>
                  <Link
                    href={`/projects/${example.slug}`}
                    className="flex h-full flex-col gap-3 rounded-xl border border-border bg-card p-5 transition-colors hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    {(example.board || example.category?.name) && <span className="text-xs font-medium text-muted-foreground">{example.board || example.category?.name}</span>}
                    <h3 className="text-[17px] font-semibold">{example.title}</h3>
                    {example.parts?.length ? (
                      <span className="text-[13px] text-muted-foreground">{example.parts.join(", ")}</span>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section id="setup-guide" aria-labelledby="setup-heading" className={`${SECTION} scroll-mt-20 py-12 md:py-16`}>
          <div className="flex flex-wrap gap-10 rounded-xl border border-border bg-card p-6 sm:p-10">
            <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-6">
              <h2 id="setup-heading" className="text-2xl font-bold tracking-tight md:text-3xl">Run It on Your Machine</h2>
              <ol className="space-y-3">
                {ENV_SETUP_STEPS.map(({ step, title, command }) => (
                  <li key={step} className="space-y-1.5">
                    <span className="text-[13px] font-medium text-muted-foreground">{step}. {title}</span>
                    <pre tabIndex={0} aria-label={`Command for step ${step}`} className="overflow-x-auto rounded-lg border border-border bg-background px-4 py-3 font-mono text-[13px] text-foreground/90">
                      <code>{command}</code>
                    </pre>
                  </li>
                ))}
              </ol>
              <SetupStatus />
            </div>
            <ul className="flex flex-[1_1_260px] flex-col gap-5">
              {FACTS.map(({ title, desc }) => (
                <li key={title} className="flex gap-3.5">
                  <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                  <div className="space-y-1">
                    <span className="block font-semibold">{title}</span>
                    <span className="block text-sm leading-relaxed text-muted-foreground">{desc}</span>
                  </div>
                </li>
              ))}
              <li>
                <Button variant="outline" asChild>
                  <a href={APP_CONFIG.githubUrl} target="_blank" rel="noopener noreferrer">
                    View on GitHub<span className="sr-only"> (opens in new tab)</span>
                  </a>
                </Button>
              </li>
            </ul>
          </div>
        </section>

        <section aria-labelledby="parts-heading" className={`${SECTION} space-y-8 py-12 md:py-16`}>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2 id="parts-heading" className="text-2xl font-bold tracking-tight md:text-3xl">Parts Library</h2>
            <Link href="/resources" className="inline-flex min-h-11 items-center text-[15px] font-semibold text-primary hover:underline">
              Browse Parts
            </Link>
          </div>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PART_FAMILIES.map(({ href, name, summary }) => (
              <li key={href}>
                <Link href={href} className="flex h-full flex-col gap-5 rounded-xl border border-border bg-card p-6 transition-colors hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-ring">
                  <h3 className="text-lg font-semibold">{name}</h3>
                  {summary && <span className="text-sm text-muted-foreground">{summary}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="faq-heading" className="mx-auto w-full max-w-3xl space-y-6 px-4 py-12 sm:px-8 md:pb-24 md:pt-16">
          <h2 id="faq-heading" className="text-2xl font-bold tracking-tight md:text-3xl">Questions</h2>
          <div className="border-t border-border">
            {HOMEPAGE_FAQS.map(({ question, answer }) => (
              <details key={question} className="group border-b border-border">
                <summary className="flex min-h-11 list-none items-center justify-between gap-4 rounded-lg py-5 text-base font-semibold focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                  {question}
                  <Plus className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-45" aria-hidden="true" />
                </summary>
                <p className="pb-5 text-[15px] leading-relaxed text-muted-foreground">{answer}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <Footer />
      <BottomNavigation />
    </>
  )
}
