import assert from "node:assert/strict"
import test from "node:test"
import { PracticeSession } from "../lib/practice/practice-session.ts"

function setup() {
  let time = 0
  const session = new PracticeSession({
    now: () => time,
  })
  return {
    session,
    advance: (ms) => {
      time += ms
    },
  }
}

test("the chooser waits for an explicit Start and never previews the target", () => {
  const { session } = setup()
  assert.equal(session.state.phase, "chooser")
  session.start("Go!")
  assert.equal(session.state.phase, "practice")
  assert.equal(session.state.target, "Go!")
  assert.equal(session.state.typed, "")
})

test("case, spaces and punctuation match exactly; wrong keys still occupy positions", () => {
  const { session } = setup()
  session.start("A B!?")
  for (const key of "a.B?") session.attempt(key)
  assert.equal(session.state.typed, "a.B?")
  assert.equal(session.state.mistakes, 3)
  assert.equal(session.state.attempts, 4)
})

test("Backspace removes one occupied position, never a scored attempt", () => {
  const { session } = setup()
  session.start("Go!")
  session.backspace()
  assert.equal(session.state.typed, "")
  assert.equal(session.state.attempts, 0)
  session.attempt("g")
  session.backspace()
  session.attempt("G")
  assert.equal(session.state.typed, "G")
  assert.equal(session.state.mistakes, 1)
  assert.equal(session.state.attempts, 2)
})

test("results freeze at the last position, counting time from the first attempt even if deleted", () => {
  const { session, advance } = setup()
  session.start("Go!")
  session.backspace()
  advance(4000)
  session.attempt("g")
  advance(500)
  session.backspace()
  for (const key of "Go") session.attempt(key)
  advance(1000)
  session.attempt("?")
  advance(6000)
  session.attempt("!")
  session.backspace()
  assert.equal(session.state.phase, "results")
  assert.deepEqual(session.state.results, { elapsedMs: 1500, accuracy: 0.5 })
  assert.equal(session.state.mistakes, 2)
  assert.equal(session.state.typed, "Go?")
  assert.equal(session.state.attempts, 4)
})

test("restart and result retry begin a fresh run of the same excerpt", () => {
  const { session, advance } = setup()
  session.start("Go")
  session.attempt("x")
  advance(2000)
  session.restart()
  session.attempt("G")
  advance(300)
  session.attempt("o")
  assert.equal(session.state.phase, "results")
  assert.deepEqual(session.state.results, { elapsedMs: 300, accuracy: 1 })
  assert.equal(session.state.mistakes, 0)
  session.restart()
  assert.equal(session.state.phase, "practice")
  assert.equal(session.state.target, "Go")
  assert.equal(session.state.typed, "")
  assert.equal(session.state.attempts, 0)
  assert.equal(session.state.results, null)
})

test("Exit and Choose another excerpt discard the run and stop accepting input", () => {
  const { session } = setup()
  for (const keys of ["x", "Go"]) {
    session.start("Go")
    for (const key of keys) session.attempt(key)
    session.exit()
    session.attempt("G")
    assert.equal(session.state.phase, "chooser")
    assert.equal(session.state.typed, "")
    assert.equal(session.state.attempts, 0)
    assert.equal(session.state.results, null)
  }
})

test("one nonmatching Unicode character occupies and deletes one target position", () => {
  const { session } = setup()
  session.start("Go")
  session.attempt("🐕")
  assert.equal(session.state.typed, "🐕")
  assert.equal(session.state.phase, "practice")
  session.backspace()
  assert.equal(session.state.typed, "")
  assert.equal(session.state.mistakes, 1)
})

function recordingAudio() {
  const events = []
  const completions = []
  return {
    events,
    completions,
    activate() {
      events.push("activate")
    },
    play(clip, ended) {
      events.push(clip)
      completions.push(ended)
    },
    stop() {
      events.push("stop")
    },
  }
}

test("Start activates without a preview; only a completed word requests audio", async () => {
  const { session } = setup()
  const audio = recordingAudio()
  await session.start("Go!", audio)
  session.attempt("G")
  assert.deepEqual(audio.events, ["activate"])
  session.attempt("o")
  assert.deepEqual(audio.events, ["activate", "word:Go"])
  session.attempt("!")
  assert.deepEqual(audio.events, ["activate", "word:Go"])
})

test("case, contractions and hyphenated words use the whole displayed token", async () => {
  const { session } = setup()
  const audio = recordingAudio()
  await session.start("Aunt's well-kept.", audio)
  for (const key of "Aunt's well-kept.") {
    session.attempt(key)
    audio.completions.pop()?.()
  }
  assert.deepEqual(audio.events, ["activate", "word:Aunt's", "word:well-kept"])
})

test("a wrong word is skipped; empty Backspace stays silent and later valid words play", async () => {
  const { session } = setup()
  const audio = recordingAudio()
  await session.start("Go On.", audio)
  session.backspace()
  session.attempt("🐕")
  for (const key of "o ") session.attempt(key)
  assert.deepEqual(audio.events, ["activate", "cue:doh"])
  audio.completions[0]()
  for (const key of "On") session.attempt(key)
  assert.deepEqual(audio.events, ["activate", "cue:doh", "word:On"])
})

test("latest cue cuts off the active clip; only its completion can release a corrected word", async () => {
  const { session, advance } = setup()
  const audio = recordingAudio()
  await session.start("I go!", audio)
  for (const key of "I XX") session.attempt(key)
  session.backspace()
  session.backspace()
  for (const key of "go") session.attempt(key)
  const duringCue = [
    "activate",
    "word:I",
    "stop",
    "cue:doh",
    "stop",
    "cue:doh",
    "stop",
    "cue:oops",
    "stop",
    "cue:oops",
  ]
  for (const stale of audio.completions.slice(0, -1)) stale()
  assert.deepEqual(audio.events, duringCue)
  advance(800)
  session.attempt("!")
  assert.deepEqual(session.state.results, { elapsedMs: 800, accuracy: 5 / 7 })
  audio.completions.at(-1)()
  assert.deepEqual(audio.events, [...duringCue, "word:go"])
  session.exit()
  assert.equal(audio.events.at(-1), "stop")
})

test("deletion and correct re-completion narrate the word again; restart invalidates pending speech", async () => {
  const { session } = setup()
  const audio = recordingAudio()
  await session.start("Go!", audio)
  for (const key of "Go") session.attempt(key)
  session.backspace()
  session.attempt("o")
  audio.completions.at(-1)()
  assert.deepEqual(audio.events, [
    "activate",
    "word:Go",
    "stop",
    "cue:oops",
    "word:Go",
  ])
  session.backspace()
  session.attempt("o")
  session.restart()
  const eventsAfterRestart = [...audio.events]
  audio.completions.at(-1)()
  assert.equal(eventsAfterRestart.at(-1), "stop")
  assert.deepEqual(audio.events, eventsAfterRestart)
})

test("a new session stops the previous player and ignores a superseded Start", async () => {
  const { session } = setup()
  const oldAudio = recordingAudio()
  await session.start("Go.", oldAudio)
  session.attempt("x")
  let finishActivation
  const delayed = recordingAudio()
  delayed.activate = () =>
    new Promise((resolve) => {
      finishActivation = resolve
    })
  const pendingStart = session.start("slow", delayed)
  await session.start("new")
  finishActivation()
  await pendingStart
  assert.equal(oldAudio.events.at(-1), "stop")
  oldAudio.completions.at(-1)()
  assert.equal(session.state.target, "new")
  assert.deepEqual(delayed.events, [])
})
