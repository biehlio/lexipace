import { execFileSync } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { canonical } from "../worker/content.mjs"
import { readWorkerConfig } from "./lib/worker-config.mjs"
import {
  assertNoLocalSecrets,
  releaseInventory,
  verifyLaunchApproval,
} from "./lib/cloudflare-release-audit.mjs"

try {
  const action = process.argv[2]
  if (
    process.argv.length !== 3 ||
    !["preflight", "record", "authorize"].includes(action)
  )
    throw new Error("Expected preflight, record or authorize; no overrides")
  const root = process.cwd()
  assertNoLocalSecrets(root)
  if (process.versions.node.split(".")[0] !== "24")
    throw new Error("Release requires Node 24")
  const config = readWorkerConfig("wrangler.jsonc")
  if (
    config.main !== "worker/entry.mjs" ||
    config.assets?.directory !== ".open-next/assets" ||
    config.build ||
    config.env
  )
    throw new Error(
      "Release requires the fixed production entry/assets and no alternate build/environment"
    )
  if (action === "preflight") {
    rmSync(".release/bundle", { recursive: true, force: true })
    rmSync(".release/verified-inputs.json", { force: true })
  } else {
    const inventory = await releaseInventory(root)
    if (action === "record") {
      mkdirSync(".release", { recursive: true })
      writeFileSync(
        ".release/verified-inputs.json",
        canonical(inventory) + "\n"
      )
      console.log(
        `Release inputs recorded: ${inventory.files.length} files, ${inventory.bundleModuleBytes} bundle module bytes, SHA-256 ${inventory.sha256}`
      )
    } else {
      const previous = JSON.parse(
        readFileSync(".release/verified-inputs.json", "utf8")
      )
      if (canonical(inventory) !== canonical(previous))
        throw new Error("Release inputs changed after verification")
      // #27 real rights/listening and #21 promotion must explicitly replace this policy.
      if (inventory.promotionObjects !== 0)
        throw new Error(
          "Production narration promotion is not authorized (#27/#21)"
        )
      const git = (...args) =>
        execFileSync("git", args, { encoding: "utf8" }).trim()
      if (git("status", "--porcelain", "--untracked-files=all"))
        throw new Error("Release requires a clean tracked/untracked checkout")
      const revision = git("rev-parse", "HEAD")
      const provider =
        process.env.WORKERS_CI === "1"
          ? {
              branch: process.env.WORKERS_CI_BRANCH,
              revision: process.env.WORKERS_CI_COMMIT_SHA,
              buildId: process.env.WORKERS_CI_BUILD_UUID,
            }
          : undefined
      const branch = git("branch", "--show-current") || provider?.branch
      if (!existsSync(".release/launch-approval.json"))
        throw new Error(
          "Missing exact launch approval (.release/launch-approval.json)"
        )
      const approval = JSON.parse(
        readFileSync(".release/launch-approval.json", "utf8")
      )
      verifyLaunchApproval(approval, {
        revision,
        inputsSha256: inventory.sha256,
        branch,
        provider,
      })
      console.log(
        "Exact unexpired production release assertion accepted; all inputs unchanged."
      )
    }
  }
} catch (error) {
  console.error(`Release audit stopped: ${error.message}`)
  process.exitCode = 1
}
