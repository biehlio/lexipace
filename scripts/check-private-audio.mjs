import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"

function inspectPath(path) {
  if (
    path.includes(".private-audio/") ||
    path.endsWith(".lexipace-audio.json")
  ) {
    throw new Error(`Private audio pack in tracked or public files: ${path}`)
  }
}

// Inspect both raw WAVs and the base64 RIFF/size/WAVE header used inside packs.
function inspectContents(path, bytes) {
  const contents = bytes.toString("latin1")
  if (/^RIFF[\s\S]{4}WAVE|UklGR[A-Za-z0-9+/]{6}XQVZF/.test(contents)) {
    throw new Error(
      `Private WAV or embedded recording in tracked or public files: ${path}`
    )
  }
}

function inspectTree(dir) {
  if (!existsSync(dir)) return
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) inspectTree(path)
    else {
      inspectPath(path)
      inspectContents(path, readFileSync(path))
    }
  }
}

execFileSync("git", ["check-ignore", "--quiet", ".private-audio/clip.wav"])
execFileSync("git", ["check-ignore", "--quiet", "book.lexipace-audio.json"])
const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
for (const path of tracked.split("\0").filter(Boolean)) {
  inspectPath(path)
  const blob = execFileSync("git", ["cat-file", "blob", `:${path}`], {
    maxBuffer: Infinity,
  })
  inspectContents(path, blob)
  if (existsSync(path)) inspectContents(path, readFileSync(path))
}
// Audit the final adapter tree, not just Next's intermediate output: this
// includes the Worker, server bundles, source maps and copied static assets.
for (const dir of [
  "public",
  ".next/static",
  ".next/server/app",
  "out",
  ".open-next",
])
  inspectTree(dir)
console.log(
  "No private packs or rendered WAVs in tracked files, public output or adapter bundles."
)
