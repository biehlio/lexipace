import { wordIndex } from "./word-index.ts"

export const defaultReadbackWords = 10
export const mistakeCues = ["Doh!", "Oops!", "Whoops!"] as const
export const cueKey = (cue: string) => `cue:${cue.slice(0, -1).toLowerCase()}`

export function sentenceIndex(target: string) {
  const sentences = new Map<
    number,
    { start: number; text: string; count: number; key: string }
  >()
  for (const { segment, index } of new Intl.Segmenter("en", {
    granularity: "sentence",
  }).segment(target)) {
    const text = segment.trimEnd()
    sentences.set(index + text.length, {
      start: index,
      text,
      count: wordIndex(text).length,
      key: `sentence:${index}`,
    })
  }
  return sentences
}
