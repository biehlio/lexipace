import test from "node:test"
import assert from "node:assert/strict"
import {
  requiredRecordings,
  validateAudioPack,
} from "../lib/practice/prepared-audio-pack.ts"

const target = "Go, go!"
const pack = {
  target,
  words: [
    { start: 0, end: 2, text: "Go" },
    { start: 4, end: 6, text: "go" },
  ],
  clips: {
    "word:Go": "YQ==",
    "word:go": "Yg==",
    "cue:doh": "Yw==",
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

test("the pack must supply encoded audio for each case-sensitive word and the mistake cue", () => {
  for (const key of ["word:Go", "word:go", "cue:doh"]) {
    const clips = { ...pack.clips }
    delete clips[key]
    assert.throws(() => validateAudioPack({ ...pack, clips }, target))
    clips[key] = ""
    assert.throws(() => validateAudioPack({ ...pack, clips }, target))
  }
})

test("legacy packs expose only required clips for decoding and playback", () => {
  const clips = { ...pack.clips, "prefix:G": "unused", "cue:oops": "unused" }
  assert.deepEqual(validateAudioPack({ ...pack, clips }, target), pack.clips)
})

test("a connected recording is required for adjacent words separated by a single space, not punctuation", () => {
  const target = "Go go!"
  const words = [pack.words[0], { start: 3, end: 5, text: "go" }]
  const clips = { ...pack.clips, "pair:Go go": "ZQ==" }
  assert.deepEqual(validateAudioPack({ target, words, clips }, target), clips)
  delete clips["pair:Go go"]
  assert.throws(
    () => validateAudioPack({ target, words, clips }, target),
    /Missing audio: pair:Go go/
  )
  assert.deepEqual(validateAudioPack(pack, pack.target), pack.clips)
})

test("the required recordings name the exact utterance to render for each unique clip", () => {
  const target = "Go go, go!"
  const words = [
    pack.words[0],
    { start: 3, end: 5, text: "go" },
    { start: 7, end: 9, text: "go" },
  ]
  assert.deepEqual(Object.fromEntries(requiredRecordings(target, words)), {
    "cue:doh": "Doh!",
    "word:Go": "Go",
    "pair:Go go": "Go go",
    "word:go": "go",
  })
})
