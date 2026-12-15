import { readWorkerConfig } from "./lib/worker-config.mjs"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { setTimeout as delay } from "node:timers/promises"

const state = await mkdtemp(join(tmpdir(), "lexipace-generation-"))
const env = { ...process.env, WRANGLER_SEND_METRICS: "false", BROWSER: "none" }
let worker, child
async function stop() {
  if (!worker || worker.exitCode !== null) return
  const ended = once(worker, "exit")
  worker.kill()
  await ended
  worker = undefined
}
async function start(
  config = "tests/fixtures/wrangler.generation.jsonc",
  persistence = state,
  vars = [],
  authorize = true
) {
  let url,
    log = ""
  worker = spawn(
    process.execPath,
    [
      "node_modules/wrangler/bin/wrangler.js",
      "dev",
      "--local",
      "--config",
      config,
      "--persist-to",
      persistence,
      "--ip",
      "127.0.0.1",
      "--port",
      "0",
      "--inspector-port",
      "0",
      ...vars,
    ],
    { env, stdio: ["ignore", "pipe", "inherit"] }
  )
  worker.stdout.on("data", (data) => {
    process.stdout.write(data)
    log = (log + data).slice(-8192)
    url ??= log.match(/Ready on (http:\/\/127\.0\.0\.1:\d+)/)?.[1]
  })
  for (let i = 0; i < 450; i++) {
    if (worker.exitCode !== null) throw new Error("Worker exited")
    if (url) {
      if (authorize) await authorizeFixture(url)
      return url
    }
    await delay(200)
  }
  throw new Error("Worker startup timed out")
}
async function authorizeFixture(url) {
  const seeded = await fetch(`${url}/__fixture/seed-qualification`, {
    method: "POST",
  })
  if (!seeded.ok)
    throw new Error("Synthetic preexisting qualification seed failed")
  const edition = await (await fetch(`${url}/__fixture/edition.json`)).json()
  const command = async (input) => {
    const response = await fetch(`${url}/api/generation/operator`, {
      method: "POST",
      headers: {
        Authorization: "Bearer local-safety-operator-fixture-only",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
    })
    if (!response.ok)
      throw new Error(`Fixture authorization HTTP ${response.status}`)
  }
  await command({
    command: "configure",
    period: new Date().toISOString().slice(0, 7),
    price: {
      profiles: edition.voices.map((p) => p.profileId),
      perCallMicrodollars: 10,
      perCharacterMicrodollars: 1,
      verifiedUntil: Date.now() + 3600_000,
    },
    ipJobsPerDay: 32,
    issuesPerHour: 32,
    sessionChangesPerHour: 256,
    sessionJobsPerDay: 32,
    maxCalls: 10000,
    maxCharacters: 1000000,
  })
  await command({ command: "inventory" })
  await command({ command: "pause", paused: false })
}
async function tests(file, url, extra = {}) {
  child = spawn(process.execPath, ["--test", file], {
    stdio: "inherit",
    env: { ...env, ...extra, PRACTICE_URL: url },
  })
  const [code] = await once(child, "exit")
  child = undefined
  if (code !== 0) throw new Error(`${file} failed`)
}
async function unavailableHistory() {
  const config = readWorkerConfig("tests/fixtures/wrangler.generation.jsonc")
  config.main = resolve("tests/fixtures/generation-worker.mjs")
  config.assets.directory = resolve(".open-next/assets")
  config.workflows[0].name = "lexipace-fixture-history-unavailable"
  const path = join(state, "history-unavailable.json")
  await writeFile(path, JSON.stringify(config))
  return path
}
async function safetyAcceptance() {
  const scenario = process.env.GENERATION_SAFETY_SCENARIO
  if (!scenario || scenario === "basic") {
    const url = await start(
      "tests/fixtures/wrangler.generation.jsonc",
      join(state, "safety"),
      [],
      false
    )
    await tests("tests/worker/generation-safety.test.mjs", url)
    await stop()
  }
  if (!scenario || scenario === "controls") {
    const url = await start(
      "tests/fixtures/wrangler.generation.jsonc",
      join(state, "controls"),
      [],
      false
    )
    await tests("tests/worker/generation-controls.test.mjs", url)
    await stop()
  }
  if (!scenario || scenario === "operator") {
    const url = await start(
      "tests/fixtures/wrangler.generation.jsonc",
      join(state, "operator")
    )
    await tests("tests/worker/generation-operator.test.mjs", url)
    await stop()
  }
  if (!scenario || scenario === "crash") {
    const history = await unavailableHistory()
    const faults = process.env.GENERATION_CRASH_FAULT
      ? [process.env.GENERATION_CRASH_FAULT]
      : [
          "after-reservation",
          "before-dispatch",
          "after-dispatch",
          "lost-response",
          "after-response",
          "after-clip-object",
          "after-checkpoint",
          "after-asset",
          "before-ready",
          "after-ready",
          "lost-object-response",
          "hard-after-dispatch",
        ]
    for (const fault of faults) {
      const persistence = join(state, `crash-${fault}`)
      let url = await start(
        "tests/fixtures/wrangler.generation.jsonc",
        persistence
      )
      await tests("tests/worker/generation-crash.test.mjs", url, {
        GENERATION_CRASH_FAULT: fault,
        GENERATION_CRASH_PHASE: "before",
      })
      await stop()
      url = await start(history, persistence, [], false)
      await tests("tests/worker/generation-crash.test.mjs", url, {
        GENERATION_CRASH_FAULT: fault,
        GENERATION_CRASH_PHASE: "after",
      })
      await stop()
    }
  }
  if (!scenario || scenario === "queue-interleaving") {
    const url = await start(
      "tests/fixtures/wrangler.generation.jsonc",
      join(state, "queue-interleaving")
    )
    await tests("tests/worker/generation-queue-interleaving.test.mjs", url)
    await stop()
  }
  if (!scenario || scenario === "queue") {
    const url = await start(
      "tests/fixtures/wrangler.generation.jsonc",
      join(state, "queue")
    )
    await tests("tests/worker/generation-queue.test.mjs", url)
    await stop()
  }
}
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    child?.kill()
    worker?.kill()
    process.exitCode = 1
  })
try {
  if (process.env.GENERATION_SAFETY_ONLY) {
    await safetyAcceptance()
  } else {
    let url = await start()
    await tests("tests/worker/shared-generation.test.mjs", url)
    await tests("tests/worker/shared-generation-approvals.test.mjs", url)
    await stop()
    const historyConfig = await unavailableHistory()
    url = await start(historyConfig)
    await tests("tests/worker/shared-generation-restart.test.mjs", url)
    await tests("tests/worker/shared-generation-identity.test.mjs", url)
    await tests("tests/browser/shared-generation.test.mjs", url)
    await stop()
    url = await start(
      "tests/fixtures/wrangler.generation.jsonc",
      join(state, "browser-failure")
    )
    await tests("tests/browser/shared-generation-failure.test.mjs", url)
    await stop()
    for (const fault of [
      "lost-response",
      "unknown-metadata",
      "wrong-rate",
      "stereo",
      "odd-pcm",
      "silent",
      "oversized",
      "missing-generation",
      "truncated-sentence",
    ]) {
      url = await start(
        "tests/fixtures/wrangler.generation.jsonc",
        join(state, fault)
      )
      await tests("tests/worker/shared-generation-failure.test.mjs", url, {
        GENERATION_FAULT: fault,
      })
      await stop()
    }
    url = await start(
      "wrangler.jsonc",
      join(state, "closed"),
      [
        "--var",
        "LOCAL_GENERATION_FIXTURES:synthetic-only",
        "--var",
        "ENABLE_PAID_GENERATION:true",
      ],
      false
    )
    await tests("tests/worker/generation-closed.test.mjs", url)
    await stop()
    let qualityUrl
    qualityUrl = await start(
      "tests/fixtures/wrangler.generation.jsonc",
      join(state, "quality")
    )
    await tests("tests/worker/generation-quality.test.mjs", qualityUrl)
    await stop()
    qualityUrl = await start(
      "tests/fixtures/wrangler.generation.jsonc",
      join(state, "quality")
    )
    await tests("tests/worker/generation-quality-restart.test.mjs", qualityUrl)
    await stop()
    qualityUrl = await start(
      "tests/fixtures/wrangler.generation.jsonc",
      join(state, "quality-review"),
      ["--var", "FIXTURE_EMPTY_APPROVALS:true"]
    )
    await tests("tests/worker/generation-quality-review.test.mjs", qualityUrl)
    await stop()
    await safetyAcceptance()
  }
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  child?.kill()
  await stop()
  await rm(state, { recursive: true, force: true })
}
