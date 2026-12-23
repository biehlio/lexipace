import assert from "node:assert/strict"
import { test } from "node:test"
import { loadHostedEdition } from "../lib/practice/hosted-edition.ts"
import {
  loadCueBank,
  loadPassageAudio,
} from "../lib/practice/hosted-passage.ts"
import { voiceIdentity } from "./browser/hosted-fixture.mjs"

test("shared loaders omit credentials unless explicitly loading same-origin private review data", async (t) => {
  const origin = "https://reader.invalid"
  Object.defineProperty(globalThis, "location", {
    configurable: true,
    value: new URL(origin),
  })
  t.after(() => {
    delete globalThis.location
  })
  const requests = []
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({ url, ...options })
    return new Response(null, { status: 404 })
  })
  const identity = voiceIdentity("af_bella")
  for (const load of [
    (url, preview) => loadHostedEdition(url, undefined, preview),
    (url, preview) => loadCueBank(url, identity, undefined, preview),
    (url, preview) => loadPassageAudio(url, "Go", undefined, identity, preview),
  ]) {
    await assert.rejects(
      load(`${origin}/private-review/fixture.json`),
      /HTTP 404/
    )
    assert.equal(requests.pop().credentials, "omit")
    await assert.rejects(
      load(`${origin}/private-review/fixture.json`, true),
      /HTTP 404/
    )
    const request = requests.pop()
    assert.equal(request.credentials, "same-origin")
    assert.equal(request.redirect, "error")
    for (const url of [
      "https://other.invalid/private-review/fixture.json",
      `${origin}/unrelated.json`,
    ])
      await assert.rejects(load(url, true), /private review URL/i)
    assert.deepEqual(requests, [])
  }
})
