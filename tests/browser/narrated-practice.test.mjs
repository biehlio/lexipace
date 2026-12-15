import assert from "node:assert/strict"
import { after, before, beforeEach, afterEach, test } from "node:test"
import { chromium } from "playwright-core"
import { syntheticOzUpload } from "./synthetic-pack.mjs"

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
const button = (name) => page.getByRole("button", { name, exact: true })
const typing = () => page.getByRole("textbox", { name: "Type the passage" })
const focused = (locator) =>
  locator.evaluate((node) => node === document.activeElement)
const target = () => page.getByLabel("Typing target").textContent()
const summary = () => page.getByRole("heading", { name: /% accuracy/ })
async function silent() {
  await button("Start practice").click()
  await button("Practice silently").click()
  await typing().waitFor()
}
async function pack(mode = "keep") {
  await button("Practice settings").click()
  await page.getByLabel("Minimum words per readback").selectOption("1")
  await page.getByLabel("During readback").selectOption(mode)
  await button("Start practice").click()
  const picked = page.waitForEvent("filechooser")
  await button("Choose audio pack").click()
  await (
    await picked
  ).setFiles(process.env.PRACTICE_AUDIO_PACK || syntheticOzUpload())
}
async function firstSentence() {
  const text = await target()
  const first = text.slice(0, text.indexOf(".") + 1)
  await typing().pressSequentially(first)
  await button("Skip").waitFor()
  return first
}

test("local-file narration and readback never send the pack over HTTP", async () => {
  const requests = []
  page.on("request", (request) => {
    if (!/^https?:/.test(request.url())) return
    // Chrome may request the page icon after load or focus changes.
    if (
      request.method() === "GET" &&
      new URL(request.url()).pathname === "/favicon.ico"
    )
      return
    requests.push(request.url())
  })
  await pack()
  await firstSentence()
  await page.keyboard.press("Escape")
  assert.deepEqual(requests, [])
})

test("selection and clicking a later word never move the scoring position", async () => {
  await silent()
  await typing().press("D")
  await typing().press("ControlOrMeta+a")
  await typing().press("D")
  assert.equal(await typing().inputValue(), "DD")
  await typing().click({ position: { x: 200, y: 20 } })
  await typing().press("r")
  assert.equal(await typing().inputValue(), "DDr")
  await typing().press("Tab")
  await button("Resume typing").click()
  assert.ok(await focused(typing()))
  await page.keyboard.type((await target()).slice(3))
  await summary().waitFor()
  assert.match(await summary().textContent(), /1 mistake$/)
})
test("results keep the passage, focus the summary and offer another session or book", async () => {
  await silent()
  const text = await target()
  await page.keyboard.type(text)
  await summary().waitFor()
  assert.ok(await focused(summary()))
  assert.equal(await target(), text)
  await page.keyboard.press("Tab")
  assert.ok(await focused(button("Read again")))
  await button("Read again").click()
  assert.equal(await typing().inputValue(), "")
  await button("Practice menu").click()
  await page.getByRole("menuitem", { name: "Exit" }).click()
  await button("Change excerpt").click()
  await page.getByLabel("Choose an excerpt").selectOption("alice")
  assert.notEqual(await target(), text)
})
for (const focusSkip of [true, false])
  test(`readback completion ${focusSkip ? "restores focus from Skip" : "leaves Mute focused"}`, async () => {
    await pack()
    await firstSentence()
    await page.keyboard.press("Tab")
    if (focusSkip) await page.keyboard.press("Tab")
    assert.ok(await focused(button(focusSkip ? "Skip" : "Mute")))
    await button("Skip").waitFor({ state: "detached" })
    assert.ok(await focused(focusSkip ? typing() : button("Mute")))
  })
test("Escape skips readback and focuses results after the last character", async () => {
  await pack()
  const first = await firstSentence()
  await button("Skip").focus()
  await page.keyboard.press("Escape")
  assert.ok(await focused(typing()))
  await page.keyboard.type((await target()).slice(first.length))
  await button("Skip").focus()
  await page.keyboard.press("Escape")
  await summary().waitFor()
  assert.ok(await focused(summary()))
})
test("failed activation permits changing Pause to Keep typing before retry", async () => {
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
  await pack("pause")
  await page
    .getByRole("alert")
    .filter({ hasText: "Audio couldn’t start" })
    .waitFor()
  await button("Practice settings").click()
  const mode = page.getByLabel("During readback")
  await mode.selectOption("keep")
  await button("Retry audio").click()
  assert.ok(await mode.isDisabled())
  await page.evaluate(() => window.finishRetry())
  const first = await firstSentence()
  await typing().press("Space")
  assert.equal(await typing().inputValue(), first + " ")
})
