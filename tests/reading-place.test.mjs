import assert from "node:assert/strict"
import { test } from "node:test"
import editionFixture from "./fixtures/hosted-edition.json" with { type: "json" }
import {
  loadReadingPlace,
  saveReadingPlace,
} from "../lib/practice/reading-place.ts"

function memory() {
  const values = new Map()
  return () => ({
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  })
}

test("reading place is scoped by edition ID, not manifest version or asset URLs", () => {
  const storage = memory()
  saveReadingPlace(editionFixture, "rest", storage)
  const otherEdition = { ...editionFixture, id: "another-edition" }
  assert.equal(loadReadingPlace(otherEdition, storage).passage.id, "go")
  saveReadingPlace(otherEdition, "end", storage)
  assert.equal(loadReadingPlace(editionFixture, storage).passage.id, "rest")
  assert.equal(loadReadingPlace(otherEdition, storage).passage.id, "end")
})

test("a stable passage moved to another chapter still identifies the reading place", () => {
  const storage = memory()
  saveReadingPlace(editionFixture, "rest", storage)
  const corrected = structuredClone(editionFixture)
  const [rest] = corrected.chapters[0].passages.splice(1, 1)
  corrected.chapters[2].passages.push(rest)
  assert.deepEqual(loadReadingPlace(corrected, storage), { passage: rest })
})

test("a removed passage uses the start of its saved chapter, never an ordinal guess", () => {
  const storage = memory()
  const edition = structuredClone(editionFixture)
  edition.chapters[1].passages.push({
    id: "moon",
    text: "Moon rises.",
    audioUrl: "moon.json",
  })
  saveReadingPlace(edition, "moon", storage)
  const place = loadReadingPlace(editionFixture, storage)
  assert.equal(place.passage.id, "stars")
  assert.match(place.note, /start of your last chapter/)
})

test("a removed chapter falls back to the edition start with an accurate explanation", () => {
  const storage = memory()
  saveReadingPlace(editionFixture, "stars", storage)
  const corrected = structuredClone(editionFixture)
  corrected.chapters.splice(1, 1)
  const place = loadReadingPlace(corrected, storage)
  assert.equal(place.passage.id, "go")
  assert.match(
    place.note,
    /saved chapter is no longer available.*start of this edition/
  )
})

test("malformed or unsupported saved data is treated as a new reader without a correction note", () => {
  for (const value of [
    null,
    "{",
    "null",
    "[]",
    '"rest"',
    '{"version":2,"chapterId":"ending","passageId":"end"}',
    '{"version":1,"chapterId":"ending"}',
    '{"version":1,"chapterId":"","passageId":""}',
    '{"version":1,"chapterId":12,"passageId":"end"}',
  ]) {
    const storage = () => ({ getItem: () => value, setItem: () => {} })
    assert.deepEqual(
      loadReadingPlace(editionFixture, storage),
      {
        passage: editionFixture.chapters[0].passages[0],
      },
      String(value)
    )
  }
})

test("blocked storage access and failed reads or writes never interrupt practice", () => {
  for (const storage of [
    () => {
      throw new Error("SecurityError")
    },
    () => ({
      getItem() {
        throw new Error("blocked")
      },
      setItem() {
        throw new Error("QuotaExceededError")
      },
    }),
  ]) {
    assert.doesNotThrow(() => saveReadingPlace(editionFixture, "rest", storage))
    assert.equal(loadReadingPlace(editionFixture, storage).passage.id, "go")
  }
})
