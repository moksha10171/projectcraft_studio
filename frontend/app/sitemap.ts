import { fetchProjects } from '@/lib/projectcraft-api'
import { MetadataRoute } from 'next'
import { partSummaries } from '@/lib/parts'

/** Built per request (the projects list is cached for five minutes), because at build time the projects API is not up yet. */
export const dynamic = 'force-dynamic'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'

    const staticPages = [
        { url: baseUrl, lastModified: new Date(), changeFrequency: 'daily' as const, priority: 1 },
        { url: `${baseUrl}/docs`, lastModified: new Date(), changeFrequency: 'monthly' as const, priority: 0.8 },
        { url: `${baseUrl}/projects`, lastModified: new Date(), changeFrequency: 'daily' as const, priority: 0.9 },
        { url: `${baseUrl}/studio`, lastModified: new Date(), changeFrequency: 'weekly' as const, priority: 0.9 },
        { url: `${baseUrl}/search`, lastModified: new Date(), changeFrequency: 'weekly' as const, priority: 0.6 },
        { url: `${baseUrl}/privacy`, lastModified: new Date(), changeFrequency: 'yearly' as const, priority: 0.3 },
        { url: `${baseUrl}/terms`, lastModified: new Date(), changeFrequency: 'yearly' as const, priority: 0.3 },
        { url: `${baseUrl}/cookies`, lastModified: new Date(), changeFrequency: 'yearly' as const, priority: 0.3 },
    ]

    const resourceCategories = ['arduino', 'raspberry-pi', 'esp32', 'components']
    const resourcePages = [
        { url: `${baseUrl}/resources`, lastModified: new Date(), changeFrequency: 'weekly' as const, priority: 0.8 },
        ...resourceCategories.map((category) => ({
            url: `${baseUrl}/resources/${category}`,
            lastModified: new Date(),
            changeFrequency: 'weekly' as const,
            priority: 0.7,
        })),
        ...partSummaries().map((part) => ({
            url: `${baseUrl}/resources/${part.family}/${part.slug}`,
            lastModified: new Date(),
            changeFrequency: 'monthly' as const,
            priority: 0.6,
        })),
    ]

    let projectPages: MetadataRoute.Sitemap = []
    try {
        const response = await fetchProjects({ limit: 100 })
        if (response.success && response.data) {
            projectPages = response.data.map((project) => ({
                url: `${baseUrl}/projects/${project.slug}`,
                lastModified: new Date(project.updated_at || project.created_at || new Date()),
                changeFrequency: 'weekly' as const,
                priority: 0.6,
            }))
        }
    } catch (error) {
        console.error('Failed to generate sitemap projects:', error)
    }

    return [...staticPages, ...resourcePages, ...projectPages]
}
