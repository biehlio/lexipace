import {
  validateAudioPack,
  validateAudioPackContent,
  requiredRecordings,
} from "./prepared-audio-pack.ts"
import { wordIndex } from "./word-index.ts"
import { cueKey } from "./readback.ts"
import { hostedCues, type AudioIdentity } from "./voice.ts"
import { fetchHostedAsset } from "./hosted-fetch.ts"

export type HostedRecording = { audio: string; sha256: string }
export type HostedCueBank = AudioIdentity & {
  version: 1
  cues: (HostedRecording & { text: (typeof hostedCues)[number] })[]
}
export type HostedPassagePack = AudioIdentity & {
  version: 3
  target: string
  words: ReturnType<typeof wordIndex>
  clips: Record<string, HostedRecording>
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid hosted audio.")
  return value as Record<string, unknown>
}
function checkIdentity(
  value: Record<string, unknown>,
  expected: AudioIdentity
) {
  if (
    value.voice !== expected.voice ||
    value.profileId !== expected.profileId ||
    value.cueBankId !== expected.cueBankId
  )
    throw new Error(
      "Hosted audio identity does not match the active voice/profile/cue bank."
    )
}
async function recording(value: unknown): Promise<string> {
  const clip = object(value)
  if (
    typeof clip.audio !== "string" ||
    typeof clip.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(clip.sha256)
  )
    throw new Error("Invalid hosted recording checksum.")
  let bytes: Uint8Array
  try {
    bytes = Uint8Array.from(atob(clip.audio), (c) => c.charCodeAt(0))
  } catch {
    throw new Error("Invalid hosted recording encoding.")
  }
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", bytes.buffer as ArrayBuffer)
  )
  if (
    !bytes.length ||
    Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("") !==
      clip.sha256
  )
    throw new Error("Hosted recording checksum mismatch.")
  return clip.audio
}
async function get(url: string, signal?: AbortSignal, privatePreview = false) {
  const response = await fetchHostedAsset(url, signal, privatePreview)
  if (!response.ok)
    throw new Error(`Narration unavailable (HTTP ${response.status}).`)
  return object(await response.json())
}

export async function loadCueBank(
  url: string,
  identity: AudioIdentity,
  signal?: AbortSignal,
  privatePreview = false
): Promise<Record<string, string>> {
  const bank = await get(url, signal, privatePreview)
  if (bank.version !== 1) throw new Error("Unsupported cue bank version.")
  checkIdentity(bank, identity)
  if (
    !Array.isArray(bank.cues) ||
    bank.cues.length !== 9 ||
    bank.cues.some((c, i) => object(c).text !== hostedCues[i])
  )
    throw new Error(
      "Cue bank must contain exactly the nine cues in contract order."
    )
  return Object.fromEntries(
    await Promise.all(
      bank.cues.map(async (c) => [
        cueKey(object(c).text as string),
        await recording(c),
      ])
    )
  )
}

// Legacy hosted previews explicitly retain v2 readback. A supplied identity
// opts into hosted v3, never falling back to embedded private-pack cues.
export async function loadPassageAudio(
  url: string,
  target: string,
  signal?: AbortSignal,
  identity?: AudioIdentity,
  privatePreview = false
) {
  const pack = await get(url, signal, privatePreview)
  if (!identity) {
    if (pack.version !== 2)
      throw new Error(
        "Hosted narration must include sentence readback (version 2)."
      )
    return validateAudioPack(pack, target)
  }
  if (pack.version !== 3) throw new Error("Unsupported hosted passage version.")
  checkIdentity(pack, identity)
  const clips = object(pack.clips)
  const required = requiredRecordings(target, wordIndex(target), 3)
  if (
    Object.keys(clips).length !== required.size ||
    Object.keys(clips).some((key) => !required.has(key))
  )
    throw new Error(
      "Hosted passage recordings must contain only complete narration, not cues."
    )
  const verified = Object.fromEntries(
    await Promise.all(
      Object.entries(clips).map(async ([key, clip]) => [
        key,
        await recording(clip),
      ])
    )
  )
  return validateAudioPackContent({ ...pack, clips: verified }, target, 3)
}
