import { execFileSync } from "node:child_process"
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs"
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

function inspectTree(path) {
  inspectPath(path)
  const entry = lstatSync(path)
  if (entry.isDirectory()) {
    for (const name of readdirSync(path)) inspectTree(join(path, name))
  } else if (entry.isFile()) {
    inspectContents(path, readFileSync(path))
  } else {
    throw new Error(
      `Unsupported file in public output or adapter bundle: ${path}`
    )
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
// Include final adapter assets, server/Worker code and source maps.
for (const dir of [
  "public",
  ".next/static",
  ".next/server/app",
  "out",
  ".open-next",
])
  if (lstatSync(dir, { throwIfNoEntry: false })) inspectTree(dir)
console.log(
  "No private packs or rendered WAVs in tracked files, public output or adapter bundles."
)
