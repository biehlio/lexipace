import assert from "node:assert/strict"
import { test } from "node:test"
import { chromium } from "playwright-core"

test("reader prepares the shared passage, receives private-R2 audio and plays only typed speech", async () => {
  const browser = await chromium.launch({
    channel: process.env.PRACTICE_BROWSER_CHANNEL || undefined,
  })
  const page = await browser.newPage()
  page.setDefaultTimeout(10000)
  try {
    await page.addInitScript(() => {
      window.plays = []
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (...args) {
        window.plays.push({
          rate: this.playbackRate.value,
          channels: this.buffer.numberOfChannels,
          sampleRate: this.buffer.sampleRate,
          length: this.buffer.length,
        })
        return start.apply(this, args)
      }
    })
    await page.goto(process.env.PRACTICE_URL)
    await page
      .getByRole("combobox", { name: "Voice for all books" })
      .selectOption("bm_george")
    await page
      .getByRole("button", {
        name: "Synthetic shared preparation",
        exact: true,
      })
      .click()
    await page.getByText("Preparing narration…", { exact: true }).waitFor()
    await page.getByText("Matching cues ready", { exact: true }).waitFor()
    await page
      .getByText("Preparing narration…", { exact: true })
      .waitFor({ state: "hidden" })
    await page
      .getByRole("button", { name: "Turn narration off", exact: true })
      .waitFor()
    assert.deepEqual(await page.evaluate(() => window.plays), [])
    await page
      .getByRole("textbox", { name: "Type the passage" })
      .pressSequentially("Go ")
    await page.waitForFunction(() => window.plays.length > 0)
    const plays = await page.evaluate(() => window.plays)
    assert.equal(plays[0].rate, 1)
    assert.equal(plays[0].channels, 1)
    assert.ok(plays[0].length > 0)
    await page
      .getByRole("button", { name: "Back to books", exact: true })
      .click()
  } finally {
    await browser.close()
  }
})

test("late generated narration stays off until explicit next-sentence activation and navigating detaches the old owner", async () => {
  const browser = await chromium.launch({
    channel: process.env.PRACTICE_BROWSER_CHANNEL || undefined,
  })
  const page = await browser.newPage()
  page.setDefaultTimeout(10000)
  let release
  const held = new Promise((resolve) => {
    release = resolve
  })
  try {
    await page.route("**/api/generation/prepare", async (route) => {
      const response = await route.fetch()
      await held
      await route.fulfill({ response }).catch(() => {})
    })
    await page.goto(process.env.PRACTICE_URL)
    await page
      .getByRole("combobox", { name: "Voice for all books" })
      .selectOption("am_michael")
    await page
      .getByRole("button", {
        name: "Synthetic shared preparation",
        exact: true,
      })
      .click()
    await page.getByText("Preparing narration…", { exact: true }).waitFor()
    const input = page.getByRole("textbox", { name: "Type the passage" })
    await input.pressSequentially("G")
    release()
    await page
      .getByText("Narration ready · enable from the next sentence.", {
        exact: true,
      })
      .waitFor()
    assert.equal(await input.inputValue(), "G")
    await page
      .getByRole("button", { name: "Enable narration", exact: true })
      .click()
    await page
      .getByText(
        "Narration enabled · starts with the next sentence you type.",
        { exact: true }
      )
      .waitFor()
    assert.equal(await input.inputValue(), "G")
    await page
      .getByRole("button", { name: "Back to books", exact: true })
      .click()
    await page
      .getByRole("combobox", { name: "Voice for all books" })
      .selectOption("bf_emma")
    await page
      .getByRole("button", {
        name: "Synthetic shared preparation",
        exact: true,
      })
      .click()
    await page.getByText("Active voice: bf_emma", { exact: true }).waitFor()
    await page
      .getByText("Preparing narration…", { exact: true })
      .waitFor({ state: "hidden" })
    assert.equal(await input.inputValue(), "")
  } finally {
    release()
    await browser.close()
  }
})
