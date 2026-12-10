import assert from "node:assert/strict"
import test from "node:test"
import { PracticeSession } from "../lib/practice/practice-session.ts"

function setup() {
  let time = 0
  const played = []
  const session = new PracticeSession({
    now: () => time,
    audio: { play: (clip) => played.push(clip) },
  })
  return {
    session,
    played,
    advance: (ms) => {
      time += ms
    },
  }
}

test("the chooser waits for an explicit Start and never previews the target", () => {
  const { session, played } = setup()
  assert.equal(session.state.phase, "chooser")
  session.start("Go!")
  assert.equal(session.state.phase, "practice")
  assert.equal(session.state.target, "Go!")
  assert.equal(session.state.typed, "")
  assert.deepEqual(played, [])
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
  const { session, advance, played } = setup()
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
  assert.deepEqual(played, [])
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
