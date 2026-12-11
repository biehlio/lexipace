// Local-only diagnostic: compare the clip baseline with an experimental indexed
// AAC file. Neither this server nor its artifacts are a publication mechanism.
import { execFileSync, spawn } from "node:child_process"
import { once } from "node:events"
import { createHash } from "node:crypto"
import { createServer } from "node:http"
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir, platform, arch, cpus } from "node:os"
import { join } from "node:path"
import { parseArgs } from "node:util"
import { chromium } from "playwright-core"
import { validateAudioPack } from "../lib/practice/prepared-audio-pack.ts"
import { verifyRecordings } from "./verify-recordings.mjs"
import { alice, hostedPack } from "../tests/browser/hosted-fixture.mjs"

const { values } = parseArgs({ options: { pack: { type: "string" } } })
const pack = values.pack
  ? JSON.parse(readFileSync(values.pack, "utf8"))
  : hostedPack()
const clips = validateAudioPack(pack, alice.text)
verifyRecordings(clips)
const directory = mkdtempSync(join(tmpdir(), "lexipace-packaging-"))
let assets, app, browser
try {
  // ffprobe derives exact PCM durations, including any renderer's leading/trailing
  // silence. No forced alignment or removal of acoustic material is attempted.
  const index = {}
  const list = []
  let duration = 0
  for (const [key, encoded] of Object.entries(clips)) {
    const file = join(directory, `${list.length}.wav`)
    writeFileSync(file, Buffer.from(encoded, "base64"))
    const seconds = Number(
      execFileSync(
        "ffprobe",
        [
          "-v",
          "error",
          "-show_entries",
          "format=duration",
          "-of",
          "default=nw=1:nk=1",
          file,
        ],
        { encoding: "utf8" }
      ).trim()
    )
    index[key] = { start: duration, duration: seconds }
    duration += seconds
    list.push(`file '${file}'`)
  }
  writeFileSync(join(directory, "clips.txt"), list.join("\n"))
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    join(directory, "clips.txt"),
    "-c:a",
    "aac",
    "-b:a",
    "64k",
    "-movflags",
    "+faststart",
    join(directory, "passage.m4a"),
  ])
  const candidate = readFileSync(join(directory, "passage.m4a"))
  const manifest = JSON.stringify({
    version: "experimental-aac-index",
    target: alice.text,
    words: pack.words,
    clips: index,
    audio: "/passage.m4a",
  })
  const baseline = JSON.stringify({ ...pack, clips })
  assets = createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*")
    res.setHeader("Timing-Allow-Origin", "*")
    res.setHeader("Cache-Control", "no-store")
    if (req.url === "/passage.json")
      res.setHeader("Content-Type", "application/json").end(baseline)
    else if (req.url === "/index.json")
      res.setHeader("Content-Type", "application/json").end(manifest)
    else if (req.url === "/passage.m4a")
      res.setHeader("Content-Type", "audio/mp4").end(candidate)
    else res.writeHead(404).end()
  }).listen(0, "127.0.0.1")
  await once(assets, "listening")
  const origin = `http://127.0.0.1:${assets.address().port}`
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
      env: {
        ...process.env,
        ALICE_PASSAGE_AUDIO_URL: `${origin}/passage.json`,
        NO_COLOR: "1",
      },
      stdio: ["ignore", "pipe", "inherit"],
    }
  )
  const url = await new Promise((resolve, reject) => {
    let output = ""
    const timeout = setTimeout(
      () => reject(new Error("Next startup timed out")),
      30000
    )
    app.once("exit", () => {
      clearTimeout(timeout)
      reject(new Error("Next exited before measurement"))
    })
    app.stdout.on("data", (bytes) => {
      output += bytes.toString()
      const url = output.match(/Local:\s+(http:\/\/127\.0\.0\.1:\d+)/)?.[1]
      if (url && output.includes("Ready")) {
        clearTimeout(timeout)
        resolve(url)
      }
    })
  })
  browser = await chromium.launch({
    channel: process.env.PRACTICE_BROWSER_CHANNEL || undefined,
  })
  const results = []
  for (let run = 0; run < 5; run++) {
    const context = await browser.newContext()
    const page = await context.newPage()
    await page.addInitScript(() => {
      window.decodedBytes = 0
      window.decodedBuffers = 0
      const decode = AudioContext.prototype.decodeAudioData
      AudioContext.prototype.decodeAudioData = async function (bytes) {
        const buffer = await decode.call(this, bytes)
        window.decodedBytes += buffer.length * buffer.numberOfChannels * 4
        window.decodedBuffers++
        return buffer
      }
    })
    await page.goto(url)
    await page.evaluate(() => {
      const button = [...document.querySelectorAll("button")].find(
        (b) => b.textContent === "Alice's Adventures in Wonderland"
      )
      // Measure from the DOM click dispatched by Playwright below, not hydration.
      button.addEventListener(
        "click",
        () => {
          window.clickedAt = performance.now()
        },
        { once: true, capture: true }
      )
    })
    await page
      .getByRole("button", {
        name: "Alice's Adventures in Wonderland",
        exact: true,
      })
      .click()
    await page.getByRole("textbox", { name: "Type the passage" }).waitFor()
    const baselineResult = await page.evaluate(() => ({
      clickToReadyMs: performance.now() - window.clickedAt,
      fetchToReadyMs:
        performance.now() -
        performance
          .getEntriesByType("resource")
          .find((e) => e.name.endsWith("/passage.json")).startTime,
      decodedBytes: window.decodedBytes,
      decodedBuffers: window.decodedBuffers,
      transferredBodyBytes: performance
        .getEntriesByType("resource")
        .filter((e) => e.name.endsWith("/passage.json"))
        .reduce((n, e) => n + e.encodedBodySize, 0),
      transferredBytes: performance
        .getEntriesByType("resource")
        .filter((e) => e.name.endsWith("/passage.json"))
        .reduce((n, e) => n + e.transferSize, 0),
    }))
    await page
      .getByRole("button", { name: "Back to books", exact: true })
      .click()
    const indexedResult = await page.evaluate(async (origin) => {
      const activationStarted = performance.now()
      const context = new AudioContext()
      await context.resume()
      const started = performance.now()
      const manifest = await (
        await fetch(`${origin}/index.json`, { cache: "no-store" })
      ).json()
      const encoded = await (
        await fetch(`${origin}${manifest.audio}`, { cache: "no-store" })
      ).arrayBuffer()
      const encodedBodyBytes = encoded.byteLength
      const buffer = await context.decodeAudioData(encoded)
      const indexedDecodeMs = performance.now() - started
      // Equivalent isolated buffers preserve the current player's offsets/stops.
      // Report peak PCM too: slicing temporarily retains both indexed and clips.
      let slicedBytes = 0
      let maxBoundaryRoundingMs = 0
      const slices = []
      for (const clip of Object.values(manifest.clips)) {
        const start = Math.round(clip.start * buffer.sampleRate)
        const length = Math.round(clip.duration * buffer.sampleRate)
        if (start + length > buffer.length + 1)
          throw new Error("Decoded AAC lost indexed audio coverage")
        const slice = context.createBuffer(
          buffer.numberOfChannels,
          length,
          buffer.sampleRate
        )
        for (let channel = 0; channel < buffer.numberOfChannels; channel++)
          slice.copyToChannel(
            buffer.getChannelData(channel).subarray(start, start + length),
            channel
          )
        slices.push(slice)
        slicedBytes += length * buffer.numberOfChannels * 4
        maxBoundaryRoundingMs = Math.max(
          maxBoundaryRoundingMs,
          Math.abs(start / buffer.sampleRate - clip.start) * 1000
        )
      }
      const result = {
        activateFetchDecodeSliceMs: performance.now() - activationStarted,
        fetchDecodeSliceMs: performance.now() - started,
        fetchDecodeMs: indexedDecodeMs,
        encodedBodyBytes,
        decodedIndexedBytes: buffer.length * buffer.numberOfChannels * 4,
        retainedClipBytes: slicedBytes,
        peakPcmBytes: buffer.length * buffer.numberOfChannels * 4 + slicedBytes,
        decodedDuration: buffer.duration,
        maxBoundaryRoundingMs,
        transferredBytes: performance
          .getEntriesByType("resource")
          .filter(
            (e) =>
              e.name.endsWith("/index.json") || e.name.endsWith("/passage.m4a")
          )
          .reduce((n, e) => n + e.transferSize, 0),
      }
      // Exercise real scheduling/ended for a word, cue and sentence slice. This
      // does not measure speaker onset or certify intelligibility/boundaries.
      const playbackKeys = ["word:Either", "cue:doh", "sentence:0"]
      for (const key of playbackKeys) {
        const buffer = slices[Object.keys(manifest.clips).indexOf(key)]
        if (!buffer.getChannelData(0).some((v) => v !== 0))
          throw new Error(`Silent AAC slice: ${key}`)
        const source = context.createBufferSource()
        source.buffer = buffer
        source.connect(context.destination)
        await new Promise((resolve) => {
          source.onended = resolve
          source.start(0, 0, Math.min(0.05, buffer.duration))
        })
        source.disconnect()
      }
      result.scheduledPlaybackKeys = playbackKeys
      await context.close()
      return result
    }, origin)
    results.push({
      run: run + 1,
      baseline: baselineResult,
      indexedAAC: indexedResult,
    })
    await context.close()
  }
  console.log(
    JSON.stringify(
      {
        diagnosticOnly: true,
        source: values.pack
          ? "locally prepared speech; not listening approval"
          : "synthetic tones; not speech or listening approval",
        platform: `${platform()} ${arch()}`,
        cpu: cpus()[0].model,
        browser: await browser.version(),
        transport:
          "loopback HTTP, no-store, fresh browser context per run; not WAN or phone",
        baselineSha256: createHash("sha256").update(baseline).digest("hex"),
        baselineBodyBytes: Buffer.byteLength(baseline),
        indexedManifestBytes: Buffer.byteLength(manifest),
        indexedAudioBytes: candidate.length,
        clips: Object.keys(clips).length,
        originalDurationSeconds: duration,
        codec:
          execFileSync("ffmpeg", ["-version"], { encoding: "utf8" }).split(
            "\n"
          )[0] + "; AAC 64k, concat unchanged clips",
        runs: results,
      },
      null,
      2
    )
  )
} finally {
  await browser?.close()
  app?.kill()
  assets?.closeAllConnections()
  assets?.close()
  rmSync(directory, { recursive: true, force: true })
}
