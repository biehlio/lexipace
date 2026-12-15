import { generationFetch as fetch } from "./generation-fetch.mjs"
import assert from "node:assert/strict"
import { test } from "node:test"

const base = process.env.PRACTICE_URL
async function request(path, body) {
  return fetch(
    new URL(path, base),
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
  )
}
test("generation HTTP boundary rejects arbitrary text and bulk requests", async () => {
  for (const body of [
    { text: "Buy arbitrary speech" },
    { passages: ["alice"] },
    { passageId: "unknown", voice: "af_bella" },
  ]) {
    const response = await request("/api/generation/prepare", body)
    assert.equal(response.status, 400)
    assert.match(response.headers.get("content-type"), /application\/json/)
  }
})

export async function prepare(
  passageId = "synthetic-repeat",
  voice = "af_bella"
) {
  const response = await request("/api/generation/prepare", {
    passageId,
    voice,
  })
  assert.ok(
    [200, 202].includes(response.status),
    `prepare HTTP ${response.status}: ${await response.clone().text()}`
  )
  return response.json()
}
export async function settled(job) {
  for (let i = 0; i < 200; i++) {
    const response = await request(job.statusUrl)
    assert.equal(response.status, 200)
    const status = await response.json()
    if (status.state !== "preparing") return status
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error("job did not settle")
}
test("two readers join one durable job and reuse a complete private-R2 passage", async () => {
  const [a, b] = await Promise.all([prepare(), prepare()])
  assert.equal(a.id, b.id)
  const ready = await settled(a)
  assert.equal(ready.state, "ready", JSON.stringify(ready))
  assert.match(ready.assetUrl, /\/assets\/[a-f0-9]{64}$/)
  const response = await request(ready.assetUrl)
  assert.equal(response.status, 200)
  const pack = await response.json()
  assert.equal(pack.version, 3)
  assert.equal(pack.target, "Go go. Go go.")
  assert.deepEqual(pack.words, [
    { start: 0, end: 2, text: "Go" },
    { start: 3, end: 5, text: "go" },
    { start: 7, end: 9, text: "Go" },
    { start: 10, end: 12, text: "go" },
  ])
  assert.deepEqual(
    Object.keys(pack.clips).sort(),
    ["pair:Go go", "sentence:0", "sentence:7", "word:Go", "word:go"].sort()
  )
  assert.equal(pack.clips["sentence:0"].sha256, pack.clips["sentence:7"].sha256)
  const observed = await (await request(`/__fixture/jobs/${a.id}`)).json()
  assert.equal(
    observed.dispatches,
    4,
    "exact compatible sentence utterance synthesized once"
  )
  const reused = await prepare()
  assert.equal(reused.id, a.id)
  assert.equal(reused.state, "ready")
  assert.equal(
    (await (await request(`/__fixture/jobs/${a.id}`)).json()).dispatches,
    4
  )
  assert.equal((await request(`/api/generation/staging/${a.id}`)).status, 404)
  assert.equal(
    (await request(`/api/generation/assets/${"0".repeat(64)}`)).status,
    404
  )
})

test("all four exact profiles stay separate; representative existing Alice excerpt uses the same durable path", async () => {
  const identities = new Set()
  for (const voice of ["af_bella", "am_michael", "bf_emma", "bm_george"]) {
    const started = performance.now()
    const ready = await settled(await prepare("alice-excerpt", voice))
    assert.equal(ready.state, "ready", JSON.stringify(ready))
    identities.add(ready.id)
    const response = await request(ready.assetUrl)
    const body = await response.text()
    const pack = JSON.parse(body)
    assert.equal(pack.voice, voice)
    assert.ok(Object.keys(pack.clips).length > 130)
    assert.ok(body.length < 16_000_000)
    console.log(
      JSON.stringify({
        workload: "existing-Alice-excerpt-synthetic-not-speech",
        voice,
        wallMilliseconds: Math.round(performance.now() - started),
        packBytes: body.length,
        recordingKeys: Object.keys(pack.clips).length,
        dispatches: (
          await (await request(`/__fixture/jobs/${ready.id}`)).json()
        ).dispatches,
      })
    )
  }
  assert.equal(identities.size, 4)
})

test("immutable candidate interruption reconciles conditional writes without another provider send", async () => {
  await fetch(new URL("/__fixture/fault", base), {
    method: "POST",
    body: "before-ready",
  })
  const job = await settled(await prepare("synthetic-repeat", "bf_emma"))
  assert.equal(job.state, "reconciliation")
  assert.equal((await request(`/api/generation/assets/${job.id}`)).status, 404)
  const before = await (await request(`/__fixture/jobs/${job.id}`)).json()
  assert.equal(before.dispatches, 4)
  assert.equal(
    (await prepare("synthetic-repeat", "bf_emma")).state,
    "reconciliation"
  )
  await fetch(new URL("/__fixture/fault", base), { method: "POST", body: "" })
  const recovered = await fetch(
    new URL(`/__fixture/reconcile/${job.id}`, base),
    { method: "POST" }
  )
  assert.equal((await recovered.json()).state, "ready")
  const after = await (await request(`/__fixture/jobs/${job.id}`)).json()
  assert.equal(after.dispatches, 4)
  assert.equal(after.ready.reconciled, true)
})

test("provider request contract pins DeepInfra only and disables fallbacks without sending inference", async () => {
  const contract = await (await request("/__fixture/provider-contract")).json()
  assert.deepEqual(contract, {
    model: "hexgrad/kokoro-82m",
    input: "Go",
    voice: "af_bella",
    speed: 1,
    response_format: "pcm",
    provider: { only: ["deepinfra/us"], allow_fallbacks: false },
  })
})
