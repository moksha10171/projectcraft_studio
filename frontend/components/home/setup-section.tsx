import { FolderOpen, Cpu, Key } from "lucide-react"
import { GithubIcon } from "@/components/github-icon"
import { Button } from "@/components/ui/button"
import { APP_CONFIG } from "@/lib/config"
import { ENV_SETUP_STEPS } from "@/lib/env"
import { SetupStatus } from "@/components/setup-status"

const NOTES = [
  { icon: FolderOpen, title: "Local Data", desc: "Projects, revisions and recordings live in a SQLite file under ./data." },
  { icon: Cpu, title: "Real Toolchain", desc: "Builds use Arduino CLI with a pinned arduino:avr core; the Docker image bundles both." },
  { icon: Key, title: "AI Is Optional", desc: "Add a provider in Studio under Assistant, or set a server key in frontend/.env.local." },
] as const

export function SetupSection() {
  return (
    <section id="setup-guide" className="border-b border-border bg-muted/30" aria-labelledby="setup-heading">
      <div className="container mx-auto px-4 py-16 sm:px-8 md:py-20 lg:px-12 xl:px-16">
        <div className="mx-auto max-w-5xl space-y-8">
          <header className="space-y-3 text-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/5 px-3 py-1 text-xs font-medium text-primary">
              <GithubIcon className="h-3.5 w-3.5" aria-hidden="true" />
              Open Source and Self-Hosted
            </div>
            <h2 id="setup-heading" className="text-2xl font-bold md:text-3xl">Run It on Your Machine</h2>
            <p className="mx-auto max-w-2xl text-muted-foreground">
              Clone the repository and run the backend and frontend locally, or use Docker Compose.
              Building and simulating need no account and no hosted service.
            </p>
          </header>

          <SetupStatus />

          <ol className="grid gap-4 sm:grid-cols-2">
            {ENV_SETUP_STEPS.map(({ step, title, command }) => (
              <li key={step} className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-6">
                <div className="flex items-center gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary" aria-hidden="true">{step}</span>
                  <h3 className="font-semibold">{title}</h3>
                </div>
                <pre tabIndex={0} aria-label={`Command for step ${step}`} className="overflow-x-auto rounded-lg bg-[#0d1117] p-4 font-mono text-xs text-teal-300">
                  <code>{command}</code>
                </pre>
              </li>
            ))}
          </ol>

          <div className="grid gap-4 md:grid-cols-3">
            {NOTES.map(({ icon: Icon, title, desc }) => (
              <div key={title} className="space-y-2 rounded-xl border border-border bg-card p-6">
                <Icon className="h-5 w-5 text-primary" aria-hidden="true" />
                <h3 className="pt-2 font-semibold">{title}</h3>
                <p className="break-words text-sm text-muted-foreground">{desc}</p>
              </div>
            ))}
          </div>

          <div className="flex justify-center">
            <Button asChild variant="outline">
              <a href={APP_CONFIG.githubUrl} target="_blank" rel="noopener noreferrer">
                <GithubIcon className="h-4 w-4" aria-hidden="true" />
                View on GitHub<span className="sr-only"> (opens in new tab)</span>
              </a>
            </Button>
          </div>
        </div>
      </div>
    </section>
  )
}
