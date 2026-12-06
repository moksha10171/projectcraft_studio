"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"

interface Health { checks?: { environment?: { hasAiProvider?: boolean } } }
type State = { kind: "checking" } | { kind: "offline" } | { kind: "online"; serverKey: boolean }

/** Whether this installation's backend answers, and whether it holds an AI key. Both come from /api/health. */
export function SetupStatus() {
  const [state, setState] = useState<State>({ kind: "checking" })
  const check = useCallback(async () => {
    setState({ kind: "checking" })
    try {
      const response = await fetch("/api/health", { cache: "no-store" })
      if (!response.ok) throw new Error("health check failed")
      const health = (await response.json()) as Health
      const environment = health.checks?.environment
      setState({ kind: "online", serverKey: !!environment?.hasAiProvider })
    } catch { setState({ kind: "offline" }) }
  }, [])
  useEffect(() => { void check() }, [check])

  const tone = state.kind === "offline" ? "border-red-500/40 bg-red-500/5" : state.kind === "online" ? "border-emerald-500/40 bg-emerald-500/5" : "border-border bg-card"
  return (
    <div className={`flex flex-col gap-4 rounded-xl border p-6 sm:flex-row sm:items-center sm:justify-between ${tone}`}>
      <div className="flex items-start gap-3" role="status">
        {state.kind === "checking" ? <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
          : state.kind === "offline" ? <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-500" aria-hidden="true" />
            : <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" aria-hidden="true" />}
        <div className="space-y-1">
          <h3 className="font-semibold">
            {state.kind === "checking" ? "Checking Your Installation" : state.kind === "offline" ? "Backend Not Reachable" : "Backend Connected"}
          </h3>
          <p className="text-sm text-muted-foreground">
            {state.kind === "checking" ? "Asking the backend for its status…"
              : state.kind === "offline" ? "Start both services with pnpm dev, then check again."
                : state.serverKey ? "A server AI key is configured. Studio is ready."
                  : "Studio is ready. No server AI key is set; AI is optional and you can add a provider inside Studio."}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {state.kind === "offline" && <Button type="button" variant="outline" onClick={() => void check()}>Check Again</Button>}
        {state.kind === "online" && <Button asChild><Link href="/studio">Open Studio</Link></Button>}
      </div>
    </div>
  )
}
