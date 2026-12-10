import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, renameSync, rmSync } from "node:fs"
import { join, resolve } from "node:path"
import { excerpts } from "../lib/practice/excerpt.ts"
import {
  requiredRecordings,
  validateAudioPack,
} from "../lib/practice/prepared-audio-pack.ts"
import { wordIndex } from "../lib/practice/word-index.ts"
import { verifyRecordings } from "./verify-recordings.mjs"

const runtime = process.env.KOKORO_RUNTIME
if (!runtime)
  throw new Error(
    "Set KOKORO_RUNTIME to the private Kokoro runtime directory (see docs/kokoro.md)."
  )
const directory = resolve(".private-audio")
mkdirSync(directory, { recursive: true, mode: 0o700 })
for (const { id, text: target } of excerpts) {
  const words = wordIndex(target)
  const pack = {
    version: 2,
    target,
    words,
    recordings: Object.fromEntries(requiredRecordings(target, words, 2)),
  }
  const out = join(directory, `${id}.lexipace-audio.json`)
  const tmp = `${out}.${process.pid}.tmp`
  try {
    execFileSync(
      join(runtime, ".venv/bin/python"),
      ["scripts/render-kokoro.py", runtime, tmp],
      { input: JSON.stringify(pack), stdio: ["pipe", "inherit", "inherit"] }
    )
    verifyRecordings(
      validateAudioPack(JSON.parse(readFileSync(tmp, "utf8")), target)
    )
    renameSync(tmp, out)
    console.log(`Prepared ${id} with Kokoro af_heart.`)
  } finally {
    rmSync(tmp, { force: true })
  }
}
