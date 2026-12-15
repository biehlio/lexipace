import assert from "node:assert/strict"
import { test } from "node:test"
import { createServer } from "node:http"
import { once } from "node:events"
import { createHash } from "node:crypto"
import {
  loadPassageAudio,
  loadCueBank,
} from "../lib/practice/hosted-passage.ts"
import { tone, voiceEdition } from "./browser/hosted-fixture.mjs"
import { loadHostedEdition } from "../lib/practice/hosted-edition.ts"

const identity = {
  voice: "af_bella",
  profileId: "synthetic-profile-1",
  cueBankId: "synthetic-bella-1",
}
const bytes = tone(0.1)
const recording = {
  audio: bytes.toString("base64"),
  sha256: createHash("sha256").update(bytes).digest("hex"),
}
const cues = ["Uh!", "Ah!", "Eh!", "Oo!", "Ik!", "Ut!", "Ep!", "Op!", "Oi!"]

test("versioned hosted narration and reusable banks validate exact identities, nine cues and hashes without legacy receipts", async () => {
  const pack = {
    version: 3,
    ...identity,
    target: "Go!",
    words: [{ start: 0, end: 2, text: "Go" }],
    clips: { "word:Go": recording, "sentence:0": recording },
  }
  const bank = {
    version: 1,
    ...identity,
    cues: cues.map((text) => ({ text, ...recording })),
  }
  let body = pack
  const server = createServer((_req, res) =>
    res.end(JSON.stringify(body))
  ).listen(0, "127.0.0.1")
  await once(server, "listening")
  const url = `http://127.0.0.1:${server.address().port}/asset`
  try {
    assert.deepEqual(await loadPassageAudio(url, "Go!", undefined, identity), {
      "word:Go": recording.audio,
      "sentence:0": recording.audio,
    })
    body = { ...pack, voice: "am_michael" }
    await assert.rejects(
      loadPassageAudio(url, "Go!", undefined, identity),
      /identity/
    )
    body = { ...pack, profileId: "old-profile" }
    await assert.rejects(
      loadPassageAudio(url, "Go!", undefined, identity),
      /identity/
    )
    body = { ...pack, clips: { ...pack.clips, "cue:doh": recording } }
    await assert.rejects(
      loadPassageAudio(url, "Go!", undefined, identity),
      /recordings/
    )
    body = bank
    const loaded = await loadCueBank(url, identity)
    assert.deepEqual(Object.keys(loaded), [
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
    body = { ...bank, cueBankId: "other-bank" }
    await assert.rejects(loadCueBank(url, identity), /identity/)
    body = { ...bank, version: 2 }
    await assert.rejects(loadCueBank(url, identity), /version/)
    body = { ...bank, cues: bank.cues.slice(1) }
    await assert.rejects(loadCueBank(url, identity), /nine cues/)
    body = {
      ...bank,
      cues: bank.cues.map((cue, i) => (i ? cue : { ...cue, text: "Doh!" })),
    }
    await assert.rejects(loadCueBank(url, identity), /nine cues/)
    body = {
      ...bank,
      cues: bank.cues.map((cue, i) =>
        i ? cue : { ...cue, sha256: "0".repeat(64) }
      ),
    }
    await assert.rejects(loadCueBank(url, identity), /checksum/)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test("hosted catalog separates text, profiles and independently absent narration/banks", async () => {
  const fixture = structuredClone(voiceEdition)
  fixture.chapters[0].passages[0].audio = {}
  delete fixture.voices[0].cueBankUrl
  let body = fixture
  const server = createServer((_req, res) =>
    res.end(JSON.stringify(body))
  ).listen(0, "127.0.0.1")
  await once(server, "listening")
  const url = `http://127.0.0.1:${server.address().port}/edition.json`
  try {
    const loaded = await loadHostedEdition(url)
    assert.equal(loaded.version, 2)
    assert.equal(loaded.id, "synthetic-voices-1")
    assert.deepEqual(loaded.chapters[0].passages[0].audio, {})
    assert.equal(loaded.voices[0].cueBankUrl, undefined)
    assert.equal(
      loaded.voices[1].cueBankUrl,
      new URL("banks/am_michael.json", url).href
    )
    body = {
      ...fixture,
      voices: fixture.voices.map((p, i) =>
        i ? p : { ...p, voice: "af_heart" }
      ),
    }
    await assert.rejects(loadHostedEdition(url), /Invalid hosted edition/)
    body = {
      ...fixture,
      voices: fixture.voices.map((p, i) => (i ? p : { ...p, version: 2 })),
    }
    await assert.rejects(loadHostedEdition(url), /Invalid hosted edition/)
    body = {
      ...fixture,
      voices: fixture.voices.map((p, i) =>
        i ? p : { ...p, settings: { ...p.settings, channels: 2 } }
      ),
    }
    await assert.rejects(loadHostedEdition(url), /Invalid hosted edition/)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
