import assert from "node:assert/strict"
import { test } from "node:test"

const base = process.env.PRACTICE_URL
const token = "local-safety-operator-fixture-only"
async function call(path, body, headers = {}) {
  return fetch(new URL(`/api/generation/${path}`, base), {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}
const operator = (body) =>
  call("operator", body, { Authorization: `Bearer ${token}` })

test("operator safety status is authenticated and anonymous generation fails closed before authorization", async () => {
  for (const headers of [{}, { Authorization: "Bearer wrong" }])
    assert.equal(
      (await call("operator", { command: "status" }, headers)).status,
      401
    )
  const response = await operator({ command: "status" })
  assert.equal(response.status, 200)
  const status = await response.json()
  assert.equal(status.version, 1)
  assert.equal(status.policy.paused, true)
  assert.equal(status.policy.monthlyMicrodollars, 1_000_000)
  assert.equal(status.policy.storageBytes, 1_073_741_824)
  const missing = await call("prepare", {
    passageId: "synthetic-repeat",
    voice: "af_bella",
  })
  assert.equal(missing.status, 403)
})

test("bounded JSON keeps preparation and safety HTTP error contracts for absent, malformed and streamed oversized bodies", async () => {
  const raw = (path, body) =>
    fetch(`${base}/api/generation/${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      ...(body === undefined ? {} : { body }),
      ...(body instanceof ReadableStream ? { duplex: "half" } : {}),
    })
  for (const [body, error] of [
    [undefined, "Generation unavailable"],
    ["x".repeat(257), "Request too large"],
    [JSON.stringify("é".repeat(128)), "Request too large"],
    ["{", "Generation unavailable"],
    ["[]", "Unapproved passage or voice"],
    ["null", "Unapproved passage or voice"],
    ["1", "Unapproved passage or voice"],
  ]) {
    const response = await raw("prepare", body)
    assert.equal(response.status, 400)
    assert.equal(response.headers.get("Cache-Control"), "no-store")
    assert.deepEqual(await response.json(), { error })
  }
  for (const [path, status, error, max] of [
    ["prepare", 400, "Request too large", 256],
    ["session", 429, "Current passage or issuance rejected", 256],
    ["operator", 409, "Operator command rejected; inspect status", 2048],
  ]) {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(" ".repeat(max)))
        controller.enqueue(new TextEncoder().encode("{}"))
        controller.close()
      },
    })
    const response = await raw(path, body)
    assert.equal(response.status, status)
    assert.deepEqual(await response.json(), { error })
  }
  for (const [path, status] of [
    ["session", 429],
    ["operator", 409],
  ])
    for (const body of [undefined, "{", "[]", "null", "1"])
      assert.equal((await raw(path, body)).status, status)
})

const helpers = await import("./generation-safety-helpers.mjs")
test("explicit session has a stable bounded cursor and paid/storage reservations precede dispatch", async () => {
  await helpers.configure()
  const cookie = await helpers.session()
  const duplicate = await helpers.session("synthetic-repeat", cookie)
  assert.equal(duplicate, cookie)
  assert.equal((await helpers.prepare(cookie, "alice-excerpt")).status, 403)
  const response = await helpers.prepare(cookie)
  assert.equal(response.status, 202)
  const job = await response.json()
  const ready = await helpers.settled(job)
  assert.equal(ready.state, "ready", JSON.stringify(ready))
  const status = await (await operator({ command: "status" })).json()
  assert.deepEqual(status.accounting, {
    calls: 4,
    characters: 15,
    microdollars: 55,
  })
  assert.equal(status.jobs.find((j) => j.id === job.id).dispatches, 4)
  assert.equal(status.storage.reserved, 0)
  assert.ok(status.storage.used > 0)
  assert.ok(status.storage.used < 42_000_000)
  assert.equal((await helpers.prepare(cookie)).status, 200)
})

test("pause, unknown pricing and hard quota reductions stop new work without hiding cached audio", async () => {
  const cookie = await helpers.session(
    "synthetic-repeat",
    undefined,
    "192.0.2.25"
  )
  const cached = await (
    await helpers.prepare(
      cookie,
      "synthetic-repeat",
      "af_bella",
      undefined,
      "192.0.2.25"
    )
  ).json()
  assert.equal((await operator({ command: "pause", paused: true })).status, 200)
  assert.equal((await call(`assets/${cached.id}`)).status, 200)
  assert.equal(
    (
      await (
        await helpers.prepare(
          cookie,
          "synthetic-repeat",
          "am_michael",
          undefined,
          "192.0.2.25"
        )
      ).json()
    ).state,
    "paused"
  )
  assert.equal(
    (await operator({ command: "configure", monthlyMicrodollars: 1_000_001 }))
      .status,
    409
  )
  assert.equal(
    (await operator({ command: "configure", storageBytes: 1_073_741_825 }))
      .status,
    409
  )
  await operator({ command: "configure", price: null })
  await operator({ command: "pause", paused: false })
  const unknown = await (
    await helpers.prepare(
      cookie,
      "synthetic-repeat",
      "am_michael",
      undefined,
      "192.0.2.25"
    )
  ).json()
  assert.equal(unknown.state, "paused")
  assert.match(unknown.reason, /Pricing/)
  await helpers.configure({ monthlyMicrodollars: 55 })
  const exhausted = await (
    await helpers.prepare(
      cookie,
      "synthetic-repeat",
      "am_michael",
      undefined,
      "192.0.2.25"
    )
  ).json()
  assert.equal(exhausted.state, "paused")
  assert.match(exhausted.reason, /TTS allowance/)
  await helpers.configure({ monthlyMicrodollars: 1_000_000, storageBytes: 1 })
  const full = await (
    await helpers.prepare(
      cookie,
      "synthetic-repeat",
      "am_michael",
      undefined,
      "192.0.2.25"
    )
  ).json()
  assert.equal(full.state, "paused")
  assert.match(full.reason, /storage/)
  await helpers.configure({ storageBytes: 1_073_741_824 })
})

test("persisted provider response reconciles independently of inference, then bounded safe resume uses original allowance", async () => {
  const cookie = await helpers.session(
    "synthetic-repeat",
    undefined,
    "192.0.2.26"
  )
  await fetch(new URL("/__fixture/fault", base), {
    method: "POST",
    body: "after-response",
  })
  const job = await (
    await helpers.prepare(
      cookie,
      "synthetic-repeat",
      "am_michael",
      undefined,
      "192.0.2.26"
    )
  ).json()
  const stopped = await helpers.settled(job)
  assert.equal(stopped.state, "reconciliation")
  const sends = await (await fetch(new URL("/__fixture/metrics", base))).json()
  assert.equal(sends.providerSends, 5)
  await fetch(new URL("/__fixture/fault", base), { method: "POST", body: "" })
  // Recovery checkpoints the durable response but cannot buy missing clips.
  assert.equal(
    (await operator({ command: "reconcile", id: job.id })).status,
    409
  )
  assert.equal((await operator({ command: "resume", id: job.id })).status, 200)
  const ready = await helpers.settled(job)
  assert.equal(ready.state, "ready", JSON.stringify(ready))
  assert.equal(
    (await (await fetch(new URL("/__fixture/metrics", base))).json())
      .providerSends,
    8
  )
  const status = await (await operator({ command: "status" })).json()
  assert.equal(status.accounting.calls, 8)
})
