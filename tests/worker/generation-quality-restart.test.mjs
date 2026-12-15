import { generationFetch as fetch } from "./generation-fetch.mjs"
import assert from "node:assert/strict"
import { test } from "node:test"
const base = process.env.PRACTICE_URL
const countersByVoice = (counters) =>
  Object.fromEntries(counters.map(({ voice, generated }) => [voice, generated]))
const command = async (body) => {
  const response = await fetch(
    new URL("/api/generation/operator/quality", base),
    {
      method: "POST",
      headers: { Authorization: "Bearer local-safety-operator-fixture-only" },
      body: JSON.stringify(body),
    }
  )
  assert.equal(response.status, 200)
  return response.json()
}
test("quality approvals, exact qualification, holds and per-voice sampling survive Worker restart", async () => {
  const before = await command({ action: "status" })
  assert.deepEqual(countersByVoice(before.counters), {
    af_bella: 21,
    am_michael: 2,
    bf_emma: 2,
    bm_george: 2,
  })
  assert.equal(
    before.profiles.find((p) => p.voice === "af_bella").qualified,
    false
  )
  assert.ok(
    before.profiles
      .filter((p) => p.voice !== "af_bella")
      .every((p) => p.qualified)
  )
  assert.equal(
    before.banks.find((b) => b.voice === "af_bella").control.state,
    "held"
  )
  assert.equal(before.packs.filter((p) => p.sample).length, 1)
  const sample = before.packs.find((p) => p.sample)
  assert.equal(sample.review.verdict, "rejected")
  assert.equal(
    (await fetch(new URL(`/api/generation/assets/${sample.id}`, base))).status,
    404
  )
  const withdrawn = before.packs.find((p) => p.control.state === "withdrawn")
  assert.equal(
    (await fetch(new URL(`/api/generation/assets/${withdrawn.id}`, base)))
      .status,
    404
  )
  const ready = await (
    await fetch(new URL("/api/generation/prepare", base), {
      method: "POST",
      body: JSON.stringify({ passageId: "quality-first", voice: "am_michael" }),
    })
  ).json()
  assert.equal(ready.state, "ready")
  assert.equal((await fetch(new URL(ready.assetUrl, base))).status, 200)
  assert.deepEqual(
    countersByVoice((await command({ action: "status" })).counters),
    countersByVoice(before.counters)
  )
  assert.ok(
    before.audit.some(
      (a) => a.action === "approval" && a.authenticatedOperator === true
    )
  )
  assert.ok(
    before.audit.some(
      (a) => a.action === "automated-hold" && a.authenticatedOperator === false
    )
  )
})
