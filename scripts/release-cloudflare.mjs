import { releaseCloudflare } from "./lib/cloudflare-release.mjs"

try {
  if (process.argv.length !== 2)
    throw new Error("Release accepts no arguments or bypasses")
  releaseCloudflare()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
