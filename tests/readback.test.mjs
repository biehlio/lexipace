import assert from "node:assert/strict"
import test from "node:test"
import { PracticeSession } from "../lib/practice/practice-session.ts"
import {
  requiredRecordings,
  validateAudioPack,
} from "../lib/practice/prepared-audio-pack.ts"
import { wordIndex } from "../lib/practice/word-index.ts"

function trial(random = () => 0) {
  let now = 0,
    ended
  const keys = []
  const session = new PracticeSession({ now: () => now, random })
  const audio = {
    activate() {},
    stop() {},
    supportsReadback: () => true,
    play(key, done) {
      keys.push(key)
      ended = done
    },
  }
  return {
    session,
    keys,
    audio,
    type(text) {
      for (const c of text) session.attempt(c)
    },
    wait(ms) {
      now += ms
    },
    end() {
      ended()
    },
    callback() {
      return ended
    },
  }
}
test("carry unread sentences to ten words, lock input, exclude listening time, flush the short tail", async () => {
  const t = trial(),
    first = "One two three four.",
    second = " Five six seven eight nine ten."
  await t.session.start(first + second + " End.", t.audio)
  t.type(first)
  assert.equal(t.session.state.reading, false)
  t.wait(100)
  t.type(second)
  assert.equal(t.keys.at(-1), "sentence:0")
  t.wait(2000)
  const typed = t.session.state.typed
  t.type("x")
  t.session.backspace()
  assert.equal(t.session.state.typed, typed)
  t.end()
  assert.equal(t.keys.at(-1), `sentence:${first.length + 1}`)
  t.end()
  assert.equal(t.session.state.reading, false)
  t.wait(50)
  t.type(" End.")
  assert.equal(t.keys.at(-1), `sentence:${typed.length + 1}`)
  t.session.skipReadback()
  assert.equal(t.session.state.results.elapsedMs, 150)
})
test("type through readback, then catch up in order without repeating covered words", async () => {
  const t = trial()
  t.session.setTypeThrough(true)
  t.session.setReadbackThreshold(1)
  await t.session.start("Hi. You. Keep going.", t.audio)
  t.type("Hi.")
  t.wait(500)
  t.type(" You. Keep")
  assert.equal(t.session.state.typed, "Hi. You. Keep")
  assert.equal(t.keys.at(-1), "sentence:0")
  t.end()
  assert.equal(t.keys.at(-1), "sentence:4")
  t.end()
  assert.equal(t.keys.at(-1), "word:Keep")
  t.type(" going.")
  assert.equal(t.keys.at(-1), "sentence:9")
  assert.equal(t.session.state.results.elapsedMs, 500)
  t.end()
  assert.equal(t.session.state.reading, false)
  assert.deepEqual(
    t.keys.filter((key) => key.startsWith("sentence:")),
    ["sentence:0", "sentence:4", "sentence:9"]
  )
})

test("configurable boundary and mute invalidate pending sentence callbacks", async () => {
  const t = trial()
  t.session.setReadbackThreshold(2)
  await t.session.start("Hi. You. End.", t.audio)
  t.type("Hi. You.")
  assert.equal(t.session.state.reading, true)
  const stale = t.callback()
  t.session.setMuted(true)
  stale()
  assert.equal(t.session.state.reading, false)
  assert.equal(t.keys.at(-1), "sentence:0")
  t.type(" End.")
  assert.equal(t.session.state.reading, false)
})
test("wrong keys use random prepared cues without consecutive duplicates, Backspace never adds a cue", async () => {
  let roll = 0
  const t = trial(() => roll)
  await t.session.start("Correct.", t.audio)
  t.type("x")
  roll = 0.99
  t.type("xx")
  assert.deepEqual(t.keys, ["cue:doh", "cue:whoops", "cue:oops"])
  t.session.backspace()
  assert.equal(t.keys.length, 3)
})
test("new packs require every mistake and sentence recording", () => {
  const target = "One. Two.",
    words = wordIndex(target),
    catalog = requiredRecordings(target, words, 2)
  for (const [key, text] of [
    ["cue:oops", "Oops!"],
    ["cue:whoops", "Whoops!"],
    ["sentence:0", "One."],
    ["sentence:5", "Two."],
  ])
    assert.equal(catalog.get(key), text)
  const pack = {
    version: 2,
    target,
    words,
    clips: Object.fromEntries([...catalog.keys()].map((k) => [k, "audio"])),
  }
  validateAudioPack(pack, target)
  delete pack.clips["cue:whoops"]
  assert.throws(() => validateAudioPack(pack, target), /cue:whoops/)
})
