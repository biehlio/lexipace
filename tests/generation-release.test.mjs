import assert from "node:assert/strict"
import { test } from "node:test"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { spawnSync } from "node:child_process"

const audit = resolve("scripts/check-generation-release.mjs")
function project(run) {
  const root = mkdtempSync(join(tmpdir(), "generation-release-test-"))
  mkdirSync(join(root, "worker"))
  mkdirSync(join(root, ".open-next"))
  writeFileSync(
    join(root, "wrangler.jsonc"),
    JSON.stringify({ main: "worker/entry.mjs" })
  )
  writeFileSync(
    join(root, "worker/entry.mjs"),
    'import app from "../.open-next/worker.js"; export default app'
  )
  try {
    run(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}
function check(root) {
  return spawnSync(process.execPath, [audit, root], { encoding: "utf8" })
}
test("release audit permits an isolated production entry but rejects fixture entry, grants and bundled fixture approvals", () => {
  project((root) => {
    assert.equal(check(root).status, 0)
    writeFileSync(
      join(root, "wrangler.jsonc"),
      JSON.stringify({ main: "tests/fixtures/generation-worker.mjs" })
    )
    assert.notEqual(check(root).status, 0)
  })
  project((root) => {
    writeFileSync(
      join(root, "worker/entry.mjs"),
      'import fixture from "../tests/fixtures/generation-worker.mjs"; export default fixture'
    )
    assert.notEqual(check(root).status, 0)
  })
  project((root) => {
    writeFileSync(
      join(root, "wrangler.jsonc"),
      JSON.stringify({
        main: "worker/entry.mjs",
        vars: { LOCAL_GENERATION_FIXTURES: "synthetic-only" },
      })
    )
    assert.notEqual(check(root).status, 0)
  })
  project((root) => {
    writeFileSync(
      join(root, ".open-next/accidental.js"),
      'const catalogId = "synthetic-shared-generation-v1"'
    )
    assert.notEqual(check(root).status, 0)
  })
})

test("release audit rejects synthetic preexisting qualification bootstrap and evidence in production output", () => {
  for (const marker of [
    "seed-qualification",
    "fixture-preexisting",
    "Synthetic preexisting fixture assertion",
  ]) {
    project((root) => {
      writeFileSync(
        join(root, ".open-next/accidental.js"),
        JSON.stringify(marker)
      )
      const result = check(root)
      assert.notEqual(result.status, 0, marker)
      assert.match(result.stderr, /Generation fixture or synthetic approval/)
    })
  }
})
