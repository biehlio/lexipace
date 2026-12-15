import assert from "node:assert/strict"
import { EventEmitter } from "node:events"
import { test } from "node:test"
import { waitForWorkerReady } from "../scripts/test-worker-launcher.mjs"

function worker() {
  return { stdout: new EventEmitter(), exitCode: null, signalCode: null }
}

function output(t, child, chunks) {
  const forwarded = []
  const write = t.mock.method(process.stdout, "write", (chunk) => {
    forwarded.push(chunk)
    return true
  })
  try {
    for (const chunk of chunks) child.stdout.emit("data", chunk)
  } finally {
    write.mock.restore()
  }
  assert.deepEqual(forwarded, chunks, "stdout is forwarded unchanged")
}

test("waitForWorkerReady reads split loopback readiness and retains the first URL", async (t) => {
  const child = worker()
  const ready = waitForWorkerReady(child, { attempts: 2, interval: 1 })
  output(t, child, [
    Buffer.from("x".repeat(9000) + "\nReady on http://127.0."),
    Buffer.from("0.1:43210\nReady on http://127.0.0.1:54321\n"),
  ])
  assert.equal(await ready, "http://127.0.0.1:43210")
})

test("waitForWorkerReady rejects a worker that exits before readiness", async () => {
  const child = worker()
  child.exitCode = 1
  await assert.rejects(waitForWorkerReady(child), /^Error: Worker exited$/)
})

test("waitForWorkerReady rejects a worker terminated by a signal", async () => {
  const child = worker()
  child.signalCode = "SIGTERM"
  await assert.rejects(waitForWorkerReady(child), /^Error: Worker exited$/)
})

test("waitForWorkerReady notices an exit during polling", async () => {
  const child = worker()
  const ready = waitForWorkerReady(child, { attempts: 2, interval: 1 })
  child.exitCode = 1
  await assert.rejects(ready, /^Error: Worker exited$/)
})

for (const stopped of [{ exitCode: 1 }, { signalCode: "SIGTERM" }]) {
  test(`waitForWorkerReady rejects stale readiness after ${Object.keys(stopped)[0]}`, async (t) => {
    const child = worker()
    const ready = waitForWorkerReady(child, { attempts: 2, interval: 1 })
    output(t, child, [Buffer.from("Ready on http://127.0.0.1:43210\n")])
    Object.assign(child, stopped)
    await assert.rejects(ready, /^Error: Worker exited$/)
  })
}

test("waitForWorkerReady times out without accepting non-loopback readiness", async (t) => {
  const child = worker()
  const ready = waitForWorkerReady(child, { attempts: 2, interval: 1 })
  output(t, child, [
    Buffer.from(
      "Ready on http://0.0.0.0:43210\nReady on http://localhost:43210\n"
    ),
  ])
  await assert.rejects(ready, /^Error: Worker startup timed out$/)
})

test("waitForWorkerReady bounds the retained startup log", async (t) => {
  const child = worker()
  const ready = waitForWorkerReady(child, { attempts: 2, interval: 1 })
  output(t, child, [
    Buffer.from("Ready on http://127.0."),
    Buffer.from("x".repeat(8192)),
    Buffer.from("0.1:43210\n"),
  ])
  await assert.rejects(ready, /^Error: Worker startup timed out$/)
})
