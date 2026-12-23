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
  let stops = 0
  const session = new PracticeSession({ now: () => now, random })
  const audio = {
    activate() {},
    stop() {
      stops++
    },
    supportsReadback: () => true,
    play(key, done) {
      keys.push(key)
      ended = done
    },
  }
  return {
    session,
    keys,
    stops: () => stops,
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
  t.session.setTypeThrough(false)
  await t.session.start(first + second + " End.", t.audio)
  t.type(first)
  assert.equal(t.session.state.reading, false)
  t.wait(100)
  t.type(second)
  t.end() // finish the active word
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
  t.end()
  assert.equal(t.keys.at(-1), `sentence:${typed.length + 1}`)
  t.session.skipReadback()
  assert.equal(t.session.state.results.elapsedMs, 150)
})
test("type through readback, then catch up in order without repeating covered words", async () => {
  const t = trial()
  t.session.setReadbackThreshold(1)
  await t.session.start("Hi. You. Keep going.", t.audio)
  t.type("Hi.")
  t.end()
  t.wait(500)
  t.type(" You. Keep")
  assert.equal(t.session.state.typed, "Hi. You. Keep")
  assert.equal(t.keys.at(-1), "sentence:0")
  t.end()
  assert.equal(t.keys.at(-1), "sentence:4")
  t.end()
  assert.equal(t.keys.at(-1), "word:Keep")
  t.type(" going.")
  t.end()
  assert.equal(t.keys.at(-1), "sentence:9")
  assert.equal(t.session.state.results.elapsedMs, 500)
  t.end()
  assert.equal(t.session.state.reading, false)
  assert.deepEqual(
    t.keys.filter((key) => key.startsWith("sentence:")),
    ["sentence:0", "sentence:4", "sentence:9"]
  )
})

test("a Focus readback choice applies to the new passage, not the previous attempt, and never speaks untyped text", async () => {
  const t = trial()
  await t.session.start("Hi. Keep going.", t.audio, {
    readback: { typeThrough: true, minimumWords: 1 },
  })
  assert.deepEqual(t.keys, [])
  t.type("Hi.")
  t.end()
  assert.equal(t.keys.at(-1), "sentence:0")
  t.type(" K")
  assert.equal(t.session.state.typed, "Hi. K")
  assert.ok(!t.keys.includes("word:Keep"))
  await t.session.start("Go. Stay here.", t.audio, {
    readback: { typeThrough: false, minimumWords: 1 },
  })
  assert.ok(!t.keys.includes("word:Go"))
  t.type("Go.")
  t.end()
  assert.equal(t.session.state.reading, true)
  t.type(" S")
  assert.equal(t.session.state.typed, "Go.")
})

test("Backspace after the active sentence keeps it playing without stopping or restarting", async () => {
  const t = trial()
  t.session.setReadbackThreshold(1)
  await t.session.start("Hi. Keep going.", t.audio)
  t.type("Hi.")
  t.end()
  assert.deepEqual(t.keys, ["word:Hi", "sentence:0"])
  const sentenceEnded = t.callback()
  t.type(" Keep")
  t.session.backspace()
  assert.equal(t.session.state.typed, "Hi. Kee")
  assert.equal(t.stops(), 0)
  assert.equal(t.session.state.reading, true)
  assert.deepEqual(t.keys, ["word:Hi", "sentence:0"])
  t.type("p")
  sentenceEnded()
  t.end()
  assert.deepEqual(t.keys, ["word:Hi", "sentence:0", "word:Keep"])
  assert.equal(t.stops(), 0)
})

test("Backspace during a sentence preserves eligible queued words but not an edited unfinished word", async () => {
  const t = trial()
  t.session.setReadbackThreshold(1)
  await t.session.start("Hi. One two keep going.", t.audio)
  t.type("Hi.")
  t.end()
  t.type(" One two keep")
  t.session.backspace()
  t.end()
  t.end()
  assert.deepEqual(t.keys, ["word:Hi", "sentence:0", "pair:One two"])
  assert.equal(t.stops(), 0)
  assert.equal(t.session.state.typed, "Hi. One two kee")
})

test("Backspace at the active sentence boundary keeps it, but deleting its punctuation stops and invalidates it", async () => {
  const t = trial()
  t.session.setReadbackThreshold(1)
  await t.session.start("Hi. Keep going.", t.audio)
  t.type("Hi.")
  t.end()
  const stale = t.callback()
  t.type(" ")
  t.session.backspace()
  assert.equal(t.stops(), 0)
  assert.equal(t.session.state.typed, "Hi.")
  t.session.backspace()
  assert.equal(t.session.state.typed, "Hi")
  assert.equal(t.stops(), 1)
  assert.equal(t.session.state.reading, false)
  stale()
  assert.deepEqual(t.keys, ["word:Hi", "sentence:0"])
  t.type(".")
  assert.deepEqual(t.keys, ["word:Hi", "sentence:0", "sentence:0"])
  assert.equal(t.session.state.attempts, 5)
  assert.equal(t.session.state.mistakes, 0)
})

for (const action of ["skip", "mute", "exit", "restart"]) {
  test(`${action} still cancels active readback after Backspace preserved it`, async () => {
    const t = trial()
    t.session.setReadbackThreshold(1)
    await t.session.start("Hi. Keep going.", t.audio)
    t.type("Hi.")
    t.end()
    const stale = t.callback()
    t.type(" Kee")
    t.session.backspace()
    assert.equal(t.stops(), 0)
    if (action === "skip") t.session.skipReadback()
    if (action === "mute") await t.session.setMuted(true)
    if (action === "exit") t.session.exit()
    if (action === "restart") await t.session.restart()
    stale()
    assert.equal(t.stops(), 1)
    assert.equal(t.session.state.reading, false)
    assert.deepEqual(t.keys, ["word:Hi", "sentence:0"])
  })
}

test("words typed during a sentence survive overflow, including while catching up", async () => {
  const t = trial()
  t.session.setReadbackThreshold(1)
  await t.session.start(
    "Hi. One two three four five six seven eight nine.",
    t.audio
  )
  t.type("Hi.")
  t.end()
  t.type(" One two three four five")
  t.end()
  t.type(" six seven eight")
  t.end()
  t.end()
  t.end()
  assert.deepEqual(t.keys, [
    "word:Hi",
    "sentence:0",
    "pair:One two",
    "pair:three four",
    "pair:five six",
    "pair:seven eight",
  ])
})

test("configurable boundary and mute invalidate pending sentence callbacks", async () => {
  const t = trial()
  t.session.setReadbackThreshold(2)
  await t.session.start("Hi. You. End.", t.audio)
  t.type("Hi. You.")
  assert.equal(t.session.state.reading, true)
  t.end()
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

test("a readback batch waits for an audible word and replaces only its covered pending words", async () => {
  const t = trial()
  t.session.setReadbackThreshold(1)
  await t.session.start("One two. End.", t.audio)
  t.type("One two.")
  assert.deepEqual(t.keys, ["word:One"])
  assert.equal(t.stops(), 0)
  const oldWord = t.callback()
  t.end()
  oldWord()
  t.end()
  assert.deepEqual(t.keys, ["word:One", "sentence:0"])
})

test("a cue finishes before a newly eligible sentence; an uncovered pending word survives", async () => {
  const t = trial()
  t.session.setReadbackThreshold(1)
  await t.session.start("Bad word. Good. End.", t.audio)
  t.type("Xad word. Good.")
  assert.deepEqual(t.keys, ["cue:doh"])
  t.end()
  t.end()
  assert.deepEqual(t.keys, ["cue:doh", "sentence:10", "word:word"])
})

test("editing during catch-up is silent and preserves unheard, unaffected sentences", async () => {
  const t = trial()
  t.session.setReadbackThreshold(1)
  await t.session.start("One. Two. Three. End.", t.audio)
  t.type("One")
  t.end()
  t.type(". Two. Three.")
  t.session.backspace()
  assert.equal(t.stops(), 0)
  assert.deepEqual(t.keys, ["word:One", "sentence:0"])
  t.end()
  assert.equal(t.keys.at(-1), "sentence:5")
  t.type(".")
  t.end()
  assert.deepEqual(t.keys, [
    "word:One",
    "sentence:0",
    "sentence:5",
    "sentence:10",
  ])
  t.session.backspace()
  t.type(".")
  assert.equal(t.keys.filter((k) => k === "sentence:10").length, 2)
})

test("Escape can skip an unheard batch immediately after silent deletion", async () => {
  const t = trial()
  t.session.setReadbackThreshold(1)
  await t.session.start("One. Two.", t.audio)
  t.type("One. ")
  const staleWord = t.callback()
  t.session.backspace()
  assert.deepEqual(t.keys, ["word:One"])
  assert.equal(t.session.state.reading, true) // Keep the Skip control available.
  t.session.skipReadback()
  staleWord()
  t.type(" ")
  assert.equal(t.session.state.reading, false)
  assert.deepEqual(t.keys, ["word:One"])
})

test("repeated mistakes pause the sentence, then resume at its saved offset before later sentences", async () => {
  const t = trial()
  t.session.setReadbackThreshold(1)
  const offsets = []
  const play = t.audio.play
  t.audio.position = () => 0.42
  t.audio.play = (key, done, rate, offset) => {
    offsets.push(offset ?? 0)
    play(key, done, rate)
  }
  await t.session.start("One. Two. End.", t.audio)
  t.type("One")
  t.end()
  t.type(". Two. X")
  const staleCue = t.callback()
  t.type("X")
  staleCue()
  assert.deepEqual(t.keys, ["word:One", "sentence:0", "cue:doh", "cue:oops"])
  assert.equal(t.stops(), 2)
  t.session.backspace()
  assert.equal(t.stops(), 2) // Preserve existing cue/saved-offset handling.
  assert.deepEqual(t.keys, ["word:One", "sentence:0", "cue:doh", "cue:oops"])
  t.end()
  assert.equal(t.keys.at(-1), "sentence:0")
  assert.equal(offsets.at(-1), 0.42)
  t.end()
  assert.equal(t.keys.at(-1), "sentence:5")
})

test("a final typo plays the mistake cue before flushing only earlier valid carried sentences", async () => {
  const t = trial()
  t.session.setReadbackThreshold(50)
  await t.session.start("One. Two. End.", t.audio)
  t.type("One. Two. End?")
  assert.equal(t.keys.at(-1), "cue:doh")
  assert.equal(t.session.state.phase, "results")
  assert.equal(t.session.state.reading, true)
  t.end()
  t.end()
  t.end()
  assert.deepEqual(t.keys.slice(1), ["cue:doh", "sentence:0", "sentence:5"])
  assert.equal(t.session.state.reading, false)
})

for (const interruption of ["none", "mute", "device failure"]) {
  test(`an emoji typo does not shift later sentence boundaries after ${interruption} and editing`, async () => {
    const t = trial()
    let fail
    t.audio.activate = (onFailure) => {
      fail = onFailure
    }
    t.session.setReadbackThreshold(1)
    await t.session.start("No. Yes. End.", t.audio)
    t.type("🐕o. ")
    if (interruption === "mute") {
      t.session.setMuted(true)
      await t.session.setMuted(false)
    } else if (interruption === "device failure") {
      fail(new Error("device failed"))
      await t.session.retryAudio()
    } else t.end()
    t.type("Yes")
    t.end()
    t.type(".")
    assert.equal(t.keys.at(-1), "sentence:4")
    t.session.backspace()
    t.type(".")
    assert.equal(t.keys.filter((k) => k === "sentence:4").length, 2)
    assert.equal(t.session.state.attempts, 9)
    assert.equal(t.session.state.mistakes, 1)
  })
}

// Keep the old source's completion callback alive across several user actions.
// The UI exposes Skip from state.reading, not from whether a clip is audible.
for (const scenario of [
  {
    name: "delete then skip",
    cancel: (t) => t.session.skipReadback(),
    input: " Two",
    typed: "One. Two",
    clip: "word:Two",
  },
  {
    name: "delete then mute, type, and unmute",
    cancel: async (t) => {
      await t.session.setMuted(true)
      t.type(" Two")
      await t.session.setMuted(false)
    },
    input: " go",
    typed: "One. Two go",
    clip: "word:go",
  },
  {
    name: "delete then restart",
    cancel: (t) => t.session.restart(),
    input: "One",
    typed: "One",
    clip: "word:One",
  },
]) {
  test(`${scenario.name}: stale completion cannot revive readback during resumed typing`, async () => {
    const t = trial()
    t.session.setReadbackThreshold(1)
    await t.session.start("One. Two go.", t.audio)
    t.type("One. ")
    const stale = t.callback()
    t.session.backspace()
    assert.equal(t.session.state.reading, true)
    assert.deepEqual(t.keys, ["word:One"])
    await scenario.cancel(t)
    stale()
    assert.equal(t.session.state.reading, false)
    assert.deepEqual(t.keys, ["word:One"])
    t.type(scenario.input)
    stale()
    assert.equal(t.session.state.typed, scenario.typed)
    assert.equal(t.session.state.reading, false)
    assert.deepEqual(t.keys, ["word:One", scenario.clip])
  })
}

for (const action of ["skip", "mute", "exit"]) {
  test(`${action} cancels sentence readback still waiting for a word to finish`, async () => {
    const t = trial()
    t.session.setReadbackThreshold(1)
    await t.session.start("One. End.", t.audio)
    t.type("One.")
    const staleWord = t.callback()
    if (action === "skip") t.session.skipReadback()
    if (action === "mute") t.session.setMuted(true)
    if (action === "exit") t.session.exit()
    staleWord()
    assert.deepEqual(t.keys, ["word:One"])
    assert.equal(t.stops(), 1)
    assert.equal(t.session.state.reading, false)
  })
}
