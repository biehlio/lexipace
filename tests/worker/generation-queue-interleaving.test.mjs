import assert from "node:assert/strict"
import { test } from "node:test"
import {
  operator,
  session,
  prepare,
  settled,
} from "./generation-safety-helpers.mjs"
const base = process.env.PRACTICE_URL
const metrics = () => fetch(`${base}/__fixture/metrics`).then((r) => r.json())

test("lookahead admitted after publication cannot overtake waiting current demand", async () => {
  const cookie = await session()
  await fetch(`${base}/__fixture/fault`, {
    method: "POST",
    body: "publication-gap",
  })
  const active = await (await prepare(cookie)).json()
  const current = await (
    await prepare(cookie, "synthetic-repeat", "am_michael")
  ).json()
  assert.match(current.reason, /Queued/)
  for (let i = 0; i < 200; i++) {
    if ((await metrics()).gateReached) break
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  assert.equal((await metrics()).gateReached, true)
  const gap = await (await operator({ command: "status" })).json()
  assert.equal(gap.active, null)
  assert.equal(gap.jobs.find((job) => job.id === active.id).state, "ready")
  assert.equal(gap.jobs.find((job) => job.id === current.id).phase, "queued")

  await operator({ command: "configure", queueLimit: 1 })
  const ahead = await (
    await prepare(cookie, "alice-excerpt", "af_bella", "lookahead")
  ).json()
  const selected = await (await operator({ command: "status" })).json()
  assert.ok(
    ["launch-journaled", "running", "published"].includes(
      selected.jobs.find((job) => job.id === current.id).phase
    )
  )
  assert.ok(selected.jobs.filter((job) => job.phase === "queued").length <= 1)
  await fetch(`${base}/__fixture/fault`, { method: "POST", body: "" })
  assert.equal(
    (await fetch(`${base}/__fixture/release-publication`, { method: "POST" }))
      .status,
    200
  )
  for (const job of [active, current, ahead])
    assert.equal((await settled(job)).state, "ready")
  const final = await metrics()
  assert.deepEqual(final.jobOrder, [active.id, current.id, ahead.id])
  assert.equal(final.maxConcurrent, 1)
  assert.equal(final.providerSends, 144)
  assert.equal(
    (await (await operator({ command: "status" })).json()).storage.reserved,
    0
  )
})
