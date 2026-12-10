// Opt-in integration checks against freshly rendered private packs (npm run verify:audio).
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { excerpts } from "../../lib/practice/excerpt.ts"
import { validateAudioPack } from "../../lib/practice/prepared-audio-pack.ts"
import { verifyRecordings } from "../../scripts/verify-recordings.mjs"

for (const [index, excerpt] of excerpts.entries()) {
  test(`verify ${excerpt.id}: coverage, non-silent recordings and rejection of mismatched preparation`, (t) => {
    const path = `.private-audio/${excerpt.id}.lexipace-audio.json`
    const pack = JSON.parse(readFileSync(path, "utf8"))
    const clips = validateAudioPack(pack, excerpt.text)
    verifyRecordings(clips)
    t.diagnostic(
      `${pack.words.length} word positions, ${Object.keys(clips).length} playable clips`
    )

    const other = excerpts[(index + 1) % excerpts.length]
    assert.throws(
      () => validateAudioPack(pack, other.text),
      /displayed excerpt/
    )
    assert.throws(
      () => validateAudioPack(pack, excerpt.text + "."),
      /displayed excerpt/
    )
    const words = [...pack.words]
    words[0] = { ...words[0], end: words[0].end - 1 }
    assert.throws(
      () => validateAudioPack({ ...pack, words }, excerpt.text),
      /positions/
    )
    const key = {
      oz: "word:farmer's",
      alice: "word:book-shelves",
      "time-machine": "word:after-dinner",
    }[excerpt.id]
    assert.ok(clips[key])
    delete pack.clips[key]
    assert.throws(() => validateAudioPack(pack, excerpt.text), /Missing audio/)
  })
}
