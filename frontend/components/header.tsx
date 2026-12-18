"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Search, Menu } from "lucide-react"
import { ThemeToggle } from "@/components/theme-toggle"
import { useState, useCallback } from "react"
import { MobileNav } from "@/components/mobile-nav"
import { cn } from "@/lib/utils"
import { Logo } from "@/components/logo"
import { BetaBadge } from "@/components/beta-badge"

export function Header() {
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const pathname = usePathname()
  const openMobileNav = useCallback(() => setMobileNavOpen(true), [])

  const navLinks = [
    { href: "/studio", label: "Studio", badge: true },
    { href: "/projects", label: "Examples" },
    { href: "/resources", label: "Parts" },
    { href: "/docs", label: "Docs" },
  ]

  return (
    <>
      <header className="sticky top-0 z-50 w-full border-b border-border bg-background">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-2 px-3 sm:px-8">
          <div className="flex items-center gap-8">
            <Link href="/" aria-label="ProjectCraft - Home">
              <Logo />
            </Link>

            <nav className="hidden items-center gap-1 md:flex" aria-label="Main navigation">
              {navLinks.map((link) => {
                const isActive = pathname === link.href || pathname.startsWith(`${link.href}/`)
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={cn(
                      "flex min-h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors",
                      isActive
                        ? "bg-muted text-foreground"
                        : "text-foreground/75 hover:bg-muted hover:text-foreground"
                    )}
                    aria-current={isActive ? "page" : undefined}
                  >
                    {link.label}
                    {link.badge && <BetaBadge size="sm" />}
                  </Link>
                )
              })}
            </nav>
          </div>

          <div className="flex items-center sm:gap-1">
            <Button variant="ghost" size="icon" asChild className="h-11 w-11 min-h-[44px] min-w-[44px] transition-smooth">
              <Link href="/search" aria-label="Search">
                <Search className="h-5 w-5" />
              </Link>
            </Button>

            <ThemeToggle />

            <Button asChild className="ml-2 hidden lg:inline-flex">
              <Link href="/studio">Open Studio</Link>
            </Button>

            <Button
              variant="ghost"
              size="icon"
              className="h-11 w-11 min-h-[44px] min-w-[44px] md:hidden transition-smooth"
              onClick={openMobileNav}
              aria-label="Open Navigation Menu"
              aria-expanded={mobileNavOpen}
              aria-controls="mobile-navigation"
            >
              <Menu className="h-5 w-5" />
            </Button>
          </div>
        </div>
      </header>

      <MobileNav open={mobileNavOpen} onOpenChange={setMobileNavOpen} />
    </>
  )
}
