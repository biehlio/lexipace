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
  const rates = []
  return {
    events,
    completions,
    rates,
    activate() {
      events.push("activate")
    },
    play(clip, ended, rate = 1) {
      rates.push(rate)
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
  assert.deepEqual(eventsAfterRestart.slice(-2), ["stop", "activate"])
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

test("failed preparation waits at the chooser through repeated retries until explicitly continued silently", async () => {
  const { session } = setup()
  const audio = recordingAudio()
  audio.activate = () => {
    throw new Error("Missing audio: cue:doh")
  }
  await session.start("Go!", audio)
  assert.equal(session.state.phase, "chooser")
  assert.equal(session.state.audioStatus, "failed")
  assert.match(session.state.audioError, /Missing audio: cue:doh/)
  await session.retryAudio()
  session.attempt("G")
  assert.equal(session.state.typed, "")
  assert.equal(session.state.audioStatus, "failed")
  session.continueSilently()
  session.attempt("x")
  assert.equal(session.state.phase, "practice")
  assert.equal(session.state.audioStatus, "silent")
  assert.equal(session.state.typed, "x")
  assert.deepEqual(audio.events, [])
})

test("playback failure preserves the running timer and scores; retry only narrates new input", async () => {
  const { session, advance } = setup()
  const audio = recordingAudio()
  const play = audio.play
  audio.play = () => {
    throw new Error("Output disconnected")
  }
  await session.start("I go!", audio)
  session.attempt("x")
  assert.match(session.state.audioError, /Output disconnected/)
  advance(400)
  session.backspace()
  session.attempt("I")
  audio.play = play
  await session.retryAudio()
  assert.equal(session.state.typed, "I")
  assert.equal(session.state.attempts, 2)
  assert.equal(session.state.mistakes, 1)
  for (const key of " go!") session.attempt(key)
  assert.deepEqual(session.state.results, { elapsedMs: 400, accuracy: 5 / 6 })
  assert.deepEqual(audio.events, ["activate", "stop", "activate", "word:go"])
})

test("mute cuts narration and cues, drops their backlog, and unmute plays only new input", async () => {
  const { session, advance } = setup()
  const audio = recordingAudio()
  await session.start("I go on!", audio)
  session.attempt("I")
  session.setMuted(true)
  assert.equal(session.state.audioStatus, "muted")
  assert.equal(audio.events.at(-1), "stop")
  for (const key of " go") session.attempt(key)
  await session.setMuted(false)
  audio.completions[0]()
  session.attempt("x")
  session.setMuted(true)
  session.backspace()
  session.attempt(" ")
  advance(400)
  await session.setMuted(false)
  for (const key of "on!") session.attempt(key)
  assert.deepEqual(
    audio.events.filter((e) => e !== "activate"),
    ["word:I", "stop", "cue:doh", "stop", "word:on"]
  )
  assert.deepEqual(session.state.results, { elapsedMs: 400, accuracy: 8 / 9 })
})

for (const action of [
  "mute",
  "restart",
  "exit",
  "new session",
  "continue silently",
]) {
  test(`a delayed retry cannot revive audio after ${action}`, async () => {
    const { session } = setup()
    const audio = recordingAudio()
    await session.start("I go!", audio)
    audio.play = () => {
      throw new Error("Output lost")
    }
    session.attempt("I")
    const delayed = Promise.withResolvers()
    audio.activate = () => delayed.promise
    const retry = session.retryAudio()
    assert.equal(session.state.audioStatus, "loading")
    session.attempt(" ")
    if (action === "mute") session.setMuted(true)
    if (action === "restart") {
      audio.activate = () => {
        throw new Error("Still disconnected")
      }
      await session.restart()
      assert.equal(session.state.audioStatus, "failed")
    }
    if (action === "exit") session.exit()
    if (action === "new session") await session.start("New excerpt")
    if (action === "continue silently") session.continueSilently()
    const before = { ...session.state }
    const events = [...audio.events]
    if (action === "exit") delayed.reject(new Error("Obsolete failure"))
    else delayed.resolve()
    await retry
    assert.deepEqual(session.state, before)
    assert.deepEqual(audio.events, events)
  })
}

test("a rejected active clip reports failure even without another keystroke", async () => {
  const { session } = setup()
  const audio = recordingAudio()
  const delayed = Promise.withResolvers()
  audio.play = () => delayed.promise
  await session.start("Go!", audio)
  session.attempt("x")
  delayed.reject(new Error("Audio output interrupted"))
  await Promise.resolve()
  assert.equal(session.state.audioStatus, "failed")
  assert.match(session.state.audioError, /output interrupted/)
  session.continueSilently()
  for (const key of "o!") session.attempt(key)
  assert.equal(session.state.mistakes, 1)
  assert.equal(session.state.attempts, 3)
  assert.equal(session.state.phase, "results")
})

test("an interrupted audio device visibly fails without losing input, and a superseded device failure is ignored", async () => {
  const { session } = setup()
  const audio = recordingAudio()
  let deviceFailed
  audio.activate = (onFailure) => {
    deviceFailed = onFailure
  }
  await session.start("I go!", audio)
  session.attempt("I")
  deviceFailed(new Error("Device interrupted"))
  assert.equal(session.state.audioStatus, "failed")
  assert.equal(session.state.typed, "I")
  const stale = deviceFailed
  await session.retryAudio()
  stale(new Error("Old device"))
  assert.equal(session.state.audioStatus, "ready")
})

test("leaving results invalidates delayed final playback and audio failure from the old run", async () => {
  const { session } = setup()
  const audio = recordingAudio()
  let deviceFailed, ended
  audio.activate = (onFailure) => {
    deviceFailed = onFailure
  }
  const finalClip = Promise.withResolvers()
  audio.play = (clip, onEnd) => {
    audio.events.push(clip)
    ended = onEnd
    return finalClip.promise
  }
  await session.start("I", audio)
  session.attempt("I")
  assert.equal(session.state.phase, "results")
  const stale = deviceFailed
  await session.restart()
  stale(new Error("Old failure"))
  ended()
  finalClip.reject(new Error("Old final word"))
  await Promise.resolve()
  assert.deepEqual(audio.events, ["word:I", "stop"])
  assert.equal(session.state.phase, "practice")
  assert.equal(session.state.typed, "")
  assert.equal(session.state.audioStatus, "ready")
})

test("Retry audio reuses the chosen excerpt after activation fails; never preview or accept input before recovery", async () => {
  const { session } = setup()
  const audio = recordingAudio()
  const ready = audio.activate
  audio.activate = () => Promise.reject(new Error("Activation blocked"))
  await session.start("I!", audio)
  assert.equal(session.state.phase, "chooser")
  assert.equal(session.state.audioStatus, "failed")
  audio.activate = ready
  await session.retryAudio()
  assert.equal(session.state.phase, "practice")
  assert.equal(session.state.target, "I!")
  assert.equal(session.state.typed, "")
  assert.deepEqual(audio.events, ["activate"])
  session.setMuted(true)
  await session.retryAudio()
  assert.equal(session.state.audioStatus, "muted")
  session.attempt("I")
  assert.deepEqual(audio.events, ["activate"])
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
    if (action === "restart") afterLeaving.push("activate")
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

test("steady completions connect at a clip boundary only after both words are eligible", async () => {
  const { session, advance } = setup()
  const audio = recordingAudio()
  await session.start("I can go, very far.", audio)
  for (const key of "I can go") {
    advance(80)
    session.attempt(key)
  }
  assert.deepEqual(audio.events, ["activate", "word:I"])
  audio.completions.at(-1)()
  assert.deepEqual(audio.events, ["activate", "word:I", "pair:can go"])
  for (const key of ", very f") session.attempt(key)
  audio.completions.at(-1)()
  assert.equal(audio.events.at(-1), "word:very")
})

test("three waiting words raise the next clip to 1.1x without speaking ahead", async () => {
  const { session } = setup()
  const audio = recordingAudio()
  await session.start("One two three four five.", audio)
  for (const key of "One two three four f") session.attempt(key)
  audio.completions.at(-1)()
  audio.completions.at(-1)()
  assert.deepEqual(audio.events, [
    "activate",
    "word:One",
    "pair:two three",
    "word:four",
  ])
  assert.deepEqual(audio.rates, [1, 1.1, 1])
})

for (const [burst, nearCursor] of [
  ["A B C, D E", "pair:D E"],
  ["A B C D E", "word:E"],
  ["A B C D; E", "word:E"],
]) {
  test(`overflow skips stale words after '${burst}', preferring a nearby punctuation break`, async () => {
    const { session } = setup()
    const audio = recordingAudio()
    await session.start(burst + " F!", audio)
    for (const key of burst) session.attempt(key)
    audio.completions.at(-1)()
    audio.completions.at(-1)()
    assert.deepEqual(audio.events, ["activate", "word:A", nearCursor])
  })
}

test("a cue during catch-up drops interrupted and queued words; an erroneous word cannot join the resumed pair", async () => {
  const { session } = setup()
  const audio = recordingAudio()
  await session.start("A B C D Elm F G!", audio)
  for (const key of "A B C D") session.attempt(key)
  audio.completions.at(-1)()
  for (const key of " Xlm F G") session.attempt(key)
  const beforeResume = ["activate", "word:A", "pair:B C", "stop", "cue:doh"]
  audio.completions[1]()
  assert.deepEqual(audio.events, beforeResume)
  audio.completions.at(-1)()
  assert.deepEqual(audio.events, [...beforeResume, "pair:F G"])
})

test("results cut off earlier narration even when the last word has the same text, and play only the final position", async () => {
  const { session, advance } = setup()
  const audio = recordingAudio()
  await session.start("Go and go Go.", audio)
  session.attempt("G")
  session.attempt("o")
  advance(2100)
  for (const key of " and go Go.") session.attempt(key)
  assert.deepEqual(session.state.results, { elapsedMs: 2100, accuracy: 1 })
  const expected = ["activate", "word:Go", "stop", "word:Go"]
  assert.deepEqual(audio.events, expected)
  for (const ended of audio.completions) ended()
  assert.deepEqual(audio.events, expected)
})

test("results during the latest cue permit only the final word, never a queue drain or an erroneous substitute", async () => {
  for (const [ending, finalEvents] of [
    ["End!", ["word:End"]],
    ["Xnd!", []],
  ]) {
    const { session } = setup()
    const audio = recordingAudio()
    await session.start("I Go On End!", audio)
    for (const key of "X Go On " + ending) session.attempt(key)
    assert.equal(session.state.phase, "results")
    const duringCue =
      ending === "End!"
        ? ["activate", "cue:doh"]
        : ["activate", "cue:doh", "stop", "cue:doh"]
    assert.deepEqual(audio.events, duringCue)
    audio.completions.at(-1)()
    audio.completions.at(-1)()
    assert.deepEqual(audio.events, [...duringCue, ...finalEvents])
  }
})

for (const action of ["mute", "restart", "exit", "new session"]) {
  test(`${action} from results cancels final speech, both waiting behind a cue and already playing`, async () => {
    for (const waiting of [true, false]) {
      const { session } = setup()
      const audio = recordingAudio()
      await session.start("I go", audio)
      for (const key of "X go") session.attempt(key)
      if (!waiting) audio.completions.at(-1)()
      assert.equal(session.state.phase, "results")
      const before = [...audio.events]
      if (action === "mute") session.setMuted(true)
      if (action === "restart") await session.restart()
      if (action === "exit") session.exit()
      if (action === "new session") await session.start("New", recordingAudio())
      for (const ended of audio.completions) ended()
      assert.deepEqual(audio.events, [
        ...before,
        "stop",
        ...(action === "restart" ? ["activate"] : []),
      ])
    }
  })
}

test("the final pair can finish across results without replaying the last word", async () => {
  const { session } = setup()
  const audio = recordingAudio()
  await session.start("I can go.", audio)
  for (const key of "I can go") session.attempt(key)
  audio.completions.at(-1)()
  session.attempt(".")
  audio.completions.at(-1)()
  assert.equal(session.state.phase, "results")
  assert.deepEqual(audio.events, ["activate", "word:I", "pair:can go"])
})
