import Link from "next/link"
import { GithubIcon } from "@/components/github-icon"
import { ReportIssueDialog } from "@/components/report-issue-dialog"
import { Logo } from "@/components/logo"
import { APP_CONFIG } from "@/lib/config"

const LINK = "inline-flex min-h-9 items-center text-sm text-foreground/75 transition-colors hover:text-foreground"

const COLUMNS = [
  {
    heading: "Product",
    links: [
      { href: "/studio", label: "Studio" },
      { href: "/projects", label: "Examples" },
      { href: "/resources", label: "Parts" },
    ],
  },
  {
    heading: "Docs",
    links: [
      { href: "/docs#setup", label: "Setup Guide" },
      { href: "/docs#questions", label: "Questions" },
      { href: "/docs#limits", label: "Limits" },
    ],
  },
  {
    heading: "Legal",
    links: [
      { href: "/privacy", label: "Privacy" },
      { href: "/terms", label: "Terms" },
      { href: "/cookies", label: "Cookies" },
    ],
  },
] as const

export function Footer() {
  const currentYear = new Date().getFullYear()

  return (
    <footer className="border-t border-border">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap justify-between gap-10 px-4 py-12 sm:px-8">
        <div className="flex min-w-0 flex-[1_1_240px] flex-col items-start gap-4">
          <Link href="/" aria-label="ProjectCraft - Home">
            <Logo />
          </Link>
          <p className="text-sm text-muted-foreground">Open source. Runs on your own machine.</p>
          <Link
            href={APP_CONFIG.githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-border text-foreground/75 transition-colors hover:text-foreground"
            aria-label="View Source on GitHub"
          >
            <GithubIcon className="h-4 w-4" />
          </Link>
        </div>

        {COLUMNS.map(({ heading, links }) => (
          <nav key={heading} aria-label={heading} className="min-w-[140px]">
            <h2 className="mb-3 text-[13px] font-semibold text-muted-foreground">{heading}</h2>
            <ul className="space-y-0.5">
              {links.map(({ href, label }) => (
                <li key={href}>
                  <Link href={href} className={LINK}>{label}</Link>
                </li>
              ))}
              {heading === "Docs" && (
                <li>
                  <Link href={`${APP_CONFIG.githubUrl}/issues`} target="_blank" rel="noopener noreferrer" className={LINK}>
                    GitHub Issues
                  </Link>
                </li>
              )}
              {heading === "Legal" && (
                <li>
                  <ReportIssueDialog triggerClassName={`${LINK} text-left`} />
                </li>
              )}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-border">
        <p className="mx-auto w-full max-w-6xl px-4 py-6 text-[13px] text-muted-foreground sm:px-8">
          © {currentYear} {APP_CONFIG.name}. MIT license.
        </p>
      </div>
    </footer>
  )
}
