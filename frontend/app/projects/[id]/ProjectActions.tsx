"use client"

import { BookmarkButton } from '@/components/BookmarkButton'
import { Button } from '@/components/ui/button'
import { OpenInStudio } from '@/components/open-in-studio'

interface ProjectActionsProps {
    projectSlug: string
    projectTitle: string
    projectUrl: string
    downloadUrl: string
    /** The example keeps its circuit in a Wokwi diagram.json. */
    diagram?: boolean
}

/** Open in Studio first; the source download and a bookmark follow. */
export function ProjectActions({ projectSlug, projectTitle, projectUrl, downloadUrl, diagram }: ProjectActionsProps) {
    return (
        <div className="flex flex-wrap items-start gap-3">
            <OpenInStudio slug={projectSlug} diagram={diagram} size="lg" />
            <Button variant="outline" size="lg" asChild>
                <a href={downloadUrl} download>Download Source</a>
            </Button>
            <BookmarkButton type="project" itemId={projectSlug} title={projectTitle} url={projectUrl} variant="outline" size="lg" showLabel />
        </div>
    )
}
