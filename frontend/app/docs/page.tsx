import type { Metadata } from "next"
import Link from "next/link"
import { Plus } from "lucide-react"
import { Header } from "@/components/header"
import { Footer } from "@/components/footer"
import { BottomNavigation } from "@/components/bottom-navigation"
import { Button } from "@/components/ui/button"
import { GithubIcon } from "@/components/github-icon"
import { SetupStatus } from "@/components/setup-status"
import { FAQPageSchema } from "@/components/seo/json-ld-schemas"
import { BreadcrumbSchema } from "@/components/seo/breadcrumb-schema"
import { generatePageMetadata, generateBreadcrumbs } from "@/lib/metadata-utils"
import { APP_CONFIG } from "@/lib/config"
import { ENV_SETUP_STEPS } from "@/lib/env"

export const metadata: Metadata = generatePageMetadata({
  title: "Docs: Setup, Assistant, Limits and Questions",
  description: "How to run ProjectCraft Studio on your own machine, what it does and does not model, the optional assistant, and answers to common questions.",
  path: "/docs",
  keywords: ["projectcraft docs", "self-hosted", "arduino emulator", "setup", "open source"],
})

const SECTIONS = [
  { id: "setup", label: "Setup" },
  { id: "assistant", label: "Assistant" },
  { id: "what-works", label: "What Works" },
  { id: "limits", label: "Limits" },
  { id: "questions", label: "Questions" },
  { id: "open-source", label: "Open Source" },
] as const

const SETUP_NOTES = [
  { title: "Local Data", desc: "Projects, revisions and recordings live in a SQLite file under ./data." },
  { title: "One-Command Start", desc: "./run.sh on Linux and macOS, or run.cmd on Windows, installs what is missing into the project folder and starts Studio." },
  { title: "Real Toolchain", desc: "Builds use Arduino CLI with a pinned arduino:avr core. The Docker image bundles both." },
  { title: "Check Your Setup", desc: "Open /api/health. It reports the backend, whether Arduino CLI is available and whether a server AI key is set." },
] as const

const ASSISTANT = [
  { title: "Review Before Apply", desc: "It drafts a change, builds it and shows the diff. Nothing is saved until you apply it, and Undo restores the previous revision." },
  { title: "Grounded in Real Results", desc: "It reads compiler output, checks your wiring and measures simulation runs instead of guessing." },
  { title: "Your Keys, Your Backend", desc: "Keys entered in the browser are stored there and sent to your own backend, which calls the provider you chose. Hosted providers bill your account." },
  { title: "Local Models Welcome", desc: "Point a custom provider at a local OpenAI-compatible server. You supply the model files and compute." },
] as const

const PROVIDERS = ["Gemini", "Groq", "OpenAI", "Anthropic", "Ollama, LM Studio and compatible servers"] as const

const WORKS = [
  "Editing Arduino C++ and Python sources with revisions and undo.",
  "Building Uno, classic Nano and Mega 2560 sketches with Arduino CLI and a pinned AVR core.",
  "Running compiled Uno firmware (AVR8js) and Raspberry Pi Python (simulated RPi.GPIO and gpiozero) in the browser.",
  "Buttons, potentiometers, LEDs, a servo and a buzzer you can operate while a program runs.",
  "Uno sensors and displays that real libraries read unchanged: light, temperature, motion and distance modules, DHT11 and DHT22, BME280, MPU-6050, a 16x2 I2C LCD and an SSD1306 OLED.",
  "Pin signals with frequency, duty cycle and pulse widths, a serial plotter and VCD export.",
  "A wiring check that compares the circuit with an Arduino sketch, and Wokwi diagram.json import and export.",
  "Project bundles with source, board, core, wiring and recordings, to open on another machine.",
] as const

const LIMITS = [
  "Only the Arduino Uno and Raspberry Pi GPIO are simulated. Nano and Mega compile; ESP32 and Pico are not supported.",
  "The Pi simulation has no Linux, threads, I2C or SPI.",
  "The circuit is a logical connection view, not a physical layout, PCB tool or analog simulator.",
  "A simulation is not hardware validation. Confirm important results on a real board.",
  "No flashing or physical serial capture yet.",
  "No built-in login. Use it locally or behind your own authentication.",
] as const

const FAQS = [
  {
    question: "Is ProjectCraft open source?",
    answer: "Yes. It is MIT-licensed software you run yourself. Bundled third-party tools (AVR8js, Arduino CLI and the AVR core, Monaco) keep their own licenses, listed in the README.",
  },
  {
    question: "Do I need an account?",
    answer: "No. There is no login. Projects are stored in a local SQLite database, and bookmarks and interface preferences in your browser. Because there is no built-in authentication, put a VPN or an authenticating reverse proxy in front of any shared deployment.",
  },
  {
    question: "How accurate is the simulation?",
    answer: "On the Uno it runs your compiled firmware on an emulated ATmega328P, so pin timing and serial text reflect the program. On Raspberry Pi it models the GPIO libraries on a virtual clock, not Linux. Neither models analog electrical behaviour or parts beyond the supported ones, and neither is hardware validation.",
  },
  {
    question: "Can I use Studio without AI?",
    answer: "Yes. Editing, building, running, signal inspection and export need no AI key. The assistant is optional.",
  },
  {
    question: "How do I turn on the assistant?",
    answer: "In Studio, open the Assistant, choose Configure AI Providers and add a provider, or set GEMINI_API_KEY or GROQ_API_KEY in frontend/.env.local and restart the backend.",
  },
  {
    question: "How do I add an example?",
    answer: "Add a folder under examples/ with the sketch and, if it has a circuit, a Wokwi diagram.json, then list it in data/projects/projects.json. CONTRIBUTING.md has the checklist.",
  },
  {
    question: "Can I contribute?",
    answer: "Yes. Open an issue or a pull request on GitHub. New boards and parts should include exact pin definitions, an honest description of what is modelled and real test fixtures.",
  },
]

const SECTION_HEADING = "scroll-mt-24 text-2xl font-bold tracking-tight"
const CARD = "rounded-xl border border-border bg-card p-6"

function DotList({ items }: { items: readonly { title: string; desc: string }[] }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {items.map(({ title, desc }) => (
        <li key={title} className={`${CARD} space-y-2`}>
          <span className="block font-semibold">{title}</span>
          <span className="block text-sm leading-relaxed text-muted-foreground">{desc}</span>
        </li>
      ))}
    </ul>
  )
}

function PlainList({ items }: { items: readonly string[] }) {
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item} className="flex gap-3.5 text-[15px] leading-relaxed text-muted-foreground">
          <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
          {item}
        </li>
      ))}
    </ul>
  )
}

export default function DocsPage() {
  return (
    <>
      <FAQPageSchema faqs={FAQS} url={`${APP_CONFIG.url}/docs`} />
      <BreadcrumbSchema items={generateBreadcrumbs("/docs")} />
      <Header />

      <main id="main-content" className="min-h-screen pb-24 md:pb-0">
        <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-8 md:py-16">
          <h1 className="mb-8 text-3xl font-bold tracking-tight md:mb-12 md:text-4xl">Docs</h1>

          <div className="flex flex-col gap-10 lg:flex-row lg:gap-16">
            <nav aria-label="On This Page" className="lg:sticky lg:top-24 lg:w-48 lg:shrink-0 lg:self-start">
              <ul className="flex flex-wrap gap-2 lg:flex-col lg:gap-1">
                {SECTIONS.map(({ id, label }) => (
                  <li key={id}>
                    <a
                      href={`#${id}`}
                      className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 text-sm font-medium text-foreground/80 transition-colors hover:border-primary/50 hover:text-foreground lg:w-full lg:border-transparent lg:hover:bg-card"
                    >
                      {label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>

            <div className="min-w-0 flex-1 space-y-16">
              <section aria-labelledby="setup" className="space-y-6">
                <h2 id="setup" className={SECTION_HEADING}>Setup</h2>
                <ol className="space-y-4">
                  {ENV_SETUP_STEPS.map(({ step, title, command }) => (
                    <li key={step} className="space-y-1.5">
                      <span className="text-[13px] font-medium text-muted-foreground">{step}. {title}</span>
                      <pre tabIndex={0} aria-label={`Command for step ${step}`} className="overflow-x-auto rounded-lg border border-border bg-card px-4 py-3 font-mono text-[13px] text-foreground/90">
                        <code>{command}</code>
                      </pre>
                    </li>
                  ))}
                </ol>
                <SetupStatus />
                <DotList items={SETUP_NOTES} />
              </section>

              <section aria-labelledby="assistant" className="space-y-6">
                <h2 id="assistant" className={SECTION_HEADING}>Assistant</h2>
                <DotList items={ASSISTANT} />
                <p className="text-sm text-muted-foreground">Works with {PROVIDERS.join(", ")}.</p>
              </section>

              <section aria-labelledby="what-works" className="space-y-6">
                <h2 id="what-works" className={SECTION_HEADING}>What Works</h2>
                <PlainList items={WORKS} />
              </section>

              <section aria-labelledby="limits" className="space-y-6">
                <h2 id="limits" className={SECTION_HEADING}>Limits</h2>
                <PlainList items={LIMITS} />
              </section>

              <section aria-labelledby="questions" className="space-y-6">
                <h2 id="questions" className={SECTION_HEADING}>Questions</h2>
                <div className="border-t border-border">
                  {FAQS.map(({ question, answer }) => (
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

              <section aria-labelledby="open-source" className="space-y-6">
                <h2 id="open-source" className={SECTION_HEADING}>Open Source</h2>
                <p className="text-[15px] leading-relaxed text-muted-foreground">
                  Licensed under MIT and maintained by B Mokshagna Reddy and contributors. The Uno engine is built on
                  AVR8js, and builds use Arduino CLI. Contributions are welcome, especially tested board adapters, example
                  projects and accessibility improvements.
                </p>
                <div className="flex flex-wrap gap-3">
                  <Button asChild>
                    <Link href="/studio">Open Studio</Link>
                  </Button>
                  <Button asChild variant="outline">
                    <a href={APP_CONFIG.githubUrl} target="_blank" rel="noopener noreferrer">
                      <GithubIcon className="h-4 w-4" aria-hidden="true" />
                      View on GitHub<span className="sr-only"> (opens in new tab)</span>
                    </a>
                  </Button>
                </div>
              </section>
            </div>
          </div>
        </div>
      </main>

      <Footer />
      <BottomNavigation />
    </>
  )
}
