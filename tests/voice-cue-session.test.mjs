import assert from "node:assert/strict"
import { test } from "node:test"
import { PracticeSession } from "../lib/practice/practice-session.ts"

function audio(keys) {
  const played = []
  return {
    played,
    cueKeys: () => keys,
    supportsReadback: () => true,
    activate() {},
    play(key, ended, rate, offset) {
      played.push({ key, ended, rate, offset })
    },
    stop() {},
    dispose() {},
  }
}

for (const control of ["mute", "failure", "continue silently"]) {
  test(`narration ${control} clears readback without cutting off an independent cue`, async () => {
    const narration = audio()
    narration.position = () => 0.4
    let failNarration
    narration.activate = (onFailure) => {
      failNarration = onFailure
    }
    const cues = audio(["cue:uh", "cue:ah"])
    let cueStops = 0
    cues.stop = () => cueStops++
    const session = new PracticeSession({ now: () => 0, random: () => 0 })
    session.setReadbackThreshold(1)
    await session.start("Go. Now!", narration, { cues })
    for (const key of "Go.") session.attempt(key)
    narration.played[0].ended()
    assert.equal(narration.played.at(-1).key, "sentence:0")
    const obsoleteSentence = narration.played.at(-1).ended
    session.attempt("x")
    assert.equal(session.state.reading, true)
    assert.equal(cues.played.at(-1).key, "cue:uh")
    const cueEnded = cues.played.at(-1).ended

    if (control === "mute") session.setMuted(true)
    if (control === "failure") failNarration(new Error("narration device lost"))
    if (control === "continue silently") session.continueSilently()

    assert.equal(cueStops, 0, "narration-only controls must let the cue finish")
    assert.equal(session.state.reading, false)
    assert.equal(session.state.cueStatus, "ready")
    assert.equal(session.state.typed, "Go.x")
    obsoleteSentence()
    cueEnded()
    assert.equal(
      narration.played.length,
      2,
      "cancelled readback must not resume"
    )
    session.backspace()
    session.attempt("x")
    assert.equal(cues.played.at(-1).key, "cue:ah")
    cueEnded()
    session.exit()
    assert.equal(cueStops, 1, "whole-session exit still stops the current cue")
    cues.played.at(-1).ended()
    assert.equal(session.state.phase, "chooser")
    assert.equal(narration.played.length, 2)
  })
}

test("matching cues work with narration off, randomize without repeats, and mute independently", async () => {
  const cues = audio([
    "cue:uh",
    "cue:ah",
    "cue:eh",
    "cue:oo",
    "cue:ik",
    "cue:ut",
    "cue:ep",
    "cue:op",
    "cue:oi",
  ])
  const narration = audio()
  const session = new PracticeSession({ now: () => 0, random: () => 0 })
  await session.start("Go now.", narration, { cues })
  session.setMuted(true)
  session.attempt("x")
  session.backspace()
  session.attempt("x")
  assert.deepEqual(
    cues.played.map((p) => p.key),
    ["cue:uh", "cue:ah"]
  )
  assert.equal(narration.played.length, 0)
  session.setCuesMuted(true)
  session.backspace()
  session.attempt("x")
  assert.equal(cues.played.length, 2)
  session.restart()
  session.setMuted(false)
  await Promise.resolve()
  session.attempt("G")
  session.attempt("o")
  assert.equal(narration.played.at(-1).key, "word:Go")
  assert.equal(narration.played.at(-1).rate, 1)
  assert.equal(session.state.mistakes, 0)
})

test("independent cues interrupt/resume sentence readback and ignore obsolete completions", async () => {
  const narration = audio()
  narration.position = () => 0.4
  const cues = audio(["cue:uh", "cue:ah"])
  const session = new PracticeSession({ now: () => 0, random: () => 0 })
  session.setReadbackThreshold(1)
  await session.start("Go. Now!", narration, { cues })
  for (const key of "Go.") session.attempt(key)
  narration.played[0].ended()
  assert.equal(narration.played.at(-1).key, "sentence:0")
  const obsoleteSentence = narration.played.at(-1).ended
  session.attempt("x")
  assert.equal(cues.played.at(-1).key, "cue:uh")
  const obsoleteCue = cues.played.at(-1).ended
  session.backspace()
  session.attempt("x")
  obsoleteSentence()
  obsoleteCue()
  assert.equal(narration.played.length, 2)
  cues.played.at(-1).ended()
  assert.equal(narration.played.at(-1).key, "sentence:0")
  assert.equal(narration.played.at(-1).offset, 0.4)
  session.exit()
  narration.played.at(-1).ended()
  assert.equal(session.state.phase, "chooser")
})

test("late cue activation/failure cannot alter the next passage; preparing narration never blocks matching cues", async () => {
  let activate, fail
  const stale = audio(["cue:uh", "cue:ah"])
  stale.activate = (onFailure) => {
    fail = onFailure
    return new Promise((resolve) => {
      activate = resolve
    })
  }
  const session = new PracticeSession({ now: () => 0 })
  const old = session.start("Old passage.", undefined, { cues: stale })
  const current = audio(["cue:uh", "cue:ah"])
  const loading = audio()
  let release
  loading.activate = () =>
    new Promise((resolve) => {
      release = resolve
    })
  const next = session.start("New passage.", loading, { cues: current })
  await Promise.resolve()
  assert.equal(session.state.audioStatus, "loading")
  session.attempt("x")
  assert.equal(current.played.length, 1)
  activate()
  fail(new Error("obsolete"))
  await old
  assert.equal(session.state.cueStatus, "ready")
  assert.equal(session.state.typed, "x")
  release()
  await next
  assert.equal(session.state.audioStatus, "muted")
  assert.equal(session.state.narrationDeferred, true)
})

test("a cue-device failure cannot start queued narration over an active sentence", async () => {
  let fail
  const cues = audio(["cue:uh", "cue:ah"])
  cues.activate = (onFailure) => {
    fail = onFailure
  }
  const narration = audio()
  const session = new PracticeSession({ now: () => 0 })
  session.setReadbackThreshold(1)
  await session.start("Go. Now!", narration, { cues })
  for (const key of "Go.") session.attempt(key)
  narration.played[0].ended()
  for (const key of " Now!") session.attempt(key)
  assert.equal(narration.played.length, 2)
  fail(new Error("cue device interrupted"))
  assert.equal(narration.played.length, 2)
  assert.equal(session.state.cueStatus, "failed")
})

test("modern narration becoming ready after an attempted character stays off until explicit final-sentence deferral", async () => {
  let release
  const narration = audio()
  narration.activate = () =>
    new Promise((resolve) => {
      release = resolve
    })
  const cues = audio(["cue:uh", "cue:ah"])
  const session = new PracticeSession({ now: () => 0 })
  const pending = session.start("Go now.", narration, { cues })
  await Promise.resolve()
  session.attempt("x")
  release()
  await pending
  assert.equal(session.state.audioStatus, "muted")
  assert.equal(session.state.narrationDeferred, true)
  assert.equal(session.state.typed, "x")
  session.attempt("x")
  assert.equal(cues.played.length, 2)
  assert.equal(narration.played.length, 0)
  narration.activate = () => {}
  await session.setMuted(false)
  assert.equal(session.state.audioStatus, "muted")
  assert.equal(session.state.narrationActivation, "next-passage")
  const next = audio()
  await session.start("New passage.", next, {
    cues: audio(["cue:uh", "cue:ah"]),
  })
  assert.equal(session.state.audioStatus, "ready")
})

test("explicit narration-off wins over an initial decode even before input, while ignored keys do not defer readiness", async () => {
  const session = new PracticeSession({ now: () => 0 })
  let release
  const narration = audio()
  narration.activate = () =>
    new Promise((resolve) => {
      release = resolve
    })
  const pending = session.start("Go!", narration, {
    cues: audio(["cue:uh", "cue:ah"]),
  })
  session.setMuted(true)
  release()
  await pending
  assert.equal(session.state.audioStatus, "muted")
  assert.equal(session.state.narrationDeferred, false)
  const second = session.start("Go!", narration, {
    cues: audio(["cue:uh", "cue:ah"]),
  })
  await second
  assert.equal(session.state.audioStatus, "muted")
  const activation = session.setMuted(false)
  session.backspace()
  session.attempt("Enter")
  release()
  await activation
  assert.equal(session.state.attempts, 0)
  assert.equal(session.state.audioStatus, "ready")
})
