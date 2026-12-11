import assert from "node:assert/strict"
import { after, before, beforeEach, afterEach, test } from "node:test"
import { chromium } from "playwright-core"
import { alice, hostedPack } from "./hosted-fixture.mjs"

let browser, page
before(async () => {
  browser = await chromium.launch({
    channel: process.env.PRACTICE_BROWSER_CHANNEL || undefined,
  })
})
after(() => browser?.close())
beforeEach(async () => {
  page = await browser.newPage()
  page.setDefaultTimeout(5000)
  await page.addInitScript(() => {
    window.audioEvents = []
    const resume = AudioContext.prototype.resume
    AudioContext.prototype.resume = function () {
      window.audioEvents.push({
        type: "activate",
        gesture: navigator.userActivation.isActive,
      })
      return resume.call(this)
    }
    const stop = AudioBufferSourceNode.prototype.stop
    AudioBufferSourceNode.prototype.stop = function (...args) {
      window.audioEvents.push({ type: "stop" })
      return stop.apply(this, args)
    }
    const close = AudioContext.prototype.close
    AudioContext.prototype.close = function () {
      window.audioEvents.push({ type: "dispose" })
      return close.call(this)
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.audioEvents.push({ type: "play" })
      return start.apply(this, args)
    }
  })
  await page.goto(process.env.PRACTICE_URL)
})
afterEach(() => page.close())
const button = (name) => page.getByRole("button", { name, exact: true })
const typing = () => page.getByRole("textbox", { name: "Type the passage" })
const plays = () =>
  page.evaluate(
    () => window.audioEvents.filter((e) => e.type === "play").length
  )
const open = () => button("Alice's Adventures in Wonderland").click()

test("book click activates audio without a picker, second Start or preview", async () => {
  let chooser = false
  page.on("filechooser", () => {
    chooser = true
  })
  const requests = []
  page.on("request", (req) => {
    if (req.url().includes("/alice/")) requests.push(req.url())
  })
  await open()
  await typing().waitFor()
  assert.equal(chooser, false)
  assert.equal(await button("Start practice").count(), 0)
  assert.equal(await page.getByLabel("Typing target").textContent(), alice.text)
  assert.equal(await plays(), 0)
  assert.deepEqual(await page.evaluate(() => window.audioEvents), [
    { type: "activate", gesture: true },
  ])
  assert.equal(requests.length, 1)
  assert.match(requests[0], /\/alice\/preview-v1\/passage.json$/)
  await typing().pressSequentially("Eithe")
  assert.equal(await plays(), 0)
  await typing().press("r")
  assert.equal(await plays(), 1)
})

for (const failure of ["http", "text", "coverage", "decode"]) {
  test(`${failure} load failure offers retry and explicit silent practice`, async () => {
    let fail = true
    await page.route("**/alice/**", (route) => {
      if (!fail) return route.continue()
      const body = hostedPack()
      if (failure === "text") body.target = "Different passage."
      if (failure === "coverage") delete body.clips["word:Either"]
      if (failure === "decode") body.clips["word:Either"] = "YQ=="
      return route.fulfill({
        status: failure === "http" ? 503 : 200,
        json: body,
      })
    })
    await open()
    await page
      .getByRole("alert")
      .filter({ hasText: "Audio couldn’t start" })
      .waitFor()
    assert.equal(await typing().count(), 0)
    assert.equal(await plays(), 0)
    assert.ok(await button("Continue silently").isVisible())
    fail = false
    await button("Retry audio").click()
    await typing().waitFor()
    assert.equal(await plays(), 0)
    await button("Back to books").click()
    fail = true
    await open()
    await button("Continue silently").click()
    await typing().pressSequentially("Either")
    assert.equal(await typing().inputValue(), "Either")
    assert.equal(await plays(), 0)
  })
}

test("navigation cancels a pending passage and cannot start a stale session", async () => {
  let release
  const held = new Promise((resolve) => {
    release = resolve
  })
  let requested
  const arrived = new Promise((resolve) => {
    requested = resolve
  })
  await page.route("**/alice/**", async (route) => {
    requested()
    await held
    await route.fulfill({ json: hostedPack() }).catch(() => {})
  })
  await open()
  await arrived
  await page
    .getByRole("status")
    .filter({ hasText: "Preparing narration" })
    .waitFor()
  await button("Back to books").click()
  release()
  await page.unrouteAll({ behavior: "wait" })
  await button("Start practice").waitFor()
  assert.equal(await typing().count(), 0)
  assert.equal(await plays(), 0)
  await open()
  await typing().waitFor()
  await typing().pressSequentially("Either")
  await button("Back to books").click()
  assert.ok(
    await page.evaluate(() => window.audioEvents.some((e) => e.type === "stop"))
  )
  assert.equal(await typing().count(), 0)
})

test("output failure and retry preserve the attempt, elapsed time and mistakes", async () => {
  await open()
  await typing().waitFor()
  // Fail at the browser audio boundary, not the session or its scheduler.
  await page.evaluate(() => {
    const start = AudioBufferSourceNode.prototype.start
    let first = true
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (first) {
        first = false
        throw new Error("Simulated audio output failure")
      }
      return start.apply(this, args)
    }
  })
  await typing().press("x")
  await page.getByRole("alert").filter({ hasText: "Audio stopped" }).waitFor()
  assert.equal(await typing().inputValue(), "x")
  await page.waitForTimeout(1100) // Elapsed time must include the audio outage.
  await button("Retry audio").click()
  await page
    .getByRole("status")
    .filter({ hasText: "Preparing narration" })
    .waitFor({ state: "detached" })
  await button("Mute").waitFor()
  assert.equal(await typing().inputValue(), "x")
  await typing().press("Backspace")
  await typing().pressSequentially(alice.text)
  await page.getByRole("button", { name: "Skip", exact: true }).waitFor()
  await page.keyboard.press("Escape")
  const summary = page.getByRole("heading", { name: /% accuracy/ })
  await summary.waitFor()
  assert.match(await summary.textContent(), /99\.8% accuracy · 1 mistake$/)
  assert.doesNotMatch(await summary.textContent(), /^0:00 /)
})

test("hosted practice keeps silent deletion, mistake interruption and Keep typing readback", async () => {
  await open()
  await typing().waitFor()
  await typing().pressSequentially("Either")
  assert.equal(await plays(), 1)
  await typing().press("x")
  assert.equal(await plays(), 2)
  await typing().press("Backspace")
  assert.equal(await plays(), 2)
  assert.ok(
    await page.evaluate(
      () => window.audioEvents.filter((e) => e.type === "stop").length >= 1
    )
  )
  const first = alice.text.slice(0, alice.text.indexOf(".") + 1)
  await typing().pressSequentially(first.slice("Either".length))
  await button("Skip").waitFor()
  await typing().press("Space")
  assert.equal(await typing().inputValue(), first + " ")
  await page.keyboard.press("Escape")
  assert.equal(await button("Skip").count(), 0)
})
