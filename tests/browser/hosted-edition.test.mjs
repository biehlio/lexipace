import assert from "node:assert/strict"
import { after, before, beforeEach, afterEach, test } from "node:test"
import { chromium } from "playwright-core"
import { hostedPack } from "./hosted-fixture.mjs"
import editionFixture from "../fixtures/hosted-edition.json" with { type: "json" }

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
    for (const [prototype, method, type] of [
      [AudioBufferSourceNode.prototype, "start", "play"],
      [AudioBufferSourceNode.prototype, "stop", "stop"],
      [AudioContext.prototype, "close", "dispose"],
    ]) {
      const original = prototype[method]
      prototype[method] = function (...args) {
        window.audioEvents.push({ type })
        return original.apply(this, args)
      }
    }
  })
  await page.goto(process.env.PRACTICE_URL)
})
afterEach(() => page.close())
const button = (name) => page.getByRole("button", { name, exact: true })
const typing = () => page.getByRole("textbox", { name: "Type the passage" })
const target = () => page.getByLabel("Typing target").textContent()
const open = () => button("Synthetic book preview").click()

test("book click opens first passage; completion waits for Continue while final readback finishes", async () => {
  let fileChooser = false
  page.on("filechooser", () => {
    fileChooser = true
  })
  await open()
  await typing().waitFor()
  assert.equal(fileChooser, false)
  assert.equal(await target(), "Go now.")
  assert.ok(
    await page
      .getByRole("heading", { name: "Synthetic book preview", exact: true })
      .isVisible()
  )
  assert.equal(
    await page
      .getByRole("link", {
        name: /Source.*Synthetic fixture, not a published edition/,
      })
      .getAttribute("href"),
    "https://example.org/fixture"
  )
  await typing().press("Enter")
  assert.equal(await typing().inputValue(), "")
  assert.equal(await button("Start practice").count(), 0)
  assert.deepEqual(await page.evaluate(() => window.audioEvents), [
    { type: "activate", gesture: true },
  ])
  await typing().pressSequentially("Go now.")
  await button("Continue").waitFor()
  await page.getByText("Finishing readback", { exact: true }).waitFor()
  assert.equal(await target(), "Go now.")
  await page
    .getByText("Finishing readback", { exact: true })
    .waitFor({ state: "detached" })
  assert.equal(await target(), "Go now.")
  assert.ok(await button("Continue").isVisible())
  await button("Continue").click()
  await typing().waitFor()
  assert.equal(await target(), "Rest here.")
  assert.equal(await typing().inputValue(), "")
})

test("v1 lookahead waits until active narration has recovered from a load failure", async () => {
  let fail = true
  await page.route("**/preview/audio/go.json", (route) =>
    fail ? route.fulfill({ status: 503 }) : route.continue()
  )
  await page.evaluate(() => {
    window.lookaheadRequests = 0
    const fetch = window.fetch
    window.fetch = (input, ...args) => {
      if (String(input).endsWith("/preview/audio/rest.json"))
        window.lookaheadRequests++
      return fetch(input, ...args)
    }
  })
  await open()
  await button("Retry audio").waitFor()
  // Let effects for the failed render run before checking speculative fetches.
  await page.evaluate(
    () => new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done))
    )
  )
  assert.equal(await page.evaluate(() => window.lookaheadRequests), 0)

  fail = false
  const next = page.waitForRequest("**/preview/audio/rest.json")
  await button("Retry audio").click()
  await typing().waitFor()
  await next
  assert.equal(await page.evaluate(() => window.lookaheadRequests), 1)
})

test("only active and next audio load; Continue cancels readback and releases old decoded buffers", async () => {
  const requests = []
  page.on("request", (req) => {
    if (req.url().includes("/preview/audio/"))
      requests.push(new URL(req.url()).pathname)
  })
  await page.evaluate(() => {
    window.decoded = []
    const decode = AudioContext.prototype.decodeAudioData
    AudioContext.prototype.decodeAudioData = async function (...args) {
      const buffer = await decode.apply(this, args)
      window.decoded.push(new WeakRef(buffer))
      return buffer
    }
  })
  const nextRequest = page.waitForRequest("**/preview/audio/rest.json")
  await open()
  await typing().waitFor()
  await nextRequest
  assert.deepEqual(requests.sort(), [
    "/preview/audio/go.json",
    "/preview/audio/rest.json",
  ])
  const oldCount = await page.evaluate(() => window.decoded.length)
  // The next passage preloads encoded clips, not another AudioContext or chapter.
  assert.equal(
    await page.evaluate(
      () => window.audioEvents.filter((e) => e.type === "activate").length
    ),
    1
  )
  await typing().pressSequentially("Go now.")
  await page.getByText("Finishing readback", { exact: true }).waitFor()
  const followingRequest = page.waitForRequest("**/preview/audio/stars.json")
  await button("Continue").click()
  await typing().waitFor()
  assert.equal(await target(), "Rest here.")
  await followingRequest
  assert.equal(requests.filter((url) => url.endsWith("/rest.json")).length, 1)
  assert.equal(
    requests.some((url) => url.endsWith("/end.json")),
    false
  )
  assert.ok(
    await page.evaluate(() => window.audioEvents.some((e) => e.type === "stop"))
  )
  assert.ok(
    await page.evaluate(() =>
      window.audioEvents.some((e) => e.type === "dispose")
    )
  )
  await page.requestGC()
  assert.equal(
    await page.evaluate(
      (count) =>
        window.decoded.slice(0, count).filter((ref) => ref.deref()).length,
      oldCount
    ),
    0
  )
})

test("Continue traverses chapter boundaries and verse through the final passage", async () => {
  await open()
  for (const text of [
    "Go now.",
    "Rest here.",
    "Stars shine.\n\nWinds sing.",
    "The end.",
  ]) {
    await typing().waitFor()
    assert.equal(await target(), text)
    for (const character of text) {
      if (character === "\n") await typing().press("Enter")
      else await typing().pressSequentially(character)
    }
    const summary = page.getByRole("heading", {
      name: /100% accuracy · 0 mistakes/,
    })
    await summary.waitFor().catch((error) => {
      throw new Error(`Completion failed for ${JSON.stringify(text)}`, {
        cause: error,
      })
    })
    if (text !== "The end.") {
      await button("Continue").click()
    }
  }
  await page
    .getByRole("status")
    .filter({ hasText: "You’ve reached the end of this edition." })
    .waitFor()
  assert.equal(await button("Continue").count(), 0)
  assert.ok(await page.getByLabel("Choose a chapter").isVisible())
})

test("chapter picker can revisit the current chapter and end messaging never credits skipped passages", async () => {
  await open()
  await typing().waitFor()
  await typing().pressSequentially("Go now.")
  await button("Continue").click()
  await typing().waitFor()
  const chapters = page.getByLabel("Choose a chapter")
  // A neutral jump action lets readers select even the already-current chapter.
  assert.equal(await chapters.inputValue(), "")
  await chapters.selectOption("opening")
  await typing().waitFor()
  assert.equal(await target(), "Go now.")
  assert.equal(await typing().inputValue(), "")
  await chapters.selectOption("ending")
  await typing().waitFor()
  assert.equal(await target(), "The end.")
  await typing().pressSequentially("The end.")
  const message = page
    .getByRole("status")
    .filter({ hasText: "You’ve reached the end" })
  assert.equal(
    await message.textContent(),
    "You’ve reached the end of this edition. You can revisit any chapter."
  )
  assert.doesNotMatch(
    await page.locator("main").innerText(),
    /completed (?:the|all)|100% (?:complete|of)|finished (?:the|all)/i
  )
  await chapters.selectOption("verse")
  await typing().waitFor()
  assert.equal(await target(), "Stars shine.\n\nWinds sing.")
  assert.equal(await message.count(), 0)
})

for (const loading of ["active", "next"]) {
  test(`chapter jump aborts ${loading} loading and ignores its late response`, async () => {
    const path = loading === "active" ? "go" : "rest"
    let release, arrived
    const held = new Promise((resolve) => {
      release = resolve
    })
    const requested = new Promise((resolve) => {
      arrived = resolve
    })
    let aborted = false
    page.on("requestfailed", (req) => {
      if (req.url().endsWith(`/${path}.json`)) aborted = true
    })
    await page.route(`**/preview/audio/${path}.json`, async (route) => {
      arrived()
      await held
      await route
        .fulfill({
          json: hostedPack(loading === "active" ? "Go now." : "Rest here."),
        })
        .catch(() => {})
    })
    await open()
    await requested
    if (loading === "next") {
      await typing().waitFor()
      await typing().pressSequentially("Go now.")
      await page.getByText("Finishing readback", { exact: true }).waitFor()
    } else {
      assert.equal(await typing().count(), 0)
      await page.getByText("Preparing narration…", { exact: true }).waitFor()
    }
    await page.getByLabel("Choose a chapter").selectOption("ending")
    await typing().waitFor()
    assert.equal(await target(), "The end.")
    const playCount = await page.evaluate(
      () => window.audioEvents.filter((e) => e.type === "play").length
    )
    release()
    await page.unrouteAll({ behavior: "wait" })
    assert.equal(aborted, true)
    assert.equal(await target(), "The end.")
    assert.equal(await typing().inputValue(), "")
    assert.equal(
      await page.evaluate(
        () => window.audioEvents.filter((e) => e.type === "play").length
      ),
      playCount
    )
    if (loading === "next")
      assert.ok(
        await page.evaluate(() =>
          window.audioEvents.some((e) => e.type === "stop")
        )
      )
  })
}

test("chapter jump invalidates an in-flight decode, not just a pending network fetch", async () => {
  await page.evaluate(() => {
    const decode = AudioContext.prototype.decodeAudioData
    let hold = true
    AudioContext.prototype.decodeAudioData = async function (...args) {
      const buffer = await decode.apply(this, args)
      if (hold) {
        hold = false
        window.decodeHeld = true
        await new Promise((resolve) => {
          window.releaseDecode = resolve
        })
      }
      return buffer
    }
  })
  await open()
  await page.waitForFunction(() => window.decodeHeld)
  await page.getByLabel("Choose a chapter").selectOption("verse")
  await typing().waitFor()
  assert.equal(await target(), "Stars shine.\n\nWinds sing.")
  await page.evaluate(() => window.releaseDecode())
  await page.requestGC()
  assert.equal(await target(), "Stars shine.\n\nWinds sing.")
  assert.equal(await typing().inputValue(), "")
  assert.equal(
    await page.evaluate(
      () => window.audioEvents.filter((e) => e.type === "play").length
    ),
    0
  )
  assert.equal(
    await page.evaluate(
      () => window.audioEvents.filter((e) => e.type === "dispose").length
    ),
    1
  )
})

test("a failed speculative preload cannot strand Continue or replay a stale passage", async () => {
  let fail = true
  await page.route("**/preview/audio/rest.json", (route) =>
    fail
      ? route.fulfill({ status: 503, body: "unavailable" })
      : route.continue()
  )
  const preload = page.waitForResponse("**/preview/audio/rest.json")
  await open()
  await typing().waitFor()
  await preload
  await typing().pressSequentially("Go now.")
  await button("Continue").click()
  await page
    .getByRole("alert")
    .filter({ hasText: "Audio couldn’t start" })
    .waitFor()
  assert.equal(await target(), "Rest here.")
  assert.ok(await page.getByLabel("Choose a chapter").isVisible())
  fail = false
  await button("Retry audio").click()
  await typing().waitFor()
  assert.equal(await typing().inputValue(), "")
})

test("manifest failure offers Retry book without hiding private practice or using the single-passage fallback", async () => {
  let fail = true
  await page.route("**/preview/edition.json", (route) =>
    fail
      ? route.fulfill({ status: 503, body: "unavailable" })
      : route.continue()
  )
  await page.reload()
  await page
    .getByRole("alert")
    .filter({ hasText: "Book couldn’t load" })
    .waitFor()
  assert.ok(await button("Start practice").isVisible())
  assert.equal(await button("Alice's Adventures in Wonderland").count(), 0)
  fail = false
  await button("Retry book").click()
  await open()
  await typing().waitFor()
  assert.equal(await target(), "Go now.")
})

test("verse newline eligibility follows character positions after a non-BMP mistake", async () => {
  await open()
  await page.getByLabel("Choose a chapter").selectOption("verse")
  await typing().waitFor()
  await typing().pressSequentially("🙂tars shine.")
  await typing().press("Enter")
  await typing().press("Enter")
  await typing().pressSequentially("Winds sing.")
  await page
    .getByRole("heading", { name: /96% accuracy · 1 mistake/ })
    .waitFor()
  assert.ok(await button("Continue").isVisible())
})

async function reopen() {
  await page.reload()
  await open()
  await typing().waitFor()
}

test("reading place: first opening and interrupted passage restart without input or scores", async () => {
  await open()
  await typing().waitFor()
  assert.equal(await target(), "Go now.")
  await typing().pressSequentially("Go now.")
  await button("Continue").click()
  await typing().waitFor()
  await typing().pressSequentially("Re")
  await reopen()
  assert.equal(await target(), "Rest here.")
  assert.equal(await typing().inputValue(), "")
  assert.equal(await page.getByRole("heading", { name: /accuracy/ }).count(), 0)
  assert.deepEqual(await page.evaluate(() => window.audioEvents), [
    { type: "activate", gesture: true },
  ])
})

test("reading place: completion saves next synchronously before Continue or final readback", async () => {
  await open()
  await typing().waitFor()
  for (const [typed, next] of [
    ["Go now", "Rest here."],
    ["Rest here", "Stars shine.\n\nWinds sing."],
  ]) {
    await typing().pressSequentially(typed)
    // Reload within the final input's task: saving cannot rely on a later
    // effect, Continue click, or readback completion (even across chapters).
    const reloaded = page.waitForEvent("load")
    await typing().evaluate((input) => {
      input.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: ".",
        })
      )
      location.reload()
    })
    await reloaded
    await open()
    await typing().waitFor()
    assert.equal(await target(), next)
    assert.equal(await typing().inputValue(), "")
  }
})

test("reading place: a jump alone or Backspace does not save; a mistaken attempt follows the jump", async () => {
  await open()
  await typing().waitFor()
  await typing().pressSequentially("Go now.")
  await button("Continue").click()
  await typing().waitFor()
  await page.getByLabel("Choose a chapter").selectOption("ending")
  await typing().waitFor()
  await typing().press("Backspace")
  await reopen()
  assert.equal(await target(), "Rest here.")
  await page.getByLabel("Choose a chapter").selectOption("ending")
  await typing().waitFor()
  await typing().pressSequentially("X")
  await reopen()
  assert.equal(await target(), "The end.")
  assert.equal(await typing().inputValue(), "")
  await typing().pressSequentially("The end.")
  await page
    .getByText(
      "You’ve reached the end of this edition. You can revisit any chapter."
    )
    .waitFor()
  await reopen()
  assert.equal(await target(), "The end.")
  assert.equal(await typing().inputValue(), "")
  assert.equal(
    await page.getByText("You’ve reached the end", { exact: false }).count(),
    0
  )
})

async function replacePublication(edition) {
  await page.route("**/preview/edition.json", (route) =>
    route.fulfill({ json: edition })
  )
  for (const passage of edition.chapters.flatMap(
    (chapter) => chapter.passages
  )) {
    await page.route(`**/preview/${passage.audioUrl}`, (route) =>
      route.fulfill({ json: hostedPack(passage.text) })
    )
  }
}

for (const update of ["audio-only", "narration-voice"]) {
  test(`reading place: ${update} publication preserves edition location, not asset identity`, async () => {
    await open()
    await page.getByLabel("Choose a chapter").selectOption("verse")
    await typing().waitFor()
    await typing().pressSequentially("S")
    const updated = structuredClone(editionFixture)
    for (const passage of updated.chapters.flatMap(
      (chapter) => chapter.passages
    ))
      passage.audioUrl = `${update}/new-${passage.id}.json`
    await replacePublication(updated)
    const activeAudio = page.waitForResponse(
      `**/preview/${update}/new-stars.json`
    )
    await reopen()
    await activeAudio
    assert.equal(await target(), "Stars shine.\n\nWinds sing.")
    assert.equal(await typing().inputValue(), "")
    assert.equal(await page.locator("main").getByRole("alert").count(), 0)
    assert.deepEqual(await page.evaluate(() => window.audioEvents), [
      { type: "activate", gesture: true },
    ])
  })
}

test("reading place: text correction preserves the same stable passage, with its corrected target", async () => {
  await open()
  await typing().waitFor()
  await typing().pressSequentially("Go now.")
  await button("Continue").click()
  await typing().waitFor()
  await typing().pressSequentially("R")
  const corrected = structuredClone(editionFixture)
  corrected.chapters[0].passages[1].text = "Rest awhile."
  corrected.chapters[0].passages[1].audioUrl = "correction/rest.json"
  await replacePublication(corrected)
  await reopen()
  assert.equal(await target(), "Rest awhile.")
  assert.equal(await typing().inputValue(), "")
  assert.equal(await page.locator("main").getByRole("alert").count(), 0)
})

test("reading place: unidentifiable corrected passage falls back to last chapter start with explanation", async () => {
  await open()
  await page.getByLabel("Choose a chapter").selectOption("ending")
  await typing().waitFor()
  await typing().pressSequentially("T")
  const corrected = structuredClone(editionFixture)
  corrected.chapters[2].passages[0].id = "end-resegmented"
  corrected.chapters[2].passages[0].text = "The ending."
  corrected.chapters[2].passages[0].audioUrl = "correction/new-end.json"
  await replacePublication(corrected)
  await reopen()
  assert.equal(await target(), "The ending.")
  assert.equal(await typing().inputValue(), "")
  await page
    .getByRole("status")
    .filter({
      hasText:
        "This edition was updated. Your saved passage could not be identified, so you’re at the start of your last chapter.",
    })
    .waitFor()
  await typing().pressSequentially("T")
  await reopen()
  assert.equal(await target(), "The ending.")
  assert.equal(
    await page
      .getByRole("status")
      .filter({ hasText: "This edition was updated" })
      .count(),
    0
  )
})

for (const correction of ["moved-passage", "removed-chapter"]) {
  test(`reading place: ${correction} resolves by stable identity before falling back`, async () => {
    await open()
    await page.getByLabel("Choose a chapter").selectOption("verse")
    await typing().waitFor()
    await typing().pressSequentially("S")
    const corrected = structuredClone(editionFixture)
    const [verse] = corrected.chapters.splice(1, 1)
    if (correction === "moved-passage")
      corrected.chapters[1].passages.push(verse.passages[0])
    await replacePublication(corrected)
    await reopen()
    if (correction === "moved-passage") {
      assert.equal(await target(), "Stars shine.\n\nWinds sing.")
      await page.getByText("Ending · Passage 2 of 2", { exact: true }).waitFor()
      assert.equal(
        await page
          .getByRole("status")
          .filter({ hasText: "This edition was updated" })
          .count(),
        0
      )
    } else {
      assert.equal(await target(), "Go now.")
      await page
        .getByRole("status")
        .filter({
          hasText:
            "Your saved chapter is no longer available, so you’re at the start of this edition.",
        })
        .waitFor()
    }
    assert.equal(await typing().inputValue(), "")
  })
}

for (const storageFailure of ["unavailable", "malformed", "quota"]) {
  test(`reading place: ${storageFailure} storage does not block opening, typing or Continue`, async () => {
    const errors = []
    page.on("pageerror", (error) => errors.push(error.message))
    await page.addInitScript((failure) => {
      if (failure === "unavailable") {
        Object.defineProperty(window, "localStorage", {
          get() {
            throw new DOMException("Storage blocked", "SecurityError")
          },
        })
      } else if (failure === "malformed") {
        Storage.prototype.getItem = () => "{"
      } else {
        Storage.prototype.setItem = () => {
          throw new DOMException("Full", "QuotaExceededError")
        }
      }
    }, storageFailure)
    await page.reload()
    await open()
    await typing().waitFor()
    assert.equal(await target(), "Go now.")
    assert.equal(await page.locator("main").getByRole("alert").count(), 0)
    await typing().pressSequentially("Go now.")
    await button("Continue").click()
    await typing().waitFor()
    assert.equal(await target(), "Rest here.")
    await typing().pressSequentially("R")
    await reopen()
    assert.equal(await target(), "Go now.")
    assert.equal(await typing().inputValue(), "")
    assert.deepEqual(errors, [])
  })
}
