import { spawnSync } from "node:child_process"

function executeRequired(command, args, options) {
  console.log(`Release required: ${command} ${args.join(" ")}`)
  return spawnSync(command, args, options)
}

// Injection is an imported test seam only. The CLI accepts no command overrides.
export function releaseCloudflare({
  execute = executeRequired,
  env = process.env,
} = {}) {
  const safeKeys = [
    "PATH",
    "HOME",
    "TMPDIR",
    "TMP",
    "TEMP",
    "SystemRoot",
    "PLAYWRIGHT_BROWSERS_PATH",
    "PRACTICE_BROWSER_CHANNEL",
    "WORKERS_CI",
    "WORKERS_CI_BRANCH",
    "WORKERS_CI_COMMIT_SHA",
    "WORKERS_CI_BUILD_UUID",
  ]
  const verificationEnv = Object.fromEntries(
    safeKeys
      .filter((key) => env[key] !== undefined)
      .map((key) => [key, env[key]])
  )
  Object.assign(verificationEnv, {
    NEXT_TELEMETRY_DISABLED: "1",
    WRANGLER_SEND_METRICS: "false",
    BROWSER: "none",
  })
  const steps = [
    [process.execPath, "scripts/audit-cloudflare-release.mjs", "preflight"],
    ["npm", "run", "lint"],
    ["npm", "run", "typecheck"],
    ["npm", "test"],
    ["npm", "run", "build:worker"],
    ["npm", "run", "check:private-audio"],
    [
      "node_modules/.bin/wrangler",
      "deploy",
      "--dry-run",
      "--outdir",
      ".release/bundle",
      "--config",
      "wrangler.jsonc",
    ],
    [process.execPath, "scripts/audit-cloudflare-release.mjs", "record"],
    [process.execPath, "scripts/diagnose-audio-clock.mjs"],
    ["npm", "run", "test:worker"],
    ["npm", "run", "test:generation"],
    ["npm", "run", "test:partial"],
    ["npm", "run", "check:private-audio"],
    [process.execPath, "scripts/audit-cloudflare-release.mjs", "authorize"],
    ["node_modules/.bin/wrangler", "deploy", "--config", "wrangler.jsonc"],
  ]
  for (const [command, ...args] of steps) {
    const childEnv = { ...verificationEnv }
    if (command === "node_modules/.bin/wrangler" && !args.includes("--dry-run"))
      for (const key of ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"])
        if (env[key] !== undefined) childEnv[key] = env[key]
    const result = execute(command, args, { stdio: "inherit", env: childEnv })
    if (result.error || result.signal || result.status !== 0)
      throw new Error(
        `Release stopped: ${command} ${args.join(" ")} (${result.signal ?? result.status ?? "spawn error"})`,
        { cause: result.error }
      )
  }
}
