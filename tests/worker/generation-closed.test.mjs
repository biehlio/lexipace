import assert from "node:assert/strict"
import { test } from "node:test"
const base = process.env.PRACTICE_URL

test("default Worker cannot publish fixture approvals or enable paid inference with environment settings", async () => {
  for (const voice of [
    "af_bella",
    "am_michael",
    "bf_emma",
    "bm_george",
    "af_heart",
  ]) {
    const response = await fetch(`${base}/api/generation/prepare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passageId: "alice-excerpt", voice }),
    })
    assert.equal(response.status, 400)
  }
  assert.equal((await fetch(`${base}/__fixture/edition.json`)).status, 404)
  assert.equal(
    (await fetch(`${base}/api/generation/staging/anything`)).status,
    404
  )
  const html = await (await fetch(base)).text()
  assert.ok(!html.includes("Synthetic shared preparation"))
})

test("operator quality fails closed without configured server authentication", async () => {
  const response = await fetch(
    `${base}/api/generation/operator/quality?token=synthetic-local-operator-token`,
    {
      method: "POST",
      headers: { Authorization: "Bearer synthetic-local-operator-token" },
      body: JSON.stringify({ action: "status" }),
    }
  )
  assert.equal(response.status, 401)
})
