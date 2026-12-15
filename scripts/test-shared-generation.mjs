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
  vars = []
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
    if (url) return url
    await delay(200)
  }
  throw new Error("Worker startup timed out")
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
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    child?.kill()
    worker?.kill()
    process.exitCode = 1
  })
try {
  let url = await start()
  await tests("tests/worker/shared-generation.test.mjs", url)
  await tests("tests/worker/shared-generation-approvals.test.mjs", url)
  await stop()
  const expired = readWorkerConfig("tests/fixtures/wrangler.generation.jsonc")
  expired.main = resolve("tests/fixtures/generation-worker.mjs")
  expired.assets.directory = resolve(".open-next/assets")
  expired.workflows[0].name = "lexipace-fixture-history-unavailable"
  const historyConfig = join(state, "history-unavailable.json")
  await writeFile(historyConfig, JSON.stringify(expired))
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
    "tests/fixtures/wrangler.generation.jsonc",
    join(state, "quality")
  )
  await tests("tests/worker/generation-quality.test.mjs", url)
  await stop()
  url = await start(
    "tests/fixtures/wrangler.generation.jsonc",
    join(state, "quality")
  )
  await tests("tests/worker/generation-quality-restart.test.mjs", url)
  await stop()
  url = await start(
    "tests/fixtures/wrangler.generation.jsonc",
    join(state, "quality-review"),
    ["--var", "FIXTURE_EMPTY_APPROVALS:true"]
  )
  await tests("tests/worker/generation-quality-review.test.mjs", url)
  await stop()
  url = await start("wrangler.jsonc", join(state, "closed"), [
    "--var",
    "LOCAL_GENERATION_FIXTURES:synthetic-only",
    "--var",
    "ENABLE_PAID_GENERATION:true",
  ])
  await tests("tests/worker/generation-closed.test.mjs", url)
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  child?.kill()
  await stop()
  await rm(state, { recursive: true, force: true })
}
