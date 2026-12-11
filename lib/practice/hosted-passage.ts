import { validateAudioPack } from "./prepared-audio-pack.ts"

// The preview contract is one versioned passage, not a chapter/book pack.
// Require sentence readback for hosted narration; private legacy packs still work.
export async function loadPassageAudio(
  url: string,
  target: string,
  signal?: AbortSignal
) {
  const response = await fetch(url, {
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(30_000)])
      : AbortSignal.timeout(30_000),
    credentials: "omit",
  })
  if (!response.ok)
    throw new Error(`Narration unavailable (HTTP ${response.status}).`)
  const pack: unknown = await response.json()
  if (
    !pack ||
    typeof pack !== "object" ||
    !("version" in pack) ||
    pack.version !== 2
  )
    throw new Error(
      "Hosted narration must include sentence readback (version 2)."
    )
  return validateAudioPack(pack, target)
}
