import { createHash } from "node:crypto"
import { createServer } from "node:http"
import { once } from "node:events"
import { excerpts } from "../../lib/practice/excerpt.ts"
import { requiredRecordings } from "../../lib/practice/prepared-audio-pack.ts"
import { wordIndex } from "../../lib/practice/word-index.ts"

import edition from "../fixtures/hosted-edition.json" with { type: "json" }

export const alice = excerpts.find((book) => book.id === "alice")

// Synthetic non-silent PCM. Decoder/transport evidence only, never speech quality.
export function tone(seconds, hz = 24000, period = 20) {
  const samples = Math.round(seconds * hz)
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
      Math.round(120 * Math.sin((i * Math.PI) / period)),
      44 + i * 2
    )
  return bytes
}

export function hostedPack(target = alice.text) {
  const words = wordIndex(target)
  return {
    version: 2,
    target,
    words,
    clips: Object.fromEntries(
      [...requiredRecordings(target, words, 2).keys()].map((key) => [
        key,
        tone(key.startsWith("sentence:") ? 0.7 : 0.12).toString("base64"),
      ])
    ),
  }
}

const fixtureVoices = ["af_bella", "am_michael", "bf_emma", "bm_george"]
export function voiceIdentity(voice) {
  return {
    voice,
    profileId: `synthetic-${voice}-profile-1`,
    cueBankId: `synthetic-${voice}-bank-1`,
  }
}
export function voicePack(target, voice) {
  const words = wordIndex(target)
  return {
    version: 3,
    ...voiceIdentity(voice),
    target,
    words,
    clips: Object.fromEntries(
      [...requiredRecordings(target, words, 3).keys()].map((key) => [
        key,
        voiceRecording(voice, key.startsWith("sentence:") ? 0.7 : 0.12),
      ])
    ),
  }
}
function voiceRecording(voice, seconds) {
  const bytes = tone(seconds, 24000, 20 + fixtureVoices.indexOf(voice) * 5)
  return {
    audio: bytes.toString("base64"),
    sha256: createHash("sha256").update(bytes).digest("hex"),
  }
}
export function voiceBank(voice) {
  return {
    version: 1,
    ...voiceIdentity(voice),
    cues: ["Uh!", "Ah!", "Eh!", "Oo!", "Ik!", "Ut!", "Ep!", "Op!", "Oi!"].map(
      (text) => ({ text, ...voiceRecording(voice, 0.12) })
    ),
  }
}
export const voiceEdition = {
  ...edition,
  version: 2,
  id: "synthetic-voices-1",
  title: "Synthetic voice book",
  voices: fixtureVoices.map((voice) => ({
    version: 1,
    ...voiceIdentity(voice),
    provider: "synthetic",
    model: "test-tone",
    settings: { speed: 1, format: "pcm_s16le", sampleRate: 24000, channels: 1 },
    cueBankUrl: `banks/${voice}.json`,
  })),
  chapters: edition.chapters.map((chapter) => ({
    ...chapter,
    passages: chapter.passages.map((passage) => ({
      id: passage.id,
      text: passage.text,
      audio: Object.fromEntries(
        fixtureVoices.map((voice) => [
          voice,
          `audio/${voice}/${passage.id}.json`,
        ])
      ),
    })),
  })),
}

export async function serveHostedFixture() {
  const body = JSON.stringify(hostedPack())
  const server = createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*")
    res.setHeader("Cache-Control", "no-store")
    res.setHeader("Content-Type", "application/json")
    if (req.url === "/voices/edition.json") {
      res.end(JSON.stringify(voiceEdition))
      return
    }
    const bankVoice = fixtureVoices.find(
      (voice) => req.url === `/voices/banks/${voice}.json`
    )
    if (bankVoice) {
      res.end(JSON.stringify(voiceBank(bankVoice)))
      return
    }
    for (const voice of fixtureVoices) {
      const passage = voiceEdition.chapters
        .flatMap((c) => c.passages)
        .find((p) => req.url === `/voices/audio/${voice}/${p.id}.json`)
      if (passage) {
        res.end(JSON.stringify(voicePack(passage.text, voice)))
        return
      }
    }
    if (req.url === "/preview/edition.json") {
      res.end(JSON.stringify(edition))
      return
    }
    const passage = edition.chapters
      .flatMap((c) => c.passages)
      .find((p) => req.url === `/preview/${p.audioUrl}`)
    if (passage) {
      res.end(JSON.stringify(hostedPack(passage.text)))
      return
    }
    if (req.url !== "/alice/preview-v1/passage.json") {
      res.writeHead(404).end()
      return
    }
    res.end(body)
  }).listen(0, "127.0.0.1")
  await once(server, "listening")
  return {
    url: `http://127.0.0.1:${server.address().port}/alice/preview-v1/passage.json`,
    editionUrl: `http://127.0.0.1:${server.address().port}/preview/edition.json`,
    voiceEditionUrl: `http://127.0.0.1:${server.address().port}/voices/edition.json`,
    close() {
      server.closeAllConnections()
      server.close()
    },
  }
}
