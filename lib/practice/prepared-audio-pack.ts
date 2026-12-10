import {
  connectedPair,
  prefixClipKey,
  properPrefixes,
  wordIndex,
} from "./word-index.ts"

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function validateAudioPack(value: unknown, target: string) {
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
  for (const key of new Set([
    "cue:doh",
    "cue:oops",
    ...expected.flatMap((_, i) => {
      const pair = connectedPair(target, expected, i)
      return pair ? [pair.key] : []
    }),
    ...expected.flatMap(({ text }) => [
      `word:${text}`,
      ...properPrefixes(text).map(prefixClipKey),
    ]),
  ])) {
    const data = clips[key]
    if (typeof data !== "string" || !data)
      throw new Error(`Missing audio: ${key}`)
    verified[key] = data
  }
  return verified
}
