import assert from "node:assert/strict"
import { test } from "node:test"
import { spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { resolve, join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { chromium } from "playwright-core"
import fixture from "../fixtures/pipeline-edition.json" with { type: "json" }
import {
  planEdition,
  writeDraft,
  passageCatalog,
  sha256,
  renderSettings,
} from "../../scripts/edition-pipeline.mjs"
import { previewDraft } from "../../scripts/prepare-edition.mjs"

test("prepared pipeline fixture previews chapters and intact verse through ALICE_EDITION_URL without public assets", async () => {
  const root = resolve(".private-audio/hosted/DRAFT")
  mkdirSync(root, { recursive: true })
  const directory = mkdtempSync(join(root, "browser-fixture-"))
  rmSync(directory, { recursive: true })
  const plan = planEdition(fixture)
  writeDraft(directory, plan)
  const wav = Buffer.alloc(44 + 4800)
  wav.write("RIFF")
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write("WAVEfmt ", 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(24000, 24)
  wav.writeUInt32LE(48000, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write("data", 36)
  wav.writeUInt32LE(4800, 40)
  for (let i = 0; i < 2400; i++)
    wav.writeInt16LE(Math.round(100 * Math.sin(i / 12)), 44 + i * 2)
  for (const chapter of plan.edition.chapters)
    for (const passage of chapter.passages) {
      const { recordings, ...pack } = passageCatalog(passage)
      pack.clips = Object.fromEntries(
        Object.keys(recordings).map((key) => [key, wav.toString("base64")])
      )
      const file = join(directory, passage.audioUrl),
        encoded = JSON.stringify(pack)
      writeFileSync(file, encoded)
      writeFileSync(
        `${file}.receipt.json`,
        JSON.stringify({
          settings: renderSettings,
          catalogSha256: sha256(JSON.stringify(recordings)),
          packSha256: sha256(encoded),
        })
      )
    }
  let assets, app, browser
  try {
    assets = await previewDraft(directory)
    app = spawn(
      process.execPath,
      [
        "node_modules/next/dist/bin/next",
        "start",
        "--hostname",
        "127.0.0.1",
        "--port",
        "0",
      ],
      {
        env: { ...process.env, ALICE_EDITION_URL: assets.url },
        stdio: ["ignore", "pipe", "inherit"],
      }
    )
    let log = ""
    app.stdout.on("data", (chunk) => {
      log += chunk.toString()
    })
    const deadline = Date.now() + 30000
    let url
    while (Date.now() < deadline) {
      url = log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
      if (url) {
        try {
          if ((await fetch(url)).ok) break
        } catch {
          /* startup */
        }
      }
      if (app.exitCode !== null)
        throw new Error(`Isolated Next preview exited: ${log}`)
      await delay(100)
    }
    assert.ok(url, `Preview did not start: ${log}`)
    browser = await chromium.launch({
      channel: process.env.PRACTICE_BROWSER_CHANNEL || undefined,
    })
    const page = await browser.newPage()
    const errors = []
    page.on("pageerror", (error) => errors.push(error.message))
    await page.goto(url)
    await page.getByRole("button", { name: fixture.title, exact: true }).click()
    const typing = page.getByRole("textbox", { name: "Type the passage" })
    for (const chapter of plan.edition.chapters)
      for (const passage of chapter.passages) {
        await typing.waitFor()
        assert.equal(
          await page.getByLabel("Typing target").textContent(),
          passage.text
        )
        for (const char of passage.text)
          await typing.press(
            char === "\n" ? "Enter" : char === " " ? "Space" : char
          )
        if (chapter !== plan.edition.chapters.at(-1)) {
          await page
            .getByRole("button", { name: "Continue", exact: true })
            .click()
        }
      }
    await page
      .getByText(
        "You’ve reached the end of this edition. You can revisit any chapter.",
        { exact: true }
      )
      .waitFor()
    assert.deepEqual(errors, [])
    assert.equal(
      (await fetch(new URL("coverage.json", assets.url))).status,
      200
    )
  } finally {
    await browser?.close()
    if (app && app.exitCode === null) {
      const exited = new Promise((resolveExit) => app.once("exit", resolveExit))
      app.kill("SIGTERM")
      await exited
    }
    assets?.server.closeAllConnections()
    assets?.server.close()
    rmSync(directory, { recursive: true, force: true })
  }
})
