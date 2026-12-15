import type { Voice } from "./voice.ts"
import { beginGenerationSession } from "./generation-session.ts"

export type PassagePreparation = {
  url: string
  passageId: string
  voice: Voice
  purpose?: "lookahead"
  authorize?: () => Promise<unknown>
}
export type GenerationStatus = {
  version: 1
  id: string
  state: "preparing" | "ready" | "failed" | "paused" | "reconciliation"
  statusUrl: string
  assetUrl?: string
  sha256?: string
  reason?: string
}

// Detaching a reader aborts only polling. The durable shared job belongs to no reader.
export async function preparePassage(
  preparation: PassagePreparation,
  signal: AbortSignal
): Promise<string> {
  const endpoint = new URL(preparation.url, window.location.href)
  if (
    endpoint.origin !== window.location.origin ||
    endpoint.pathname !== "/api/generation/prepare" ||
    endpoint.search ||
    endpoint.hash ||
    endpoint.username ||
    endpoint.password
  )
    throw new Error("Preparation must use the same-origin approved endpoint.")
  if (preparation.authorize) await preparation.authorize()
  else if (!preparation.purpose)
    await beginGenerationSession(preparation.passageId)
  else throw new Error("Lookahead requires current cursor authorization.")
  signal.throwIfAborted()
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(180_000)])
  const sameOrigin = (value: string) => {
    const url = new URL(value, endpoint)
    if (url.origin !== endpoint.origin || url.username || url.password)
      throw new Error("Invalid generation URL.")
    return url.href
  }
  let response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      passageId: preparation.passageId,
      voice: preparation.voice,
      ...(preparation.purpose ? { purpose: preparation.purpose } : {}),
    }),
    credentials: "same-origin",
    signal: bounded,
  })
  let contentId: string | undefined
  for (let attempt = 0; attempt < 100; attempt++) {
    if (!response.ok)
      throw new Error(`Preparation unavailable (HTTP ${response.status}).`)
    const status: GenerationStatus = await response.json()
    if (status.version !== 1 || !/^[a-f0-9]{64}$/.test(status.id))
      throw new Error("Invalid generation status.")
    if (contentId && status.id !== contentId)
      throw new Error("Generation identity changed.")
    contentId = status.id
    if (
      status.state === "ready" &&
      status.assetUrl === `/api/generation/assets/${contentId}` &&
      /^[a-f0-9]{64}$/.test(status.sha256 ?? "")
    )
      return sameOrigin(status.assetUrl)
    if (status.state !== "preparing")
      throw new Error(
        status.reason ?? "Preparation stopped. Continue silently."
      )
    await new Promise<void>((resolve, reject) => {
      bounded.throwIfAborted()
      const onAbort = () => {
        clearTimeout(timer)
        reject(bounded.reason)
      }
      const timer = setTimeout(
        () => {
          bounded.removeEventListener("abort", onAbort)
          resolve()
        },
        Math.min(250 * 2 ** attempt, 2000)
      )
      bounded.addEventListener("abort", onAbort, { once: true })
    })
    const statusPath = `/api/generation/jobs/${status.id}`
    if (status.statusUrl !== statusPath)
      throw new Error("Invalid status endpoint.")
    response = await fetch(statusPath, {
      signal: bounded,
      credentials: "same-origin",
      cache: "no-store",
    })
  }
  throw new Error(
    "Preparation is still pending. Continue silently or check again later."
  )
}
