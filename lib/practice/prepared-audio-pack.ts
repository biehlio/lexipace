import { connectedPair, wordIndex } from "./word-index.ts"

import { cueKey, mistakeCues, sentenceIndex } from "./readback.ts"

export function requiredRecordings(
  target: string,
  words: ReturnType<typeof wordIndex>,
  version = 1
) {
  const recordings = new Map<string, string>(
    version === 3 ? [] : [["cue:doh", "Doh!"]]
  )
  for (const [i, { text }] of words.entries()) {
    const pair = connectedPair(target, words, i)
    if (pair) recordings.set(pair.key, pair.text)
    recordings.set(`word:${text}`, text)
  }
  if (version >= 2) {
    if (version === 2)
      for (const cue of mistakeCues) recordings.set(cueKey(cue), cue)
    for (const { key, text } of sentenceIndex(target).values())
      recordings.set(key, text)
  }
  return recordings
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function validateAudioPack(value: unknown, target: string) {
  const version = isRecord(value) ? (value.version ?? 1) : 1
  if (version !== 1 && version !== 2)
    throw new Error("Unsupported audio pack version.")
  return validateAudioPackContent(value, target, version)
}

// Shared exact-text/offset/coverage check. New hosted identity and checksums
// must be verified by the hosted transport before calling this with version 3.
export function validateAudioPackContent(
  value: unknown,
  target: string,
  version: number
) {
  if (
    !isRecord(value) ||
    value.target !== target ||
    !Array.isArray(value.words)
  ) {
    throw new Error("Audio pack does not match the displayed excerpt.")
  }
  const expected = wordIndex(target)
  const words = value.words
  if (
    words.length !== expected.length ||
    expected.some(({ start, end, text }, i) => {
      const word = words[i]
      return (
        !isRecord(word) ||
        word.start !== start ||
        word.end !== end ||
        word.text !== text
      )
    })
  )
    throw new Error("Audio pack word positions do not match the excerpt.")
  const clips = value.clips
  if (!isRecord(clips)) throw new Error("No clips in audio pack.")
  const verified: Record<string, string> = {}
  for (const key of requiredRecordings(target, expected, version).keys()) {
    const data = clips[key]
    if (typeof data !== "string" || !data)
      throw new Error(`Missing audio: ${key}`)
    verified[key] = data
  }
  return verified
}
