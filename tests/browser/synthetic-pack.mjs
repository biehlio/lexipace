import { excerpts } from "../../lib/practice/excerpt.ts"
import { requiredRecordings } from "../../lib/practice/prepared-audio-pack.ts"
import { wordIndex } from "../../lib/practice/word-index.ts"

// Non-silent PCM for exercising the real decoder/player, not a listening test.
function tone(seconds) {
  const hz = 8000,
    samples = Math.round(seconds * hz)
  const bytes = Buffer.alloc(44 + samples * 2)
  bytes.write("RIFF")
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write("WAVEfmt ", 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(hz, 24)
  bytes.writeUInt32LE(hz * 2, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write("data", 36)
  bytes.writeUInt32LE(samples * 2, 40)
  for (let i = 0; i < samples; i++)
    bytes.writeInt16LE(
      Math.round(120 * Math.sin((i * Math.PI) / 20)),
      44 + i * 2
    )
  return bytes.toString("base64")
}

export function syntheticOzUpload() {
  const target = excerpts.find((book) => book.id === "oz").text,
    words = wordIndex(target)
  const short = tone(0.1),
    sentence = tone(1.4)
  const clips = Object.fromEntries(
    [...requiredRecordings(target, words, 2).keys()].map((key) => [
      key,
      key.startsWith("sentence:") ? sentence : short,
    ])
  )
  return {
    name: "synthetic-oz.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ version: 2, target, words, clips })),
  }
}
