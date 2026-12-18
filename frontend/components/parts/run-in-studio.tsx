"use client"
import { useState } from "react"
import { useRouter } from "next/navigation"
import { Loader2, Play } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { StudioSetup } from "@/lib/part-detail"

/**
 * Opens a part's code sample as a new Studio project with the part already wired, through Studio's own import.
 * The page sends only what it shows: the code, the circuit and the libraries the code needs.
 */
export function RunInStudio({ partName, code, setup, notes, label = "Run in Studio", variant = "default", size = "lg" }: {
  partName: string
  code: string
  setup: StudioSetup
  notes: string
  label?: string
  variant?: "default" | "outline"
  size?: "default" | "lg"
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const open = async () => {
    setBusy(true)
    setError("")
    try {
      const project = {
        name: partName.slice(0, 100),
        boardId: setup.board,
        files: [{ name: "sketch.ino", content: code.endsWith("\n") ? code : `${code}\n` }],
        circuit: setup.circuit,
        dependencies: setup.libraries,
        notes,
      }
      const response = await fetch("/api/workbench/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format: "projectcraft-experiment", schemaVersion: 1, project }),
      })
      if (!response.ok) throw new Error("Studio could not open this code. Check that the ProjectCraft backend is running.")
      const created = (await response.json()) as { id: string }
      try {
        localStorage.setItem("projectcraft:last-project", created.id)
      } catch {
        /* Studio then opens its most recent project. */
      }
      router.push("/studio")
    } catch (e) {
      setError(e instanceof Error && e.message.startsWith("Studio") ? e.message : "Studio could not open this code. Check that the ProjectCraft backend is running.")
      setBusy(false)
    }
  }
  return (
    <span className="inline-flex flex-col items-start gap-1.5">
      <Button type="button" variant={variant} size={size} onClick={() => void open()} disabled={busy}>
        {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Play aria-hidden="true" />}
        {label}
      </Button>
      {error ? <span role="alert" className="max-w-xs text-xs text-destructive">{error}</span> : null}
    </span>
  )
}
