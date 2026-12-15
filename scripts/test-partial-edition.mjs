import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"

const state = await mkdtemp(join(tmpdir(), "lexipace-reader-"))
const env = { ...process.env, WRANGLER_SEND_METRICS: "false", BROWSER: "none" }
let worker, tests
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    tests?.kill(signal)
    worker?.kill(signal)
    process.exitCode = signal === "SIGINT" ? 130 : 143
  })
try {
  worker = spawn(
    process.execPath,
    [
      "node_modules/wrangler/bin/wrangler.js",
      "dev",
      "--local",
      "--config",
      "tests/fixtures/wrangler.generation.jsonc",
      "--persist-to",
      state,
      "--ip",
      "127.0.0.1",
      "--port",
      "0",
      "--inspector-port",
      "0",
      ...(env.READER_TEST_FILE
        ? []
        : ["--var", "ALICE_EDITION_URL:/__fixture/partial-edition.json"]),
    ],
    { env, stdio: ["ignore", "pipe", "inherit"] }
  )
  let url,
    log = ""
  worker.stdout.on("data", (data) => {
    process.stdout.write(data)
    log = (log + data).slice(-8192)
    url ??= log.match(/Ready on (http:\/\/127\.0\.0\.1:\d+)/)?.[1]
  })
  for (let i = 0; !url && i < 450; i++) {
    if (worker.exitCode !== null || worker.signalCode)
      throw new Error("Worker exited")
    await delay(200)
  }
  if (!url) throw new Error("Worker startup timed out")
  tests = spawn(
    process.execPath,
    [
      "--test",
      ...(env.TEST_PATTERN ? [`--test-name-pattern=${env.TEST_PATTERN}`] : []),
      env.READER_TEST_FILE ?? "tests/browser/partial-edition.test.mjs",
    ],
    { env: { ...env, PRACTICE_URL: url }, stdio: "inherit" }
  )
  const [code] = await once(tests, "exit")
  if (code !== 0) process.exitCode = code ?? 1
} finally {
  if (tests?.exitCode === null && !tests.signalCode) tests.kill()
  if (worker?.exitCode === null && !worker.signalCode) {
    const ended = once(worker, "exit")
    worker.kill()
    await ended
  }
  await rm(state, { recursive: true, force: true })
}
