"use client"
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { APP_CONFIG } from '@/lib/config'

/** `triggerClassName` styles a plain text button. The button is built here: an element passed in from a server component does not survive hydration. */
export function ReportIssueDialog({ triggerClassName, projectId, projectTitle }: { triggerClassName?: string; projectId?: number | string; projectTitle?: string }) {
  const [open, setOpen] = useState(false)
  const params = new URLSearchParams({ template: 'bug_report.md', title: projectTitle ? `Issue: ${projectTitle}` : '' })
  if (projectId) params.set('body', `Project: ${projectTitle || projectId}\n\nSteps to reproduce:\n\nExpected result:\n\nActual result:\n\nOS and browser:\n`)
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild>{triggerClassName ? <button type="button" className={triggerClassName}>Report Issue</button> : <Button variant="outline">Report Issue</Button>}</DialogTrigger>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Report an Issue</DialogTitle>
        <DialogDescription>Reports are tracked on GitHub. Include steps to reproduce and sanitized errors. Keep API keys and private code out of public reports.</DialogDescription>
      </DialogHeader>
      <Button asChild><a href={`${APP_CONFIG.githubUrl}/issues/new?${params}`} target="_blank" rel="noopener noreferrer">Continue to GitHub</a></Button>
    </DialogContent>
  </Dialog>
}
