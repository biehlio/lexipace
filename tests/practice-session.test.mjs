import assert from "node:assert/strict"
import test from "node:test"
import { PracticeSession } from "../lib/practice/practice-session.ts"

function setup({ deliverCancelledTimers = false } = {}) {
  let time = 0
  const alarms = new Map()
  const session = new PracticeSession({
    now: () => time,
    schedule(delay, callback) {
      alarms.set(callback, time + delay)
      return () => {
        if (!deliverCancelledTimers) alarms.delete(callback)
      }
    },
  })
  return {
    session,
    advance: (ms) => {
      time += ms
      for (const [callback, deadline] of alarms) {
        if (deadline <= time) {
          alarms.delete(callback)
          callback()
        }
      }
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

test("Start activates without a preview; uninterrupted typing only plays the completed word", async () => {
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

test("a 350 ms pause sounds the whole current prefix once, then a longer prefix after new input", async () => {
  const { session, advance } = setup()
  const audio = recordingAudio()
  await session.start("Dorothy.", audio)
  session.attempt("D")
  advance(200)
  session.attempt("o")
  advance(349)
  assert.deepEqual(audio.events, ["activate"])
  advance(1)
  assert.deepEqual(audio.events, ["activate", "prefix:Do"])
  audio.completions.at(-1)()
  advance(2000)
  assert.deepEqual(audio.events, ["activate", "prefix:Do"])
  session.attempt("r")
  advance(350)
  assert.deepEqual(audio.events, ["activate", "prefix:Do", "prefix:Dor"])
})

test("finishing a word takes over audible partial speech immediately", async () => {
  const { session, advance } = setup()
  const audio = recordingAudio()
  await session.start("Dor.", audio)
  session.attempt("D")
  advance(350)
  session.attempt("o")
  session.attempt("r")
  assert.deepEqual(audio.events, ["activate", "prefix:D", "stop", "word:Dor"])
  audio.completions[0]()
  session.attempt(".")
  advance(350)
  assert.equal(audio.events.at(-1), "word:Dor")
})

test("a corrected prefix waits for the latest deletion cue, not an interrupted partial or cue", async () => {
  const { session, advance } = setup()
  const audio = recordingAudio()
  await session.start("Dorothy!", audio)
  session.attempt("D")
  advance(350)
  session.attempt("x")
  session.attempt("r")
  advance(500)
  audio.completions.at(-1)()
  assert.deepEqual(audio.events, ["activate", "prefix:D", "stop", "cue:doh"])
  session.backspace()
  advance(350)
  audio.completions.at(-1)()
  assert.equal(audio.events.at(-1), "cue:oops") // Dx is still wrong.
  session.backspace()
  advance(350)
  for (const stale of audio.completions.slice(0, -1)) stale()
  assert.equal(audio.events.at(-1), "cue:oops")
  audio.completions.at(-1)()
  assert.equal(audio.events.at(-1), "prefix:D")
})

test("new input drops a paused prefix that has not begun playing", async () => {
  const { session, advance } = setup()
  const audio = recordingAudio()
  await session.start("I go!", audio)
  for (const key of "I g") session.attempt(key)
  advance(350)
  session.attempt("o")
  audio.completions.at(-1)()
  audio.completions.at(-1)()
  assert.deepEqual(audio.events, ["activate", "word:I", "word:go"])
})

test("late prefix deadlines and playback completions cannot leak through replacement, Restart or Exit", async () => {
  for (const action of ["restart", "exit"]) {
    const { session, advance } = setup({ deliverCancelledTimers: true })
    const audio = recordingAudio()
    await session.start("Go on!", audio)
    session.attempt("G")
    session.attempt("x")
    advance(350)
    const interruptedCue = audio.completions.at(-1)
    interruptedCue()
    assert.deepEqual(audio.events, ["activate", "cue:doh"])
    session.backspace()
    interruptedCue()
    session[action]()
    const afterLeaving = ["activate", "cue:doh", "cue:oops", "stop"]
    advance(350)
    for (const stale of audio.completions) stale()
    assert.deepEqual(audio.events, afterLeaving)
  }
})

test("pausing at punctuation and spaces is silent; the following word has its own prefix", async () => {
  const { session, advance } = setup()
  const audio = recordingAudio()
  await session.start("I, Go.", audio)
  session.attempt("I")
  audio.completions.at(-1)()
  for (const key of ", G") {
    session.attempt(key)
    advance(350)
  }
  assert.deepEqual(audio.events, ["activate", "word:I", "prefix:G"])
})
