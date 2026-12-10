import { execFileSync } from "node:child_process"
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { excerpts } from "../lib/practice/excerpt.ts"
import { validateAudioPack } from "../lib/practice/prepared-audio-pack.ts"
import {
  connectedPair,
  prefixClipKey,
  properPrefixes,
  wordIndex,
} from "../lib/practice/word-index.ts"

// The documented voice permission check applies to Tahoe's included system voice.
if (
  process.platform !== "darwin" ||
  !execFileSync("/usr/bin/sw_vers", ["-productVersion"], {
    encoding: "utf8",
  }).startsWith("26.")
) {
  throw new Error(
    "Check the applicable voice license before rendering on another OS."
  )
}
const voices = execFileSync("/usr/bin/say", ["-v", "?"], { encoding: "utf8" })
if (!/^Samantha\s+en_US\b/m.test(voices))
  throw new Error("Samantha (en_US) is not installed.")

// Respelling short fragments avoids isolated letter names and initialisms.
// The key still matches the typed text exactly; the voice never sees a suffix.
const sounds = {
  a: "ah",
  b: "buh",
  c: "kuh",
  d: "duh",
  e: "eh",
  f: "fff",
  g: "guh",
  h: "huh",
  i: "ih",
  k: "kuh",
  l: "luh",
  m: "mmm",
  n: "nnn",
  o: "ah",
  p: "puh",
  r: "ruh",
  s: "sss",
  t: "tuh",
  u: "uh",
  v: "vuh",
  w: "wuh",
  ch: "chuh",
  fl: "fluh",
  gr: "gruh",
  pr: "pruh",
  sm: "smuh",
  th: "thuh",
  thr: "thruh",
  wh: "wuh",
  dor: "door",
  doro: "dorah",
  dorot: "doraht",
  doroth: "doruth",
  henr: "henruh",
  unc: "unk",
  uncl: "unkul",
}

const dir = new URL("../.private-audio/", import.meta.url)
mkdirSync(dir, { recursive: true, mode: 0o700 })
const temp = mkdtempSync(join(tmpdir(), "lexipace-"))
// Share identical utterances (including the cues) across this fresh render.
const recordings = new Map()
function render(text) {
  if (recordings.has(text)) return recordings.get(text)
  const wav = join(temp, "clip.wav")
  execFileSync("/usr/bin/say", [
    "-v",
    "Samantha",
    "-o",
    wav,
    "--file-format=WAVE",
    "--data-format=LEI16@22050",
    text,
  ])
  execFileSync("/usr/bin/afinfo", [wav])
  const data = readFileSync(wav).toString("base64")
  rmSync(wav)
  recordings.set(text, data)
  return data
}
try {
  for (const excerpt of excerpts) {
    const words = wordIndex(excerpt.text)
    const lines = new Map([
      ["cue:doh", "Doh!"],
      ["cue:oops", "Oops."],
    ])
    for (const [i, { text }] of words.entries()) {
      const pair = connectedPair(excerpt.text, words, i)
      if (pair) lines.set(pair.key, pair.text)
      lines.set(`word:${text}`, text)
      for (const prefix of properPrefixes(text)) {
        const fragment = prefix.toLowerCase().replace(/['-]$/, "")
        lines.set(prefixClipKey(prefix), sounds[fragment] ?? fragment)
      }
    }

    const clips = Object.fromEntries(
      [...lines].map(([key, text]) => [key, render(text)])
    )
    const pack = { target: excerpt.text, words, clips }
    validateAudioPack(pack, excerpt.text)
    writeFileSync(
      new URL(`${excerpt.id}.lexipace-audio.json`, dir),
      JSON.stringify(pack),
      {
        mode: 0o600,
      }
    )
    console.log(
      `Prepared ${words.length} word positions and ${lines.size} clips in .private-audio/${excerpt.id}.lexipace-audio.json (private use only).`
    )
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}
