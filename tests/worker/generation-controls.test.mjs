import assert from "node:assert/strict"
import { test } from "node:test"
import {
  operator,
  configure,
  session,
  prepare,
  settled,
  call,
} from "./generation-safety-helpers.mjs"
const base = process.env.PRACTICE_URL

test("issuance, cursor, IP and session caps survive refresh and voice switching", async () => {
  await configure({ ipJobsPerDay: 1, sessionJobsPerDay: 1 })
  const cookies = []
  for (let i = 0; i < 4; i++)
    cookies.push(await session("synthetic-repeat", undefined, "192.0.2.40"))
  const exhausted = await call(
    "session",
    { passageId: "synthetic-repeat" },
    { "CF-Connecting-IP": "192.0.2.40" }
  )
  assert.equal(exhausted.status, 429)
  assert.equal(
    (
      await call(
        "session",
        { passageId: "synthetic-repeat" },
        { Origin: "https://attacker.invalid" }
      )
    ).status,
    403
  )
  assert.equal((await call("session", { passageId: "unknown" })).status, 429)
  const cookie = cookies[0]
  const ready = await settled(
    await (
      await prepare(
        cookie,
        "synthetic-repeat",
        "af_bella",
        undefined,
        "192.0.2.40"
      )
    ).json()
  )
  assert.equal(ready.state, "ready")
  for (const candidate of [cookie, cookies[1]]) {
    const denied = await (
      await prepare(
        candidate,
        "synthetic-repeat",
        "am_michael",
        undefined,
        "192.0.2.40"
      )
    ).json()
    assert.equal(denied.state, "paused")
    assert.match(denied.reason, /issuance limit/)
  }
  assert.equal(
    (
      await prepare(
        cookie,
        "alice-excerpt",
        "af_bella",
        undefined,
        "192.0.2.40"
      )
    ).status,
    403
  )
  const jumped = await session("alice-excerpt", cookie, "192.0.2.40")
  assert.equal(jumped, cookie)
  assert.equal(
    (
      await call(
        "advance",
        { passageId: "synthetic-repeat" },
        { Cookie: cookie, "CF-Connecting-IP": "192.0.2.40" }
      )
    ).status,
    429
  )
  const status = await (await operator({ command: "status" })).json()
  assert.equal(status.accounting.calls, 4)
})

test("period rollover with queued and ambiguous work requires new authorization, never replenishes old reservations", async () => {
  await operator({
    command: "configure",
    ipJobsPerDay: 8,
    sessionJobsPerDay: 4,
  })
  const cookie = await session("synthetic-repeat", undefined, "192.0.2.41")
  await fetch(`${base}/__fixture/fault`, { method: "POST", body: "slow-first" })
  // A different voice ensures this is fresh work; previously ready audio remains usable.
  const active = await (
    await prepare(
      cookie,
      "synthetic-repeat",
      "am_michael",
      undefined,
      "192.0.2.41"
    )
  ).json()
  const queued = await (
    await prepare(
      cookie,
      "synthetic-repeat",
      "bf_emma",
      undefined,
      "192.0.2.41"
    )
  ).json()
  assert.match(queued.reason, /Queued/)
  const future = new Date()
  future.setUTCMonth(future.getUTCMonth() + 1, 2)
  const changed = await fetch(`${base}/__fixture/time`, {
    method: "POST",
    body: String(future.getTime()),
  })
  assert.equal(changed.status, 200)
  let stopped
  for (let i = 0; i < 100; i++) {
    stopped = await (await call(`jobs/${active.id}`)).json()
    if (stopped.state === "reconciliation") break
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  assert.equal(stopped.state, "reconciliation")
  const status = await (await operator({ command: "status" })).json()
  assert.equal(
    (await operator({ command: "cancel", id: active.id })).status,
    409
  )
  assert.equal(status.accounting.calls, 0)
  assert.equal(status.storage.reserved, 84_000_000)
  const paused = await (await call(`jobs/${queued.id}`)).json()
  assert.equal(paused.state, "paused")
  assert.equal(
    (await operator({ command: "resume", id: active.id })).status,
    409
  )
  const before = await (await fetch(`${base}/__fixture/metrics`)).json()
  assert.equal(
    (
      await operator({
        command: "abandon",
        id: active.id,
        providerStopped: true,
        acceptLostReservation: true,
      })
    ).status,
    200
  )
  const edition = await (await fetch(`${base}/__fixture/edition.json`)).json()
  assert.equal(
    (
      await operator({
        command: "configure",
        period: future.toISOString().slice(0, 7),
        price: {
          profiles: edition.voices.map((p) => p.profileId),
          perCallMicrodollars: 10,
          perCharacterMicrodollars: 1,
          verifiedUntil: future.getTime() + 3600_000,
        },
      })
    ).status,
    200
  )
  assert.equal((await operator({ command: "drain" })).status, 200)
  const after = await (await fetch(`${base}/__fixture/metrics`)).json()
  assert.equal(after.providerSends, before.providerSends)
  const renewed = await session("synthetic-repeat", cookie, "192.0.2.41")
  const old = await (
    await prepare(
      renewed,
      "synthetic-repeat",
      "bf_emma",
      undefined,
      "192.0.2.41"
    )
  ).json()
  assert.equal(old.state, "paused")
  assert.match(old.reason, /period|authorization/)
  assert.equal(
    (await (await operator({ command: "status" })).json()).accounting.calls,
    0
  )

  // The old queue owns the only storage slot; a new month grants it no sends.
  const waiting = await (await operator({ command: "status" })).json()
  await operator({
    command: "configure",
    queueLimit: 1,
    storageBytes: waiting.storage.used + 42_000_000,
  })
  const full = await (
    await prepare(
      renewed,
      "synthetic-repeat",
      "bm_george",
      undefined,
      "192.0.2.41"
    )
  ).json()
  assert.equal(full.state, "paused")
  assert.match(full.reason, /storage/)
  assert.equal(
    (await call("operator", { command: "cancel", id: queued.id })).status,
    401
  )
  const canceled = await operator({ command: "cancel", id: queued.id })
  assert.equal(canceled.status, 200, await canceled.clone().text())
  const retired = await canceled.json()
  assert.equal(retired.storage.reserved, 0)
  assert.equal(retired.jobs.filter((job) => job.phase === "queued").length, 0)
  const tombstone = retired.jobs.find((job) => job.id === queued.id)
  assert.equal(tombstone.state, "failed")
  assert.equal(tombstone.phase, "cancelled")
  assert.equal(tombstone.epoch, 2)
  assert.equal(tombstone.reservation.storageBytes, 0)
  assert.equal(tombstone.reservation.microdollars, 55)
  assert.equal(tombstone.dispatches, 0)
  for (const command of ["cancel", "stop", "resume", "retry"])
    assert.equal((await operator({ command, id: queued.id })).status, 409)

  // A stale Workflow delivery and public retry cannot resurrect the tombstone.
  const delivery = await fetch(`${base}/__fixture/deliver`, {
    method: "POST",
    body: JSON.stringify({ id: queued.id, epoch: 1 }),
  })
  const duplicate = await delivery.json()
  let history
  for (let i = 0; i < 100; i++) {
    history = await (
      await fetch(`${base}/__fixture/workflows/${duplicate.id}`)
    ).json()
    if (["complete", "errored", "terminated"].includes(history.status)) break
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  assert.ok(["complete", "errored", "terminated"].includes(history.status))
  assert.equal(
    (
      await (
        await prepare(
          renewed,
          "synthetic-repeat",
          "bf_emma",
          undefined,
          "192.0.2.41"
        )
      ).json()
    ).state,
    "failed"
  )
  assert.equal((await call(`assets/${queued.id}`)).status, 404)

  // Recovered storage and queue capacity admits fresh work, but the gate stops
  // before dispatch so cancellation itself and stale delivery buy no audio.
  await fetch(`${base}/__fixture/fault`, {
    method: "POST",
    body: "after-reservation",
  })
  const replacement = await (
    await prepare(
      renewed,
      "synthetic-repeat",
      "bm_george",
      undefined,
      "192.0.2.41"
    )
  ).json()
  assert.equal((await settled(replacement)).state, "reconciliation")
  const restored = await (await operator({ command: "status" })).json()
  assert.equal(restored.storage.reserved, 42_000_000)
  assert.equal(restored.accounting.microdollars, 55)
  assert.equal(
    (await fetch(`${base}/__fixture/metrics`).then((r) => r.json()))
      .providerSends,
    before.providerSends
  )

  // Conservative original-period accounting survives explicit retirement.
  await fetch(`${base}/__fixture/time`, {
    method: "POST",
    body: String(Date.now()),
  })
  assert.deepEqual(
    (await (await operator({ command: "status" })).json()).accounting,
    {
      calls: 12,
      characters: 45,
      microdollars: 165,
    }
  )
})
