import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

const revision = "a".repeat(40)
const credentials = {
  CLOUDFLARE_ACCOUNT_ID: "synthetic-account",
  CLOUDFLARE_API_TOKEN: "synthetic-token",
  WRANGLER_CI_MATCH_TAG: "synthetic-tag",
}
const checks = [
  "lint",
  "typecheck",
  "test",
  "build",
  "test:browser",
  "test:landing",
  "build:worker",
  "check:private-audio",
  "test:private-worker",
]

function release(t, { fail, metadata, args = [] } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "lexipace-release-test-"))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  for (const dir of ["bin", "scripts", "node_modules/wrangler/bin"])
    mkdirSync(join(cwd, dir), { recursive: true })
  copyFileSync(
    new URL("../scripts/release-private.mjs", import.meta.url),
    join(cwd, "scripts/release-private.mjs")
  )
  writeFileSync(
    join(cwd, "bin/git"),
    `#!/bin/sh\ncase "$*" in\n'rev-parse --verify HEAD') echo ${revision};;\n'branch --show-current'|'status --porcelain=v1') exit 0;;\n*) exit 99;;\nesac\n`,
    { mode: 0o755 }
  )
  writeFileSync(
    join(cwd, "bin/npm"),
    `#!/bin/sh
[ "$#" -eq 2 ] && [ "$1" = run ] || exit 99
case "$2" in
  ${checks.join("|")}) exec '${process.execPath.replaceAll("'", "'\\''")}' scripts/check.cjs "$2";;
  *) exit 99;;
esac
`,
    { mode: 0o755 }
  )
  writeFileSync(
    join(cwd, "scripts/check.cjs"),
    `const assert = require("node:assert/strict")
const { realpathSync } = require("node:fs")
const check = process.argv[2]
const e = process.env
assert.equal(e.HOME && realpathSync(e.HOME), realpathSync(process.cwd()), "HOME")
for (const key of ${JSON.stringify([...Object.keys(credentials), "PRACTICE_BROWSER_CHANNEL", "PRACTICE_URL"])})
  assert.equal(e[key], undefined, key)
const browser = e.LEXIPACE_TEST_BROWSER === "1"
console.log("CHECK " + check + (browser ? " with Chromium" : ""))
if (check === ${JSON.stringify(fail ?? null)} && (check !== "test:private-worker" || browser))
  process.exitCode = 23
`
  )
  writeFileSync(
    join(cwd, "node_modules/wrangler/bin/wrangler.js"),
    `const assert = require("node:assert/strict")
const args = process.argv.slice(2)
console.log("WRANGLER " + args.join(" "))
for (const [key, value] of Object.entries(${JSON.stringify(credentials)}))
  assert.equal(process.env[key], args.includes("--dry-run") ? undefined : value, key)
`
  )
  const result = spawnSync(
    process.execPath,
    ["scripts/release-private.mjs", ...args],
    {
      cwd,
      env: {
        PATH: join(cwd, "bin"),
        HOME: cwd,
        WORKERS_CI: "1",
        WORKERS_CI_BRANCH: "main",
        WORKERS_CI_COMMIT_SHA: revision,
        WORKERS_CI_BUILD_UUID: "01234567-89ab-4cde-8fab-0123456789ab",
        ...credentials,
        PRACTICE_BROWSER_CHANNEL: "chrome",
        PRACTICE_URL: "http://127.0.0.1:1",
        LEXIPACE_TEST_BROWSER: "0",
        ...metadata,
      },
      encoding: "utf8",
      timeout: 30_000,
    }
  )
  assert.ifError(result.error)
  return { status: result.status, output: result.stdout + result.stderr }
}

for (const [index, check] of checks.entries()) {
  test(`a failed ${check} stops the release without deploying`, (t) => {
    const { status, output } = release(t, { fail: check })
    assert.notEqual(status, 0)
    const completed = output.match(/^CHECK .+$/gm)
    assert.equal(completed?.length, index + 1, output)
    assert.equal(
      completed.at(-1),
      check === "test:private-worker"
        ? `CHECK ${check} with Chromium`
        : `CHECK ${check}`
    )
    assert.doesNotMatch(output, /^WRANGLER /m)
  })
}

test("Workers Builds on a non-main branch cannot run checks or deploy", (t) => {
  const { status, output } = release(t, {
    metadata: { WORKERS_CI_BRANCH: "feature/focus" },
  })
  assert.notEqual(status, 0)
  assert.match(output, /requires Workers Builds on main/)
  assert.doesNotMatch(output, /^(?:CHECK|WRANGLER) /m)
})

for (const [metadata, message] of [
  [{ WORKERS_CI: "" }, /requires Workers Builds on main/],
  [{ WORKERS_CI_BUILD_UUID: "" }, /requires Workers Builds on main/],
  [{ WORKERS_CI_COMMIT_SHA: "b".repeat(40) }, /commit does not match/],
  [{ WRANGLER_CI_MATCH_TAG: "" }, /requires .*existing Worker match tag/],
  [
    { WRANGLER_CI_OVERRIDE_NAME: "some-other-worker" },
    /not connected to lexipace/,
  ],
]) {
  test(`release fails closed on invalid ${Object.keys(metadata)[0]}`, (t) => {
    const { status, output } = release(t, { metadata })
    assert.notEqual(status, 0)
    assert.match(output, message)
    assert.doesNotMatch(output, /^(?:CHECK|WRANGLER) /m)
  })
}

test("only the final Wrangler invocation receives the live release credentials", (t) => {
  const { status, output } = release(t)
  assert.equal(status, 0, output)
  assert.match(output, /^WRANGLER deploy /m)
})

test("a failed Focus browser check also blocks dry-run bundling", (t) => {
  const { status, output } = release(t, {
    args: ["--dry-run"],
    fail: "test:private-worker",
  })
  assert.notEqual(status, 0)
  assert.match(output, /^CHECK test:private-worker with Chromium$/m)
  assert.doesNotMatch(output, /^WRANGLER /m)
})

test("an exact main build verifies every gate before dry-run bundling", (t) => {
  const { status, output } = release(t, { args: ["--dry-run"] })
  assert.equal(status, 0, output)
  assert.deepEqual(output.match(/^(?:CHECK|WRANGLER) .+$/gm), [
    "CHECK lint",
    "CHECK typecheck",
    "CHECK test",
    "CHECK build",
    "CHECK test:browser",
    "CHECK test:landing",
    "CHECK build:worker",
    "CHECK check:private-audio",
    "CHECK test:private-worker with Chromium",
    "WRANGLER deploy --config wrangler.json --no-experimental-provision --no-experimental-auto-create --dry-run",
  ])
})
