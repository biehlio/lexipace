import assert from "node:assert/strict"
import { before, after, beforeEach, afterEach, test } from "node:test"
import { chromium } from "playwright-core"

// No synthetic HTTP status/admission adapters: every command reaches the local
// integrated Worker, SQLite ledger, Workflow and private R2 delivery boundary.
const base = process.env.PRACTICE_URL
const authorization = "Bearer local-safety-operator-fixture-only"
let browser, page, context
const post = (path, data, headers = {}) =>
  context.request.post(`${base}${path}`, { data, headers })
const safety = (data) =>
  post("/api/generation/operator", data, { authorization })
const quality = (data) =>
  post("/api/generation/operator/quality", data, { authorization })
const overview = async () => (await quality({ action: "status" })).json()
const metrics = async () =>
  (await context.request.get(`${base}/__fixture/metrics`)).json()
const input = () => page.getByRole("textbox", { name: "Type the passage" })
const button = (name) => page.getByRole("button", { name, exact: true })
const text = (value) => page.getByText(value, { exact: true }).waitFor()
async function settle(status) {
  for (let i = 0; i < 300; i++) {
    if (status.state !== "preparing") return status
    await new Promise((resolve) => setTimeout(resolve, 50))
    status = await (
      await context.request.get(`${base}${status.statusUrl}`)
    ).json()
  }
  throw new Error("Integrated preparation did not settle")
}
async function prepare(passageId, voice = "af_bella", purpose) {
  const response = await post("/api/generation/prepare", {
    passageId,
    voice,
    ...(purpose ? { purpose } : {}),
  })
  assert.ok([200, 202].includes(response.status()), await response.text())
  return settle(await response.json())
}
async function bind(passageId) {
  const response = await post("/api/generation/session", { passageId })
  assert.equal(response.status(), 200, await response.text())
  return response.json()
}
async function open() {
  await page.goto(base)
  await page
    .getByRole("combobox", { name: "Prepare next passage", exact: true })
    .selectOption("0")
  await button("Synthetic partial edition").click()
}
async function check() {
  await button("Retry audio").click()
  await page
    .getByText("Preparing narration…", { exact: true })
    .waitFor({ state: "hidden" })
}
async function control(action, id) {
  const state = await overview()
  const item =
    state.packs.find((p) => p.id === id) ?? state.banks.find((b) => b.id === id)
  const response = await quality({
    action,
    id,
    revision: item.control.revision,
    evidence: "Synthetic integrated browser control, not human listening",
  })
  assert.equal(response.status(), 200, await response.text())
}
before(async () => {
  browser = await chromium.launch({
    channel: process.env.PRACTICE_BROWSER_CHANNEL || undefined,
  })
})
after(() => browser?.close())
beforeEach(async () => {
  context = await browser.newContext()
  page = await context.newPage()
  page.setDefaultTimeout(10000)
  await page.addInitScript(() => {
    window.plays = []
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.plays.push(
        document.querySelector('input[aria-label="Type the passage"]')?.value
      )
      return start.apply(this, args)
    }
  })
})
afterEach(async () => {
  await page.unrouteAll({ behavior: "wait" })
  await context.close()
})

test("real current/next admission cannot be forged, rebind fences obsolete lookahead, and unauthorized qualification changes no reservations or sends", async () => {
  const initial = await (await safety({ command: "status" })).json()
  const sends = (await metrics()).providerSends
  assert.equal(
    (
      await post("/api/generation/operator/quality", {
        action: "prepare",
        passageId: "partial-opening",
        voice: "af_bella",
      })
    ).status(),
    401
  )
  assert.equal(
    (
      await quality({
        action: "prepare",
        passageId: "partial-opening",
        voice: "af_bella",
      })
    ).status(),
    403
  )
  assert.equal(
    (
      await post("/api/generation/prepare", {
        passageId: "partial-opening",
        voice: "af_bella",
        qualification: true,
      })
    ).status(),
    400
  )
  const cursor = await bind("partial-opening")
  assert.equal(cursor.next, "partial-next")
  assert.equal(
    (
      await post("/api/generation/prepare", {
        passageId: "partial-jump",
        voice: "af_bella",
        purpose: "lookahead",
      })
    ).status(),
    403
  )
  assert.equal(
    (
      await post("/api/generation/prepare", {
        passageId: "partial-next",
        voice: "af_bella",
      })
    ).status(),
    403
  )
  await bind("partial-jump")
  assert.equal(
    (
      await post("/api/generation/prepare", {
        passageId: "partial-next",
        voice: "af_bella",
        purpose: "lookahead",
      })
    ).status(),
    403
  )
  const final = await (await safety({ command: "status" })).json()
  assert.deepEqual(final.accounting, initial.accounting)
  assert.deepEqual(final.storage, initial.storage)
  assert.equal((await metrics()).providerSends, sends)
  await bind("partial-opening")
  assert.equal((await prepare("partial-opening")).state, "ready")
  assert.equal(
    (await prepare("partial-next", "af_bella", "lookahead")).state,
    "ready"
  )
})

test("real exhausted quota preserves ready current narration, matching cues and silent next progress without buying another voice", async () => {
  const policy = await (await safety({ command: "status" })).json()
  const sends = (await metrics()).providerSends
  assert.equal(
    (
      await safety({ command: "configure", maxCalls: policy.accounting.calls })
    ).status(),
    200
  )
  try {
    await open()
    await text("Matching cues ready")
    await page
      .getByText("Preparing narration…", { exact: true })
      .waitFor({ state: "hidden" })
    await input().pressSequentially("Ox")
    await page.waitForFunction(() => window.plays.length > 0)
    await input().press("Backspace")
    assert.equal(await input().inputValue(), "O")
    await page
      .getByRole("combobox", { name: "Voice for all books" })
      .selectOption("bf_emma")
    const target = await page.getByLabel("Typing target").textContent()
    await input().pressSequentially(target.slice(1))
    await button("Continue").click()
    await page
      .getByText(/Generation: paused.*TTS allowance exhausted/)
      .waitFor()
    await text("Matching cues ready")
    await input().pressSequentially("Rx")
    await input().press("Backspace")
    assert.equal(await input().inputValue(), "R")
    await button("Continue silently").click()
    assert.equal(await input().inputValue(), "R")
    assert.equal((await metrics()).providerSends, sends)
  } finally {
    assert.equal(
      (
        await safety({ command: "configure", maxCalls: policy.policy.maxCalls })
      ).status(),
      200
    )
  }
})

test("real held lookahead and terminal withdrawal during asset loading retain typing and never deliver stale ready bytes", async () => {
  await bind("partial-opening")
  const next = await prepare("partial-next", "af_bella", "lookahead")
  await control("hold", next.id)
  await page.goto(base)
  await button("Synthetic partial edition").click()
  await page.getByText(/Next passage: held/).waitFor()
  await page
    .getByRole("combobox", { name: "Prepare next passage", exact: true })
    .selectOption("0")
  await button("Turn narration off").click()
  await input().pressSequentially(
    await page.getByLabel("Typing target").textContent()
  )
  await button("Continue").click()
  await button("Enable narration").click()
  await page.getByText(/Generation: held/).waitFor()
  await input().pressSequentially("R")
  assert.equal(await input().inputValue(), "R")
  assert.equal(
    (await context.request.get(`${base}${next.assetUrl}`)).status(),
    404
  )
  await control("release", next.id)
  // Detaching lookahead never cancels its shared job. Let it finish before
  // unrelated quality changes deliberately fence any in-flight authorization.
  for (let i = 0; i < 200; i++) {
    const state = await (await safety({ command: "status" })).json()
    if (!state.active) break
    assert.notEqual(
      state.jobs.find((j) => j.id === state.active).state,
      "reconciliation"
    )
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  assert.equal(
    (await (await safety({ command: "status" })).json()).active,
    null
  )
  await page.reload()
  // Obtain the real immutable current identity, then hold only network arrival.
  await bind("partial-opening")
  const current = await prepare("partial-opening")
  let release, arrived
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const loading = new Promise((resolve) => {
    arrived = resolve
  })
  await page.route(`**${current.assetUrl}`, async (route) => {
    arrived()
    await gate
    await route.continue()
  })
  await page.evaluate(() =>
    localStorage.removeItem("lexipace:reading-place:synthetic-partial-edition")
  )
  await page.reload()
  await page
    .getByRole("combobox", { name: "Prepare next passage", exact: true })
    .selectOption("0")
  // Chapter selection makes current exact independent of the saved place key.
  await button("Synthetic partial edition").click()
  await page
    .getByRole("combobox", { name: "Choose a chapter" })
    .selectOption("opening")
  try {
    await loading
    await input().pressSequentially("O")
    await control("withdraw", current.id)
  } finally {
    release()
  }
  await page.getByText(/Your current attempt is kept/).waitFor()
  assert.equal(await input().inputValue(), "O")
  assert.equal(
    (await context.request.get(`${base}${current.assetUrl}`)).status(),
    404
  )
  assert.equal(
    (await (await context.request.get(`${base}${current.statusUrl}`)).json())
      .state,
    "held"
  )
  const before = (await metrics()).providerSends
  await check()
  assert.equal(await input().inputValue(), "O")
  assert.equal((await metrics()).providerSends, before)
})

test("browser transitions a genuinely generated unqualified private candidate through exact synthetic reviews to ready without rebuying or losing progress", async () => {
  // This isolated scenario removes only preexisting fixture qualification evidence;
  // actual rights decisions, holds, accounting and reservations remain durable.
  await post("/__fixture/fault", "quality-mode")
  await page.goto(base)
  await page
    .getByRole("combobox", { name: "Voice for all books" })
    .selectOption("bm_george")
  await page
    .getByRole("combobox", { name: "Prepare next passage", exact: true })
    .selectOption("0")
  await button("Synthetic partial edition").click()
  await page
    .getByText(
      "Your current attempt is kept. Narration unavailable (HTTP 404).",
      { exact: true }
    )
    .waitFor()
  await input().pressSequentially("O")
  const candidates = []
  for (const passageId of [
    "quality-first",
    "quality-second",
    "partial-opening",
  ]) {
    await bind(passageId)
    const response = await quality({
      action: "prepare",
      passageId,
      voice: "bm_george",
    })
    assert.equal(response.status(), 202, await response.text())
    const candidate = await settle(await response.json())
    assert.equal(candidate.state, "unqualified", JSON.stringify(candidate))
    assert.equal(candidate.assetUrl, undefined)
    assert.equal(
      (
        await context.request.get(
          `${base}/api/generation/assets/${candidate.id}`
        )
      ).status(),
      404
    )
    candidates.push(candidate)
  }
  const sends = (await metrics()).providerSends
  for (const candidate of candidates.slice(0, 2)) {
    const response = await quality({ action: "candidate", id: candidate.id })
    assert.equal(response.status(), 200)
    const artifact = await response.json()
    assert.equal(artifact.notPublicApproval, true)
    assert.equal(
      (
        await quality({
          action: "review",
          id: candidate.id,
          sha256: artifact.sha256,
          revision: 0,
          reviewer: "Matt",
          verdict: "accepted",
          evidence:
            "Synthetic browser fixture assertion ONLY, no human listening",
        })
      ).status(),
      200
    )
  }
  const state = await overview()
  const bank = state.banks.find((b) => b.voice === "bm_george")
  assert.equal(
    state.profiles.find((p) => p.voice === "bm_george").qualified,
    false
  )
  assert.equal(
    (
      await quality({
        action: "review-bank",
        id: bank.id,
        sha256: bank.sha256,
        revision: 0,
        reviewer: "Matt",
        verdict: "accepted",
        evidence:
          "Synthetic browser fixture assertion ONLY, no human listening",
        cues: bank.cues.map((c) => ({
          ...c,
          evidence: "Synthetic exact cue assertion ONLY",
        })),
      })
    ).status(),
    200
  )
  assert.equal(
    (await overview()).profiles.find((p) => p.voice === "bm_george").qualified,
    true
  )
  const ready = await (
    await context.request.get(`${base}${candidates[2].statusUrl}`)
  ).json()
  assert.equal(ready.state, "ready")
  await check()
  assert.equal(await input().inputValue(), "O")
  await button("Enable narration").click()
  await text("Narration enabled · starts with the next sentence you type.")
  assert.deepEqual(await page.evaluate(() => window.plays), [])
  await input().pressSequentially("ld words. ")
  assert.deepEqual(await page.evaluate(() => window.plays), [])
  await input().pressSequentially("New")
  await page.waitForFunction(() => window.plays.length > 0)
  assert.equal((await metrics()).providerSends, sends)
  assert.equal(await input().inputValue(), "Old words. New")
})
