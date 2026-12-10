import assert from "node:assert/strict"
import { after, before, beforeEach, afterEach, test } from "node:test"
import { chromium } from "playwright-core"

import { syntheticOzUpload } from "./synthetic-pack.mjs"

// Runs without private packs. For a local listening-path smoke test only,
// PRACTICE_AUDIO_PACK may point to a real Kokoro Oz pack.
let browser, page
before(async () => {
  browser = await chromium.launch({
    channel: process.env.PRACTICE_BROWSER_CHANNEL || undefined,
  })
})
after(() => browser?.close())
beforeEach(async () => {
  page = await browser.newPage()
  await page.goto(process.env.PRACTICE_URL ?? "http://127.0.0.1:3000")
})
afterEach(() => page.close())

test("replacing selected D with D scores an attempt at the next Oz position", async () => {
  await page.getByRole("button", { name: "Continue silently" }).click()
  const typing = page.getByRole("textbox", { name: "Your typing" })
  await typing.press("D")
  await typing.press("ControlOrMeta+a")
  await typing.press("D")
  assert.equal(await typing.inputValue(), "DD")
  assert.equal(
    await page.getByText(/Next character: 3 of .*Mistakes: 1/).count(),
    1
  )
})

test("finishing Oz focuses the Results heading before the retry action", async () => {
  await page.getByRole("button", { name: "Continue silently" }).click()
  const target = await page.getByLabel("Typing target").textContent()
  await page.keyboard.type(target)
  const results = page.getByRole("heading", { name: "Results" })
  await results.waitFor()
  assert.ok(
    await results.evaluate((heading) => heading === document.activeElement)
  )
  await page.keyboard.press("Tab")
  assert.ok(
    await page
      .getByRole("button", { name: "Retry" })
      .evaluate((button) => button === document.activeElement)
  )
})

const button = (name) => page.getByRole("button", { name })
const typing = () => page.getByRole("textbox", { name: "Your typing" })
const focused = (locator) =>
  locator.evaluate((node) => node === document.activeElement)

async function chooseReadbackPack() {
  await page
    .getByLabel("Private audio pack")
    .setInputFiles(process.env.PRACTICE_AUDIO_PACK || syntheticOzUpload())
  await page.getByLabel("Minimum words per sentence readback").selectOption("1")
}

async function typeFirstSentence() {
  const target = await page.getByLabel("Typing target").textContent()
  const first = target.slice(0, target.indexOf(".") + 1)
  await typing().pressSequentially(first)
  await button(/Skip readback/).waitFor()
  return first
}

for (const focusSkip of [true, false]) {
  test(`natural readback completion ${focusSkip ? "restores typing focus from Skip" : "leaves Mute focused"}`, async () => {
    await chooseReadbackPack()
    await button("Start").click()
    await typeFirstSentence()
    await page.keyboard.press(focusSkip ? "Shift+Tab" : "Tab")
    const skip = button(/Skip readback/)
    assert.ok(await focused(focusSkip ? skip : button("Mute")))
    await skip.waitFor({ state: "detached" })
    assert.ok(await focused(focusSkip ? typing() : button("Mute")))
  })
}

test("Escape returns to typing during practice and to Results after completion", async () => {
  await chooseReadbackPack()
  await button("Start").click()
  const first = await typeFirstSentence()
  await page.keyboard.press("Shift+Tab")
  await page.keyboard.press("Escape")
  assert.ok(await focused(typing()))
  const target = await page.getByLabel("Typing target").textContent()
  await page.keyboard.type(target.slice(first.length))
  await button(/Skip readback/).focus()
  await page.keyboard.press("Escape")
  const heading = page.getByRole("heading", { name: "Results" })
  await heading.waitFor()
  assert.ok(await focused(heading))
})

test("changing Pause to Keep typing after activation fails applies to Retry", async () => {
  await page.evaluate(() => {
    const resume = AudioContext.prototype.resume
    let first = true
    AudioContext.prototype.resume = async function () {
      if (first) {
        first = false
        throw new Error("Simulated activation failure")
      }
      await new Promise((resolve) => {
        window.finishRetry = resolve
      })
      return resume.call(this)
    }
  })
  await chooseReadbackPack()
  const mode = page.getByLabel("During sentence readback")
  await mode.selectOption("pause")
  await button("Start").click()
  await button("Retry audio").waitFor()
  await mode.selectOption("continue")
  await button("Retry audio").click()
  assert.ok(await mode.isDisabled())
  await page.evaluate(() => window.finishRetry())
  const first = await typeFirstSentence()
  await typing().press("Space")
  assert.equal(await typing().inputValue(), first + " ")
})
