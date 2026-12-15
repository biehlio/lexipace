import assert from "node:assert/strict"
import { test } from "node:test"
import {
  operator,
  session,
  prepare,
  settled,
  call,
} from "./generation-safety-helpers.mjs"
const base = process.env.PRACTICE_URL

test("overlapping current demand outranks bounded lookahead without parallel purchases or quota bypass", async () => {
  await operator({ command: "configure", sessionJobsPerDay: 8, queueLimit: 4 })
  const cookie = await session()
  await fetch(`${base}/__fixture/fault`, { method: "POST", body: "slow-first" })
  const active = await (await prepare(cookie)).json()
  const duplicates = await Promise.all(
    Array.from({ length: 12 }, async () => (await prepare(cookie)).json())
  )
  assert.ok(duplicates.every((job) => job.id === active.id))
  const ahead = await (
    await prepare(cookie, "alice-excerpt", "af_bella", "lookahead")
  ).json()
  const current = []
  for (const voice of ["am_michael", "bf_emma", "bm_george"])
    current.push(
      await (await prepare(cookie, "synthetic-repeat", voice)).json()
    )
  const full = await (
    await prepare(cookie, "alice-excerpt", "am_michael", "lookahead")
  ).json()
  assert.equal(full.state, "paused")
  assert.match(full.reason, /queue is full/)
  const pending = await (await operator({ command: "status" })).json()
  assert.equal(pending.jobs.filter((job) => job.phase === "queued").length, 4)
  assert.equal(pending.jobs.filter((job) => job.phase === "running").length, 1)
  assert.equal(pending.storage.reserved, 210_000_000)
  assert.equal(pending.accounting.calls, 152)
  for (const job of [active, ...current, ahead])
    assert.equal((await settled(job)).state, "ready")
  const metrics = await (await fetch(`${base}/__fixture/metrics`)).json()
  assert.equal(metrics.maxConcurrent, 1)
  assert.equal(metrics.providerSends, 152)
  assert.deepEqual(metrics.jobOrder, [
    active.id,
    current[0].id,
    current[1].id,
    ahead.id, // The idle admission counts toward the three-current streak too.
    current[2].id,
  ])
  const final = await (await operator({ command: "status" })).json()
  assert.equal(final.storage.reserved, 0)
  assert.equal(final.accounting.calls, 152)
  for (const job of final.jobs)
    assert.equal((await call(`assets/${job.id}`)).status, 200)
})
