import assert from "node:assert/strict"
import { after, before, beforeEach, afterEach, test } from "node:test"
import { chromium } from "playwright-core"
import { voiceBank, voiceEdition, voicePack } from "./hosted-fixture.mjs"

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
    const hashes = new WeakMap()
    const decode = AudioContext.prototype.decodeAudioData
    AudioContext.prototype.decodeAudioData = async function (bytes) {
      const hash = Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
        (b) => b.toString(16).padStart(2, "0")
      ).join("")
      const buffer = await decode.call(this, bytes)
      hashes.set(buffer, hash)
      if (hash === window.holdDecodeHash) {
        window.decodeHeld = true
        await new Promise((resolve) => {
          window.releaseDecode = resolve
        })
      }
      return buffer
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.audioEvents.push({
        type: "play",
        hash: hashes.get(this.buffer),
        duration: this.buffer.duration,
        sample: this.buffer.getChannelData(0)[1],
        rate: this.playbackRate.value,
      })
      return start.apply(this, args)
    }
  })
  await page.goto(process.env.PRACTICE_URL)
})
afterEach(() => page.close())
const button = (name) => page.getByRole("button", { name, exact: true })
const voice = () => page.getByRole("combobox", { name: "Voice for all books" })
const typing = () => page.getByRole("textbox", { name: "Type the passage" })
const open = () => button("Synthetic voice book").click()
const ready = () =>
  page.getByText("Matching cues ready", { exact: true }).waitFor()
const plays = () =>
  page.evaluate(() => window.audioEvents.filter((e) => e.type === "play"))
const finish = async () => {
  await typing().pressSequentially(
    await page.getByLabel("Typing target").textContent()
  )
  await button("Continue").click()
  await ready()
}

test("global four-voice setting defaults to Bella, persists on the device and follows cross-book selection", async () => {
  assert.equal(await voice().inputValue(), "af_bella")
  assert.deepEqual(
    await voice()
      .locator("option")
      .evaluateAll((options) => options.map((o) => o.value)),
    ["af_bella", "am_michael", "bf_emma", "bm_george"]
  )
  await voice().selectOption("bm_george")
  await button("Change excerpt").click()
  await page
    .getByRole("combobox", { name: "Choose an excerpt" })
    .selectOption("oz")
  assert.equal(await voice().inputValue(), "bm_george")
  await page.reload()
  assert.equal(await voice().inputValue(), "bm_george")
  await open()
  await page.getByText("Active voice: bm_george", { exact: true }).waitFor()
})

test("mid-passage selection stays pending, superseded prefetch cannot replace active audio, matching bank is reused across books", async () => {
  const requests = []
  page.on("request", (req) => {
    if (req.url().includes("/voices/"))
      requests.push(new URL(req.url()).pathname)
  })
  await open()
  await ready()
  const bellaPlays = await plays()
  assert.equal(bellaPlays.length, 0)
  await typing().pressSequentially("G")
  let release, arrived
  const held = new Promise((resolve) => {
    release = resolve
  })
  const waiting = new Promise((resolve) => {
    arrived = resolve
  })
  await page.route("**/voices/audio/am_michael/**", async (route) => {
    arrived()
    await held
    await route.fulfill({ json: voicePack("Rest here.", "am_michael") })
  })
  await voice().selectOption("am_michael")
  await waiting
  await page
    .getByText("Pending voice: am_michael · starts at the next passage.", {
      exact: true,
    })
    .waitFor()
  await voice().selectOption("bf_emma")
  release()
  await typing().pressSequentially("o now.")
  await button("Continue").click()
  await ready()
  await page.getByText("Active voice: bf_emma", { exact: true }).waitFor()
  assert.equal(await typing().inputValue(), "")
  assert.equal(await page.getByText(/Pending voice:/).count(), 0)
  await typing().pressSequentially("x")
  await typing().press("Backspace")
  await finish()
  assert.equal(
    requests.filter((url) => url.endsWith("/banks/bf_emma.json")).length,
    1
  )
  await button("Back to books").click()
  await button("Change excerpt").click()
  await page
    .getByRole("combobox", { name: "Choose an excerpt" })
    .selectOption("oz")
  assert.equal(await voice().inputValue(), "bf_emma")
  await open()
  await ready()
  assert.equal(
    await page.getByLabel("Typing target").textContent(),
    "Stars shine.\n\nWinds sing."
  )
  assert.equal(await typing().inputValue(), "")
  assert.equal(
    requests.filter((url) => url.endsWith("/banks/bf_emma.json")).length,
    1
  )
  assert.equal(
    requests.filter((url) => url.endsWith("/banks/af_bella.json")).length,
    1
  )
})

test("ready matching cues play while narration prepares and is off; cue mute never mutes narration", async () => {
  let release
  const held = new Promise((resolve) => {
    release = resolve
  })
  await page.route("**/voices/audio/af_bella/**", async (route) => {
    await held
    await route.continue()
  })
  await open()
  await ready()
  await page.getByText("Preparing narration…", { exact: true }).waitFor()
  await typing().pressSequentially("x")
  assert.equal((await plays()).length, 1)
  await typing().press("Backspace")
  assert.equal((await plays()).length, 1)
  await button("Turn narration off").click()
  release()
  await typing().pressSequentially("x")
  assert.equal((await plays()).length, 2)
  await button("Mute cues").click()
  await typing().press("Backspace")
  await typing().pressSequentially("x")
  assert.equal((await plays()).length, 2)
  assert.equal(await button("Enable narration").isDisabled(), true)
  await button("Practice menu").click()
  await page.getByRole("menuitem", { name: "Restart", exact: true }).click()
  await button("Enable narration").click()
  await page
    .getByText("Preparing narration…", { exact: true })
    .waitFor({ state: "detached" })
  await typing().pressSequentially("Go")
  await page.waitForFunction(
    () => window.audioEvents.filter((e) => e.type === "play").length === 3
  )
  const events = await page.evaluate(() => window.audioEvents)
  assert.ok(events.filter((e) => e.type === "activate").every((e) => e.gesture))
  assert.ok(events.filter((e) => e.type === "play").every((e) => e.rate === 1))
})

for (const mode of [
  "missing",
  "wrong-voice",
  "wrong-profile",
  "wrong-version",
]) {
  test(`${mode} bank fails closed without narration/cross-voice cues or lost typing`, async () => {
    await page.route("**/voices/banks/af_bella.json", (route) => {
      if (mode === "missing")
        return route.fulfill({ status: 404, body: "missing" })
      const bank = voiceBank("af_bella")
      if (mode === "wrong-voice") bank.voice = "am_michael"
      if (mode === "wrong-profile") bank.profileId = "obsolete"
      if (mode === "wrong-version") bank.version = 99
      return route.fulfill({ json: bank })
    })
    await open()
    await typing().pressSequentially("G")
    await page.getByText("Matching cues unavailable", { exact: true }).waitFor()
    await typing().pressSequentially("x")
    assert.equal(await typing().inputValue(), "Gx")
    assert.deepEqual(await plays(), [])
  })
}

test("missing passage narration keeps matching cues available without generation requests", async () => {
  await page.route("**/voices/edition.json", (route) =>
    route.fulfill({
      json: {
        ...voiceEdition,
        chapters: voiceEdition.chapters.map((c) => ({
          ...c,
          passages: c.passages.map((p) => ({ ...p, audio: {} })),
        })),
      },
    })
  )
  await page.reload()
  await open()
  await ready()
  await page
    .getByText("Narration unavailable for this voice. You can keep typing.", {
      exact: true,
    })
    .waitFor()
  await typing().pressSequentially("x")
  assert.equal((await plays()).length, 1)
})

for (const selected of ["af_bella", "am_michael", "bf_emma", "bm_george"]) {
  test(`${selected} plays only its matching bank with narration off`, async () => {
    await voice().selectOption(selected)
    await open()
    await ready()
    await button("Turn narration off").click()
    await typing().pressSequentially("x")
    assert.deepEqual(
      (await plays()).map((p) => p.hash),
      [voiceBank(selected).cues[0].sha256]
    )
  })
}

test("an obsolete cue decode cannot revive the previous voice after a chapter boundary", async () => {
  await page.evaluate((hash) => {
    window.holdDecodeHash = hash
  }, voiceBank("af_bella").cues[0].sha256)
  await open()
  await page.waitForFunction(() => window.decodeHeld)
  await voice().selectOption("bm_george")
  await page
    .getByRole("combobox", { name: "Choose a chapter" })
    .selectOption("verse")
  await ready()
  await page.evaluate(() => window.releaseDecode())
  await page.getByText("Active voice: bm_george", { exact: true }).waitFor()
  await button("Turn narration off").click()
  await typing().pressSequentially("x")
  assert.deepEqual(
    (await plays()).map((p) => p.hash),
    [voiceBank("bm_george").cues[0].sha256]
  )
  assert.equal(await typing().inputValue(), "x")
})

test("blocked device storage does not prevent selecting a global voice for this visit", async () => {
  await page.evaluate(() => {
    Storage.prototype.getItem = () => {
      throw new Error("blocked")
    }
    Storage.prototype.setItem = () => {
      throw new Error("blocked")
    }
  })
  await voice().selectOption("am_michael")
  assert.equal(await voice().inputValue(), "am_michael")
  await open()
  await ready()
  await page.getByText("Active voice: am_michael", { exact: true }).waitFor()
})

test("narration-off and cue mute remain independent at the next passage boundary", async () => {
  await open()
  await ready()
  await button("Turn narration off").click()
  await finish()
  await button("Enable narration").waitFor()
  assert.deepEqual(await plays(), [])
  await typing().pressSequentially("x")
  assert.equal((await plays()).length, 1)
  await button("Mute cues").click()
  await typing().press("Backspace")
  await typing().pressSequentially("x")
  assert.equal((await plays()).length, 1)
})

test("quota-limited storage keeps the selected voice in memory even with an older stored preference", async () => {
  await voice().selectOption("af_bella")
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error("quota")
    }
  })
  await voice().selectOption("bf_emma")
  assert.equal(await voice().inputValue(), "bf_emma")
})

test("narration decode after typing is ready but deferred, preserves input and keeps matching cues", async () => {
  let release
  const held = new Promise((resolve) => {
    release = resolve
  })
  await page.route("**/voices/audio/af_bella/**", async (route) => {
    await held
    await route.continue()
  })
  await open()
  await ready()
  await typing().pressSequentially("G")
  release()
  await page
    .getByText("Narration ready · available at the next passage or restart.", {
      exact: true,
    })
    .waitFor()
  assert.equal(await typing().inputValue(), "G")
  assert.equal(await button("Enable narration").isDisabled(), true)
  await typing().pressSequentially("x")
  assert.equal((await plays()).length, 1)
  await typing().press("Backspace")
  await typing().pressSequentially("o now.")
  assert.equal((await plays()).length, 1)
  await button("Continue").click()
  await ready()
  await page
    .getByText("Preparing narration…", { exact: true })
    .waitFor({ state: "detached" })
  await typing().pressSequentially("Rest")
  await page.waitForFunction(
    () => window.audioEvents.filter((e) => e.type === "play").length === 2
  )
})
