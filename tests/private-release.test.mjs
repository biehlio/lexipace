import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import {
  copyFileSync,
  existsSync,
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

function release(
  t,
  { fail, metadata, args = [], noble = false, libraries } = {}
) {
  const cwd = mkdtempSync(join(tmpdir(), "lexipace-release-test-"))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  for (const dir of ["bin", "scripts", "node_modules/wrangler/bin"])
    mkdirSync(join(cwd, dir), { recursive: true })
  for (const name of [
    "release-private.mjs",
    "workers-chromium.mjs",
    "chromium-shell.mjs",
  ])
    copyFileSync(
      new URL(`../scripts/${name}`, import.meta.url),
      join(cwd, "scripts", name)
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
  if (libraries) {
    const cache = join(cwd, ".cache/ms-playwright/chromium_headless_shell-1255")
    const shell = join(
      cache,
      "chrome-headless-shell-linux64/chrome-headless-shell"
    )
    mkdirSync(join(shell, ".."), { recursive: true })
    mkdirSync(join(cwd, "node_modules/playwright-core"))
    writeFileSync(
      join(cwd, "package-lock.json"),
      JSON.stringify({
        packages: { "node_modules/playwright-core": { version: "1.65.2" } },
      })
    )
    writeFileSync(
      join(cwd, "node_modules/playwright-core/package.json"),
      '{"version":"1.65.2"}'
    )
    writeFileSync(
      join(cwd, "node_modules/playwright-core/browsers.json"),
      JSON.stringify({
        browsers: [
          {
            name: "chromium-headless-shell",
            revision: "1255",
            installByDefault: true,
          },
        ],
      })
    )
    writeFileSync(join(cache, "INSTALLATION_COMPLETE"), "")
    const elf = Buffer.alloc(64)
    Buffer.from("7f454c46020101", "hex").copy(elf)
    elf.writeUInt16LE(3, 16)
    elf.writeUInt16LE(62, 18)
    elf.writeUInt32LE(1, 20)
    writeFileSync(shell, elf, { mode: 0o700 })
    for (const tool of ["ldd", "apt-get", "dpkg-deb"])
      writeFileSync(
        join(cwd, "bin", tool),
        `#!/bin/sh\nexec '${process.execPath.replaceAll("'", "'\\''")}' '${cwd}/scripts/libraries.cjs' ${tool} "$@"\n`,
        { mode: 0o755 }
      )
    writeFileSync(
      join(cwd, "scripts/libraries.cjs"),
      `const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const [tool, ...args] = process.argv.slice(2)
const e = process.env
for (const key of Object.keys(e))
  assert.ok(["PATH", "LANG", "LC_ALL", "HOME", "TMPDIR", "APT_CONFIG", "LD_LIBRARY_PATH", "PWD", "SHLVL", "_", "__CF_USER_TEXT_ENCODING"].includes(key), key)
if (tool === "ldd") {
  assert.deepEqual(args, [fs.realpathSync(${JSON.stringify(shell)})])
  assert.equal(e.APT_CONFIG, undefined)
  if (e.LD_LIBRARY_PATH) {
    assert.ok(fs.existsSync(path.join(e.LD_LIBRARY_PATH, "libXcomposite.so.1")))
  }
  console.log("libc.so.6 => /lib/x86_64-linux-gnu/libc.so.6 (0x123)")
  console.log("/lib64/ld-linux-x86-64.so.2 (0x123)")
  if ((!e.LD_LIBRARY_PATH && ${libraries !== "ready"}) || ${libraries === "unresolved"})
    console.log("libXcomposite.so.1 => not found")
} else {
  assert.equal(e.LD_LIBRARY_PATH, undefined)
  if (tool === "apt-get") {
    const scratch = path.dirname(e.APT_CONFIG)
    if (args[0] === "update") console.log("SCRATCH " + scratch)
    assert.equal(fs.statSync(scratch).mode & 0o777, 0o700)
    assert.ok(!scratch.startsWith(fs.realpathSync(${JSON.stringify(cwd)}) + "/"))
    assert.equal(e.HOME, scratch)
    assert.equal(e.TMPDIR, scratch)
    const config = fs.readFileSync(e.APT_CONFIG, "utf8")
    for (const setting of [
      'Dir::Etc "' + scratch + '/etc";',
      'Dir::State "' + scratch + '";',
      'Dir::Cache "' + scratch + '/cache";',
      'APT::Update::Error-Mode "any";',
    ]) assert.ok(config.includes(setting), setting)
    const sources = fs.readFileSync(path.join(scratch, "etc/sources.list"), "utf8").trim().split("\\n")
    assert.deepEqual(sources, [
      "https://archive.ubuntu.com/ubuntu noble main",
      "https://archive.ubuntu.com/ubuntu noble-updates main",
      "https://security.ubuntu.com/ubuntu noble-security main",
    ].map((source) => "deb [arch=amd64 signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] " + source))
    if (args[0] === "update") assert.deepEqual(args, ["update"])
    else {
      assert.deepEqual(args, ["download", ...[
        "libxcomposite1", "libxdamage1", "libxfixes3", "libxrandr2", "libasound2t64",
        "libatk1.0-0t64", "libatk-bridge2.0-0t64", "libatspi2.0-0t64", "libxkbcommon0",
        "libxi6", "libxtst6", "libxrender1",
      ].map((pkg) => pkg + ":amd64")])
      if (${libraries === "download-failure"}) process.exit(23)
      for (const pkg of args.slice(1))
        fs.writeFileSync(pkg.replace(":amd64", "_1.0_amd64.deb"), "fixture")
    }
  } else {
    assert.equal(args[0], "-x")
    assert.ok(fs.existsSync(args[1]))
    const lib = path.join(args[2], "usr/lib/x86_64-linux-gnu")
    fs.mkdirSync(lib, { recursive: true })
    if (path.basename(args[1]).startsWith("libxcomposite1_"))
      fs.writeFileSync(path.join(lib, "libXcomposite.so.1"), "fixture")
  }
}
`
    )
  }
  writeFileSync(
    join(cwd, "scripts/check.cjs"),
    `const assert = require("node:assert/strict")
const { existsSync, realpathSync } = require("node:fs")
const check = process.argv[2]
const e = process.env
assert.equal(e.HOME && realpathSync(e.HOME), realpathSync(process.cwd()), "HOME")
for (const key of ${JSON.stringify([...Object.keys(credentials), "PRACTICE_BROWSER_CHANNEL", "PRACTICE_URL"])})
  assert.equal(e[key], undefined, key)
assert.equal(e.LD_LIBRARY_PATH, undefined)
const libraryPath = e.LEXIPACE_CHROMIUM_LIBRARY_PATH
const usesChromium = ["test:browser", "test:landing", "test:private-worker"].includes(check)
assert.equal(e.PLAYWRIGHT_BROWSERS_PATH, ${Boolean(libraries)} && usesChromium
  ? realpathSync(".cache/ms-playwright") : undefined)
if (${Boolean(libraries && libraries !== "ready")} && usesChromium) {
  assert.ok(libraryPath && existsSync(libraryPath), "browser check must receive the extracted library directory")
} else assert.equal(libraryPath, undefined)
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
assert.equal(process.env.LD_LIBRARY_PATH, undefined)
assert.equal(process.env.LEXIPACE_CHROMIUM_LIBRARY_PATH, undefined)
assert.equal(process.env.PLAYWRIGHT_BROWSERS_PATH, undefined)
for (const [key, value] of Object.entries(${JSON.stringify(credentials)}))
  assert.equal(process.env[key], args.includes("--dry-run") ? undefined : value, key)
`
  )
  // Host identity and subprocesses are synthetic on every platform. Even on
  // Linux the release CLI cannot fall through to host package tools or Wrangler.
  writeFileSync(
    join(cwd, "scripts/host.cjs"),
    `const fs = require("node:fs")
const readFileSync = fs.readFileSync
fs.readFileSync = (file, ...args) => file === "/etc/os-release"
  ? 'ID=ubuntu\\nVERSION_ID="24.04"\\nVERSION_CODENAME=noble\\n'
  : readFileSync(file, ...args)
const cp = require("node:child_process")
const path = require("node:path")
const spawnSync = cp.spawnSync
cp.spawnSync = (command, args, options) => {
  if (command === process.execPath && args[0] === "node_modules/wrangler/bin/wrangler.js") {
    if (process.cwd() !== ${JSON.stringify(cwd)} && fs.realpathSync(process.cwd()) !== fs.realpathSync(${JSON.stringify(cwd)}))
      throw new Error("Not the synthetic Wrangler checkout")
    return spawnSync(command, args, options)
  }
  const tool = path.basename(command)
  if (!["git", "npm", "ldd", "apt-get", "dpkg-deb"].includes(tool))
    throw new Error("Unexpected release subprocess: " + command)
  return spawnSync(path.join(${JSON.stringify(cwd)}, "bin", tool), args, options)
}
require("node:module").syncBuiltinESMExports()
Object.defineProperty(process, "platform", { value: ${JSON.stringify(noble ? "linux" : "darwin")} })
Object.defineProperty(process, "arch", { value: "x64" })
`
  )
  const result = spawnSync(
    process.execPath,
    ["--require", "./scripts/host.cjs", "scripts/release-private.mjs", ...args],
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
        LD_LIBRARY_PATH: "/ambient-loader-path",
        LEXIPACE_CHROMIUM_LIBRARY_PATH: "/ambient-browser-path",
        PLAYWRIGHT_BROWSERS_PATH: "/ambient-browser-cache",
        APT_CONFIG: "/ambient-apt-config",
        https_proxy: "http://127.0.0.1:1",
        ...metadata,
      },
      encoding: "utf8",
      timeout: 30_000,
    }
  )
  assert.ifError(result.error)
  const output = result.stdout + result.stderr
  const scratch = output.match(/^SCRATCH (.+)$/m)?.[1]
  if (scratch)
    assert.equal(
      existsSync(scratch),
      false,
      `left scratch directory: ${scratch}`
    )
  return { status: result.status, output }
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

test("Noble cannot deploy without the locked Playwright headless shell", (t) => {
  const { status, output } = release(t, { noble: true })
  assert.notEqual(status, 0, output)
  assert.match(output, /Locked Playwright Chromium headless shell not resolved/)
  assert.doesNotMatch(output, /^(?:CHECK test:browser|WRANGLER) /m)
})

test("Noble supplies missing Chromium libraries only to browser checks", (t) => {
  const { status, output } = release(t, { noble: true, libraries: "missing" })
  assert.equal(status, 0, output)
  assert.match(output, /^SCRATCH /m)
  assert.match(output, /^CHECK test:private-worker with Chromium$/m)
  assert.match(output, /^WRANGLER deploy /m)
})

test("unresolved Noble libraries block browser checks and Wrangler", (t) => {
  const { status, output } = release(t, {
    noble: true,
    libraries: "unresolved",
  })
  assert.notEqual(status, 0)
  assert.match(output, /^SCRATCH /m)
  assert.match(output, /Chromium libraries still missing: libXcomposite\.so\.1/)
  assert.doesNotMatch(output, /^(?:CHECK test:browser|WRANGLER) /m)
})

test("Noble download failure blocks browser checks and Wrangler", (t) => {
  const { status, output } = release(t, {
    noble: true,
    libraries: "download-failure",
  })
  assert.notEqual(status, 0)
  assert.match(output, /^SCRATCH /m)
  assert.match(output, /preparation failed: apt-get download/)
  assert.doesNotMatch(output, /^(?:CHECK test:browser|WRANGLER) /m)
})

test("Noble with a complete library inventory uses no APT", (t) => {
  const { status, output } = release(t, { noble: true, libraries: "ready" })
  assert.equal(status, 0, output)
  assert.doesNotMatch(output, /^SCRATCH /m)
  assert.match(output, /^WRANGLER deploy /m)
})

test("a failed Focus browser check cleans up Noble libraries and blocks dry-run bundling", (t) => {
  const { status, output } = release(t, {
    args: ["--dry-run"],
    fail: "test:private-worker",
    noble: true,
    libraries: "missing",
  })
  assert.notEqual(status, 0)
  assert.match(output, /^SCRATCH /m)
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
