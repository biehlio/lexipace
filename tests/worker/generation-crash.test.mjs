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
const fault = process.env.GENERATION_CRASH_FAULT
const phase = process.env.GENERATION_CRASH_PHASE
const metrics = () => fetch(`${base}/__fixture/metrics`).then((r) => r.json())
const setFault = (value) =>
  fetch(`${base}/__fixture/fault`, { method: "POST", body: value })
const paidUnknown = [
  "before-dispatch",
  "after-dispatch",
  "lost-response",
  "hard-after-dispatch",
].includes(fault)
const completed = ["after-ready", "lost-object-response"].includes(fault)
const full = ["after-asset", "before-ready"].includes(fault)
const expectedSends =
  fault === "after-reservation" || fault === "before-dispatch"
    ? 0
    : full || completed
      ? 4
      : 1

if (phase === "before")
  test(`${fault}: injected interruption preserves paid and storage reservations`, async () => {
    const cookie = await session()
    await setFault(fault)
    const first = await (await prepare(cookie)).json()
    const duplicates = await Promise.all(
      Array.from({ length: 6 }, async () => (await prepare(cookie)).json())
    )
    assert.ok(duplicates.every((job) => job.id === first.id))
    if (fault === "hard-after-dispatch") {
      for (let i = 0; i < 100 && !(await metrics()).gateReached; i++)
        await new Promise((r) => setTimeout(r, 25))
      assert.equal((await metrics()).gateReached, true)
    }
    const status =
      fault === "hard-after-dispatch"
        ? await (await call(`jobs/${first.id}`)).json()
        : await settled(first)
    assert.equal(
      status.state,
      completed
        ? "ready"
        : fault === "hard-after-dispatch"
          ? "preparing"
          : "reconciliation",
      JSON.stringify(status)
    )
    assert.equal((await metrics()).providerSends, expectedSends)
    if (fault === "lost-object-response")
      assert.equal((await metrics()).lostWriteResponses, 4)
    for (let i = 0; i < 3; i++)
      assert.equal((await (await prepare(cookie)).json()).state, status.state)
    assert.equal((await metrics()).providerSends, expectedSends)
    const accounting = await (await operator({ command: "status" })).json()
    assert.equal(accounting.accounting.calls, 4)
    assert.equal(accounting.accounting.microdollars, 55)
    assert.equal(accounting.storage.reserved, completed ? 0 : 42_000_000)
    assert.equal(
      (await call(`assets/${first.id}`)).status,
      completed ? 200 : 404
    )
  })

if (phase === "after")
  test(`${fault}: restart without Workflow history cannot buy an automatic second inference`, async () => {
    const status = await (await operator({ command: "status" })).json()
    const job = status.jobs.find((j) => j.phase !== "fixture-preexisting")
    assert.equal(
      (await fetch(`${base}/__fixture/workflows/${job.workflowId}`)).status,
      404
    )
    const cookie = await session()
    if (fault === "hard-after-dispatch") {
      assert.equal((await (await prepare(cookie)).json()).state, "preparing")
      assert.equal((await metrics()).providerSends, 1)
      assert.equal(
        (await operator({ command: "stop", id: job.id })).status,
        200
      )
    }
    assert.equal(
      (await (await prepare(cookie)).json()).state,
      completed ? "ready" : "reconciliation"
    )
    assert.equal((await metrics()).providerSends, expectedSends)
    await setFault("")
    if (paidUnknown) {
      assert.equal(
        (await operator({ command: "reconcile", id: job.id })).status,
        409
      )
      assert.equal(
        (await operator({ command: "resume", id: job.id })).status,
        409
      )
      assert.equal(
        (await operator({ command: "retry", id: job.id })).status,
        409
      )
      assert.equal((await metrics()).providerSends, expectedSends)
      const request = {
        command: "retry",
        id: job.id,
        providerStopped: true,
        acceptPossibleDuplicateCharge: true,
        maxAdditionalMicrodollars: 55,
      }
      assert.equal(
        (await operator({ ...request, maxAdditionalMicrodollars: 54 })).status,
        409
      )
      // Retained first-attempt allowance is not refunded to fund the second attempt.
      assert.equal(
        (await operator({ command: "configure", monthlyMicrodollars: 55 }))
          .status,
        200
      )
      assert.equal((await operator(request)).status, 409)
      assert.equal(
        (
          await operator({
            command: "configure",
            monthlyMicrodollars: 1_000_000,
          })
        ).status,
        200
      )
      assert.equal((await operator(request)).status, 200)
      assert.equal((await settled(job)).state, "ready")
      const retried = await (await operator({ command: "status" })).json()
      assert.equal(retried.accounting.calls, 8)
      assert.equal(retried.accounting.microdollars, 110)
      assert.equal((await metrics()).providerSends, expectedSends + 4)
      assert.equal((await operator(request)).status, 409)
      // Deliver stale execution and failure callbacks through an actual new Workflow.
      const delivery = await (
        await fetch(`${base}/__fixture/deliver`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: job.id, epoch: 1 }),
        })
      ).json()
      for (let i = 0; i < 100; i++) {
        const history = await (
          await fetch(`${base}/__fixture/workflows/${delivery.id}`)
        ).json()
        if (history.status === "complete") break
        await new Promise((r) => setTimeout(r, 25))
      }
      assert.equal((await (await call(`jobs/${job.id}`)).json()).state, "ready")
      assert.equal((await metrics()).providerSends, expectedSends + 4)
    } else if (!completed) {
      const result = await operator({ command: "reconcile", id: job.id })
      assert.equal(result.status, full ? 200 : 409)
      assert.equal((await metrics()).providerSends, expectedSends)
      if (!full) {
        assert.equal(
          (await operator({ command: "resume", id: job.id })).status,
          200
        )
        assert.equal((await settled(job)).state, "ready")
      }
      assert.equal((await metrics()).providerSends, 4)
      assert.equal(
        (await (await operator({ command: "status" })).json()).accounting.calls,
        4
      )
    }
    const final = await (await operator({ command: "status" })).json()
    assert.equal(final.storage.reserved, 0)
    assert.equal(
      final.jobs.find((j) => j.phase !== "fixture-preexisting").state,
      "ready"
    )
    assert.equal((await call(`assets/${job.id}`)).status, 200)
    assert.equal((await metrics()).maxConcurrent, 1)
  })
