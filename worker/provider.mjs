import { bounds, QualityValidationError } from "./content.mjs"

export function openRouterSpeechRequest(text, profile) {
  if (
    profile.provider !== "openrouter/deepinfra/us" ||
    profile.model !== "hexgrad/kokoro-82m" ||
    profile.settings.speed !== 1 ||
    profile.settings.format !== "pcm_s16le" ||
    profile.settings.sampleRate !== 24000 ||
    profile.settings.channels !== 1
  )
    throw new Error("Unapproved provider profile")
  return {
    model: profile.model,
    input: text,
    voice: profile.voice,
    speed: profile.settings.speed,
    response_format: "pcm",
    provider: { only: ["deepinfra/us"], allow_fallbacks: false },
  }
}
export async function readPcmResponse(response) {
  // API PCM specifies signed 16-bit little endian. Rate/channels must be explicit.
  const type = response.headers.get("content-type") ?? ""
  if (
    !response.ok ||
    !/^audio\/pcm\s*;\s*rate=24000\s*;\s*channels=1\s*$/i.test(type)
  )
    throw new QualityValidationError("Unverified PCM response metadata")
  const generationId = response.headers.get("x-generation-id")
  if (!generationId || generationId.length > 256)
    throw new QualityValidationError("Missing provider generation identity")
  const length = response.headers.get("content-length")
  if (
    length &&
    (!/^\d+$/.test(length) || Number(length) > bounds.clipBytes - 44)
  )
    throw new QualityValidationError("Oversized provider response")
  if (!response.body) throw new QualityValidationError("Missing PCM")
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > bounds.clipBytes - 44)
        throw new QualityValidationError("Oversized provider response")
      chunks.push(value)
    }
  } catch (error) {
    await reader.cancel().catch(() => {})
    throw error
  } finally {
    reader.releaseLock()
  }
  return {
    bytes: Buffer.concat(chunks, size),
    metadata: { encoding: "pcm_s16le", sampleRate: 24000, channels: 1 },
    generationId,
  }
}
export async function paidSpeech(text, profile) {
  openRouterSpeechRequest(text, profile)
  // Deliberate code-level interlock: no environment variable or credential enables sends.
  // #24 safety/recovery + separate owner authorization are prerequisites for replacing it.
  throw new Error("Paid inference is not authorized or enabled")
}
