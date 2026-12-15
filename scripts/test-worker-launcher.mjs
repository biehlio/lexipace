import { spawn } from "node:child_process"
import { setTimeout as delay } from "node:timers/promises"

// Test-only launch shape. Callers own env, signals, child lifetime and persistence
// cleanup; assign the returned child before awaiting waitForWorkerReady.
export function launchTestWorker({
  config = "wrangler.jsonc",
  persistence,
  args = [],
  env,
}) {
  return spawn(
    process.execPath,
    [
      "node_modules/wrangler/bin/wrangler.js",
      "dev",
      "--local",
      "--config",
      config,
      ...(persistence ? ["--persist-to", persistence] : []),
      "--ip",
      "127.0.0.1",
      "--port",
      "0",
      "--inspector-port",
      "0",
      ...args,
    ],
    { env, stdio: ["ignore", "pipe", "inherit"] }
  )
}

export async function waitForWorkerReady(
  worker,
  { attempts = 450, interval = 200 } = {}
) {
  let url,
    log = ""
  worker.stdout.on("data", (data) => {
    process.stdout.write(data)
    log = (log + data).slice(-8192)
    url ??= log.match(/Ready on (http:\/\/127\.0\.0\.1:\d+)/)?.[1]
  })
  for (let i = 0; i < attempts; i++) {
    // A stale Ready log must not make a known-exited child appear ready.
    if (worker.exitCode !== null || worker.signalCode)
      throw new Error("Worker exited")
    if (url) return url
    await delay(interval)
  }
  throw new Error("Worker startup timed out")
}
