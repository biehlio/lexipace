import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { chromium } from "playwright-core"

let browser
before(async () => {
  browser = await chromium.launch({
    channel: process.env.PRACTICE_BROWSER_CHANNEL || undefined,
  })
})
after(() => browser?.close())

test("keyboard users can skip the header and switch the theme", async () => {
  const page = await browser.newPage()
  try {
    await page.goto(process.env.PRACTICE_URL ?? "http://127.0.0.1:3000")
    await page.keyboard.press("Tab")
    const skip = page.getByRole("link", { name: "Skip to content" })
    assert.ok(await skip.evaluate((node) => node === document.activeElement))
    await page.keyboard.press("Enter")
    assert.equal(
      await page.evaluate(() => document.activeElement.id),
      "main-content"
    )
    const toggle = page.getByRole("button", {
      name: "Toggle light or dark theme",
    })
    const wasDark = await page
      .locator("html")
      .evaluate((node) => node.classList.contains("dark"))
    await toggle.focus()
    await page.keyboard.press("Enter")
    await page.waitForFunction(
      (dark) => document.documentElement.classList.contains("dark") !== dark,
      wasDark
    )
  } finally {
    await page.close()
  }
})

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`catalog stays readable without horizontal overflow at ${width}px`, async () => {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    const errors = []
    page.on("pageerror", (error) => errors.push(error.message))
    try {
      await page.goto(process.env.PRACTICE_URL ?? "http://127.0.0.1:3000")
      const books = page
        .getByRole("list", { name: "Books", exact: true })
        .getByRole("listitem")
      await books.first().waitFor()
      assert.equal(await books.count(), 3)
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth
        )
      )
      const boxes = await books.evaluateAll((nodes) =>
        nodes.map((node) => {
          const { x, y, right, bottom } = node.getBoundingClientRect()
          return { x, y, right, bottom }
        })
      )
      for (const box of boxes) {
        assert.ok(box.x >= 0 && box.right <= width)
      }
      if (width < 640) {
        assert.equal(boxes[0].x, boxes[1].x)
        assert.ok(boxes[1].y >= boxes[0].bottom)
        assert.ok(boxes[2].y >= boxes[1].bottom)
      }
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })
}

test("home introduces Lexipace and displays a preview-only book catalog", async () => {
  const page = await browser.newPage()
  try {
    await page.goto(process.env.PRACTICE_URL ?? "http://127.0.0.1:3000")
    await page
      .getByRole("heading", {
        level: 1,
        name: "Typing practice, one book at a time.",
      })
      .waitFor()
    const catalog = page.getByRole("region", { name: "All books" })
    for (const title of [
      "The Wonderful Wizard of Oz",
      "Alice's Adventures in Wonderland",
      "The Time Machine",
    ]) {
      await catalog
        .getByRole("heading", { level: 3, name: title, exact: true })
        .waitFor()
      assert.ok(
        await catalog
          .getByRole("button", { name: `Start ${title}`, exact: true })
          .isDisabled()
      )
    }
    assert.match(
      await catalog.textContent(),
      /Book sessions aren’t connected yet/
    )
    assert.equal(
      await page.getByRole("textbox", { name: "Type the passage" }).count(),
      0
    )
  } finally {
    await page.close()
  }
})
