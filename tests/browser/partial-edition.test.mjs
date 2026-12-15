import assert from "node:assert/strict"
import { before, after, beforeEach, afterEach, test } from "node:test"
import { chromium } from "playwright-core"

let browser, page, requests, assetRequests
before(async () => {
  browser = await chromium.launch({
    channel: process.env.PRACTICE_BROWSER_CHANNEL || undefined,
  })
})
after(() => browser?.close())
beforeEach(async () => {
  const context = await browser.newContext()
  page = await context.newPage()
  page.setDefaultTimeout(10000)
  requests = []
  assetRequests = []
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/generation/assets/"))
      assetRequests.push(r.url())
    if (
      new URL(r.url()).pathname.startsWith("/api/generation/") &&
      r.method() === "POST"
    )
      requests.push({ path: new URL(r.url()).pathname, ...r.postDataJSON() })
  })
  await page.addInitScript(() => {
    window.plays = []
    window.activationCount = 0
    window.audioContexts = []
    const activated = new WeakSet()
    const resume = AudioContext.prototype.resume
    AudioContext.prototype.resume = function () {
      if (!activated.has(this)) {
        activated.add(this)
        window.activationCount++
        window.audioContexts.push(this)
      }
      return resume.call(this)
    }
    const hashes = new WeakMap()
    const decode = AudioContext.prototype.decodeAudioData
    AudioContext.prototype.decodeAudioData = async function (bytes) {
      const hash = Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
        (b) => b.toString(16).padStart(2, "0")
      ).join("")
      const buffer = await decode.call(this, bytes)
      hashes.set(buffer, hash)
      if (window.holdDecode) {
        window.decodeHeld = true
        await new Promise((resolve) => {
          window.releaseDecode = resolve
        })
      }
      return buffer
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.plays.push({
        hash: hashes.get(this.buffer),
        rate: this.playbackRate.value,
        typed: document.querySelector('input[aria-label="Type the passage"]')
          ?.value,
      })
      return start.apply(this, args)
    }
  })
  await page.goto(process.env.PRACTICE_URL)
  await page
    .getByRole("combobox", { name: "Prepare next passage", exact: true })
    .waitFor()
})
afterEach(async () => {
  await page.unrouteAll({ behavior: "wait" })
  await page.context().close()
})
const button = (name) => page.getByRole("button", { name, exact: true })
const input = () => page.getByRole("textbox", { name: "Type the passage" })
const voice = () => page.getByRole("combobox", { name: "Voice for all books" })
const lookahead = () =>
  page.getByRole("combobox", { name: "Prepare next passage", exact: true })
const status = (text) => page.getByText(text, { exact: true }).waitFor()
const open = () => button("Synthetic partial edition").click()
const ready = () =>
  page
    .getByText("Preparing narration…", { exact: true })
    .waitFor({ state: "hidden" })
const plays = () => page.evaluate(() => window.plays)
const complete = async () => {
  const target = await page.getByLabel("Typing target").textContent()
  const typed = await input().inputValue()
  await input().pressSequentially(target.slice(typed.length))
}
function gate() {
  let release
  const waiting = new Promise((resolve) => {
    release = resolve
  })
  return { waiting, release }
}

// Actual shared generation and delivery, with only the reader response delayed.
test("late generated audio requires Enable, skips backlog, and speaks only fully typed next-sentence clips while cues work independently", async () => {
  await lookahead().selectOption("0")
  await button("Practice settings").click()
  await page
    .getByRole("combobox", { name: "Minimum words per readback" })
    .selectOption("1")
  const held = gate()
  let pack
  page.on("response", async (response) => {
    if (response.url().includes("/api/generation/assets/"))
      pack = await response.json()
  })
  await page.route("**/api/generation/prepare", async (route) => {
    const response = await route.fetch()
    await held.waiting
    await route.fulfill({ response }).catch(() => {})
  })
  try {
    await open()
    await status("Matching cues ready")
    await input().pressSequentially("Ox")
    await page.waitForFunction(() => window.plays.length === 1)
    await input().press("Backspace")
    assert.equal(await input().inputValue(), "O")
    await page.evaluate(() => {
      window.plays = []
    })
    held.release()
    await status("Narration ready · enable from the next sentence.")
    assert.deepEqual(await plays(), [])
    await button("Enable narration").click()
    await status("Narration enabled · starts with the next sentence you type.")
    await input().pressSequentially("ld words. ")
    assert.deepEqual(
      await plays(),
      [],
      "neither prior sentence nor its completed words are replayed"
    )
    await input().pressSequentially("Ne")
    assert.deepEqual(await plays(), [], "unfinished word is silent")
    await input().pressSequentially("w")
    await page.waitForFunction(() => window.plays.length === 1)
    assert.equal((await plays())[0].hash, pack.clips["word:New"].sha256)
    await input().pressSequentially(" words.")
    await page
      .waitForFunction(
        (hash) => window.plays.some((p) => p.hash === hash),
        pack.clips["sentence:11"].sha256
      )
      .catch(async (error) => {
        console.error("Readback playback diagnostic", {
          typed: await input().inputValue(),
          plays: await plays(),
          contexts: await page.evaluate(() =>
            window.audioContexts.map((context) => ({
              state: context.state,
              currentTime: context.currentTime,
            }))
          ),
        })
        throw error
      })
    assert.deepEqual(
      (await plays()).map((p) => p.hash),
      [pack.clips["word:New"].sha256, pack.clips["sentence:11"].sha256]
    )
    assert.equal(
      (await plays()).every((p) => p.rate === 1),
      true
    )
    assert.equal(await input().inputValue(), "Old words. New words.")
    assert.deepEqual(
      requests.map((r) => r.path),
      ["/api/generation/session", "/api/generation/prepare"]
    )
  } finally {
    held.release()
  }
})

test("one selected-voice next passage is ready without decoding or speech; final-sentence activation defers clearly and Continue applies pending voice", async () => {
  await open()
  await ready()
  await status("Next passage: narration asset ready")
  assert.deepEqual(
    requests
      .filter((r) => r.path.endsWith("/prepare"))
      .map(({ passageId, voice, purpose }) => ({ passageId, voice, purpose })),
    [
      { passageId: "partial-opening", voice: "af_bella", purpose: undefined },
      { passageId: "partial-next", voice: "af_bella", purpose: "lookahead" },
    ]
  )
  assert.deepEqual(await plays(), [])
  await button("Turn narration off").click()
  await input().pressSequentially("Old words. New words. L")
  await button("Enable narration").click()
  await status("Final sentence · narration will start at the next passage.")
  assert.equal(await input().inputValue(), "Old words. New words. L")
  assert.deepEqual(await plays(), [])
  await voice().selectOption("bf_emma")
  await status("Pending voice: bf_emma · starts at the next passage.")
  await status("Next passage: narration asset ready")
  await complete()
  await button("Continue").click()
  await status("Active voice: bf_emma")
  await ready()
  assert.equal(await input().inputValue(), "")
  assert.deepEqual(await plays(), [])
  assert.ok(
    requests.find(
      (r) => r.path.endsWith("/advance") && r.passageId === "partial-next"
    )
  )
  await input().pressSequentially("Rest")
  await page.waitForFunction(() => window.plays.length > 0)
})

for (const state of [
  "queued",
  "running",
  "held",
  "unqualified",
  "paused",
  "failed",
  "reconciliation",
]) {
  test(`${state} preparation preserves silent progress and independent matching cues with no advertised asset`, async () => {
    await lookahead().selectOption("0")
    // Transport-state fixture only: other cases prove actual generation and R2.
    await page.route("**/api/generation/prepare", (route) =>
      route.fulfill({
        status: 202,
        json: {
          version: 1,
          id: "a".repeat(64),
          state,
          statusUrl: `/api/generation/jobs/${"a".repeat(64)}`,
          reason: `Synthetic ${state}`,
        },
      })
    )
    await page.route("**/api/generation/jobs/**", (route) =>
      route.fulfill({
        json: {
          version: 1,
          id: "a".repeat(64),
          state,
          statusUrl: `/api/generation/jobs/${"a".repeat(64)}`,
          reason: `Synthetic ${state}`,
        },
      })
    )
    await open()
    await status("Matching cues ready")
    await page
      .getByText(`Generation: ${state} · Synthetic ${state}`, { exact: true })
      .waitFor()
    await input().pressSequentially("Ox")
    await page.waitForFunction(() => window.plays.length === 1)
    await input().press("Backspace")
    assert.equal(await input().inputValue(), "O")
    assert.deepEqual(assetRequests, [])
    if (!["queued", "running"].includes(state)) {
      await button("Retry audio").click()
      await page.getByText(/Your current attempt is kept/).waitFor()
      assert.equal(await input().inputValue(), "O")
      await button("Continue silently").click()
      assert.equal(await input().inputValue(), "O")
    }
  })
}

test("unavailable next narration never blocks Continue; chapter jump and reopen retain voice-independent passage, not partial input or scores", async () => {
  await page.route("**/api/generation/prepare", async (route) => {
    if (route.request().postDataJSON().passageId !== "partial-next")
      return route.continue()
    return route.fulfill({
      status: 202,
      json: {
        version: 1,
        id: "b".repeat(64),
        state: "held",
        statusUrl: `/api/generation/jobs/${"b".repeat(64)}`,
        reason: "Synthetic quality hold",
      },
    })
  })
  await open()
  await ready()
  await page.getByText(/Next passage: held/).waitFor()
  await button("Turn narration off").click()
  await complete()
  await button("Continue").click()
  assert.equal(await input().inputValue(), "")
  assert.equal(
    await page.getByLabel("Typing target").textContent(),
    "Rest here."
  )
  await input().pressSequentially("R")
  await voice().selectOption("bm_george")
  await page
    .getByRole("combobox", { name: "Choose a chapter" })
    .selectOption("ending")
  await status("Active voice: bm_george")
  await input().pressSequentially("J")
  assert.ok(
    requests
      .filter((r) => r.path.endsWith("/session"))
      .some((r) => r.passageId === "partial-jump")
  )
  await page.reload()
  await voice().selectOption("am_michael")
  await open()
  await status("Active voice: am_michael")
  assert.equal(
    await page.getByLabel("Typing target").textContent(),
    "Jump ahead. Stay here."
  )
  assert.equal(await input().inputValue(), "")
})

test("late cursor response is serialized before newer jump, cannot prepare obsolete text, and never blocks typing", async () => {
  await lookahead().selectOption("0")
  const held = gate(),
    arrived = gate()
  let first = true
  await page.route("**/api/generation/session", async (route) => {
    if (!first) return route.continue()
    first = false
    const response = await route.fetch()
    arrived.release()
    await held.waiting
    await route.fulfill({ response }).catch(() => {})
  })
  try {
    await open()
    await arrived.waiting
    await input().pressSequentially("O")
    await page
      .getByRole("combobox", { name: "Choose a chapter" })
      .selectOption("ending")
    await input().pressSequentially("J")
    assert.equal(await input().inputValue(), "J")
    held.release()
    await ready()
    assert.equal(await input().inputValue(), "J")
    assert.equal(
      requests.some(
        (r) => r.path.endsWith("/prepare") && r.passageId === "partial-opening"
      ),
      false
    )
    assert.equal(
      requests.filter((r) => r.path.endsWith("/session")).at(-1).passageId,
      "partial-jump"
    )
  } finally {
    held.release()
  }
})

test("superseded decode cannot replace a jumped passage or its pending voice", async () => {
  await lookahead().selectOption("0")
  await page.evaluate(() => {
    window.holdDecode = true
  })
  await open()
  await page.waitForFunction(() => window.decodeHeld)
  await input().pressSequentially("O")
  await voice().selectOption("bm_george")
  await page.evaluate(() => {
    window.holdDecode = false
  })
  await page
    .getByRole("combobox", { name: "Choose a chapter" })
    .selectOption("ending")
  await status("Active voice: bm_george")
  await ready()
  await page.evaluate(() => window.releaseDecode?.())
  assert.equal(
    await page.getByLabel("Typing target").textContent(),
    "Jump ahead. Stay here."
  )
  assert.equal(await input().inputValue(), "")
  assert.deepEqual(await plays(), [])
})

test("failed session issuance never blocks practice or cues; explicit silent-to-ready Enable uses fresh activation and preserves input", async () => {
  await lookahead().selectOption("0")
  let rejected = true
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.route("**/api/generation/session", async (route) => {
    if (rejected)
      return route.fulfill({
        status: 403,
        json: { error: "Synthetic issuance denied" },
      })
    return route.continue()
  })
  await open()
  await status("Matching cues ready")
  await page.getByText(/Generation admission unavailable/).waitFor()
  await input().pressSequentially("Ox")
  await input().press("Backspace")
  assert.equal(await input().inputValue(), "O")
  assert.equal(
    requests.filter((r) => r.path.endsWith("/session")).length,
    1,
    "issuance rejection is shared, not retried automatically"
  )
  assert.equal(requests.filter((r) => r.path.endsWith("/prepare")).length, 0)
  await button("Continue silently").click()
  rejected = false
  const contextsBefore = await page.evaluate(() => window.activationCount)
  await button("Enable narration").click()
  await status("Narration enabled · starts with the next sentence you type.")
  assert.equal(
    await page.evaluate(() => window.activationCount),
    contextsBefore + 1
  )
  assert.deepEqual(errors, [])
  assert.equal(await input().inputValue(), "O")
  assert.equal(requests.filter((r) => r.path.endsWith("/session")).length, 2)
  await page.evaluate(() => {
    window.plays = []
  })
  await input().pressSequentially("ld words. ")
  assert.deepEqual(await plays(), [])
  await input().pressSequentially("New")
  await page.waitForFunction(() => window.plays.length === 1)
})

test("ready asset fetching and browser decoding are distinct from shared generation, and delayed decode cannot enable mid-practice", async () => {
  await lookahead().selectOption("0")
  const held = gate(),
    arrived = gate()
  await page.route("**/api/generation/assets/**", async (route) => {
    const response = await route.fetch()
    arrived.release()
    await held.waiting
    await route.fulfill({ response }).catch(() => {})
  })
  try {
    await open()
    await arrived.waiting
    await status("Narration asset ready · fetching audio…")
    await status("Matching cues ready")
    await page.evaluate(() => {
      window.holdDecode = true
    })
    held.release()
    await status("Narration fetched · decoding audio…")
    await page.waitForFunction(() => window.decodeHeld)
    await input().pressSequentially("O")
    await page.evaluate(() => {
      window.holdDecode = false
      window.releaseDecode()
    })
    await status("Narration ready · enable from the next sentence.")
    assert.equal(await input().inputValue(), "O")
    assert.deepEqual(await plays(), [])
  } finally {
    held.release()
  }
})

test("obsolete selected-voice generated preload cannot win after a new voice and chapter jump", async () => {
  const held = gate(),
    arrived = gate()
  let oldAsset
  await page.route("**/api/generation/prepare", async (route) => {
    const response = await route.fetch()
    const result = await response.json()
    if (
      route.request().postDataJSON().purpose === "lookahead" &&
      route.request().postDataJSON().voice === "af_bella"
    )
      oldAsset = `/api/generation/assets/${result.id}`
    await route.fulfill({ response }).catch(() => {})
  })
  await page.route("**/api/generation/assets/**", async (route) => {
    if (new URL(route.request().url()).pathname !== oldAsset)
      return route.continue()
    const response = await route.fetch()
    arrived.release()
    await held.waiting
    await route.fulfill({ response }).catch(() => {})
  })
  try {
    await open()
    await ready()
    await arrived.waiting
    await input().pressSequentially("O")
    await voice().selectOption("bm_george")
    await page
      .getByRole("combobox", { name: "Choose a chapter" })
      .selectOption("ending")
    await status("Active voice: bm_george")
    held.release()
    await ready()
    assert.equal(await input().inputValue(), "")
    assert.equal(
      await page.getByLabel("Typing target").textContent(),
      "Jump ahead. Stay here."
    )
    assert.deepEqual(await plays(), [])
    assert.ok(
      requests.some(
        (r) =>
          r.path.endsWith("/prepare") &&
          r.passageId === "partial-jump" &&
          r.voice === "bm_george"
      )
    )
  } finally {
    held.release()
  }
})

test("navigation detaches only its reader; another reader joins the same durable preparation without another send", async () => {
  await lookahead().selectOption("0")
  await voice().selectOption("am_michael")
  const held = gate(),
    arrived = gate()
  let job
  await page.route("**/api/generation/prepare", async (route) => {
    const response = await route.fetch()
    job = await response.json()
    arrived.release()
    await held.waiting
    await route.fulfill({ response }).catch(() => {})
  })
  try {
    await open()
    await arrived.waiting
    assert.equal(
      job.state,
      "preparing",
      "this unused voice starts real shared work before navigation"
    )
    await button("Back to books").click()
    held.release()
    const other = await browser.newContext()
    try {
      const root = process.env.PRACTICE_URL
      const admission = await other.request.post(
        `${root}/api/generation/session`,
        { data: { passageId: "partial-opening" } }
      )
      assert.equal(admission.ok(), true)
      const response = await other.request.post(
        `${root}/api/generation/prepare`,
        { data: { passageId: "partial-opening", voice: "am_michael" } }
      )
      const joined = await response.json()
      assert.equal(joined.id, job.id)
      let current = joined
      for (
        let i = 0;
        i < 100 && ["preparing", "queued", "running"].includes(current.state);
        i++
      ) {
        await new Promise((resolve) => setTimeout(resolve, 100))
        current = await (
          await other.request.get(`${root}${joined.statusUrl}`)
        ).json()
      }
      assert.equal(current.state, "ready")
      const asset = await (
        await other.request.get(`${root}${current.assetUrl}`)
      ).json()
      const observed = await (
        await other.request.get(`${root}/__fixture/jobs/${job.id}`)
      ).json()
      assert.equal(
        observed.dispatches,
        new Set(Object.values(asset.clips).map((c) => c.sha256)).size
      )
      assert.equal(
        requests.some((r) => /cancel|abort/.test(r.path)),
        false
      )
      assert.equal(await button("Synthetic partial edition").count(), 1)
    } finally {
      await other.close()
    }
  } finally {
    held.release()
  }
})

test("a transferred generated preload adopts current authorization for explicit recovery after device failure", async () => {
  await open()
  await ready()
  await status("Next passage: narration asset ready")
  await button("Turn narration off").click()
  await complete()
  await button("Continue").click()
  await lookahead().selectOption("0")
  await button("Enable narration").click()
  await ready()
  await page.evaluate(() => window.audioContexts.at(-1).suspend())
  await page.getByText(/audio output was interrupted/).waitFor()
  await input().pressSequentially("R")
  await button("Continue silently").click()
  await button("Enable narration").click()
  await status("Final sentence · narration will start at the next passage.")
  assert.equal(await input().inputValue(), "R")
  const preparation = requests.filter((r) => r.path.endsWith("/prepare")).at(-1)
  assert.equal(preparation.passageId, "partial-next")
  assert.equal(preparation.purpose, undefined)
})

for (const status of [
  {
    state: "invented",
    assetUrl: `/api/generation/assets/${"c".repeat(64)}`,
    sha256: "d".repeat(64),
  },
  {
    state: "ready",
    assetUrl: "https://example.org/unapproved.json",
    sha256: "d".repeat(64),
  },
  { state: "ready", assetUrl: `/api/generation/assets/${"c".repeat(64)}` },
]) {
  test(`invalid generation readiness fails closed without fetching advertised audio: ${JSON.stringify(status)}`, async () => {
    await lookahead().selectOption("0")
    await page.route("**/api/generation/prepare", (route) =>
      route.fulfill({
        json: {
          version: 1,
          id: "c".repeat(64),
          statusUrl: `/api/generation/jobs/${"c".repeat(64)}`,
          ...status,
        },
      })
    )
    await open()
    await button("Retry audio").waitFor()
    await input().pressSequentially("O")
    assert.equal(await input().inputValue(), "O")
    assert.deepEqual(assetRequests, [])
    assert.deepEqual(await plays(), [])
  })
}

test("expired preparation admission is rebound only after explicit Retry and never resets typed input", async () => {
  await lookahead().selectOption("0")
  let expired = true
  await page.route("**/api/generation/prepare", (route) =>
    expired
      ? route.fulfill({
          status: 403,
          json: { error: "Synthetic expired admission" },
        })
      : route.continue()
  )
  await open()
  await button("Retry audio").waitFor()
  await input().pressSequentially("O")
  assert.equal(requests.filter((r) => r.path.endsWith("/session")).length, 1)
  expired = false
  await button("Retry audio").click()
  await status("Narration ready · enable from the next sentence.")
  assert.equal(await input().inputValue(), "O")
  assert.deepEqual(
    requests.map((r) => r.path),
    [
      "/api/generation/session",
      "/api/generation/prepare",
      "/api/generation/session",
      "/api/generation/prepare",
    ]
  )
  assert.deepEqual(await plays(), [])
})

test("expired current admission does not let automatic lookahead reissue a session grant", async () => {
  await page.route("**/api/generation/prepare", (route) =>
    route.fulfill({
      status: 403,
      json: { error: "Synthetic expired admission" },
    })
  )
  await open()
  await button("Retry audio").waitFor()
  await page.getByText(/Next passage: .*Preparation/).waitFor()
  assert.equal(requests.filter((r) => r.path.endsWith("/session")).length, 1)
  assert.equal(requests.filter((r) => r.path.endsWith("/prepare")).length, 1)
  assert.deepEqual(assetRequests, [])
  await input().pressSequentially("O")
  assert.equal(await input().inputValue(), "O")
})

test("restart during an asset fetch fences the old load and still distinguishes the fresh browser decode", async () => {
  await lookahead().selectOption("0")
  const old = gate(),
    fresh = gate(),
    oldArrived = gate(),
    freshArrived = gate()
  let count = 0
  await page.route("**/api/generation/assets/**", async (route) => {
    const response = await route.fetch()
    if (++count === 1) {
      oldArrived.release()
      await old.waiting
    } else {
      freshArrived.release()
      await fresh.waiting
    }
    await route.fulfill({ response }).catch(() => {})
  })
  try {
    await open()
    await oldArrived.waiting
    await status("Matching cues ready")
    await button("Practice menu").click()
    await page.getByRole("menuitem", { name: "Restart", exact: true }).click()
    await freshArrived.waiting
    await page.evaluate(() => {
      window.holdDecode = true
    })
    fresh.release()
    await page.waitForFunction(() => window.decodeHeld)
    await status("Narration fetched · decoding audio…")
    old.release()
    await page.evaluate(() => {
      window.holdDecode = false
      window.releaseDecode()
    })
    await ready()
    assert.equal(await input().inputValue(), "")
    assert.deepEqual(await plays(), [])
  } finally {
    old.release()
    fresh.release()
  }
})
