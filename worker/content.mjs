import {
  requiredRecordings,
  validateAudioPackContent,
} from "../lib/practice/prepared-audio-pack.ts"
import { wordIndex } from "../lib/practice/word-index.ts"
import { hostedCues } from "../lib/practice/voice.ts"

export class QualityValidationError extends Error {
  constructor(message, options) {
    super(message, options)
    this.qualityCheck = true
  }
}

export const validatorVersion = "hosted-pcm-v1"
export const bounds = Object.freeze({
  targetCharacters: 2000,
  utterances: 400,
  clipBytes: 2_880_044,
  packBytes: 16_000_000,
  totalClipBytes: 12_000_000,
})
export function canonical(value) {
  return JSON.stringify(value, (_key, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]])
        )
      : item
  )
}
export async function hash(bytes) {
  return Buffer.from(
    await crypto.subtle.digest(
      "SHA-256",
      typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes
    )
  ).toString("hex")
}
export function utterances(target) {
  if (!target || target.length > bounds.targetCharacters)
    throw new QualityValidationError("Target exceeds bounds")
  const unique = new Map()
  for (const [key, text] of requiredRecordings(target, wordIndex(target), 3)) {
    const keys = unique.get(text) ?? []
    keys.push(key)
    unique.set(text, keys)
  }
  if (unique.size > bounds.utterances)
    throw new QualityValidationError("Too many utterances")
  return [...unique].map(([text, keys]) => ({ text, keys }))
}
export async function clipIdentity(text, profile) {
  return hash(canonical({ text, profile, validatorVersion }))
}
export async function contentIdentity(passage, profile, bank) {
  const contract = {
    catalog: passage.catalogId,
    passageId: passage.id,
    source: passage.source,
    target: passage.text,
    textSha256: await hash(passage.text),
    profile,
    cueBank: { id: bank.id, profileId: bank.profileId, sha256: bank.sha256 },
    packVersion: 3,
    bankVersion: 1,
    validatorVersion,
  }
  return { id: await hash(canonical(contract)), contract }
}
export function waveFromPcm(bytes, metadata) {
  if (
    metadata.encoding !== "pcm_s16le" ||
    metadata.sampleRate !== 24000 ||
    metadata.channels !== 1
  )
    throw new QualityValidationError("Unverified PCM interpretation")
  if (
    bytes.length < 960 ||
    bytes.length % 2 ||
    bytes.length + 44 > bounds.clipBytes ||
    !bytes.some((b) => b !== 0)
  )
    throw new QualityValidationError("Malformed, silent or oversized PCM")
  const wav = Buffer.alloc(bytes.length + 44)
  wav.write("RIFF")
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write("WAVEfmt ", 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(24000, 24)
  wav.writeUInt32LE(48000, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write("data", 36)
  wav.writeUInt32LE(bytes.length, 40)
  wav.set(bytes, 44)
  return wav
}
export function validateWave(bytes, text) {
  if (
    bytes.length > bounds.clipBytes ||
    bytes.length < 1004 ||
    bytes.toString("ascii", 0, 4) !== "RIFF" ||
    bytes.readUInt32LE(4) !== bytes.length - 8 ||
    bytes.toString("ascii", 8, 16) !== "WAVEfmt " ||
    bytes.readUInt32LE(16) !== 16 ||
    bytes.readUInt16LE(20) !== 1 ||
    bytes.readUInt16LE(22) !== 1 ||
    bytes.readUInt32LE(24) !== 24000 ||
    bytes.readUInt32LE(28) !== 48000 ||
    bytes.readUInt16LE(32) !== 2 ||
    bytes.readUInt16LE(34) !== 16 ||
    bytes.toString("ascii", 36, 40) !== "data" ||
    bytes.readUInt32LE(40) !== bytes.length - 44 ||
    (bytes.length - 44) % 2 ||
    !bytes.subarray(44).some((b) => b !== 0)
  )
    throw new QualityValidationError("Invalid WAV")
  const duration = (bytes.length - 44) / 48000
  // Allow very short sounds, then a deliberately fast 50 characters/second
  // after 12 characters of grace. This catches truncation, not speech fidelity.
  const minimumDuration = Math.max(0.02, (text.length - 12) / 50)
  if (
    duration < minimumDuration ||
    duration > Math.min(60, Math.max(2, text.length * 0.3))
  )
    throw new QualityValidationError("Implausible duration")
}
export async function validatePack(pack, passage, profile) {
  if (
    pack.version !== 3 ||
    pack.voice !== profile.voice ||
    pack.profileId !== profile.profileId ||
    pack.cueBankId !== profile.cueBankId
  )
    throw new QualityValidationError("Profile mismatch")
  const required = requiredRecordings(passage.text, wordIndex(passage.text), 3)
  if (
    !pack.clips ||
    Object.keys(pack.clips).length !== required.size ||
    Object.keys(pack.clips).some((key) => !required.has(key))
  )
    throw new QualityValidationError("Recording coverage mismatch")
  let total = 0
  const clips = {}
  for (const [key, text] of required) {
    const clip = pack.clips[key]
    if (
      !clip ||
      typeof clip.audio !== "string" ||
      clip.audio.length > (bounds.clipBytes * 4) / 3 + 4
    )
      throw new QualityValidationError("Invalid clip")
    const bytes = Buffer.from(clip.audio, "base64")
    if (
      bytes.toString("base64") !== clip.audio ||
      (await hash(bytes)) !== clip.sha256
    )
      throw new QualityValidationError("Clip checksum mismatch")
    validateWave(bytes, text)
    total += bytes.length
    if (total > bounds.totalClipBytes)
      throw new QualityValidationError("Passage exceeds audio bounds")
    clips[key] = clip.audio
  }
  try {
    validateAudioPackContent({ ...pack, clips }, passage.text, 3)
  } catch (cause) {
    // Classify only the shared validator's explicit content failures, not arbitrary
    // runtime errors (for example TypeError from an implementation regression).
    if (
      cause?.constructor === Error &&
      ([
        "Audio pack does not match the displayed excerpt.",
        "Audio pack word positions do not match the excerpt.",
        "No clips in audio pack.",
      ].includes(cause.message) ||
        cause.message.startsWith("Missing audio: "))
    )
      throw new QualityValidationError(cause.message, { cause })
    throw cause
  }
  const body = JSON.stringify(pack)
  if (Buffer.byteLength(body) > bounds.packBytes)
    throw new QualityValidationError("Pack exceeds bounds")
  return { body, sha256: await hash(body) }
}

export async function validateBank(body, bank, profile) {
  if (
    Buffer.byteLength(body) > bounds.packBytes ||
    (await hash(body)) !== bank.sha256
  )
    throw new QualityValidationError("Bank checksum mismatch")
  const value = JSON.parse(body)
  if (
    value.version !== 1 ||
    value.voice !== profile.voice ||
    value.profileId !== profile.profileId ||
    value.cueBankId !== profile.cueBankId ||
    !Array.isArray(value.cues) ||
    value.cues.length !== 9
  )
    throw new QualityValidationError("Bank identity mismatch")
  for (let i = 0; i < hostedCues.length; i++) {
    const cue = value.cues[i]
    if (
      cue.text !== hostedCues[i] ||
      typeof cue.audio !== "string" ||
      cue.audio.length > (bounds.clipBytes * 4) / 3 + 4
    )
      throw new QualityValidationError("Invalid bank cue")
    const bytes = Buffer.from(cue.audio, "base64")
    if (
      bytes.toString("base64") !== cue.audio ||
      (await hash(bytes)) !== cue.sha256
    )
      throw new QualityValidationError("Bank clip checksum mismatch")
    validateWave(bytes, cue.text)
  }
}

export async function immutablePut(bucket, key, bytes, metadata = {}) {
  const sha256 = await hash(bytes)
  try {
    const result = await bucket.put(key, bytes, {
      onlyIf: { etagDoesNotMatch: "*" },
      customMetadata: { ...metadata, sha256 },
    })
    if (result) return { key, sha256 }
  } catch {
    // A lost write response is reconciled by content, never by repeating inference.
  }
  const existing = await bucket.get(key)
  if (
    !existing ||
    existing.size > bounds.packBytes ||
    (await hash(await existing.arrayBuffer())) !== sha256 ||
    Object.entries({ ...metadata, sha256 }).some(
      ([name, value]) => existing.customMetadata[name] !== value
    )
  )
    throw new Error("Immutable object write requires reconciliation")
  return { key, sha256, reconciled: true }
}
