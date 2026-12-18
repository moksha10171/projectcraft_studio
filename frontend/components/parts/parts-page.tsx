import { Header } from "@/components/header"
import { Footer } from "@/components/footer"
import { BottomNavigation } from "@/components/bottom-navigation"
import { BreadcrumbSchema } from "@/components/seo/breadcrumb-schema"
import { PartsLibrary } from "@/components/parts/parts-library"
import { generateBreadcrumbs } from "@/lib/metadata-utils"
import { partSummaries, type PartFamily } from "@/lib/parts"

const SECTION = "mx-auto w-full max-w-6xl px-4 sm:px-8"

/** The Parts library, with one family's tab open or all parts. */
export function PartsPage({ family, title }: { family: PartFamily | "all"; title: string }) {
  const parts = partSummaries(family === "all" ? undefined : family)
  return (
    <>
      <BreadcrumbSchema items={generateBreadcrumbs(family === "all" ? "/resources" : `/resources/${family}`)} />
      <Header />
      <main id="main-content" className="min-h-screen pb-24 md:pb-0">
        <section aria-labelledby="parts-heading" className={`${SECTION} space-y-8 py-12 md:py-16`}>
          <h1 id="parts-heading" className="text-3xl font-bold tracking-tight md:text-4xl">{title}</h1>
          <PartsLibrary parts={parts} family={family} />
        </section>
      </main>
      <Footer />
      <BottomNavigation />
    </>
  )
}
