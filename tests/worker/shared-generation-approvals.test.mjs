import { generationFetch as fetch } from "./generation-fetch.mjs"
import assert from "node:assert/strict"
import { test } from "node:test"
const base = process.env.PRACTICE_URL

test("text, exact profile, public passage and public qualified bank approvals are independent fail-closed gates", async () => {
  const known = await (
    await fetch(`${base}/api/generation/prepare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        passageId: "synthetic-repeat",
        voice: "af_bella",
      }),
    })
  ).json()
  for (const fault of [
    "no-text-approval",
    "no-profile-approval",
    "no-public-passage",
    "no-public-bank",
    "held-bank",
    "wrong-bank-profile",
  ]) {
    await fetch(`${base}/__fixture/fault`, { method: "POST", body: fault })
    const response = await fetch(`${base}/api/generation/prepare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        passageId: "synthetic-repeat",
        voice: "af_bella",
      }),
    })
    assert.equal(response.status, 400, fault)
    const withheld = await (await fetch(new URL(known.statusUrl, base))).json()
    assert.equal(
      withheld.state,
      fault === "wrong-bank-profile" ? "unqualified" : "paused",
      fault
    )
    assert.equal(withheld.assetUrl, undefined)
    assert.equal(
      (await fetch(`${base}/api/generation/assets/${known.id}`)).status,
      404,
      fault
    )
    if (
      fault === "no-public-bank" ||
      fault === "held-bank" ||
      fault === "no-profile-approval"
    )
      assert.equal(
        (await fetch(`${base}/api/generation/banks/fixture-af_bella-bank-v1`))
          .status,
        404,
        fault
      )
  }
  await fetch(`${base}/__fixture/fault`, { method: "POST", body: "" })
})
