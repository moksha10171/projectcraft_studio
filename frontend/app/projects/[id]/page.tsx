import type { Metadata } from "next"
import { notFound } from "next/navigation"
import Link from "next/link"
import { Header } from "@/components/header"
import { Footer } from "@/components/footer"
import { BottomNavigation } from "@/components/bottom-navigation"
import { fetchProject, fetchProjects, getDownloadUrl, type APIProject } from "@/lib/projectcraft-api"
import { SoftwareApplicationSchema, BreadcrumbListSchema } from "@/components/seo/json-ld"
import { BreadcrumbSchema } from "@/components/seo/breadcrumb-schema"
import { generateBreadcrumbs } from "@/lib/metadata-utils"
import { APP_CONFIG } from "@/lib/config"
import { ProjectActions } from "./ProjectActions"

const SECTION = "mx-auto w-full max-w-6xl px-4 sm:px-8"
const SOURCE_LIMIT = 4000

interface ProjectPageProps {
  params: Promise<{ id: string }>
}

export async function generateMetadata({ params }: ProjectPageProps): Promise<Metadata> {
  const { id } = await params
  const projectRes = await fetchProject(id)
  if (!projectRes || !projectRes.success) {
    return { title: "Example Not Found | ProjectCraft", description: "The requested example could not be found." }
  }
  const project = projectRes.data
  const description = `${project.shortDescription || project.description} Open it in ProjectCraft Studio to build, run and inspect it before wiring real hardware.`
  return {
    title: `${project.title} | ProjectCraft`,
    description,
    keywords: [...(project.tags || []), ...(project.technologies || []), "example source", "open source"],
    openGraph: { title: project.title, description, type: "article" },
    twitter: { card: "summary_large_image", title: project.title, description },
    alternates: { canonical: `${APP_CONFIG.url}/projects/${id}` },
  }
}

/** The example's main source file, read from the backend. A bundle's first file stands in for it. */
async function exampleSource(project: APIProject): Promise<{ name: string; content: string } | null> {
  const base = typeof window === "undefined" ? process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000" : ""
  try {
    const response = await fetch(`${base}${getDownloadUrl(project.slug)}`, { next: { revalidate: 300 } })
    if (!response.ok) return null
    const text = await response.text()
    if (project.downloadPath?.endsWith(".projectcraft.json")) {
      const file = (JSON.parse(text) as { project?: { files?: { name: string; content: string }[] } }).project?.files?.[0]
      return file ?? null
    }
    if (text.startsWith('{"success":false')) return null
    return { name: project.downloadPath?.split("/").pop() || "source", content: text }
  } catch {
    return null
  }
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-6">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  )
}

export default async function ProjectPage({ params }: ProjectPageProps) {
  const { id } = await params
  const projectRes = await fetchProject(id)
  if (!projectRes || !projectRes.success) notFound()

  const project = projectRes.data
  const downloadUrl = getDownloadUrl(project.slug)
  const folder = project.downloadPath?.split("/").slice(0, -1).join("/")
  const sourceUrl = folder ? `${APP_CONFIG.githubUrl}/tree/main/${folder}` : APP_CONFIG.githubUrl
  const [source, relatedRes] = await Promise.all([exampleSource(project), fetchProjects({ category: project.category?.slug, limit: 4 })])
  const related = relatedRes.success ? relatedRes.data.filter((p) => p.slug !== project.slug).slice(0, 3) : []
  const breadcrumbs = generateBreadcrumbs(`/projects/${id}`, { [id]: project.title })
  const chips = [project.board, ...(project.parts || []), project.difficulty].filter(Boolean) as string[]
  const shownSource = source && source.content.length > SOURCE_LIMIT ? `${source.content.slice(0, SOURCE_LIMIT).replace(/\n[^\n]*$/, "")}\n…` : source?.content

  return (
    <>
      <BreadcrumbSchema items={breadcrumbs} />
      <BreadcrumbListSchema items={breadcrumbs} />
      <SoftwareApplicationSchema
        name={project.title}
        description={project.shortDescription || project.description}
        url={`${APP_CONFIG.url}/projects/${project.slug}`}
        downloadUrl={downloadUrl}
        rating={project.rating}
        ratingCount={project.ratingCount}
        keywords={[...(project.technologies || []), ...(project.tags || [])]}
        applicationCategory={project.category?.name || "Educational"}
      />
      <Header />

      <main id="main-content" className="min-h-screen pb-24 md:pb-0">
        <div className={`${SECTION} space-y-10 py-10 md:py-14`}>
          <nav aria-label="Breadcrumb">
            <ol className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <li><Link href="/projects" className="hover:text-foreground hover:underline">Examples</Link></li>
              <li aria-hidden="true">/</li>
              <li aria-current="page" className="text-foreground">{project.title}</li>
            </ol>
          </nav>

          <header className="space-y-5">
            <h1 className="text-3xl font-bold tracking-tight md:text-4xl">{project.title}</h1>
            {chips.length ? (
              <ul className="flex flex-wrap gap-2" aria-label="At a Glance">
                {chips.map((chip) => (
                  <li key={chip} className="rounded-full border border-border px-3 py-1 text-[13px] font-medium text-foreground/80">{chip}</li>
                ))}
              </ul>
            ) : null}
            <ProjectActions
              projectSlug={project.slug}
              projectTitle={project.title}
              projectUrl={`${APP_CONFIG.url}/projects/${project.slug}`}
              downloadUrl={downloadUrl}
              sourceUrl={sourceUrl}
              diagram={!!project.diagramPath}
            />
          </header>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <div className="space-y-6">
              <Panel title="What It Does">
                <p className="text-[15px] leading-relaxed text-foreground/85">{project.description}</p>
              </Panel>

              {project.wiring?.length ? (
                <Panel title="Wiring">
                  <table className="w-full text-left text-[15px]">
                    <thead>
                      <tr className="border-b border-border text-sm text-muted-foreground">
                        <th scope="col" className="pb-2 font-medium">Part Pin</th>
                        <th scope="col" className="pb-2 font-medium">Board Pin</th>
                      </tr>
                    </thead>
                    <tbody>
                      {project.wiring.map((wire) => (
                        <tr key={`${wire.part}-${wire.pin}`} className="border-b border-border last:border-0">
                          <td className="py-2 pr-4">{wire.part}</td>
                          <td className="py-2 font-mono text-sm">{wire.pin}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Panel>
              ) : null}

              <Panel title="Libraries">
                {project.libraries?.length ? (
                  <ul className="space-y-2 text-[15px]">
                    {project.libraries.map((lib) => (
                      <li key={lib.name} className="flex justify-between gap-4">
                        <span>{lib.name}</span>
                        <span className="font-mono text-sm text-muted-foreground">{lib.version}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[15px] text-muted-foreground">None. It builds with the board&apos;s own core.</p>
                )}
              </Panel>
            </div>

            <section aria-labelledby="source-heading" className="min-w-0 overflow-hidden rounded-xl border border-border bg-card">
              <h2 id="source-heading" className="border-b border-border px-5 py-3 font-mono text-sm font-medium">{source?.name || "Source"}</h2>
              {shownSource ? (
                <pre tabIndex={0} aria-label={`Source of ${project.title}`} className="max-h-[560px] overflow-auto p-5 font-mono text-[12.5px] leading-relaxed focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"><code>{shownSource}</code></pre>
              ) : (
                <p className="p-5 text-sm text-muted-foreground">The source could not be loaded here. Download it or open it in Studio.</p>
              )}
            </section>
          </div>

          {related.length ? (
            <section aria-labelledby="related-heading" className="space-y-4">
              <h2 id="related-heading" className="text-xl font-semibold">More Examples</h2>
              <ul className="grid gap-4 sm:grid-cols-3">
                {related.map((p) => (
                  <li key={p.slug}>
                    <Link href={`/projects/${p.slug}`} className="flex h-full flex-col gap-2 rounded-xl border border-border bg-card p-5 transition-colors hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-ring">
                      <span className="text-xs font-medium text-muted-foreground">{p.board || p.category?.name}</span>
                      <span className="font-semibold">{p.title}</span>
                      {p.parts?.length ? <span className="text-[13px] text-muted-foreground">{p.parts.join(", ")}</span> : null}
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
