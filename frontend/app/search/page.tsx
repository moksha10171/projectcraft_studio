"use client"

import { CategoryIcon } from "@/components/category-icon"
import { cleanName, SEARCH_MAX, typingName } from "@/lib/text"

import { useState, useMemo, useEffect, useRef } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Header } from "@/components/header"
import { Footer } from "@/components/footer"
import { BottomNavigation } from "@/components/bottom-navigation"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Search, Clock, ArrowRight, ArrowLeft, Sparkles, TrendingUp, History, X, Zap, Star, Loader2 } from "lucide-react"
import { generateBreadcrumbs } from "@/lib/metadata-utils"
import { BreadcrumbSchema } from "@/components/seo/breadcrumb-schema"
import { fetchProjects, fetchCategories, APIProject, APICategory } from "@/lib/projectcraft-api"
import { safeLocalStorage } from "@/lib/utils-shared"

export default function SearchPage() {
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState("")
  const [recentSearches, setRecentSearches] = useState<string[]>([])

  // API State
  const [isLoading, setIsLoading] = useState(true)
  const [isSearching, setIsSearching] = useState(false)
  const [projects, setProjects] = useState<APIProject[]>([])
  const [categories, setCategories] = useState<APICategory[]>([])
  const [searchResults, setSearchResults] = useState<APIProject[]>([])

  // Load initial data
  useEffect(() => {
    async function loadData() {
      setIsLoading(true)
      try {
        const [projectsRes, categoriesRes] = await Promise.all([
          fetchProjects({ featured: true, limit: 6 }),
          fetchCategories(),
        ])

        if (projectsRes.success) setProjects(projectsRes.data)
        if (categoriesRes.success) setCategories(categoriesRes.data)
      } catch (err) {
        console.error('Failed to load data:', err)
      } finally {
        setIsLoading(false)
      }
    }
    loadData()
  }, [])

  // Load recent searches from localStorage
  useEffect(() => {
    // Load recent searches from localStorage with safe handling
    const searches = safeLocalStorage.getJSON<string[]>("recentSearches", [])
    setRecentSearches(searches)
  }, [])

  // Focus input on mount
  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  // Search with debounce
  // The search runs on the cleaned words, so "led  blink " and "led blink" ask the same thing.
  const term = cleanName(query)
  useEffect(() => {
    if (!term) {
      setSearchResults([])
      return
    }

    // A slow answer to an earlier query must not replace the answer to this one.
    let current = true
    const timer = setTimeout(async () => {
      setIsSearching(true)
      try {
        const res = await fetchProjects({ search: term, limit: 20 })
        if (current) setSearchResults(res.success ? res.data : [])
      } catch {
        // The search failed: show no results rather than the previous query's.
        if (current) setSearchResults([])
      } finally {
        if (current) setIsSearching(false)
      }
    }, 300)

    return () => { current = false; clearTimeout(timer) }
  }, [term])

  // Save search to recent
  const saveSearch = (value: string) => {
    const term = cleanName(value)
    if (!term) return
    // Save to recent searches with safe localStorage
    const updated = [term, ...recentSearches.filter((s) => s !== term)].slice(0, 5)
    setRecentSearches(updated)
    safeLocalStorage.setJSON("recentSearches", updated)
  }

  const clearRecentSearches = () => {
    setRecentSearches([])
    safeLocalStorage.removeItem("recentSearches")
  }

  const removeRecentSearch = (term: string) => {
    const updated = recentSearches.filter((s) => s !== term)
    setRecentSearches(updated)
    safeLocalStorage.setJSON("recentSearches", updated)
  }

  // Filter categories based on query
  const matchedCategories = useMemo(() => {
    if (!term) return []
    const lowerQuery = term.toLowerCase()
    return categories.filter((c) => c.name.toLowerCase().includes(lowerQuery))
  }, [term, categories])

  // Quick categories for suggestions
  const quickCategories = categories.slice(0, 6)

  // Popular search suggestions
  const popularSearches = ["Arduino", "Raspberry Pi", "LED", "Button", "Potentiometer"] // Terms the bundled catalog can answer.

  const breadcrumbs = generateBreadcrumbs('/search')

  return (
    <>
      <BreadcrumbSchema items={breadcrumbs} />
      <Header />

      <main role="main" aria-label="Search Projects and Resources" className="min-h-screen pb-24 md:pb-0">
        {/* Search Header */}
        <div className="sticky top-16 z-40 border-b border-border bg-background/95 backdrop-blur-md supports-[backdrop-filter]:bg-background/80">
          <div className="container mx-auto px-6 sm:px-8 lg:px-12 xl:px-16 py-4">
            <div className="flex items-center gap-3">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => router.back()}
                className="shrink-0 rounded-xl h-10 w-10 md:hidden"
                aria-label="Go Back"
              >
                <ArrowLeft className="h-5 w-5" />
              </Button>

              <div className="relative flex-1">
                <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={inputRef}
                  placeholder="Search projects, technologies or tags…"
                  aria-label="Search projects"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={SEARCH_MAX}
                  value={query}
                  onChange={(e) => setQuery(typingName(e.target.value))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && query.trim()) {
                      saveSearch(cleanName(query))
                    }
                  }}
                  className="h-12 pl-12 pr-12 text-base rounded-xl border-border bg-muted/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:border-primary"
                />
                {isSearching && (
                  <Loader2 className="absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground animate-spin" />
                )}
                {query && !isSearching && (
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setQuery("")}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 w-9 hover:bg-destructive/10"
                    aria-label="Clear Search"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="container mx-auto px-6 sm:px-8 lg:px-12 xl:px-16 py-6">
          <div className="mx-auto max-w-6xl">
            {/* Search Results */}
            {query.trim() ? (
              <div className="space-y-8">
                {/* Results summary */}
                <div className="flex items-center justify-between">
                  <p className="text-sm text-muted-foreground">
                    {isSearching ? (
                      "Searching..."
                    ) : (
                      <>
                        Found{" "}
                        <span className="font-semibold text-foreground">
                          {searchResults.length + matchedCategories.length}
                        </span>{" "}
                        results for &quot;{term}&quot;
                      </>
                    )}
                  </p>
                  {(searchResults.length > 0 || matchedCategories.length > 0) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => saveSearch(query)}
                      className="text-xs h-11 min-h-[44px] rounded-lg touch-action-manipulation active:scale-95"
                    >
                      Save search
                    </Button>
                  )}
                </div>

                {/* Categories Results */}
                {matchedCategories.length > 0 && (
                  <section>
                    <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-2">
                      <Sparkles className="h-4 w-4" />
                      Categories ({matchedCategories.length})
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {matchedCategories.map((category) => (
                        <Link
                          key={category.id}
                          href="/projects"
                          onClick={() => saveSearch(query)}
                          className="flex items-center gap-4 rounded-2xl border border-border bg-card p-4 transition-all hover:border-primary/50 hover:bg-card/80 hover:shadow-md active:scale-[0.98]"
                        >
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-secondary/50 text-2xl shadow-sm">
                            <CategoryIcon icon={category.icon} className="h-6 w-6" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold truncate">{category.name}</p>
                            <p className="text-xs text-muted-foreground">
                              {category.projectCount} projects
                            </p>
                          </div>
                          <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-1" />
                        </Link>
                      ))}
                    </div>
                  </section>
                )}

                {/* Project Results */}
                {searchResults.length > 0 && (
                  <section>
                    <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-2">
                      <Zap className="h-4 w-4" />
                      Projects ({searchResults.length})
                    </h2>
                    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                      {searchResults.map((project) => (
                        <Link
                          key={project.id}
                          href={`/projects/${project.slug}`}
                          onClick={() => saveSearch(query)}
                          className="group overflow-hidden rounded-2xl border border-border bg-card transition-all hover:border-primary/50 hover:shadow-xl hover:shadow-primary/5"
                        >
                          <div className="relative h-40 bg-gradient-to-br from-primary/20 via-primary/10 to-transparent p-5">
                            <div className="flex items-start justify-between mb-2">
                              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-background/50 text-2xl shadow-sm backdrop-blur-sm">
                                <CategoryIcon icon={project.category?.icon || "fas fa-code"} className="h-6 w-6" />
                              </div>
                              <div className="flex flex-col items-end gap-1.5">
                                {project.featured === 1 && (
                                  <Badge className="bg-amber-500/90 text-white text-xs px-2 py-0.5">
                                    <Star className="h-3 w-3 mr-1" fill="currentColor" />
                                    Featured
                                  </Badge>
                                )}
                                <Badge
                                  variant="outline"
                                  className={`text-xs px-2 py-0.5 border-primary/20 bg-background/50 backdrop-blur-sm
                                    ${project.difficulty === "Beginner" ? "text-emerald-600 dark:text-emerald-400" : ""}
                                    ${project.difficulty === "Intermediate" ? "text-amber-600 dark:text-amber-400" : ""}
                                    ${project.difficulty === "Advanced" ? "text-rose-600 dark:text-rose-400" : ""}
                                  `}
                                >
                                  {project.difficulty}
                                </Badge>
                              </div>
                            </div>
                            <h3 className="mt-2 text-lg font-bold line-clamp-2 group-hover:text-primary transition-colors">
                              {project.title}
                            </h3>
                          </div>

                          <div className="p-4 space-y-4">
                            <p className="text-sm text-muted-foreground line-clamp-2">
                              {project.shortDescription || project.description}
                            </p>
                            <div className="flex items-center justify-end text-xs text-muted-foreground pt-2">
                              <div className="text-primary font-medium flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                View
                                <ArrowRight className="h-3.5 w-3.5" />
                              </div>
                            </div>
                          </div>
                        </Link>
                      ))}
                    </div>
                  </section>
                )}

                {/* No Results */}
                {!isSearching && searchResults.length === 0 && matchedCategories.length === 0 && (
                  <div className="py-16 text-center">
                    <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-muted">
                      <Search className="h-8 w-8 text-muted-foreground/50" />
                    </div>
                    <h3 className="text-lg font-semibold">No Results Found</h3>
                    <p className="text-muted-foreground mt-1 mb-6">Try different keywords.</p>

                    {/* Suggestions when no results */}
                    <div className="max-w-md mx-auto">
                      <p className="text-sm text-muted-foreground mb-3">Try searching for:</p>
                      <div className="flex flex-wrap justify-center gap-2">
                        {popularSearches.map((term) => (
                          <button
                            key={term}
                            onClick={() => setQuery(term)}
                            className="inline-flex items-center rounded-full bg-secondary px-3 py-1.5 text-sm font-medium transition-all hover:bg-secondary/80 active:scale-95"
                          >
                            {term}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* Empty State - Show suggestions */
              <div className="space-y-8">
                {isLoading ? (
                  <div className="flex items-center justify-center py-16">
                    <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                  </div>
                ) : (
                  <>
                    {/* Recent Searches */}
                    {recentSearches.length > 0 && (
                      <section>
                        <div className="flex items-center justify-between mb-4">
                          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-2">
                            <History className="h-4 w-4" />
                            Recent Searches
                          </h2>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={clearRecentSearches}
                            className="text-xs h-11 min-h-[44px] text-muted-foreground hover:text-foreground touch-action-manipulation active:scale-95"
                          >
                            Clear All
                          </Button>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {recentSearches.map((term, index) => (
                            <div
                              key={index}
                              className="group inline-flex items-center gap-1.5 rounded-full bg-secondary pl-4 pr-2 py-2 text-sm font-medium transition-all hover:bg-secondary/80"
                            >
                              <button onClick={() => setQuery(term)} className="flex items-center gap-2">
                                <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                                {term}
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation()
                                  removeRecentSearch(term)
                                }}
                                type="button"
                                className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-foreground"
                                aria-label={`Remove ${term} from recent searches`}
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    {/* Popular Searches */}
                    <section>
                      <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-2">
                        <TrendingUp className="h-4 w-4" />
                        Popular Searches
                      </h2>
                      <div className="flex flex-wrap gap-2">
                        {popularSearches.map((term) => (
                          <button
                            key={term}
                            onClick={() => setQuery(term)}
                            className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-sm font-medium transition-all hover:border-primary/50 hover:bg-card/80 active:scale-95"
                          >
                            <Search className="h-3.5 w-3.5 text-muted-foreground" />
                            {term}
                          </button>
                        ))}
                      </div>
                    </section>

                    {/* Quick Categories */}
                    {quickCategories.length > 0 && (
                      <section>
                        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-2">
                          <Sparkles className="h-4 w-4" />
                          Browse Categories
                        </h2>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                          {quickCategories.map((category) => (
                            <Link
                              key={category.id}
                              href="/projects"
                              className="group flex items-center gap-4 rounded-2xl border border-border bg-card p-4 transition-all hover:border-primary/50 hover:bg-card/80 hover:shadow-md active:scale-[0.98]"
                            >
                              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-secondary/50 text-2xl shadow-sm">
                                <CategoryIcon icon={category.icon} className="h-6 w-6" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="font-semibold truncate">{category.name}</p>
                                <p className="text-xs text-muted-foreground">
                                  {category.projectCount} projects
                                </p>
                              </div>
                              <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-1" />
                            </Link>
                          ))}
                        </div>
                      </section>
                    )}

                    {/* Featured Projects */}
                    {projects.length > 0 && (
                      <section>
                        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-2">
                          <Zap className="h-4 w-4" />
                          Featured Projects
                        </h2>
                        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
                          {projects.slice(0, 4).map((project) => (
                            <Link
                              key={project.id}
                              href={`/projects/${project.slug}`}
                              className="group overflow-hidden rounded-2xl border border-border bg-card transition-all hover:border-primary/50 hover:shadow-xl hover:shadow-primary/5"
                            >
                              <div className="relative h-32 bg-gradient-to-br from-primary/10 to-primary/5 p-4 flex flex-col justify-between">
                                <div className="flex items-start justify-between">
                                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-background/50 text-xl shadow-sm backdrop-blur-sm">
                                    <CategoryIcon icon={project.category?.icon || "fas fa-code"} className="h-6 w-6" />
                                  </div>
                                  <Star className="h-4 w-4 text-amber-400 fill-amber-400" />
                                </div>
                                <h3 className="font-semibold text-base line-clamp-1 group-hover:text-primary transition-colors">
                                  {project.title}
                                </h3>
                              </div>
                              <div className="p-4">
                                <p className="text-xs text-muted-foreground line-clamp-2">
                                  {project.shortDescription || project.description}
                                </p>
                                <div className="mt-3 flex items-center justify-between opacity-0 group-hover:opacity-100 transition-opacity">
                                  <span className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Explore Project</span>
                                  <ArrowRight className="h-3 w-3 text-primary" />
                                </div>
                              </div>
                            </Link>
                          ))}
                        </div>
                      </section>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </main>

      <Footer />
      <BottomNavigation />
    </>
  )
}
