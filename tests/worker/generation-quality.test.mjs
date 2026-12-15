import { generationFetch as fetch } from "./generation-fetch.mjs"
import assert from "node:assert/strict"
import { test } from "node:test"
const base = process.env.PRACTICE_URL
const endpoint = "/api/generation/operator/quality"
const token = "local-safety-operator-fixture-only"
const invalidEvidence = [
  "x".repeat(2001),
  ` ${"x".repeat(1999)} `,
  " 1234567 ",
  "   short   ",
  "        ",
  null,
]
async function command(input, authorization = `Bearer ${token}`) {
  return fetch(new URL(endpoint, base), {
    method: "POST",
    headers: { authorization, "Content-Type": "application/json" },
    body: JSON.stringify(input),
  })
}
async function prepare(passageId = "synthetic-repeat") {
  const response = await fetch(new URL("/api/generation/prepare", base), {
    method: "POST",
    body: JSON.stringify({ passageId, voice: "af_bella" }),
  })
  assert.ok([200, 202].includes(response.status))
  let status = await response.json()
  for (let i = 0; i < 300 && status.state === "preparing"; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100))
    status = await (await fetch(new URL(status.statusUrl, base))).json()
  }
  return status
}
test("authenticated hold and withdrawal invalidate existing ready delivery without deleting validated bytes", async () => {
  const ready = await prepare()
  assert.equal(ready.state, "ready")
  for (const auth of ["", "Bearer wrong"])
    assert.equal((await command({ action: "status" }, auth)).status, 401)
  for (const evidence of invalidEvidence)
    assert.equal(
      (await command({ action: "hold", id: ready.id, revision: 0, evidence }))
        .status,
      400
    )
  let response = await command({
    action: "hold",
    id: ready.id,
    revision: 0,
    evidence: "x".repeat(2000),
  })
  assert.equal(response.status, 200)
  const status = await (await fetch(new URL(ready.statusUrl, base))).json()
  assert.equal(status.state, "held")
  assert.equal(status.assetUrl, undefined)
  assert.equal((await fetch(new URL(ready.assetUrl, base))).status, 404)
  assert.equal(
    (
      await command({
        action: "release",
        id: ready.id,
        revision: 0,
        evidence: "stale revision",
      })
    ).status,
    409
  )
  assert.equal(
    (
      await command({
        action: "release",
        id: ready.id,
        revision: 1,
        evidence: " 12345678 ",
      })
    ).status,
    200
  )
  assert.equal((await fetch(new URL(ready.assetUrl, base))).status, 200)
  assert.equal(
    (
      await command({
        action: "withdraw",
        id: ready.id,
        revision: 2,
        evidence: "Synthetic withdrawal",
      })
    ).status,
    200
  )
  assert.equal((await fetch(new URL(ready.assetUrl, base))).status, 404)
  const observed = await (await command({ action: "status" })).json()
  assert.equal(observed.packs.find((p) => p.id === ready.id).validated, true)
  assert.equal(
    observed.packs.find((p) => p.id === ready.id).control.state,
    "withdrawn"
  )
})

test("versioned independent approvals and exact listening evidence qualify only the two configured opening artifacts and nine cues", async () => {
  await fetch(new URL("/__fixture/fault", base), {
    method: "POST",
    body: "quality-mode",
  })
  const denied = await fetch(new URL("/api/generation/prepare", base), {
    method: "POST",
    body: JSON.stringify({ passageId: "quality-first", voice: "af_bella" }),
  })
  assert.equal(denied.status, 400)
  let overview = await (await command({ action: "status" })).json()
  assert.ok(
    overview.approvals,
    "operator can inspect exact approval fingerprints"
  )
  const profile = overview.profiles.find((p) => p.voice === "af_bella")
  assert.equal(profile.qualified, false)
  const candidates = []
  for (const passageId of ["quality-first", "quality-second"]) {
    const result = await command({
      action: "prepare",
      passageId,
      voice: "af_bella",
    })
    assert.equal(result.status, 202)
    let status = await result.json()
    for (let i = 0; i < 300 && status.state === "preparing"; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100))
      status = await (await fetch(new URL(status.statusUrl, base))).json()
    }
    assert.equal(status.state, "unqualified")
    assert.equal(status.assetUrl, undefined)
    assert.equal(
      (await fetch(new URL(`/api/generation/assets/${status.id}`, base)))
        .status,
      404
    )
    assert.equal(
      (await command({ action: "candidate", id: status.id }, "")).status,
      401
    )
    const candidate = await (
      await command({ action: "candidate", id: status.id })
    ).json()
    assert.equal(candidate.pack.version, 3)
    assert.equal(candidate.notPublicApproval, true)
    candidates.push(status.id)
  }
  overview = await (await command({ action: "status" })).json()
  for (const id of candidates) {
    const pack = overview.packs.find((p) => p.id === id)
    assert.equal(
      (
        await command({
          action: "review",
          id,
          sha256: "0".repeat(64),
          revision: 0,
          reviewer: "Matt",
          verdict: "accepted",
          evidence: "Synthetic fixture assertion only",
        })
      ).status,
      409
    )
    for (const evidence of invalidEvidence)
      assert.equal(
        (
          await command({
            action: "review",
            id,
            sha256: pack.sha256,
            revision: 0,
            reviewer: "Matt",
            verdict: "accepted",
            evidence,
          })
        ).status,
        400
      )
    assert.equal(
      (
        await command({
          action: "review",
          id,
          sha256: pack.sha256,
          revision: 0,
          reviewer: "Matt",
          verdict: "accepted",
          evidence: "x".repeat(2000),
        })
      ).status,
      200
    )
  }
  assert.equal(
    (await (await command({ action: "status" })).json()).profiles.find(
      (p) => p.voice === "af_bella"
    ).qualified,
    false
  )
  const bank = overview.banks.find((b) => b.voice === "af_bella")
  for (const evidence of invalidEvidence) {
    const review = {
      action: "review-bank",
      id: bank.id,
      sha256: bank.sha256,
      revision: 0,
      reviewer: "Matt",
      verdict: "accepted",
      evidence: "x".repeat(2000),
      cues: bank.cues.map((cue) => ({
        ...cue,
        evidence: "Synthetic cue fixture only",
      })),
    }
    assert.equal((await command({ ...review, evidence })).status, 400)
    review.cues[0].evidence = evidence
    assert.equal((await command(review)).status, 400)
  }
  assert.equal(
    (
      await command({
        action: "review-bank",
        id: bank.id,
        sha256: bank.sha256,
        revision: 0,
        reviewer: "Matt",
        verdict: "accepted",
        evidence: "x".repeat(2000),
        cues: bank.cues
          .slice(0, 8)
          .map((c) => ({ ...c, evidence: "Synthetic cue fixture only" })),
      })
    ).status,
    400
  )
  assert.equal(
    (
      await command({
        action: "review-bank",
        id: bank.id,
        sha256: bank.sha256,
        revision: 0,
        reviewer: "Matt",
        verdict: "accepted",
        evidence: "x".repeat(2000),
        cues: bank.cues.map((c, i) => ({
          ...c,
          evidence: i === 0 ? "x".repeat(2000) : "Synthetic cue fixture only",
        })),
      })
    ).status,
    200
  )
  const qualified = await (await command({ action: "status" })).json()
  assert.equal(
    qualified.profiles.find((p) => p.voice === "af_bella").qualified,
    true
  )
  assert.equal(
    (await fetch(new URL(`/api/generation/assets/${candidates[0]}`, base)))
      .status,
    200
  )
  const grant = qualified.approvals.find(
    (a) =>
      a.scope === "publication" &&
      a.subject === "quality-first/fixture-af_bella-pcm-v1"
  )
  for (const record of invalidEvidence)
    assert.equal(
      (
        await command({
          action: "approval",
          ...grant,
          decision: "withdraw",
          record,
        })
      ).status,
      400
    )
  assert.equal(
    (
      await command({
        action: "approval",
        ...grant,
        decision: "withdraw",
        record: "x".repeat(2000),
      })
    ).status,
    200
  )
  assert.equal(
    (await fetch(new URL(`/api/generation/assets/${candidates[0]}`, base)))
      .status,
    404
  )
  assert.equal(
    (await (await command({ action: "status" })).json()).profiles.find(
      (p) => p.voice === "af_bella"
    ).qualified,
    true,
    "publication rights are not listening qualification"
  )
  assert.equal(
    (
      await command({
        action: "approval",
        ...grant,
        revision: 1,
        fingerprint: "0".repeat(64),
        decision: "approve",
        record: "Synthetic stale fingerprint",
      })
    ).status,
    409
  )
  assert.equal(
    (
      await command({
        action: "approval",
        ...grant,
        revision: 1,
        decision: "approve",
        record: "Synthetic explicit publication test grant",
      })
    ).status,
    200
  )
  assert.equal(
    (await fetch(new URL(`/api/generation/assets/${candidates[0]}`, base)))
      .status,
    200
  )
  await fetch(new URL("/__fixture/fault", base), { method: "POST", body: "" })
})

test("all four voices need their own opening pack and nine-cue acceptance; stale profiles cannot inherit qualification", async () => {
  for (const voice of ["am_michael", "bf_emma", "bm_george"]) {
    const before = await (await command({ action: "status" })).json()
    assert.equal(
      before.profiles.find((p) => p.voice === voice).qualified,
      false
    )
    for (const passageId of ["quality-first", "quality-second"]) {
      let result = await (
        await command({ action: "prepare", passageId, voice })
      ).json()
      for (let i = 0; i < 300 && result.state === "preparing"; i++) {
        await new Promise((resolve) => setTimeout(resolve, 100))
        result = await (await fetch(new URL(result.statusUrl, base))).json()
      }
      assert.equal(result.state, "unqualified")
      const candidate = await (
        await command({ action: "candidate", id: result.id })
      ).json()
      assert.equal(candidate.pack.voice, voice)
      assert.equal(candidate.notPublicApproval, true)
      assert.equal(
        (
          await command({
            action: "review",
            id: result.id,
            sha256: candidate.sha256,
            revision: 0,
            reviewer: "Matt",
            verdict: "accepted",
            evidence: "Synthetic fixture assertion only",
          })
        ).status,
        200
      )
    }
    const overview = await (await command({ action: "status" })).json()
    assert.equal(
      overview.profiles.find((p) => p.voice === voice).qualified,
      false
    )
    const bank = overview.banks.find((b) => b.voice === voice)
    assert.equal(
      (
        await command({
          action: "review-bank",
          id: bank.id,
          sha256: bank.sha256,
          revision: 0,
          reviewer: "Matt",
          verdict: "accepted",
          evidence: "Synthetic bank acceptance only",
          cues: bank.cues.map((c) => ({
            ...c,
            evidence: "Synthetic cue acceptance only",
          })),
        })
      ).status,
      200
    )
    assert.equal(
      (await fetch(new URL(`/api/generation/banks/${bank.id}`, base))).status,
      200
    )
  }
  for (const fault of [
    "changed-settings",
    "changed-provider",
    "changed-model",
    "changed-bank-checksum",
  ]) {
    await fetch(new URL("/__fixture/fault", base), {
      method: "POST",
      body: fault,
    })
    const overview = await (await command({ action: "status" })).json()
    assert.equal(
      overview.profiles.find((p) => p.voice === "af_bella").qualified,
      false,
      fault
    )
    const response = await command({
      action: "prepare",
      passageId: "quality-first",
      voice: "af_bella",
    })
    assert.equal(
      response.status,
      400,
      "cannot change immutable profile or bank under the same ID"
    )
    assert.equal(
      (
        await fetch(
          new URL("/api/generation/banks/fixture-af_bella-bank-v1", base)
        )
      ).status,
      404
    )
  }
  await fetch(new URL("/__fixture/fault", base), { method: "POST", body: "" })
  const restored = await (await command({ action: "status" })).json()
  const bank = restored.banks.find((b) => b.voice === "af_bella")
  assert.equal(
    bank.control.state,
    "held",
    "the operator detected the checksum fault"
  )
  assert.equal(bank.control.automated, true)
  assert.equal(
    (
      await command({
        action: "release",
        id: bank.id,
        revision: bank.control.revision,
        evidence:
          "Synthetic catalog fault restored; original bank bytes unchanged",
      })
    ).status,
    200
  )
})

test("persisted per-voice one-in-20 review sampling ignores cache and duplicates and never blocks routine delivery", async () => {
  const before = await (await command({ action: "status" })).json()
  const start = before.counters.find((c) => c.voice === "af_bella").generated
  const target = Math.floor(start / 20 + 1) * 20
  let last
  for (let i = 0; i < target - start; i++) {
    last = await prepare(`quality-sample-${i}`)
    assert.equal(last.state, "ready")
    assert.equal((await fetch(new URL(last.assetUrl, base))).status, 200)
    assert.equal((await prepare(`quality-sample-${i}`)).id, last.id)
  }
  const overview = await (await command({ action: "status" })).json()
  assert.equal(
    overview.counters.find((c) => c.voice === "af_bella").generated,
    target
  )
  const sample = overview.packs.find((p) => p.id === last.id)
  assert.equal(sample.sample, true)
  assert.equal(sample.ordinal, target)
  assert.equal(sample.review, undefined)
  assert.equal(
    (await fetch(new URL(last.assetUrl, base))).status,
    200,
    "routine review is nonblocking"
  )
  assert.equal(
    (
      await command({
        action: "review",
        id: last.id,
        sha256: sample.sha256,
        revision: 0,
        reviewer: "Matt",
        verdict: "rejected",
        evidence: "Synthetic listening rejection",
      })
    ).status,
    200
  )
  assert.equal((await fetch(new URL(last.assetUrl, base))).status, 404)
  const observed = await (await command({ action: "status" })).json()
  assert.equal(observed.packs.find((p) => p.id === last.id).validated, true)
  assert.equal(
    observed.counters.find((c) => c.voice === "af_bella").generated,
    target
  )
})

test("holds racing pointer publication and withdrawal during delivery cannot expose candidate bytes", async () => {
  await fetch(new URL("/__fixture/fault", base), {
    method: "POST",
    body: "hold-before-ready",
  })
  const held = await prepare("quality-sample-20")
  assert.equal(held.state, "held")
  assert.equal(held.assetUrl, undefined)
  assert.equal(
    (await fetch(new URL(`/api/generation/assets/${held.id}`, base))).status,
    404
  )
  const overview = await (await command({ action: "status" })).json()
  const stored = overview.packs.find((p) => p.id === held.id)
  assert.equal(stored.validated, true)
  assert.equal(
    (
      await command({
        action: "release",
        id: held.id,
        revision: stored.control.revision,
        evidence: "Synthetic racing hold resolved",
      })
    ).status,
    200
  )
  await fetch(new URL("/__fixture/fault", base), {
    method: "POST",
    body: "withdraw-during-delivery",
  })
  assert.equal(
    (await fetch(new URL(`/api/generation/assets/${held.id}`, base))).status,
    404
  )
  const after = await (await command({ action: "status" })).json()
  assert.equal(
    after.packs.find((p) => p.id === held.id).control.state,
    "withdrawn"
  )
  assert.equal(after.packs.find((p) => p.id === held.id).validated, true)
  await fetch(new URL("/__fixture/fault", base), { method: "POST", body: "" })
})

test("automated suspicious PCM is held, cannot be listened into readiness or silently resubmitted", async () => {
  await fetch(new URL("/__fixture/fault", base), {
    method: "POST",
    body: "silent",
  })
  const held = await prepare("quality-sample-21")
  assert.equal(held.state, "held")
  assert.equal(held.assetUrl, undefined)
  assert.equal(
    (await fetch(new URL(`/api/generation/assets/${held.id}`, base))).status,
    404
  )
  assert.equal(
    (
      await command({
        action: "review",
        id: held.id,
        revision: 0,
        reviewer: "Matt",
        verdict: "accepted",
        sha256: "0".repeat(64),
        evidence: "Cannot approve invalid bytes",
      })
    ).status,
    400
  )
  assert.equal((await prepare("quality-sample-21")).state, "held")
  const observed = await (
    await fetch(new URL(`/__fixture/jobs/${held.id}`, base))
  ).json()
  assert.equal(observed.dispatches, 1)
  assert.equal(observed.ready, undefined)
  await fetch(new URL("/__fixture/fault", base), { method: "POST", body: "" })
})

test("positively detected candidate and shared bank corruption persist holds without repurchase or deleting evidence", async () => {
  const ready = await prepare("quality-sample-0")
  assert.equal(ready.state, "ready")
  const inspect = async (id) =>
    (await fetch(new URL(`/__fixture/jobs/${id}`, base))).json()
  const before = await inspect(ready.id)
  assert.equal(
    (
      await fetch(new URL(`/__fixture/corrupt/${ready.id}`, base), {
        method: "POST",
      })
    ).status,
    200
  )
  assert.equal((await fetch(new URL(ready.assetUrl, base))).status, 404)
  const withheld = await (await fetch(new URL(ready.statusUrl, base))).json()
  assert.equal(withheld.state, "held")
  assert.equal(withheld.assetUrl, undefined)
  assert.equal(withheld.sha256, undefined)
  assert.equal(withheld.statusUrl, ready.statusUrl)
  const after = await inspect(ready.id)
  assert.deepEqual(after.ready, before.ready)
  assert.equal(after.dispatches, before.dispatches)

  const dependent = await prepare("quality-first")
  assert.equal(dependent.state, "ready")
  const dependentBefore = await inspect(dependent.id)
  const bankId = "fixture-af_bella-bank-v1"
  assert.equal(
    (
      await fetch(new URL(`/__fixture/corrupt/${bankId}`, base), {
        method: "POST",
      })
    ).status,
    200
  )
  assert.equal(
    (await fetch(new URL(`/api/generation/banks/${bankId}`, base))).status,
    404
  )
  const bankStatus = await (await command({ action: "status" })).json()
  assert.equal(
    bankStatus.banks.find((b) => b.id === bankId).control.state,
    "held"
  )
  const dependentStatus = await (
    await fetch(new URL(dependent.statusUrl, base))
  ).json()
  assert.equal(dependentStatus.state, "unqualified")
  assert.equal(dependentStatus.assetUrl, undefined)
  assert.equal(dependentStatus.sha256, undefined)
  assert.equal((await fetch(new URL(dependent.assetUrl, base))).status, 404)
  const dependentAfter = await inspect(dependent.id)
  assert.deepEqual(dependentAfter.ready, dependentBefore.ready)
  assert.equal(dependentAfter.dispatches, dependentBefore.dispatches)
})
