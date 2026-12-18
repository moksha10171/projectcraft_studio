"use client"
import { useState } from "react"
import { Check, Copy, Download } from "lucide-react"
import { Button } from "@/components/ui/button"

/**
 * Source code with Copy and Download. It renders plain text, so a page with code ships no syntax highlighter.
 * The code box takes keyboard focus, so it can be scrolled with the arrow keys.
 */
export function CodeBlock({ code, fileName, label, maxHeight = "28rem" }: { code: string; fileName: string; label: string; maxHeight?: string }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }
  const download = () => {
    const url = URL.createObjectURL(new Blob([code.endsWith("\n") ? code : `${code}\n`], { type: "text/plain" }))
    const link = Object.assign(document.createElement("a"), { href: url, download: fileName })
    link.click()
    URL.revokeObjectURL(url)
  }
  return (
    <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-1.5 pl-5 pr-2">
        <span className="font-mono text-sm font-medium">{fileName}</span>
        <div className="flex gap-1">
          <Button type="button" variant="ghost" size="sm" onClick={() => void copy()} aria-live="polite">
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {copied ? "Copied" : "Copy Code"}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={download}>
            <Download aria-hidden="true" />
            Download
          </Button>
        </div>
      </div>
      <pre
        tabIndex={0}
        aria-label={label}
        style={{ maxHeight }}
        className="overflow-auto p-5 font-mono text-[12.5px] leading-relaxed focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <code>{code}</code>
      </pre>
    </div>
  )
}
