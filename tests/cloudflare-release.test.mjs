import assert from "node:assert/strict"
import { test } from "node:test"
import { releaseCloudflare } from "../scripts/lib/cloudflare-release.mjs"

test("Cloudflare release verifies every required category before recording fake deployment", () => {
  const calls = []
  releaseCloudflare({
    execute(command, args) {
      calls.push([command, ...args].join(" "))
      return { status: 0 }
    },
  })
  assert.deepEqual(calls, [
    `${process.execPath} scripts/audit-cloudflare-release.mjs preflight`,
    "npm run lint",
    "npm run typecheck",
    "npm test",
    "npm run build:worker",
    "npm run check:private-audio",
    "node_modules/.bin/wrangler deploy --dry-run --outdir .release/bundle --config wrangler.jsonc",
    `${process.execPath} scripts/audit-cloudflare-release.mjs record`,
    `${process.execPath} scripts/diagnose-audio-clock.mjs`,
    "npm run test:worker",
    "npm run test:generation",
    "npm run test:partial",
    "npm run check:private-audio",
    `${process.execPath} scripts/audit-cloudflare-release.mjs authorize`,
    "node_modules/.bin/wrangler deploy --config wrangler.jsonc",
  ])
})

test("first failing required check prevents every later command, including fake deployment", () => {
  for (let failure = 0; failure < 14; failure++) {
    const calls = []
    assert.throws(
      () =>
        releaseCloudflare({
          execute(command, args) {
            calls.push([command, ...args].join(" "))
            return { status: calls.length - 1 === failure ? 37 : 0 }
          },
        }),
      /Release stopped/
    )
    assert.equal(calls.length, failure + 1)
    assert.ok(calls.every((call) => !call.includes("wrangler deploy --config")))
  }
})

test("spawn errors and signals fail closed without invoking fake deployment", () => {
  for (const result of [
    { error: new Error("missing tool") },
    { status: null, signal: "SIGTERM" },
  ]) {
    let count = 0
    assert.throws(
      () =>
        releaseCloudflare({
          execute() {
            count++
            return result
          },
        }),
      /Release stopped/
    )
    assert.equal(count, 1)
  }
})

test("verification cannot inherit selectors, external fixtures, paid credentials or Node preload hooks", () => {
  releaseCloudflare({
    env: {
      PATH: "/tools",
      HOME: "/home/test",
      PRACTICE_BROWSER_CHANNEL: "chrome",
      GENERATION_SAFETY_ONLY: "1",
      GENERATION_QUALITY_ONLY: "1",
      TEST_PATTERN: "nothing",
      READER_TEST_FILE: "other.mjs",
      PRACTICE_URL: "https://external.invalid",
      PRACTICE_AUDIO_PACK: "/private/recording",
      OPENROUTER_API_KEY: "do-not-forward",
      NODE_OPTIONS: "--require unsafe",
      CLOUDFLARE_API_TOKEN: "deploy-only",
    },
    execute(_command, args, options) {
      const deploy = args[0] === "deploy" && !args.includes("--dry-run")
      assert.equal(options.env.PATH, "/tools")
      assert.equal(options.env.PRACTICE_BROWSER_CHANNEL, "chrome")
      for (const key of [
        "GENERATION_SAFETY_ONLY",
        "GENERATION_QUALITY_ONLY",
        "TEST_PATTERN",
        "READER_TEST_FILE",
        "PRACTICE_URL",
        "PRACTICE_AUDIO_PACK",
        "OPENROUTER_API_KEY",
        "NODE_OPTIONS",
      ])
        assert.equal(options.env[key], undefined, key)
      assert.equal(
        options.env.CLOUDFLARE_API_TOKEN,
        deploy ? "deploy-only" : undefined
      )
      return { status: 0 }
    },
  })
})

test("a deliberately failing command's real exit prevents the recording-only deploy stub", async () => {
  const { spawnSync } = await import("node:child_process")
  let deployments = 0
  assert.throws(
    () =>
      releaseCloudflare({
        execute(command, args) {
          if (args[0] === "deploy" && !args.includes("--dry-run")) {
            deployments++
            return { status: 0 }
          }
          if (command === "npm" && args[1] === "lint")
            return spawnSync(process.execPath, ["-e", "process.exit(23)"])
          return { status: 0 }
        },
      }),
    /npm run lint \(23\)/
  )
  assert.equal(deployments, 0)
})

test("release CLI rejects bypass arguments before executing any required command", async () => {
  const { spawnSync } = await import("node:child_process")
  const result = spawnSync(
    process.execPath,
    ["scripts/release-cloudflare.mjs", "--skip-tests"],
    { encoding: "utf8" }
  )
  assert.equal(result.status, 1)
  assert.match(result.stderr, /Release accepts no arguments or bypasses/)
  assert.equal(result.stdout, "")
})
