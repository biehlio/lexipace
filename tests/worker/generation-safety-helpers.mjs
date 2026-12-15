import assert from "node:assert/strict"
const base = process.env.PRACTICE_URL
export const token = "local-safety-operator-fixture-only"
export async function call(path, body, headers = {}) {
  return fetch(new URL(`/api/generation/${path}`, base), {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}
export const operator = (body) =>
  call("operator", body, { Authorization: `Bearer ${token}` })
export async function configure(overrides = {}) {
  assert.equal(
    (
      await fetch(new URL("/__fixture/seed-qualification", base), {
        method: "POST",
      })
    ).status,
    200
  )
  const edition = await (
    await fetch(new URL("/__fixture/edition.json", base))
  ).json()
  const response = await operator({
    command: "configure",
    period: new Date().toISOString().slice(0, 7),
    price: {
      perCallMicrodollars: 10,
      perCharacterMicrodollars: 1,
      verifiedUntil: Date.now() + 3600_000,
      profiles: edition.voices.map((p) => p.profileId),
    },
    ...overrides,
  })
  assert.equal(response.status, 200, await response.clone().text())
  assert.equal((await operator({ command: "inventory" })).status, 200)
  assert.equal(
    (await operator({ command: "pause", paused: false })).status,
    200
  )
}
export async function session(
  passageId = "synthetic-repeat",
  cookie,
  ip = "192.0.2.24"
) {
  const response = await call(
    "session",
    { passageId },
    { "CF-Connecting-IP": ip, ...(cookie ? { Cookie: cookie } : {}) }
  )
  assert.equal(response.status, 200, await response.clone().text())
  return response.headers.get("set-cookie")?.split(";")[0] ?? cookie
}
export const prepare = (
  cookie,
  passageId = "synthetic-repeat",
  voice = "af_bella",
  purpose,
  ip = "192.0.2.24"
) =>
  call(
    "prepare",
    { passageId, voice, ...(purpose ? { purpose } : {}) },
    { Cookie: cookie, "CF-Connecting-IP": ip }
  )
export async function settled(job) {
  for (let i = 0; i < 300; i++) {
    const response = await call(`jobs/${job.id}`)
    const status = await response.json()
    if (!["preparing", "queued", "running"].includes(status.state))
      return status
    await new Promise((r) => setTimeout(r, 50))
  }
  throw new Error("Generation did not settle")
}
