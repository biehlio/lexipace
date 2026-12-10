import { readFileSync } from "node:fs"
import { excerpts } from "../lib/practice/excerpt.ts"
import { validateAudioPack } from "../lib/practice/prepared-audio-pack.ts"
import { verifyRecordings } from "./verify-recordings.mjs"

for (const excerpt of excerpts) {
  const path = `.private-audio/${excerpt.id}.lexipace-audio.json`
  const pack = JSON.parse(readFileSync(path, "utf8"))
  const clips = validateAudioPack(pack, excerpt.text)
  verifyRecordings(clips)
  console.log(
    `Verified ${path}: ${pack.words.length} word positions, ${Object.keys(clips).length} playable clips.`
  )
}
