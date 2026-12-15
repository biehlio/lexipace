import { generationFetch as fetch } from "./generation-fetch.mjs"
import assert from "node:assert/strict"
import { before, test } from "node:test"

const base = process.env.PRACTICE_URL
let ready
async function fault(value) {
  const response = await fetch(`${base}/__fixture/fault`, {
    method: "POST",
    body: value,
  })
  assert.equal(response.status, 200)
}
before(async () => {
  await fault("")
  const response = await fetch(`${base}/api/generation/prepare`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ passageId: "synthetic-repeat", voice: "af_bella" }),
  })
  ready = await response.json()
  for (let i = 0; i < 200 && ready.state === "preparing"; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100))
    ready = await (await fetch(new URL(ready.statusUrl, base))).json()
  }
  assert.equal(ready.state, "ready")
  assert.equal((await fetch(new URL(ready.assetUrl, base))).status, 200)
})

for (const change of [
  "changed-settings",
  "changed-provider",
  "changed-model",
  "changed-bank-checksum",
]) {
  test(`${change}: persisted ready content is withheld with unchanged voice/profile/bank IDs`, async (t) => {
    const inspect = () =>
      fetch(`${base}/__fixture/jobs/${ready.id}`).then((r) => r.json())
    const original = await inspect()
    assert.equal(original.state, "ready")
    await fault(change)
    try {
      await t.test(
        "status cannot advertise the old ready identity",
        async () => {
          const status = await (
            await fetch(new URL(ready.statusUrl, base))
          ).json()
          assert.equal(
            status.state,
            change === "changed-bank-checksum" ? "unqualified" : "paused"
          )
          assert.equal(status.assetUrl, undefined)
          assert.equal(status.sha256, undefined)
        }
      )
      await t.test("delivery cannot serve the old ready identity", async () => {
        const response = await fetch(new URL(ready.assetUrl, base))
        assert.equal(response.status, 404)
        assert.match(response.headers.get("content-type"), /application\/json/)
      })
      const unchanged = await inspect()
      assert.deepEqual(unchanged.contract, original.contract)
      assert.deepEqual(unchanged.ready, original.ready)
      assert.equal(unchanged.dispatches, original.dispatches)
    } finally {
      await fault("")
    }
    const restored = await (await fetch(new URL(ready.statusUrl, base))).json()
    assert.equal(restored.state, "ready")
    assert.equal((await fetch(new URL(ready.assetUrl, base))).status, 200)
    assert.equal((await inspect()).dispatches, original.dispatches)
  })
}
