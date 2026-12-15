import { generationFetch as fetch } from "./generation-fetch.mjs"
import assert from "node:assert/strict"
import { test } from "node:test"
const base = process.env.PRACTICE_URL

test("ready identity outlives Worker restart and unavailable orchestration history", async () => {
  const response = await fetch(`${base}/api/generation/prepare`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ passageId: "synthetic-repeat", voice: "af_bella" }),
  })
  assert.equal(response.status, 200)
  const job = await response.json()
  assert.equal(job.state, "ready")
  assert.equal((await fetch(new URL(job.assetUrl, base))).status, 200)
  const state = await (await fetch(`${base}/__fixture/jobs/${job.id}`)).json()
  assert.equal(state.dispatches, 4)
  assert.equal(
    (await fetch(`${base}/__fixture/workflows/${job.id}`)).status,
    404
  )
})
