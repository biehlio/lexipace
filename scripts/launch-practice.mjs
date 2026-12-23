import { execFileSync, spawn } from "node:child_process"
import { once } from "node:events"
import { existsSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { parseArgs } from "node:util"
import { setTimeout as delay } from "node:timers/promises"

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    "browser-tests": { type: "boolean" },
    "landing-tests": { type: "boolean" },
    "hosted-tests": { type: "boolean" },
    "edition-tests": { type: "boolean" },
    file: { type: "string" },
    packs: { type: "string" },
  },
})
const testing =
  values["browser-tests"] ||
  values["hosted-tests"] ||
  values["edition-tests"] ||
  values["landing-tests"]
const external = testing && process.env.PRACTICE_URL
const chromiumLibraries = process.env.LEXIPACE_CHROMIUM_LIBRARY_PATH
delete process.env.LEXIPACE_CHROMIUM_LIBRARY_PATH
let server, tests, fixture
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    tests?.kill()
    server?.kill()
    fixture?.close()
    process.exitCode = signal === "SIGINT" ? 130 : 143
  })

async function startServer() {
  // Port zero lets the OS choose a free port; never mistake an old listening
  // demo for this checkout or stop another worktree's server.
  server = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      testing ? "start" : "dev",
      "--hostname",
      "127.0.0.1",
      "--port",
      "0",
    ],
    {
      stdio: ["ignore", "pipe", "inherit"],
      env: { ...process.env, NO_COLOR: "1" },
    }
  )
  let url,
    recent = ""
  server.stdout.on("data", (data) => {
    process.stdout.write(data)
    recent = (recent + data.toString()).slice(-4096)
    url ??= recent.match(/Local:\s+(http:\/\/127\.0\.0\.1:\d+)\s/)?.[1]
  })
  const deadline = Date.now() + 90000
  while (Date.now() < deadline) {
    if (server.exitCode !== null || server.signalCode || server.killed)
      throw new Error("Next server exited before the demo was verified.")
    if (url) {
      const pageUrl = values["landing-tests"] ? url : `${url}/practice`
      const pageKind = values["landing-tests"] ? "landing" : "practice"
      let response
      try {
        response = await fetch(pageUrl, { signal: AbortSignal.timeout(10000) })
      } catch {
        /* still starting */
      }
      if (
        response?.ok &&
        (await response.text()).includes(`data-lexipace="${pageKind}"`)
      )
        return pageUrl
      if (response && !response.ok)
        throw new Error(`Practice page returned HTTP ${response.status}`)
    }
    await delay(200)
  }
  throw new Error("Timed out waiting for the practice page.")
}

try {
  if (values.file) {
    const file = resolve(values.file)
    const { chromium } = await import("playwright-core")
    const browser = await chromium.launch({
      channel: process.env.PRACTICE_BROWSER_CHANNEL || "chrome",
    })
    try {
      const page = await browser.newPage(),
        errors = []
      page.on("pageerror", (e) => errors.push(e.message))
      const url = pathToFileURL(file).href
      await page.goto(url)
      if (!(await page.locator("body").innerText()) || errors.length)
        throw new Error(`Demo did not load cleanly: ${errors.join("; ")}`)
      console.log(
        `Demo: ${positionals.join(" ") || (await page.title())}\nOpen: ${url}\nPrivate packs: ${values.packs ? resolve(values.packs) : "embedded in this local launcher; no pack selection needed"}`
      )
    } finally {
      await browser.close()
    }
  } else {
    if (values["hosted-tests"] || values["edition-tests"]) {
      const { serveHostedFixture } =
        await import("../tests/browser/hosted-fixture.mjs")
      fixture = await serveHostedFixture()
      process.env.ALICE_PASSAGE_AUDIO_URL = fixture.url
      if (values["edition-tests"])
        process.env.ALICE_EDITION_URL = fixture.editionUrl
    }
    const url = external || (await startServer())
    if (testing) {
      tests = spawn(
        process.execPath,
        [
          "--test",
          values["edition-tests"]
            ? "tests/browser/hosted-edition.test.mjs"
            : values["hosted-tests"]
              ? "tests/browser/hosted-passage.test.mjs"
              : values["landing-tests"]
                ? "tests/browser/landing-page.test.mjs"
                : "tests/browser/narrated-practice.test.mjs",
        ],
        {
          stdio: "inherit",
          env: {
            ...process.env,
            PRACTICE_URL: url,
            ...((values["browser-tests"] || values["landing-tests"]) && chromiumLibraries
              ? { LEXIPACE_CHROMIUM_LIBRARY_PATH: chromiumLibraries }
              : {}),
          },
        }
      )
      const [code] = await once(tests, "exit")
      process.exitCode = code ?? 1
    } else {
      const revision = execFileSync("git", ["log", "-1", "--format=%h %s"], {
        encoding: "utf8",
      }).trim()
      const packs = resolve(".private-audio")
      console.log(
        `\nLexipace listening demo — ${positionals.join(" ") || revision}\nCheckout: ${process.cwd()} (${revision}; includes local edits)\nOpen: ${url}\nPrivate packs: ${packs}\n${existsSync(resolve(packs, "oz.lexipace-audio.json")) ? "Choose the file matching your book." : "Oz pack not found: prepare audio or choose Practice silently."}\nCtrl+C stops this demo.\n`
      )
      const [code] = await once(server, "exit")
      process.exitCode ??= code ?? 0
    }
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  server?.kill()
  fixture?.close()
}
