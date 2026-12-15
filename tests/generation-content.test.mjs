import assert from "node:assert/strict"
import { test } from "node:test"
import { requiredRecordings } from "../lib/practice/prepared-audio-pack.ts"
import { wordIndex } from "../lib/practice/word-index.ts"
import { hash, validatePack, waveFromPcm } from "../worker/content.mjs"

const profile = {
  voice: "af_bella",
  profileId: "synthetic-duration-profile",
  cueBankId: "synthetic-duration-bank",
}
const metadata = { encoding: "pcm_s16le", sampleRate: 24000, channels: 1 }
const sentence = "The quick brown fox jumps over the lazy dog."
async function packWithSentenceDuration(target, seconds) {
  const words = wordIndex(target)
  const clips = {}
  for (const [key] of requiredRecordings(target, words, 3)) {
    const duration = key.startsWith("sentence:") ? seconds : 0.1
    const pcm = Buffer.alloc(Math.round(duration * 24000) * 2)
    for (let i = 0; i < pcm.length / 2; i++)
      pcm.writeInt16LE(Math.round(1200 * Math.sin(i / 20)), i * 2)
    const bytes = waveFromPcm(pcm, metadata)
    clips[key] = { audio: bytes.toString("base64"), sha256: await hash(bytes) }
  }
  return { version: 3, ...profile, target, words, clips }
}

for (const [target, seconds] of [
  ["Uh!", 0.02],
  ["Go", 0.08],
  ["Go go.", 0.15],
  [sentence, 0.64],
  [sentence, 2.5],
]) {
  test(`strict pack accepts non-silent ${seconds}s synthetic PCM for ${JSON.stringify(target)}`, async () => {
    const pack = await packWithSentenceDuration(target, seconds)
    const validated = await validatePack(pack, { text: target }, profile)
    assert.equal(JSON.parse(validated.body).target, target)
  })
}
for (const seconds of [0.02, 0.639]) {
  test(`strict pack rejects a correctly hashed ${seconds}s truncated sentence`, async () => {
    const pack = await packWithSentenceDuration(sentence, seconds)
    await assert.rejects(
      validatePack(pack, { text: sentence }, profile),
      /Implausible duration/
    )
  })
}

test("strict exact-text and word-offset failures carry quality classification and original validation cause", async () => {
  const pack = await packWithSentenceDuration("Go go.", 0.15)
  for (const invalid of [
    { ...pack, target: "Different text." },
    {
      ...pack,
      words: [{ start: 1, end: 2, text: "Go" }, ...pack.words.slice(1)],
    },
  ]) {
    await assert.rejects(
      validatePack(invalid, { text: "Go go." }, profile),
      (error) => {
        assert.equal(error.qualityCheck, true)
        assert.ok(error.cause instanceof Error)
        assert.match(error.cause.message, /Audio pack/)
        return true
      }
    )
  }
})
