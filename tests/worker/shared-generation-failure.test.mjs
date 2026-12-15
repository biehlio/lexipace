import { generationFetch as fetch } from "./generation-fetch.mjs"
import assert from "node:assert/strict"
import { test } from "node:test"
const base = process.env.PRACTICE_URL
const fault = process.env.GENERATION_FAULT
async function prepare(voice = "af_bella") {
  const response = await fetch(`${base}/api/generation/prepare`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      passageId:
        fault === "truncated-sentence" ? "alice-excerpt" : "synthetic-repeat",
      voice,
    }),
  })
  return response.json()
}
test(`${fault}: dispatched outcome stops, refresh cannot repurchase and global ownership stays reserved`, async () => {
  await fetch(`${base}/__fixture/fault`, { method: "POST", body: fault })
  const job = await prepare()
  let status
  for (let i = 0; i < 200; i++) {
    status = await (await fetch(new URL(job.statusUrl, base))).json()
    if (status.state !== "preparing") break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  const publicState = fault === "lost-response" ? "reconciliation" : "held"
  assert.equal(status.state, publicState, JSON.stringify(status))
  assert.equal(
    (await fetch(`${base}/api/generation/assets/${job.id}`)).status,
    404
  )
  for (let i = 0; i < 3; i++) assert.equal((await prepare()).state, publicState)
  assert.equal((await prepare("bm_george")).state, "paused")
  const observed = await (
    await fetch(`${base}/__fixture/jobs/${job.id}`)
  ).json()
  // Alice's first sentence follows 134 validated word/pair dispatches.
  assert.equal(observed.dispatches, fault === "truncated-sentence" ? 135 : 1)
  assert.equal(observed.ready, undefined)
})
