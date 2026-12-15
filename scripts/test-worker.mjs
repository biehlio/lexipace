import { spawn } from "node:child_process"
import { once } from "node:events"
import { setTimeout as delay } from "node:timers/promises"
import { serveHostedFixture } from "../tests/browser/hosted-fixture.mjs"

// Reuse one adapter build with different request-time bindings. Fixtures are
// synthetic and served only on loopback; nothing is uploaded to the Worker.
const fixture = await serveHostedFixture()
let worker, tests
const env = {
  ...process.env,
  WRANGLER_SEND_METRICS: "false",
  BROWSER: "none",
}
async function stopWorker() {
  if (!worker) return
  const child = worker
  worker = undefined
  if (child.exitCode !== null || child.signalCode) return
  const exited = once(child, "exit")
  child.kill("SIGTERM")
  await exited
}
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    tests?.kill(signal)
    worker?.kill(signal)
    fixture.close()
    process.exitCode = signal === "SIGINT" ? 130 : 143
  })

async function startWorker(bindings) {
  worker = spawn(
    process.execPath,
    [
      "node_modules/wrangler/bin/wrangler.js",
      "dev",
      "--local",
      "--ip",
      "127.0.0.1",
      "--port",
      "0",
      "--inspector-port",
      "0",
      ...Object.entries(bindings).flatMap(([key, value]) => [
        "--var",
        `${key}:${value}`,
      ]),
    ],
    { env, stdio: ["ignore", "pipe", "inherit"] }
  )
  let log = "",
    url
  worker.stdout.on("data", (data) => {
    process.stdout.write(data)
    log = (log + data.toString()).slice(-8192)
    url ??= log.match(/Ready on (http:\/\/127\.0\.0\.1:\d+)/)?.[1]
  })
  const deadline = Date.now() + 90000
  while (Date.now() < deadline) {
    if (worker.exitCode !== null || worker.signalCode || worker.killed)
      throw new Error("Local Worker exited before readiness")
    if (url) {
      const response = await fetch(url, { signal: AbortSignal.timeout(10000) })
      if (!response.ok)
        throw new Error(`Worker returned HTTP ${response.status}`)
      if ((await response.text()).includes('data-lexipace="practice"'))
        return url
    }
    await delay(200)
  }
  throw new Error("Timed out waiting for local Worker")
}

try {
  for (const [suite, bindings] of [
    [
      "narrated-practice",
      { ALICE_PASSAGE_AUDIO_URL: "", ALICE_EDITION_URL: "" },
    ],
    [
      "hosted-passage",
      { ALICE_PASSAGE_AUDIO_URL: fixture.url, ALICE_EDITION_URL: "" },
    ],
    [
      "voice-cue-banks",
      {
        ALICE_PASSAGE_AUDIO_URL: "",
        ALICE_EDITION_URL: fixture.voiceEditionUrl,
      },
    ],
    // Both bindings set: edition must still take precedence.
    [
      "hosted-edition",
      {
        ALICE_PASSAGE_AUDIO_URL: fixture.url,
        ALICE_EDITION_URL: fixture.editionUrl,
      },
    ],
  ]) {
    const url = await startWorker(bindings)
    console.log(`\nWorker acceptance: ${suite} at ${url}`)
    tests = spawn(
      process.execPath,
      ["--test", `tests/browser/${suite}.test.mjs`],
      {
        stdio: "inherit",
        env: { ...env, PRACTICE_URL: url },
      }
    )
    const [code] = await once(tests, "exit")
    tests = undefined
    if (code !== 0) throw new Error(`${suite} failed (${code})`)
    await stopWorker()
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  tests?.kill()
  await stopWorker()
  fixture.close()
}
