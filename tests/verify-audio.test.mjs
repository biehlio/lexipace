import assert from "node:assert/strict"
import test from "node:test"
import { verifyRecordings } from "../scripts/verify-recordings.mjs"

// A mono, 22.05 kHz, 16-bit PCM WAV with one nonzero sample.
const wave = Buffer.from(
  "524946462600000057415645666d742010000000010001002256000044ac0000020010006461746102000000ffff",
  "hex"
)

test("preparation rejects silent, truncated, or non-WAV recordings even at valid clip keys", () => {
  const verify = (bytes) =>
    verifyRecordings({ "cue:oops": bytes.toString("base64") })
  verify(wave)
  const silent = Buffer.from(wave)
  silent.writeInt16LE(0, silent.length - 2)
  for (const invalid of [silent, wave.subarray(0, -1), Buffer.from("Oops!")]) {
    assert.throws(() => verify(invalid), /cue:oops/)
  }
})
