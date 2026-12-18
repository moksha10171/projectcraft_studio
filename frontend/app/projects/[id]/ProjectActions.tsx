"use client"

import { BookmarkButton } from '@/components/BookmarkButton'
import { Button } from '@/components/ui/button'
import { ArrowRight } from 'lucide-react'
import Link from 'next/link'
import { OpenInStudio } from '@/components/open-in-studio'

interface ProjectActionsProps {
    projectSlug: string
    projectTitle: string
    projectUrl: string
    downloadUrl: string
    categorySlug?: string
    categoryName?: string
    /** The example keeps its circuit in a Wokwi diagram.json. */
    diagram?: boolean
}

export function ProjectActions({
    projectSlug,
    projectTitle,
    projectUrl,
    downloadUrl,
    categorySlug,
    categoryName,
    diagram,
}: ProjectActionsProps) {
    return (
        <>
            <div className="flex flex-wrap gap-3">
                <OpenInStudio slug={projectSlug} diagram={diagram} size="lg" className="h-12 px-6 touch-action-manipulation active:scale-[0.98]" />

                <Button variant="outline" size="lg" asChild className="h-12 px-6 bg-transparent touch-action-manipulation active:scale-[0.98] border-primary/20 hover:bg-primary/5 hover:border-primary/50 text-foreground">
                    <a href={downloadUrl} target="_blank" rel="noopener noreferrer">Download Source</a>
                </Button>

                <BookmarkButton
                    type="project"
                    itemId={projectSlug}
                    title={projectTitle}
                    url={projectUrl}
                    variant="outline"
                    size="lg"
                    className="h-12 px-6 bg-transparent touch-action-manipulation active:scale-[0.98]"
                    showLabel
                />

                {categorySlug && categoryName && (
                    <Button
                        variant="outline"
                        size="lg"
                        asChild
                        className="h-12 px-6 bg-transparent touch-action-manipulation active:scale-[0.98]"
                    >
                        <Link href={`/categories/${categorySlug}`}>
                            Explore {categoryName}
                            <ArrowRight className="ml-2 h-4 w-4" />
                        </Link>
                    </Button>
                )}
            </div>
        </>
    )
}
