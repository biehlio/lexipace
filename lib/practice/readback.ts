import { wordIndex } from "./word-index.ts"

export const defaultTypeThrough = true
export const maxReadbackWords = 50
export const defaultReadbackWords = 10
export const mistakeCues = ["Doh!", "Oops!", "Whoops!"] as const
export const cueKey = (cue: string) => `cue:${cue.slice(0, -1).toLowerCase()}`

export type ReadbackSentence = {
  start: number
  end: number
  text: string
  count: number
  key: string
}

export function sentenceIndex(target: string) {
  const sentences = new Map<number, ReadbackSentence>()
  for (const { segment, index } of new Intl.Segmenter("en", {
    granularity: "sentence",
  }).segment(target)) {
    const text = segment.trimEnd()
    const count = wordIndex(text).length
    // Blank stanza separators and typographic ornaments are not spoken clips.
    if (!count) continue
    const end = index + text.length
    sentences.set(end, {
      end,
      start: index,
      text,
      count,
      key: `sentence:${index}`,
    })
  }
  return sentences
}
