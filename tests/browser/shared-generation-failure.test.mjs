import assert from "node:assert/strict"
import { test } from "node:test"
import { chromium } from "playwright-core"

test("failed shared preparation preserves silent practice; browser Retry cannot buy another attempt", async () => {
  const browser = await chromium.launch({
    channel: process.env.PRACTICE_BROWSER_CHANNEL || undefined,
  })
  const page = await browser.newPage()
  page.setDefaultTimeout(10000)
  try {
    await page.request.post(`${process.env.PRACTICE_URL}/__fixture/fault`, {
      data: "lost-response",
    })
    await page.goto(process.env.PRACTICE_URL)
    let job
    page.on("response", async (response) => {
      if (new URL(response.url()).pathname === "/api/generation/prepare")
        job = await response.json()
    })
    await page
      .getByRole("button", {
        name: "Synthetic shared preparation",
        exact: true,
      })
      .click()
    await page
      .getByRole("alert")
      .getByText(/Preparation stopped; operator reconciliation required/)
      .waitFor()
    const input = page.getByRole("textbox", { name: "Type the passage" })
    await input.pressSequentially("G")
    await page.getByRole("button", { name: "Retry audio", exact: true }).click()
    await page
      .getByRole("alert")
      .getByText(/Preparation stopped; operator reconciliation required/)
      .waitFor()
    assert.equal(await input.inputValue(), "G")
    await page
      .getByRole("button", { name: "Continue silently", exact: true })
      .click()
    assert.equal(await input.inputValue(), "G")
    const observed = await (
      await page.request.get(
        `${process.env.PRACTICE_URL}/__fixture/jobs/${job.id}`
      )
    ).json()
    assert.equal(observed.dispatches, 1)
    assert.equal(observed.state, "reconciliation")
  } finally {
    await browser.close()
  }
})
