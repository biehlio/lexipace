export type GenerationSessionCursor = {
  version: 1
  current: string
  next: string | null
  revision: number
}

async function changeCursor(
  endpoint: "session" | "advance",
  passageId: string
): Promise<GenerationSessionCursor> {
  // Never abort cookie-changing requests: callers serialize navigation in order.
  const response = await fetch(`/api/generation/${endpoint}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ passageId }),
  })
  if (!response.ok)
    throw new Error(
      `Generation admission unavailable (HTTP ${response.status}).`
    )
  const cursor: GenerationSessionCursor = await response.json()
  if (
    cursor.version !== 1 ||
    cursor.current !== passageId ||
    !Number.isSafeInteger(cursor.revision) ||
    cursor.revision < 1 ||
    !(cursor.next === null || typeof cursor.next === "string")
  )
    throw new Error("Invalid generation admission.")
  return cursor
}
export const beginGenerationSession = (passageId: string) =>
  changeCursor("session", passageId)
export const advanceGenerationSession = (passageId: string) =>
  changeCursor("advance", passageId)
