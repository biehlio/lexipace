import assert from "node:assert/strict"
import { test } from "node:test"
import { PracticeSession } from "../lib/practice/practice-session.ts"

function player() {
  const plays = []
  return {
    plays,
    supportsReadback: () => true,
    activate() {},
    stop() {},
    dispose() {},
    play(key, ended, rate) {
      plays.push({ key, ended, rate })
    },
  }
}

test("explicit late activation skips the current sentence and all backlog, including after backspace", async () => {
  const audio = player()
  let release
  audio.activate = () =>
    new Promise((resolve) => {
      release = resolve
    })
  const session = new PracticeSession({ now: () => 10 })
  session.setReadbackThreshold(1)
  const pending = session.start("Old words. New words. Last words.", audio, {})
  for (const key of "Old") session.attempt(key)
  release()
  await pending
  assert.equal(session.state.audioStatus, "muted")
  assert.equal(session.state.typed, "Old")
  audio.activate = () => {}
  await session.setMuted(false)
  assert.equal(session.state.narrationActivation, "next-sentence")
  assert.deepEqual(audio.plays, [])
  session.backspace()
  for (const key of "d words. ") session.attempt(key)
  assert.deepEqual(audio.plays, [], "no skipped word or sentence is spoken")
  for (const key of "New") session.attempt(key)
  assert.deepEqual(
    audio.plays.map((p) => p.key),
    ["word:New"]
  )
  audio.plays.at(-1).ended()
  for (const key of " words.") session.attempt(key)
  for (let i = 0; i < 3 && audio.plays.at(-1)?.key !== "sentence:11"; i++)
    audio.plays.at(-1).ended()
  assert.equal(audio.plays.at(-1).key, "sentence:11")
  assert.equal(
    audio.plays.every((p) => p.rate === 1),
    true
  )
  assert.equal(session.state.typed, "Old words. New words.")
})

test("final-sentence activation defers to the next passage without resetting input or speaking", async () => {
  const audio = player()
  const session = new PracticeSession({ now: () => 0 })
  await session.start("Only sentence.", audio, {})
  session.setMuted(true)
  for (const key of "Only") session.attempt(key)
  await session.setMuted(false)
  assert.equal(session.state.narrationActivation, "next-passage")
  assert.equal(session.state.audioStatus, "muted")
  assert.equal(session.state.typed, "Only")
  assert.deepEqual(audio.plays, [])
  for (const key of " sentence.") session.attempt(key)
  assert.deepEqual(audio.plays, [])
  const next = player()
  await session.start("New passage.", next, {})
  assert.equal(session.state.audioStatus, "ready")
  assert.deepEqual(next.plays, [])
})

test("modern Continue silently retains a restartable narration choice, and explicit recovery preserves the attempt", async () => {
  const audio = player()
  let failed = true,
    activations = 0,
    disposals = 0
  audio.activate = () => {
    activations++
    if (failed) throw new Error("Synthetic preparation paused")
  }
  audio.dispose = () => {
    disposals++
  }
  const session = new PracticeSession({ now: () => 42 })
  await session.start("Old words. New words.", audio, {})
  session.attempt("O")
  session.continueSilently()
  assert.equal(session.state.audioStatus, "muted")
  assert.equal(session.state.typed, "O")
  const { attempts, mistakes } = session.state
  failed = false
  await session.setMuted(false)
  assert.equal(activations, 2)
  assert.ok(disposals >= 1)
  assert.equal(session.state.narrationActivation, "next-sentence")
  assert.equal(session.state.attempts, attempts)
  assert.equal(session.state.mistakes, mistakes)
  assert.deepEqual(audio.plays, [])
})
