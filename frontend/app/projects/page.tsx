import { Header } from "@/components/header"
import { Footer } from "@/components/footer"
import { BottomNavigation } from "@/components/bottom-navigation"
import { ExampleGallery } from "@/components/examples/example-gallery"
import { BreadcrumbSchema } from "@/components/seo/breadcrumb-schema"
import { generateBreadcrumbs } from "@/lib/metadata-utils"
import { fetchProjects } from "@/lib/projectcraft-api"

// Rendered on each visit: a page built while the backend was down would otherwise show no examples for minutes.
export const dynamic = "force-dynamic"

const SECTION = "mx-auto w-full max-w-6xl px-4 sm:px-8"

export default async function ExamplesPage() {
  const res = await fetchProjects({ limit: 100 })
  const examples = res.success ? res.data : []

  return (
    <>
      <BreadcrumbSchema items={generateBreadcrumbs("/projects")} />
      <Header />
      <main id="main-content" className="min-h-screen pb-24 md:pb-0">
        <section aria-labelledby="examples-heading" className={`${SECTION} space-y-8 py-12 md:py-16`}>
          <h1 id="examples-heading" className="text-3xl font-bold tracking-tight md:text-4xl">Examples</h1>
          {res.success ? (
            <ExampleGallery examples={examples} />
          ) : (
            <div role="status" className="rounded-xl border border-border bg-card p-8">
              <p className="font-semibold">Examples Could Not Load</p>
              <p className="mt-2 text-sm text-muted-foreground">The list comes from the ProjectCraft backend. Start it with ./run.sh, then reload this page.</p>
            </div>
          )}
        </section>
      </main>
      <Footer />
      <BottomNavigation />
    </>
  )
}
