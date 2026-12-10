import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import test from "node:test"
import { PracticeSession } from "../lib/practice/practice-session.ts"
import { excerpts } from "../lib/practice/excerpt.ts"

// Digests of the independently normalized source passages documented in README.
const editions = [
  [
    "oz",
    "The Wonderful Wizard of Oz",
    "L. Frank Baum",
    55,
    "7c599f0249de01315d6e90284f22e2a91bba5257da012311e8bdddc9fb313928",
  ],
  [
    "alice",
    "Alice's Adventures in Wonderland",
    "Lewis Carroll",
    11,
    "32367aab39f6ce26287b741186fde647c6e5ab7cd8d762f9fda0afd57de10e54",
  ],
  [
    "time-machine",
    "The Time Machine",
    "H. G. Wells",
    35,
    "02e1ba9b5f92bc1ab5a83ab70e3b4d615f0e88bcdb84fea5a79a52b2309e43fd",
  ],
]

test("the chooser offers three credited targets matching the verified US public-domain editions", () => {
  assert.equal(excerpts.length, editions.length)
  for (const [id, title, author, number, digest] of editions) {
    const excerpt = excerpts.find((entry) => entry.id === id)
    assert.equal(excerpt.title, title)
    assert.equal(excerpt.author, author)
    assert.equal(excerpt.source, `https://www.gutenberg.org/ebooks/${number}`)
    assert.match(excerpt.sourceLabel, /Chapter I:/)
    assert.equal(excerpt.rights, "Public domain in the USA.")
    assert.equal(
      createHash("sha256").update(excerpt.text).digest("hex"),
      digest
    )
    assert.match(excerpt.text, /^[!-~]+(?: [!-~]+)*$/)
    const count = excerpt.text.split(" ").length
    assert.ok(count >= 60 && count <= 100)
  }
})

test("each selected excerpt starts without preview, narrates its own words, finishes and retries", async () => {
  let time = 0
  let pause
  const session = new PracticeSession({
    now: () => time,
    schedule(delay, callback) {
      pause = () => {
        time += delay
        callback()
      }
      return () => {
        pause = undefined
      }
    },
  })
  for (const excerpt of excerpts) {
    const played = []
    let endClip
    await session.start(excerpt.text, {
      activate() {},
      stop() {},
      play(key, ended) {
        played.push(key)
        endClip = ended
      },
    })
    assert.deepEqual(played, [])
    const [first, ...rest] = excerpt.text
    session.attempt(first)
    pause()
    assert.deepEqual(played, [`prefix:${first}`])
    endClip()
    for (const character of rest) {
      session.attempt(character)
      endClip?.()
      endClip = undefined
    }
    assert.equal(session.state.typed, excerpt.text)
    assert.equal(session.state.phase, "results")
    assert.equal(session.state.results.accuracy, 1)
    assert.deepEqual(
      played.slice(1),
      excerpt.text
        .split(" ")
        .map((token) => `word:${token.replace(/[.,;()]/g, "")}`)
    )
    session.restart()
    assert.equal(session.state.target, excerpt.text)
    assert.equal(session.state.typed, "")
    session.exit()
    assert.equal(session.state.phase, "chooser")
  }
})
