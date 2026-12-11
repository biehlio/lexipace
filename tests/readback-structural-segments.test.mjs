import assert from "node:assert/strict"
import { test } from "node:test"
import { sentenceIndex } from "../lib/practice/readback.ts"
import { requiredRecordings } from "../lib/practice/prepared-audio-pack.ts"
import { wordIndex } from "../lib/practice/word-index.ts"

test("readback excludes structural-only segments without changing spoken source offsets or target", () => {
  const target = "First.\n\n* * *\n\nLast."
  const sentences = [...sentenceIndex(target).values()]
  assert.deepEqual(
    sentences.map((s) => [s.start, s.end, s.text, s.key]),
    [
      [0, 6, "First.", "sentence:0"],
      [15, 20, "Last.", "sentence:15"],
    ]
  )
  const recordings = requiredRecordings(target, wordIndex(target), 2)
  assert.equal(recordings.has("sentence:7"), false)
  assert.ok(
    [...recordings.values()].every((text) => wordIndex(text).length > 0)
  )
})

test("old packs with extra structural clips remain valid against exact text", async () => {
  const { validateAudioPack } =
    await import("../lib/practice/prepared-audio-pack.ts")
  const target = "First.\n\nLast."
  const clips = Object.fromEntries(
    [...requiredRecordings(target, wordIndex(target), 2).keys()].map((key) => [
      key,
      "encoded",
    ])
  )
  clips["sentence:7"] = "old unused structural clip"
  const verified = validateAudioPack(
    { version: 2, target, words: wordIndex(target), clips },
    target
  )
  assert.equal(verified["sentence:7"], undefined)
  assert.equal(verified["sentence:8"], "encoded")
})
