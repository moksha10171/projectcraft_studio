import { Metadata } from "next"
import { generatePageMetadata, generateBreadcrumbs } from "@/lib/metadata-utils"
import { BreadcrumbSchema } from "@/components/seo/breadcrumb-schema"
import { Header } from "@/components/header"
import { Footer } from "@/components/footer"
import { BottomNavigation } from "@/components/bottom-navigation"

export const metadata: Metadata = generatePageMetadata({
  title: "Cookie Policy - How We Use Cookies",
  description: "Learn how ProjectCraft uses cookies for authentication, preferences, and to improve your experience.",
  path: "/cookies",
  keywords: ["cookies", "cookie policy", "privacy", "ProjectCraft settings"],
})

export default function CookiesPage() {
  const breadcrumbs = generateBreadcrumbs('/cookies')

  return (
    <>
      <BreadcrumbSchema items={breadcrumbs} />
      <Header />

      <main role="main" aria-label="Cookie Policy" className="min-h-screen pb-24 md:pb-0">
        <div className="border-b border-border bg-card">
          <div className="container mx-auto px-6 sm:px-8 lg:px-12 xl:px-16 py-10 md:py-12">
            <div className="mx-auto max-w-4xl">
              <h1 className="mb-3 text-3xl font-bold md:text-4xl">Cookie Policy</h1>
              <p className="text-muted-foreground">Last updated: November 2026</p>
            </div>
          </div>
        </div>

        <div className="container mx-auto px-6 sm:px-8 lg:px-12 xl:px-16 py-10">
          <article className="mx-auto max-w-4xl">
            <section className="mb-10">
              <h2 className="text-xl font-semibold mb-4">No Cookies</h2>
              <p className="text-muted-foreground leading-relaxed">
                ProjectCraft does not set cookies, and it includes no analytics or advertising scripts. A proxy, host or
                service that you add in front of your own deployment may set cookies of its own. Some hardware pages offer
                a 3D model hosted by Sketchfab; nothing is loaded from Sketchfab unless you choose to load it.
              </p>
            </section>

            <section className="mb-10">
              <h2 className="text-xl font-semibold mb-4">What Your Browser Stores</h2>
              <p className="text-muted-foreground leading-relaxed mb-4">The app uses your browser&apos;s localStorage for:</p>
              <ul className="list-disc pl-6 space-y-2 text-muted-foreground">
                <li>Theme preference, bookmarks and recent searches</li>
                <li>The last opened Studio project and unsaved drafts</li>
                <li>AI provider settings you enter, including API keys; they are sent to your own backend when you use the assistant</li>
              </ul>
              <p className="text-muted-foreground leading-relaxed mt-4">
                Clearing this site&apos;s data in your browser removes all of it. Projects saved on the backend are not affected.
              </p>
            </section>

            <section>
              <h2 className="text-xl font-semibold mb-4">Questions</h2>
              <p className="text-muted-foreground leading-relaxed">
                Use Report Issue at the bottom of any page.
              </p>
            </section>
          </article>
        </div>
      </main>

      <Footer />
      <BottomNavigation />
    </>
  )
}
