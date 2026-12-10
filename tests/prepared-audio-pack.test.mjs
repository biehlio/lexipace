import test from "node:test"
import assert from "node:assert/strict"
import { validateAudioPack } from "../lib/practice/prepared-audio-pack.ts"

const target = "Go, go!"
const pack = {
  target,
  words: [
    { start: 0, end: 2, text: "Go" },
    { start: 4, end: 6, text: "go" },
  ],
  clips: {
    "prefix:G": "Zw==",
    "prefix:g": "aA==",
    "word:Go": "YQ==",
    "word:go": "Yg==",
    "cue:doh": "Yw==",
    "cue:oops": "ZA==",
  },
}

test("only the exact displayed excerpt and its ordered word positions match the pack", () => {
  assert.deepEqual(validateAudioPack(pack, target), pack.clips)
  assert.throws(() => validateAudioPack(pack, "Go; go!"))
  assert.throws(() =>
    validateAudioPack(
      { ...pack, words: [pack.words[1], pack.words[0]] },
      target
    )
  )
  assert.throws(() =>
    validateAudioPack(
      { ...pack, words: [pack.words[0], { ...pack.words[1], start: 3 }] },
      target
    )
  )
})

test("the pack must supply encoded audio for each case-sensitive word and both cues", () => {
  for (const key of ["word:Go", "word:go", "cue:doh", "cue:oops"]) {
    const clips = { ...pack.clips }
    delete clips[key]
    assert.throws(() => validateAudioPack({ ...pack, clips }, target))
    clips[key] = ""
    assert.throws(() => validateAudioPack({ ...pack, clips }, target))
  }
})

test("every proper prefix of the indexed token is required before practice", () => {
  const target = "I'd."
  const clips = {
    "word:I'd": "YQ==",
    "prefix:I": "Yg==",
    "prefix:I'": "Yw==",
    "cue:doh": "ZA==",
    "cue:oops": "ZQ==",
  }
  const pack = { target, words: [{ text: "I'd", start: 0, end: 3 }], clips }
  assert.deepEqual(validateAudioPack(pack, target), clips)
  delete clips["prefix:I'"]
  assert.throws(
    () => validateAudioPack(pack, target),
    /Missing audio: prefix:I'/
  )
})
