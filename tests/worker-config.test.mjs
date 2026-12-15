import assert from "node:assert/strict"
import { test } from "node:test"
import { mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readWorkerConfig } from "../scripts/lib/worker-config.mjs"

test("Worker configuration accepts formatted JSONC comments and trailing commas but rejects parser diagnostics", () => {
  const root = mkdtempSync(join(tmpdir(), "worker-jsonc-test-"))
  const path = join(root, "wrangler.jsonc")
  try {
    writeFileSync(
      path,
      '{ // Local config only\n "main": "worker/entry.mjs", "vars": { "fixture": "test", },\n }'
    )
    assert.deepEqual(readWorkerConfig(path), {
      main: "worker/entry.mjs",
      vars: { fixture: "test" },
    })
    writeFileSync(path, '{ "main": ] }')
    assert.throws(() => readWorkerConfig(path), /Invalid Worker configuration/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
