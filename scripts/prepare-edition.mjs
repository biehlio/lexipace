import { readFileSync, readdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { createServer } from "node:http"
import { once } from "node:events"
import { pathToFileURL } from "node:url"
import { parseArgs } from "node:util"
import { execFileSync } from "node:child_process"
import {
  importAlice,
  writeDraft,
  readDraft,
  checkDraft,
  renderDraft,
  renderSettings,
  passageCatalog,
  cacheKey,
  privateRenderCache,
  assertNoSymlinkPath,
} from "./edition-pipeline.mjs"

export async function previewDraft(directory) {
  const report = checkDraft(directory)
  if (!report.complete)
    throw new Error("Incomplete DRAFT: inspect coverage.json before preview")
  const plan = readDraft(directory)
  const allowed = new Set([
    "edition.json",
    "coverage.json",
    ...plan.edition.chapters.flatMap((c) => c.passages.map((p) => p.audioUrl)),
  ])
  const server = createServer((req, res) => {
    const file = req.url?.slice(1)
    if (!allowed.has(file)) {
      res.writeHead(404)
      res.end()
      return
    }
    res.setHeader("Access-Control-Allow-Origin", "*")
    res.setHeader("Cache-Control", "no-store")
    res.setHeader("Content-Type", "application/json")
    try {
      assertNoSymlinkPath(join(directory, file))
      res.end(readFileSync(join(directory, file)))
    } catch {
      res.writeHead(404)
      res.end()
    }
  }).listen(0, "127.0.0.1")
  await once(server, "listening")
  return {
    server,
    url: `http://127.0.0.1:${server.address().port}/edition.json`,
  }
}

function estimate(plan) {
  const passages = plan.edition.chapters.flatMap((c) => c.passages)
  const catalogs = passages.map((p) =>
    Object.values(passageCatalog(p).recordings)
  )
  const unique = [...new Set(catalogs.flat())]
  const counts = passages.map((p) => p.text.split(/\s+/).length)
  return {
    chapters: plan.edition.chapters.length,
    passages: passages.length,
    words: counts.reduce((a, b) => a + b, 0),
    minWords: Math.min(...counts),
    maxWords: Math.max(...counts),
    below100Words: counts.filter((n) => n < 100).length,
    clips: catalogs.flat().length,
    uniqueUtterances: unique.length,
    uniqueUtteranceWords: unique.reduce((n, t) => n + t.split(/\s+/).length, 0),
    packagedUtteranceWords: catalogs
      .flat()
      .reduce((n, t) => n + t.split(/\s+/).length, 0),
  }
}

function calibrate(plan) {
  const recordings = plan.edition.chapters.flatMap((c) =>
    c.passages.flatMap((p) => Object.entries(passageCatalog(p).recordings))
  )
  const selected = [
    ["cue:", 3],
    ["word:", 5],
    ["pair:", 5],
    ["sentence:", 7],
  ].flatMap(([prefix, count]) =>
    [
      ...new Set(
        recordings
          .filter(([key]) => key.startsWith(prefix))
          .map(([, text]) => text)
      ),
    ].slice(0, count)
  )
  const jobs = [...new Set(selected)].map((text) => ({
    key: cacheKey(text),
    text,
  }))
  if (jobs.length !== 20)
    throw new Error(
      "Calibration requires 20 distinct representative utterances"
    )
  const runtime = process.env.KOKORO_RUNTIME
  if (!runtime) throw new Error("Set KOKORO_RUNTIME")
  const cache = privateRenderCache()
  for (const { key } of jobs) assertNoSymlinkPath(join(cache, `${key}.wav`))
  execFileSync(
    join(runtime, ".venv/bin/python"),
    ["scripts/render-edition-kokoro.py", runtime, cache],
    {
      input: JSON.stringify({ settings: renderSettings, jobs }),
      stdio: ["pipe", "inherit", "inherit"],
    }
  )
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { "cache-only": { type: "boolean" } },
  })
  const [command, version, source] = positionals
  if (!version || !/^[\w.-]+$/.test(version))
    throw new Error("Supply a DRAFT version name")
  const directory = resolve(".private-audio/hosted/DRAFT", version)
  if (command === "import") {
    if (!source) throw new Error("Supply the pinned source path")
    const plan = importAlice(readFileSync(source))
    writeDraft(directory, plan)
    console.log(JSON.stringify(estimate(plan), null, 2))
  } else if (command === "check") {
    const report = checkDraft(directory)
    console.log(JSON.stringify(report, null, 2))
    if (!report.complete) process.exitCode = 1
  } else if (command === "render") {
    console.log(renderDraft(directory, { cacheOnly: values["cache-only"] }))
    if (!checkDraft(directory).complete) process.exitCode = 1
  } else if (command === "estimate") {
    console.log(JSON.stringify(estimate(readDraft(directory)), null, 2))
  } else if (command === "calibrate") {
    calibrate(readDraft(directory))
    const cache = resolve(".private-audio/hosted/cache")
    console.log(
      `Reports (private): ${readdirSync(cache)
        .filter((f) => f.startsWith("render-"))
        .join(", ")}`
    )
  } else if (command === "preview") {
    const { server, url } = await previewDraft(directory)
    console.log(
      `Private DRAFT only; synthetic fixtures are not speech.\nALICE_EDITION_URL=${url} npm run listen -- "Private Alice DRAFT"\nCoverage: ${new URL("coverage.json", url)}`
    )
    for (const signal of ["SIGINT", "SIGTERM"])
      process.once(signal, () => {
        server.closeAllConnections()
        server.close()
      })
  } else
    throw new Error(
      "Use import <version> <source>, estimate/check/render/calibrate/preview <version>"
    )
}
