import { spawnSync } from "node:child_process"
import { readdirSync } from "node:fs"
import { withWorkersChromium } from "./workers-chromium.mjs"

function selectEnv(names) {
  return Object.fromEntries(
    names
      .filter((name) => process.env[name] !== undefined)
      .map((name) => [name, process.env[name]])
  )
}

const checkEnv = {
  ...selectEnv(["PATH", "HOME", "TMPDIR", "TMP", "TEMP", "LANG", "LC_ALL"]),
  CI: "1",
  NEXT_TELEMETRY_DISABLED: "1",
  WRANGLER_SEND_METRICS: "false",
  WRANGLER_SEND_ERROR_REPORTS: "false",
  CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false",
}

function run(command, args, env = checkEnv) {
  const result = spawnSync(command, args, { stdio: "inherit", env })
  if (result.error) throw result.error
  if (result.status !== 0)
    throw new Error(
      `${command} ${args.join(" ")} failed (${result.signal ?? result.status})`
    )
}

function git(...args) {
  const result = spawnSync("git", args, { encoding: "utf8", env: checkEnv })
  if (result.error || result.status !== 0)
    throw new Error("Could not verify the release checkout")
  return result.stdout.trim()
}

function requireBuild() {
  const {
    WORKERS_CI,
    WORKERS_CI_BRANCH,
    WORKERS_CI_COMMIT_SHA,
    WORKERS_CI_BUILD_UUID,
  } = process.env
  if (
    WORKERS_CI !== "1" ||
    WORKERS_CI_BRANCH !== "main" ||
    !WORKERS_CI_BUILD_UUID?.trim()
  )
    throw new Error("Private release requires Workers Builds on main")
  if (!["", "main"].includes(git("branch", "--show-current")))
    throw new Error("Private release requires a main or detached checkout")
  if (
    !/^[0-9a-f]{40}$/.test(WORKERS_CI_COMMIT_SHA ?? "") ||
    git("rev-parse", "--verify", "HEAD") !== WORKERS_CI_COMMIT_SHA
  )
    throw new Error(
      "Workers Builds commit does not match the checked-out revision"
    )
  if (git("status", "--porcelain=v1"))
    throw new Error("Private release requires a clean checkout")
  if (
    readdirSync(".").some((name) => /^(?:\.env|\.dev\.vars)(?:\.|$)/.test(name))
  )
    throw new Error("Private release does not load dotenv or dev vars files")
}

try {
  const args = process.argv.slice(2)
  if (args.length && !(args.length === 1 && args[0] === "--dry-run"))
    throw new Error("Usage: release-private.mjs [--dry-run]")
  requireBuild()
  const credentials = selectEnv([
    "CLOUDFLARE_ACCOUNT_ID",
    "CLOUDFLARE_API_TOKEN",
    "WRANGLER_CI_MATCH_TAG",
  ])
  const dryRun = args.length === 1
  if (
    !dryRun &&
    (Object.keys(credentials).length !== 3 ||
      Object.values(credentials).some((value) => !value.trim()))
  )
    throw new Error(
      "Private release requires Workers Builds credentials and existing Worker match tag"
    )
  if (
    process.env.WRANGLER_CI_OVERRIDE_NAME !== undefined &&
    process.env.WRANGLER_CI_OVERRIDE_NAME !== "lexipace"
  )
    throw new Error("Workers Builds is not connected to lexipace")
  for (const check of ["lint", "typecheck", "test", "build"])
    run("npm", ["run", check])
  await withWorkersChromium(checkEnv, (chromiumEnv) => {
    const browserEnv = { ...checkEnv, ...chromiumEnv }
    for (const check of ["test:browser", "test:landing"])
      run("npm", ["run", check], browserEnv)
    for (const check of ["build:worker", "check:private-audio"])
      run("npm", ["run", check])
    run("npm", ["run", "test:private-worker"], {
      ...browserEnv,
      LEXIPACE_TEST_BROWSER: "1",
    })
  })
  requireBuild()
  run(
    process.execPath,
    [
      "node_modules/wrangler/bin/wrangler.js",
      "deploy",
      "--config",
      "wrangler.json",
      "--no-experimental-provision",
      "--no-experimental-auto-create",
      ...args,
    ],
    dryRun
      ? checkEnv
      : {
          ...checkEnv,
          ...credentials,
          ...selectEnv([
            "WORKERS_CI",
            "WORKERS_CI_BRANCH",
            "WORKERS_CI_COMMIT_SHA",
            "WORKERS_CI_BUILD_UUID",
            "WRANGLER_OUTPUT_FILE_PATH",
            "WRANGLER_OUTPUT_FILE_DIRECTORY",
          ]),
        }
  )
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
