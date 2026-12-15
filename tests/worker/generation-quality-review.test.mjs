import { generationFetch as fetch } from "./generation-fetch.mjs"
import assert from "node:assert/strict"
import { test } from "node:test"

const base = process.env.PRACTICE_URL
async function command(input) {
  return fetch(new URL("/api/generation/operator/quality", base), {
    method: "POST",
    headers: {
      authorization: "Bearer local-safety-operator-fixture-only",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
  })
}
async function prepare(passageId, voice = "af_bella", operator = false) {
  const response = operator
    ? await command({ action: "prepare", passageId, voice })
    : await fetch(new URL("/api/generation/prepare", base), {
        method: "POST",
        body: JSON.stringify({ passageId, voice }),
      })
  assert.ok([200, 202].includes(response.status))
  let status = await response.json()
  for (let i = 0; i < 300 && status.state === "preparing"; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100))
    status = await (await fetch(new URL(status.statusUrl, base))).json()
  }
  return status
}
const overview = async () => (await command({ action: "status" })).json()

async function grant(voice, passageIds) {
  const profileId = `fixture-${voice}-pcm-v1`
  const bankId = `fixture-${voice}-bank-v1`
  const state = await overview()
  const approvals = state.approvals.filter(
    (a) =>
      (a.scope === "text" && passageIds.includes(a.subject)) ||
      (a.scope === "publication" &&
        passageIds.some((id) => a.subject === `${id}/${profileId}`)) ||
      (a.scope === "profile" && a.subject === profileId) ||
      (a.scope === "bank" && a.subject === bankId)
  )
  for (const approval of approvals) {
    if (approval.approved) continue
    assert.equal(
      (
        await command({
          action: "approval",
          ...approval,
          decision: "approve",
          record: "Synthetic HTTP grant, no rights or listening claim",
        })
      ).status,
      200
    )
  }
}
async function fault(value) {
  assert.equal(
    (
      await fetch(new URL("/__fixture/fault", base), {
        method: "POST",
        body: value,
      })
    ).status,
    200
  )
}

test("pack and bank withdrawal are terminal under revision-checked operator transitions", async () => {
  const initial = await overview()
  assert.ok(
    initial.approvals.every((a) => !a.approved),
    "all configured approval arrays start empty"
  )
  await grant("af_bella", ["synthetic-repeat"])
  await grant("bm_george", ["synthetic-repeat"])
  const pack = await prepare("synthetic-repeat")
  const dependent = await prepare("synthetic-repeat", "bm_george")
  assert.equal(pack.state, "ready")
  assert.equal(dependent.state, "ready")
  const bankId = "fixture-bm_george-bank-v1"
  for (const [id, ready, path] of [
    [pack.id, pack, pack.assetUrl],
    [bankId, dependent, `/api/generation/banks/${bankId}`],
  ]) {
    assert.equal((await fetch(new URL(path, base))).status, 200)
    assert.equal(
      (
        await command({
          action: "withdraw",
          id,
          revision: 0,
          evidence: "Synthetic terminal withdrawal",
        })
      ).status,
      200
    )
    for (const action of ["hold", "release"]) {
      for (const revision of [0, 1])
        assert.equal(
          (
            await command({
              action,
              id,
              revision,
              evidence: "Synthetic attempted reversal",
            })
          ).status,
          409,
          `${action} at revision ${revision}`
        )
    }
    const observed = await overview()
    const artifact = (id === pack.id ? observed.packs : observed.banks).find(
      (p) => p.id === id
    )
    assert.equal(artifact.control.state, "withdrawn")
    assert.equal(
      artifact.control.revision,
      1,
      "rejected commands must not consume revisions"
    )
    const status = await (await fetch(new URL(ready.statusUrl, base))).json()
    assert.notEqual(status.state, "ready")
    assert.equal(status.assetUrl, undefined)
    assert.equal(status.sha256, undefined)
    assert.equal((await fetch(new URL(path, base))).status, 404)
    assert.equal((await fetch(new URL(ready.assetUrl, base))).status, 404)
  }
})

test("HTTP-only durable approvals produce withheld qualification candidates with no configured grants", async () => {
  await fault("quality-mode")
  const voice = "af_bella"
  await grant(voice, ["quality-first", "quality-second"])
  for (const passageId of ["quality-first", "quality-second"]) {
    const status = await prepare(passageId, voice, true)
    assert.equal(status.state, "unqualified")
    assert.equal(status.assetUrl, undefined)
    assert.equal(status.sha256, undefined)
    assert.equal(
      (await fetch(new URL(`/api/generation/assets/${status.id}`, base)))
        .status,
      404
    )
    const response = await command({ action: "candidate", id: status.id })
    assert.equal(response.status, 200)
    const candidate = await response.json()
    assert.equal(candidate.pack.voice, voice)
    assert.equal(candidate.notPublicApproval, true)
    assert.equal(
      (
        await command({
          action: "review",
          id: status.id,
          sha256: candidate.sha256,
          revision: 0,
          reviewer: "Matt",
          verdict: "accepted",
          evidence: "Synthetic fixture assertion, not actual listening",
        })
      ).status,
      200
    )
  }
  const bank = (await overview()).banks.find((b) => b.voice === voice)
  assert.equal(
    (
      await command({
        action: "review-bank",
        id: bank.id,
        sha256: bank.sha256,
        revision: 0,
        reviewer: "Matt",
        verdict: "accepted",
        evidence: "Synthetic bank assertion, not actual listening",
        cues: bank.cues.map((c) => ({
          ...c,
          evidence: "Synthetic cue assertion, not actual listening",
        })),
      })
    ).status,
    200
  )
  assert.equal(
    (await overview()).profiles.find((p) => p.voice === voice).qualified,
    true
  )
})

const inspect = async (id) =>
  (await fetch(new URL(`/__fixture/jobs/${id}`, base))).json()
const bytesEvidence = async (id) =>
  (await fetch(new URL(`/__fixture/evidence/${id}`, base))).json()
async function corrupt(id) {
  assert.equal(
    (await fetch(new URL(`/__fixture/corrupt/${id}`, base), { method: "POST" }))
      .status,
    200
  )
}

test("operator candidate inspection persists opening-identity corruption holds but never classifies transient R2 errors as corruption", async () => {
  const ready = await prepare("quality-first")
  assert.equal(ready.state, "ready")
  const bankId = "fixture-af_bella-bank-v1"
  const before = await inspect(ready.id)
  const bytesBefore = await bytesEvidence(ready.id)
  const auditBefore = (await overview()).audit.length
  await fault("r2-read-error")
  for (const [action, id] of [
    ["candidate", ready.id],
    ["candidate-bank", bankId],
  ]) {
    const response = await command({ action, id })
    assert.equal(response.status, 400)
    assert.match((await response.json()).error, /transient R2/)
  }
  const transient = await overview()
  assert.equal(transient.audit.length, auditBefore)
  assert.equal(
    transient.packs.find((p) => p.id === ready.id).control.state,
    "active"
  )
  assert.equal(
    transient.banks.find((b) => b.id === bankId).control.state,
    "active"
  )
  assert.equal(
    transient.profiles.find((p) => p.voice === "af_bella").qualified,
    true
  )
  await fault("")
  assert.deepEqual(await bytesEvidence(ready.id), bytesBefore)
  assert.equal(
    (await command({ action: "candidate", id: ready.id })).status,
    200
  )

  await corrupt(ready.id)
  const tampered = await bytesEvidence(ready.id)
  const response = await command({ action: "candidate", id: ready.id })
  assert.equal(response.status, 400)
  assert.match((await response.json()).error, /hash|checksum/i)
  const status = await (await fetch(new URL(ready.statusUrl, base))).json()
  assert.equal(status.state, "held")
  assert.equal(status.assetUrl, undefined)
  assert.equal(status.sha256, undefined)
  assert.equal((await fetch(new URL(ready.assetUrl, base))).status, 404)
  assert.equal(
    (await fetch(new URL(`/api/generation/banks/${bankId}`, base))).status,
    404
  )
  const after = await inspect(ready.id)
  assert.deepEqual(after.ready, before.ready)
  assert.equal(after.dispatches, before.dispatches)
  assert.deepEqual(await bytesEvidence(ready.id), tampered)
  assert.equal((await prepare("quality-first", "af_bella", true)).state, "held")
  assert.equal((await inspect(ready.id)).dispatches, before.dispatches)
})

async function qualify(voice) {
  await grant(voice, ["quality-first", "quality-second"])
  const candidates = []
  for (const passageId of ["quality-first", "quality-second"]) {
    const status = await prepare(passageId, voice, true)
    assert.equal(status.state, "unqualified")
    const candidate = await (
      await command({ action: "candidate", id: status.id })
    ).json()
    assert.equal(
      (
        await command({
          action: "review",
          id: status.id,
          sha256: candidate.sha256,
          revision: 0,
          reviewer: "Matt",
          verdict: "accepted",
          evidence: "Synthetic assertion, not actual listening",
        })
      ).status,
      200
    )
    candidates.push(status)
  }
  const bank = (await overview()).banks.find((b) => b.voice === voice)
  assert.equal(
    (
      await command({
        action: "review-bank",
        id: bank.id,
        sha256: bank.sha256,
        revision: 0,
        reviewer: "Matt",
        verdict: "accepted",
        evidence: "Synthetic bank assertion, not actual listening",
        cues: bank.cues.map((c) => ({
          ...c,
          evidence: "Synthetic cue assertion, not actual listening",
        })),
      })
    ).status,
    200
  )
  return { candidates, bank }
}

test("operator status inspection holds a corrupt bank and withholds every dependent pack without deleting bytes or retrying inference", async () => {
  const { candidates, bank } = await qualify("am_michael")
  const before = await Promise.all(candidates.map((c) => inspect(c.id)))
  for (const candidate of candidates)
    assert.equal(
      (await fetch(new URL(`/api/generation/assets/${candidate.id}`, base)))
        .status,
      200
    )
  await corrupt(bank.id)
  const tampered = await bytesEvidence(bank.id)
  const observed = await overview()
  assert.equal(
    observed.banks.find((b) => b.id === bank.id).control.state,
    "held"
  )
  assert.ok(observed.holds.some((h) => h.id === bank.id && h.automated))
  assert.equal(
    observed.profiles.find((p) => p.voice === "am_michael").qualified,
    false
  )
  assert.equal(
    (await fetch(new URL(`/api/generation/banks/${bank.id}`, base))).status,
    404
  )
  for (const [index, candidate] of candidates.entries()) {
    const status = await (
      await fetch(new URL(candidate.statusUrl, base))
    ).json()
    assert.equal(status.state, "unqualified")
    assert.equal(status.assetUrl, undefined)
    assert.equal(status.sha256, undefined)
    assert.equal(
      (await fetch(new URL(`/api/generation/assets/${candidate.id}`, base)))
        .status,
      404
    )
    const after = await inspect(candidate.id)
    assert.deepEqual(after.ready, before[index].ready)
    assert.equal(after.dispatches, before[index].dispatches)
  }
  assert.deepEqual(await bytesEvidence(bank.id), tampered)
})

test("operator candidate-bank inspection persists a strict-validation hold even when the configured checksum matches", async () => {
  await fault("strict-invalid-bank")
  const id = "fixture-bf_emma-bank-v1"
  const bytesBefore = await bytesEvidence(id)
  const response = await command({ action: "candidate-bank", id })
  assert.equal(response.status, 400)
  assert.match((await response.json()).error, /Bank identity mismatch/)
  const observed = await overview()
  const bank = observed.banks.find((b) => b.id === id)
  assert.equal(
    bank.sha256,
    bytesBefore.sha256,
    "checksum alone is not structural validation"
  )
  assert.equal(bank.control.state, "held")
  assert.ok(observed.holds.some((h) => h.id === id && h.automated))
  assert.equal(
    (await fetch(new URL(`/api/generation/banks/${id}`, base))).status,
    404
  )
  assert.deepEqual(await bytesEvidence(id), bytesBefore)
  await fault("")
})

test("durable approval revocation during a qualification run still fences publication and never grants inference retry", async () => {
  const passageId = "quality-sample-21"
  await grant("af_bella", [passageId])
  await fault("revoke-before-ready")
  const status = await prepare(passageId, "af_bella", true)
  assert.equal(status.state, "reconciliation")
  assert.equal(status.assetUrl, undefined)
  assert.equal(status.sha256, undefined)
  assert.equal(
    (await fetch(new URL(`/api/generation/assets/${status.id}`, base))).status,
    404
  )
  const before = await inspect(status.id)
  assert.ok(before.dispatches > 0)
  assert.equal(before.ready, undefined)
  const revoked = (await overview()).approvals.find(
    (a) =>
      a.scope === "publication" &&
      a.subject === `${passageId}/fixture-af_bella-pcm-v1`
  )
  assert.equal(revoked.approved, false)
  assert.equal(
    (await command({ action: "prepare", passageId, voice: "af_bella" })).status,
    400
  )
  await grant("af_bella", [passageId])
  for (let i = 0; i < 3; i++)
    assert.equal(
      (await prepare(passageId, "af_bella", true)).state,
      "reconciliation"
    )
  const after = await inspect(status.id)
  assert.equal(after.dispatches, before.dispatches)
  assert.equal(after.ready, undefined)
  await fault("")
})
