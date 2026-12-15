import assert from "node:assert/strict"
import { test } from "node:test"
import {
  operator,
  session,
  prepare,
  settled,
  call,
  token,
} from "./generation-safety-helpers.mjs"
const base = process.env.PRACTICE_URL
const setFault = (body) =>
  fetch(`${base}/__fixture/fault`, { method: "POST", body })
const status = () => operator({ command: "status" }).then((r) => r.json())
const metrics = () => fetch(`${base}/__fixture/metrics`).then((r) => r.json())
async function stopped(id) {
  const job = (await status()).jobs.find((job) => job.id === id)
  for (let i = 0; i < 100; i++) {
    const state = await (
      await fetch(`${base}/__fixture/workflows/${job.workflowId}`)
    ).json()
    if (["complete", "errored", "terminated"].includes(state.status)) return
    await new Promise((r) => setTimeout(r, 25))
  }
  throw new Error("Workflow did not stop")
}
let cookie

test("operator credentials are exact, retry is hard bounded, and staging cleanup is explicit and quota-accounted", async () => {
  for (const credential of [
    `bearer ${token}`,
    `Bearer  ${token}`,
    `Basic ${token}`,
  ])
    assert.equal(
      (
        await call(
          "operator",
          { command: "status" },
          { Authorization: credential }
        )
      ).status,
      401
    )
  assert.equal(
    (await fetch(`${base}/api/generation/operator?token=${token}`)).status,
    401
  )
  cookie = await session()
  await setFault("lost-response")
  const job = await (await prepare(cookie)).json()
  assert.equal((await settled(job)).state, "reconciliation")
  await stopped(job.id)
  const retry = {
    command: "retry",
    id: job.id,
    providerStopped: true,
    acceptPossibleDuplicateCharge: true,
    maxAdditionalMicrodollars: 55,
  }
  assert.equal((await operator(retry)).status, 200)
  assert.equal((await settled(job)).state, "reconciliation")
  await stopped(job.id)
  assert.equal((await metrics()).providerSends, 2)
  assert.equal((await operator(retry)).status, 409)
  assert.equal((await status()).accounting.microdollars, 110)
  assert.equal((await status()).storage.reserved, 84_000_000)
  await setFault("")
  assert.equal((await (await prepare(cookie)).json()).state, "reconciliation")
  assert.equal((await metrics()).providerSends, 2)
  assert.equal((await operator({ command: "abandon", id: job.id })).status, 409)
  assert.equal(
    (
      await operator({
        command: "abandon",
        id: job.id,
        providerStopped: true,
        acceptLostReservation: true,
      })
    ).status,
    200
  )
  const original = await status()
  assert.equal(original.storage.reserved, 0)
  assert.equal(original.accounting.microdollars, 110)
  await fetch(`${base}/__fixture/object`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key: "responses/orphan.wav", bytes: 12345 }),
  })
  assert.equal((await operator({ command: "inventory" })).status, 200)
  assert.equal((await status()).storage.used, original.storage.used + 12345)
  const objects = await (await operator({ command: "objects" })).json()
  assert.ok(
    objects.objects.some(
      (object) => object.key === "responses/orphan.wav" && object.size === 12345
    )
  )
  await operator({
    command: "configure",
    storageBytes: original.storage.used + 42_000_000,
  })
  const full = await (
    await prepare(cookie, "synthetic-repeat", "am_michael")
  ).json()
  assert.equal(full.state, "paused")
  assert.match(full.reason, /storage/)
  const cleanup = {
    command: "cleanup",
    keys: ["responses/orphan.wav"],
    confirmDeletion: true,
  }
  assert.equal((await operator(cleanup)).status, 409)
  await operator({ command: "pause", paused: true })
  assert.equal((await call("operator", cleanup)).status, 401)
  assert.equal(
    (await operator({ ...cleanup, confirmDeletion: false })).status,
    409
  )
  assert.equal(
    (await operator({ ...cleanup, keys: ["responses/*"] })).status,
    409
  )
  assert.equal((await operator(cleanup)).status, 200)
  assert.equal((await status()).storage.used, original.storage.used)
  await operator({ command: "configure", storageBytes: 1_073_741_824 })
  await operator({ command: "pause", paused: false })
})

test("missing durable receipt never licenses another send or publishes a candidate", async () => {
  await setFault("after-response")
  const job = await (
    await prepare(cookie, "synthetic-repeat", "am_michael")
  ).json()
  assert.equal((await settled(job)).state, "reconciliation")
  await stopped(job.id)
  const before = (await metrics()).providerSends
  await fetch(`${base}/__fixture/damage-receipt`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: job.id }),
  })
  await setFault("")
  assert.equal(
    (await operator({ command: "reconcile", id: job.id })).status,
    409
  )
  assert.equal((await operator({ command: "resume", id: job.id })).status, 409)
  assert.equal(
    (await (await prepare(cookie, "synthetic-repeat", "am_michael")).json())
      .state,
    "reconciliation"
  )
  assert.equal((await metrics()).providerSends, before)
  assert.equal((await call(`assets/${job.id}`)).status, 404)
  assert.equal(
    (
      await operator({
        command: "abandon",
        id: job.id,
        providerStopped: true,
        acceptLostReservation: true,
      })
    ).status,
    200
  )
})

test("conflicting conditional asset write remains private and reconciliation cannot rerun TTS", async () => {
  await setFault("conflicting-asset")
  const job = await (
    await prepare(cookie, "synthetic-repeat", "bf_emma")
  ).json()
  assert.equal((await settled(job)).state, "reconciliation")
  await stopped(job.id)
  const before = (await metrics()).providerSends
  assert.equal(before, 7)
  assert.equal((await call(`assets/${job.id}`)).status, 404)
  await setFault("")
  assert.equal(
    (await operator({ command: "reconcile", id: job.id })).status,
    409
  )
  assert.equal((await metrics()).providerSends, before)
  assert.equal((await call(`assets/${job.id}`)).status, 404)
})
