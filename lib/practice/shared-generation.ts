import type { Voice } from "./voice.ts"
import { beginGenerationSession } from "./generation-session.ts"

export type GenerationAuthorization = (() => Promise<void>) & {
  invalidate?: () => void
  retry?: () => void
}

export type PassagePreparation = {
  url: string
  passageId: string
  voice: Voice
  purpose?: "lookahead"
  authorize?: GenerationAuthorization
}
export type GenerationState =
  | "queued"
  | "running"
  | "preparing"
  | "ready"
  | "failed"
  | "paused"
  | "reconciliation"
  | "held"
  | "unqualified"
export type AudioLoadState =
  | { stage: "generation"; state: GenerationState; reason?: string }
  | { stage: "fetching" | "decoding" }

export type GenerationStatus = {
  version: 1
  id: string
  state: GenerationState
  statusUrl: string
  assetUrl?: string
  sha256?: string
  reason?: string
}

// Detaching a reader aborts only polling. The durable shared job belongs to no reader.
export async function preparePassage(
  preparation: PassagePreparation,
  signal: AbortSignal,
  observe?: (state: AudioLoadState) => void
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
  signal.throwIfAborted()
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
    if (!response.ok) {
      if (response.status === 401 || response.status === 403)
        preparation.authorize?.invalidate?.()
      throw new Error(`Preparation unavailable (HTTP ${response.status}).`)
    }
    const status: GenerationStatus = await response.json()
    bounded.throwIfAborted()
    if (status.version !== 1 || !/^[a-f0-9]{64}$/.test(status.id))
      throw new Error("Invalid generation status.")
    if (contentId && status.id !== contentId)
      throw new Error("Generation identity changed.")
    contentId = status.id
    if (
      ![
        "queued",
        "running",
        "preparing",
        "ready",
        "failed",
        "paused",
        "reconciliation",
        "held",
        "unqualified",
      ].includes(status.state)
    )
      throw new Error("Unknown generation state.")
    observe?.({
      stage: "generation",
      state: status.state,
      reason: status.reason,
    })
    if (
      status.state === "ready" &&
      status.assetUrl === `/api/generation/assets/${contentId}` &&
      /^[a-f0-9]{64}$/.test(status.sha256 ?? "")
    )
      return sameOrigin(status.assetUrl)
    if (!["preparing", "queued", "running"].includes(status.state))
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
