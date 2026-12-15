import { authorizeFixture } from "./lib/generation-fixture.mjs"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  launchTestWorker,
  waitForWorkerReady,
} from "./test-worker-launcher.mjs"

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
  for (const file of env.READER_TEST_FILE
    ? [env.READER_TEST_FILE]
    : [
        "tests/browser/partial-edition.test.mjs",
        "tests/browser/hosted-generation-integration.test.mjs",
      ]) {
    worker = launchTestWorker({
      config: "tests/fixtures/wrangler.generation.jsonc",
      persistence: join(state, file.replaceAll("/", "-")),
      args:
        env.READER_TEST_FILE && !env.READER_EDITION_URL
          ? []
          : [
              "--var",
              `ALICE_EDITION_URL:${env.READER_EDITION_URL ?? "/__fixture/partial-edition.json"}`,
            ],
      env,
    })
    const url = await waitForWorkerReady(worker)
    await authorizeFixture(url)
    tests = spawn(
      process.execPath,
      [
        "--test",
        ...(env.TEST_PATTERN
          ? [`--test-name-pattern=${env.TEST_PATTERN}`]
          : []),
        file,
      ],
      { env: { ...env, PRACTICE_URL: url }, stdio: "inherit" }
    )
    const [code] = await once(tests, "exit")
    tests = undefined
    const ended = once(worker, "exit")
    worker.kill()
    await ended
    worker = undefined
    if (code !== 0) {
      process.exitCode = code ?? 1
      break
    }
  }
} finally {
  if (tests?.exitCode === null && !tests.signalCode) tests.kill()
  if (worker?.exitCode === null && !worker.signalCode) {
    const ended = once(worker, "exit")
    worker.kill()
    await ended
  }
  await rm(state, { recursive: true, force: true })
}
