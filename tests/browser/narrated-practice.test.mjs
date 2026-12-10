import assert from "node:assert/strict"
import { after, before, beforeEach, afterEach, test } from "node:test"
import { chromium } from "playwright-core"

// Opt-in desktop regression tests: start the app locally and set PRACTICE_URL.
let browser, page
before(async () => {
  browser = await chromium.launch({ channel: "chrome" })
})
after(() => browser?.close())
beforeEach(async () => {
  page = await browser.newPage()
  await page.goto(process.env.PRACTICE_URL ?? "http://127.0.0.1:3000")
  await page.getByRole("button", { name: "Continue silently" }).click()
})
afterEach(() => page.close())

test("replacing selected D with D scores an attempt at the next Oz position", async () => {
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
