import assert from "node:assert/strict"
import { test } from "node:test"
import { createServer } from "node:http"
import { once } from "node:events"
import { loadPassageAudio } from "../lib/practice/hosted-passage.ts"

const target = "Go!"
const pack = {
  version: 2,
  target,
  words: [{ start: 0, end: 2, text: "Go" }],
  clips: {
    "word:Go": "YQ==",
    "cue:doh": "Yg==",
    "cue:oops": "Yw==",
    "cue:whoops": "ZA==",
    "sentence:0": "Zg==",
  },
}

test("a hosted passage supplies only exact-text, complete readback audio", async () => {
  let body = pack
  const server = createServer((_req, res) => {
    res.setHeader("Content-Type", "application/json")
    res.end(JSON.stringify(body))
  }).listen(0, "127.0.0.1")
  await once(server, "listening")
  try {
    const url = `http://127.0.0.1:${server.address().port}/alice/v1/passage.json`
    assert.deepEqual(await loadPassageAudio(url, target), pack.clips)
    body = { ...pack, target: "No!" }
    await assert.rejects(loadPassageAudio(url, target), /match/)
    body = { ...pack, clips: { ...pack.clips, "sentence:0": undefined } }
    await assert.rejects(
      loadPassageAudio(url, target),
      /Missing audio: sentence:0/
    )
    body = { ...pack, version: 1 }
    await assert.rejects(loadPassageAudio(url, target), /readback/)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
