import assert from "node:assert/strict"
import { createHash, randomBytes } from "node:crypto"
import { test } from "node:test"
import { createTestHarness } from "wrangler"
import {
  assetNamespace,
  credential,
  epoch,
  manifestPath,
  packPath,
  privateEdition,
  reviewFixture,
} from "../fixtures/private-preview.mjs"
import { tone, voiceBank, voicePack } from "./hosted-fixture.mjs"

const configPath = new URL(
  "../../wrangler.private-preview.json",
  import.meta.url
)

function distinctPack(text, voice) {
  const pack = voicePack(text, voice)
  const voiceIndex = privateEdition.voices.findIndex(
    (profile) => profile.voice === voice
  )
  const chapterIndex = privateEdition.chapters.findIndex(({ passages }) =>
    passages.some((passage) => passage.text === text)
  )
  for (const [i, [name, clip]] of Object.entries(pack.clips).entries()) {
    const bytes = tone(
      name.startsWith("sentence:") ? 0.7 : 0.12,
      24000,
      47 + voiceIndex * 70 + chapterIndex * 35 + i * 7
    )
    clip.audio = bytes.toString("base64")
    clip.sha256 = createHash("sha256").update(bytes).digest("hex")
  }
  return pack
}

async function startPreview(t, { approved = true } = {}) {
  const key = randomBytes(32).toString("hex")
  const fixture = reviewFixture({ makePack: distinctPack })
  const server = createTestHarness({
    workers: [
      {
        configPath,
        vars: {
          PRIVATE_REVIEW_SECRET: key,
          ...(approved && fixture.vars),
        },
      },
    ],
  })
  t.after(() => server.close())
  const { url } = await server.listen()
  assert.match(url.hostname, /^(?:localhost|127\.0\.0\.1|\[::1\])$/)
  const { PRIVATE_REVIEW_AUDIO: bucket } = await server.getWorker().getEnv()
  for (const [name, body] of fixture.bodies) await bucket.put(name, body)
  const issued = epoch()
  const ticket = credential("link", url.origin, key, issued, issued + 120)
  const exchange = (value) =>
    fetch(new URL(`/preview-access?ticket=${value}`, url), {
      redirect: "manual",
    })
  assert.equal((await exchange("invalid")).status, 401)
  assert.equal(
    (await exchange(credential("link", url.origin, key, issued - 120, issued)))
      .status,
    401
  )
  const response = await exchange(ticket)
  assert.equal(response.status, 303)
  assert.equal(response.headers.get("location"), "/")
  const header = response.headers.get("set-cookie")
  assert.match(
    header,
    /; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=\d+$/
  )
  return { url, cookie: header.split(";")[0] }
}

test("real loopback Worker gates static assets, R2 data and Focus routes", async (t) => {
  const { url, cookie } = await startPreview(t)
  const get = (path, authenticated = true, method = "GET") =>
    fetch(new URL(path, url), {
      method,
      headers: authenticated ? { Cookie: cookie } : {},
      redirect: "manual",
    })
  const home = await get("/")
  assert.equal(home.status, 200)
  const html = await home.text()
  const chunk = html.match(/src="(\/_next\/static\/[^"\s]+\.js)"/)?.[1]
  assert.ok(chunk, "the actual app references a static chunk")
  for (const path of [
    "/",
    "/practice?book=alice",
    "/practice/settings?book=alice",
    chunk,
    manifestPath,
    packPath("bm_george", "go"),
    "/api/generation/prepare",
  ]) {
    assert.equal((await get(path, false)).status, 401, path)
  }
  assert.equal((await get(chunk)).status, 200)
  assert.equal((await get("/api/generation/prepare", true, "POST")).status, 423)
  assert.equal((await get(manifestPath)).status, 200)
  assert.equal((await get(`${assetNamespace}index.json`)).status, 404)
  for (const { voice } of privateEdition.voices) {
    const response = await get(packPath(voice, "go"))
    assert.equal(response.status, 200)
    assert.equal((await response.json()).voice, voice)
  }
  const reader = await get("/practice?book=alice")
  assert.equal(reader.status, 200)
  assert.match(await reader.text(), /local reconstruction/i)
  const settings = await get("/practice/settings?book=alice")
  assert.equal(settings.status, 200)
  assert.match(await settings.text(), /Focus settings/)
  assert.match(html, /Typing practice, one book at a time\./)
})

test("loopback Worker keeps review data closed without the pinned index", async (t) => {
  const { url, cookie } = await startPreview(t, { approved: false })
  const result = await fetch(new URL(manifestPath, url), {
    headers: { Cookie: cookie },
  })
  assert.equal(result.status, 503)
})

test(
  "Focus announces chapter changes, narrates only typed text and plays independent mistake cues",
  {
    skip: process.env.LEXIPACE_TEST_BROWSER !== "1",
  },
  async (t) => {
    const { chromium } = await import("playwright-core")
    const browser = await chromium.launch({
      channel: process.env.PRACTICE_BROWSER_CHANNEL || undefined,
    })
    t.after(() => browser.close())
    const { url, cookie } = await startPreview(t)
    const [name, value] = cookie.split("=")
    const context = await browser.newContext()
    await context.route("**/*", (route) =>
      new URL(route.request().url()).origin === url.origin
        ? route.continue()
        : route.abort()
    )
    await context.addCookies([
      {
        name,
        value,
        domain: url.hostname,
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
      },
    ])
    await context.addInitScript(() => {
      window.audio = { decoded: [], starts: [], ends: [], speech: [] }
      const hashes = new WeakMap()
      const decode = AudioContext.prototype.decodeAudioData
      AudioContext.prototype.decodeAudioData = async function (bytes) {
        const digest = await crypto.subtle.digest("SHA-256", bytes)
        const hash = Array.from(new Uint8Array(digest), (b) =>
          b.toString(16).padStart(2, "0")
        ).join("")
        const buffer = await decode.call(this, bytes)
        hashes.set(buffer, hash)
        window.audio.decoded.push(hash)
        return buffer
      }
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (...args) {
        start.apply(this, args)
        const hash = hashes.get(this.buffer)
        window.audio.starts.push(hash)
        this.addEventListener("ended", () => window.audio.ends.push(hash), {
          once: true,
        })
      }
      if (window.speechSynthesis)
        window.speechSynthesis.speak = (utterance) =>
          window.audio.speech.push(utterance.text)
    })
    const page = await context.newPage()
    page.setDefaultTimeout(5000)
    await page.goto(url.href)
    await page
      .getByRole("link", {
        name: "Start book Alice's Adventures in Wonderland",
        exact: true,
      })
      .click()
    const typing = page.getByRole("textbox", { name: "Type the passage" })
    const target = page.getByLabel("Typing target")
    const chapter = page.getByRole("status").filter({ hasText: /^Chapter: / })
    const ready = page
      .getByRole("status")
      .filter({ hasText: "Preparing narration…" })
    const first = distinctPack("Go now.", "af_bella").clips
    const cue = voiceBank("bm_george").cues[0].sha256
    const snapshot = () => page.evaluate(() => window.audio)
    const ended = (hash) =>
      page.waitForFunction((key) => window.audio.ends.includes(key), hash)
    await typing.waitFor()
    await chapter
      .filter({ hasText: /^Chapter: Opening · Passage 1 of 1$/ })
      .waitFor()
    assert.equal(
      await chapter.evaluate((node) => node.getAttribute("aria-atomic")),
      "true"
    )
    const chapterNode = await chapter.elementHandle()
    assert.ok(
      await target.evaluate(
        (node, status) =>
          Boolean(
            node.compareDocumentPosition(status) &
            Node.DOCUMENT_POSITION_FOLLOWING
          ),
        chapterNode
      )
    )
    assert.equal(await target.textContent(), "Go now.")
    await page.waitForFunction(
      (hash) => window.audio.decoded.includes(hash),
      first["sentence:0"].sha256
    )
    await ready.waitFor({ state: "hidden" })
    assert.deepEqual((await snapshot()).starts, [])
    await typing.press("Enter")
    assert.equal(await typing.inputValue(), "")
    await typing.pressSequentially("G")
    assert.deepEqual((await snapshot()).starts, [])
    const inputNode = await typing.elementHandle()
    await page.getByRole("link", { name: "Settings", exact: true }).click()
    await page.getByRole("heading", { name: "Focus settings" }).waitFor()
    assert.equal(await typing.count(), 0)
    await page.getByLabel("Voice for all books").selectOption("bm_george")
    await page
      .getByLabel("During readback (next passage)")
      .selectOption("pause")
    await page.getByRole("link", { name: "Back to reading" }).click()
    await typing.waitFor()
    assert.equal(await typing.inputValue(), "G")
    assert.equal(
      await typing.evaluate((node, original) => node === original, inputNode),
      true
    )
    await typing.pressSequentially("o")
    await ended(first["word:Go"].sha256)
    assert.deepEqual((await snapshot()).starts, [first["word:Go"].sha256])
    await typing.pressSequentially(" now")
    await ended(first["word:now"].sha256)
    const words = [first["word:Go"].sha256, first["word:now"].sha256]
    assert.deepEqual((await snapshot()).starts, words)
    await typing.pressSequentially(".")
    await ended(first["sentence:0"].sha256)
    const played = [...words, first["sentence:0"].sha256]
    assert.deepEqual((await snapshot()).starts, played)
    const summary = page.getByRole("heading", { name: /100% accuracy/ })
    await summary.waitFor()
    await summary.press("Shift+Enter")
    await summary.dispatchEvent("keydown", {
      key: "Enter",
      repeat: true,
      bubbles: true,
    })
    await summary.dispatchEvent("keydown", {
      key: "Enter",
      isComposing: true,
      bubbles: true,
    })
    assert.equal(await target.textContent(), "Go now.")
    await summary.press("Enter")
    await typing.waitFor()
    assert.equal(await target.textContent(), "Rest here.")
    assert.equal(await typing.inputValue(), "")
    assert.equal(
      await chapter.textContent(),
      "Chapter: Next chapter · Passage 1 of 2"
    )
    assert.equal(
      await chapter.evaluate(
        (node, original) => node === original,
        chapterNode
      ),
      true
    )
    await page.waitForFunction(
      (hash) =>
        window.audio.decoded.filter((value) => value === hash).length === 9,
      cue
    )
    await ready.waitFor({ state: "hidden" })
    assert.deepEqual((await snapshot()).starts, played)
    await page
      .getByRole("button", { name: "Turn narration off", exact: true })
      .click()
    await typing.pressSequentially("x")
    await ended(cue)
    await typing.press("Backspace")
    await typing.pressSequentially("Rest here.")
    await page.getByRole("heading", { name: /accuracy/ }).waitFor()
    assert.deepEqual((await snapshot()).starts, [...played, cue])
    assert.deepEqual((await snapshot()).speech, [])
  }
)
