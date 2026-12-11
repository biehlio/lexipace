import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import aliceSource from "./alice-source.json" with { type: "json" }
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  rmSync,
  lstatSync,
} from "node:fs"
import { resolve, join, relative, sep } from "node:path"
import {
  requiredRecordings,
  validateAudioPack,
} from "../lib/practice/prepared-audio-pack.ts"
import { wordIndex } from "../lib/practice/word-index.ts"
import { verifyRecordings } from "./verify-recordings.mjs"

export const sha256 = (value) =>
  createHash("sha256").update(value).digest("hex")

function normalize(value) {
  const text = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/—/g, "--")
    .replace(/_/g, "")
  if (!/^[\x20-\x7e\n]*$/.test(text))
    throw new Error("Unsupported source character")
  return text
}

function paragraphs(body, verseParagraphs = []) {
  // Remove editorial framing, never the verse enclosed by it or its blank lines.
  const text = body
    .replace(/\r\n?/g, "\n")
    .replace(/^\[later editions continued as follows\n([^\]]+)\]/gm, "$1")
  if (/[\[\]]/.test(text)) throw new Error("Unreviewed source annotation")
  return text
    .trim()
    .split(/\n\s*\n/)
    .map((p, i) => {
      const verse = verseParagraphs.includes(i)
      const lines = p.split("\n").map((line) => line.trim().replace(/ +/g, " "))
      return { text: normalize(lines.join(verse ? "\n" : " ")), verse }
    })
}

const wordCount = (text) => text.split(/\s+/).filter(Boolean).length

function sizePassages(blocks) {
  const units = []
  let offset = 0
  for (const block of blocks) {
    const segments =
      !block.verse && wordCount(block.text) > 200
        ? [
            ...new Intl.Segmenter("en", { granularity: "sentence" }).segment(
              block.text
            ),
          ]
        : [{ segment: block.text, index: 0 }]
    for (const { segment, index } of segments) {
      const text = segment.trim()
      const start = offset + index + segment.indexOf(text)
      units.push({ start, end: start + text.length, count: wordCount(text) })
    }
    offset += block.text.length + 2
  }
  const spans = []
  let current
  for (const unit of units) {
    if (current && current.count + unit.count > 200) {
      spans.push(current)
      current = undefined
    }
    if (!current) current = { ...unit }
    else {
      current.end = unit.end
      current.count += unit.count
    }
  }
  if (current) spans.push(current)
  return spans
}

export function planEdition(input) {
  const { id, title, author, source, sourceLabel } = input
  const edition = {
    version: 1,
    id,
    title,
    author,
    source,
    sourceLabel,
    chapters: [],
  }
  const texts = [],
    coverage = []
  for (const [i, chapter] of input.chapters.entries()) {
    const chapterId = `c${String(i + 1).padStart(2, "0")}`
    const blocks = paragraphs(chapter.body, chapter.verseParagraphs)
    const text = blocks.map((b) => b.text).join("\n\n")
    texts.push({ id: chapterId, text })
    const spans = sizePassages(blocks)
    coverage.push(spans)
    edition.chapters.push({
      id: chapterId,
      title: normalize(chapter.title),
      passages: spans.map(({ start, end }, j) => {
        const passageId = `${chapterId}-p${String(j + 1).padStart(3, "0")}`
        return {
          id: passageId,
          text: text.slice(start, end),
          audioUrl: `audio/${passageId}.json`,
        }
      }),
    })
  }
  return {
    status: "DRAFT",
    normalization: "ascii-lf-v1",
    segmentation: { node: process.version, icu: process.versions.icu },
    edition,
    texts,
    coverage,
    textSha256: sha256(JSON.stringify(texts)),
  }
}

export function importAlice(bytes) {
  if (sha256(bytes) !== aliceSource.sha256)
    throw new Error("Fixed source checksum mismatch")
  const lines = bytes.toString("utf8").replace(/\r\n?/g, "\n").split("\n")
  const chapters = aliceSource.chapterHeadingLines.map((line, i) => {
    const end =
      (aliceSource.chapterHeadingLines[i + 1] ??
        aliceSource.lastNarrativeLine + 1) - 1
    if (!/^CHAPTER [IVX]+\.$/.test(lines[line - 1]))
      throw new Error("Source heading mismatch")
    const bodyLines = lines.slice(line + 1, end)
    const verseParagraphs = []
    let paragraph = -1,
      inParagraph = false
    for (const [j, value] of bodyLines.entries()) {
      if (value.trim()) {
        if (!inParagraph) {
          paragraph++
          if (aliceSource.linePreservedParagraphStarts.includes(line + 2 + j))
            verseParagraphs.push(paragraph)
        }
        inParagraph = true
      } else inParagraph = false
    }
    return { title: lines[line], body: bodyLines.join("\n"), verseParagraphs }
  })
  return {
    ...planEdition({ ...aliceSource, chapters }),
    provenance: aliceSource,
  }
}

export const renderSettings = {
  engine: "kokoro-onnx",
  engineVersion: "0.6.1",
  soundfileVersion: "0.14.0",
  voice: "af_heart",
  speed: 1,
  language: "en-us",
  format: "mono-pcm16-wav-24000",
  modelSha256:
    "7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5",
  voicesSha256:
    "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
}

// Snapshot validation for the single-writer private workflow, not a race-proof sandbox.
export function assertNoSymlinkPath(file) {
  let ancestor = resolve(".")
  for (const part of relative(ancestor, resolve(file)).split(sep)) {
    ancestor = join(ancestor, part)
    if (lstatSync(ancestor, { throwIfNoEntry: false })?.isSymbolicLink())
      throw new Error("No symlink private output paths")
  }
}

export function privateDraft(directory) {
  const root = resolve(".private-audio/hosted/DRAFT")
  const path = resolve(directory)
  const child = relative(root, path)
  if (
    !child ||
    child.startsWith("..") ||
    child.includes(sep) ||
    !/^[\w.-]+$/.test(child)
  )
    throw new Error(
      "Use an isolated version under .private-audio/hosted/DRAFT/<version>"
    )
  assertNoSymlinkPath(path)
  return path
}

function atomicJson(file, value) {
  assertNoSymlinkPath(file)
  const temporary = `${file}.${process.pid}.tmp`
  try {
    writeFileSync(temporary, JSON.stringify(value, null, 2) + "\n", {
      mode: 0o600,
      flag: "wx",
    })
    renameSync(temporary, file)
  } finally {
    rmSync(temporary, { force: true })
  }
}

export function writeDraft(directory, plan) {
  const path = privateDraft(directory)
  if (existsSync(path))
    throw new Error("Draft version already exists; choose a new version")
  mkdirSync(join(path, "audio"), { recursive: true, mode: 0o700 })
  atomicJson(join(path, "plan.json"), plan)
}

export function passageCatalog(passage) {
  const words = wordIndex(passage.text)
  return {
    version: 2,
    target: passage.text,
    words,
    recordings: Object.fromEntries(requiredRecordings(passage.text, words, 2)),
  }
}

function checkPassage(directory, passage) {
  const file = join(directory, passage.audioUrl)
  assertNoSymlinkPath(file)
  assertNoSymlinkPath(`${file}.receipt.json`)
  const bytes = readFileSync(file)
  const pack = JSON.parse(bytes)
  if (pack.version !== 2) throw new Error("Hosted packs must be version 2")
  const clips = validateAudioPack(pack, passage.text)
  verifyRecordings(clips, { hosted: true })
  const receipt = JSON.parse(readFileSync(`${file}.receipt.json`, "utf8"))
  const catalog = passageCatalog(passage).recordings
  if (
    JSON.stringify(receipt.settings) !== JSON.stringify(renderSettings) ||
    receipt.catalogSha256 !== sha256(JSON.stringify(catalog)) ||
    receipt.packSha256 !== sha256(bytes)
  )
    throw new Error(
      "Render receipt does not match exact catalog, settings or pack checksum"
    )
  return { requiredClips: Object.keys(catalog).length, bytes: bytes.length }
}

export function readDraft(directory) {
  const path = privateDraft(directory)
  if (lstatSync(join(path, "plan.json")).isSymbolicLink())
    throw new Error("No symlink plans")
  const plan = JSON.parse(readFileSync(join(path, "plan.json"), "utf8"))
  if (
    plan.status !== "DRAFT" ||
    plan.normalization !== "ascii-lf-v1" ||
    plan.textSha256 !== sha256(JSON.stringify(plan.texts)) ||
    plan.edition.version !== 1 ||
    !plan.edition.chapters.length ||
    plan.edition.chapters.length !== plan.texts.length ||
    plan.coverage.length !== plan.texts.length
  )
    throw new Error("Invalid DRAFT plan")
  const ids = new Set()
  for (const [i, chapter] of plan.edition.chapters.entries()) {
    const text = plan.texts[i].text
    const spans = plan.coverage[i]
    if (
      chapter.id !== `c${String(i + 1).padStart(2, "0")}` ||
      !chapter.passages.length ||
      plan.texts[i].id !== chapter.id ||
      spans.length !== chapter.passages.length
    )
      throw new Error("Invalid chapter coverage")
    let previous = 0
    for (const [j, passage] of chapter.passages.entries()) {
      const { start, end } = spans[j]
      if (
        !/^[a-zA-Z0-9][\w.-]*$/.test(passage.id) ||
        ids.has(passage.id) ||
        passage.audioUrl !== `audio/${passage.id}.json` ||
        !passage.text ||
        passage.text !== passage.text.trim() ||
        !/^[\x20-\x7e\n]+$/.test(passage.text) ||
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < previous ||
        end <= start ||
        end > text.length ||
        text.slice(start, end) !== passage.text ||
        /\S/.test(text.slice(previous, start))
      )
        throw new Error("Invalid exact-text passage coverage")
      ids.add(passage.id)
      previous = end
    }
    if (/\S/.test(text.slice(previous)))
      throw new Error("Missing chapter text coverage")
  }
  return plan
}

export function checkDraft(directory) {
  const path = privateDraft(directory)
  // A failed recheck must never leave a stale prepared manifest behind.
  rmSync(join(path, "edition.json"), { force: true })
  let plan
  try {
    plan = readDraft(path)
  } catch (error) {
    const report = {
      status: "DRAFT",
      complete: false,
      error: error.message,
      passages: [],
    }
    atomicJson(join(path, "coverage.json"), report)
    return report
  }
  const passages = plan.edition.chapters.flatMap((chapter) =>
    chapter.passages.map((passage) => {
      try {
        return {
          id: passage.id,
          textSha256: sha256(passage.text),
          words: wordCount(passage.text),
          ready: true,
          ...checkPassage(path, passage),
        }
      } catch (error) {
        return { id: passage.id, ready: false, error: error.message }
      }
    })
  )
  const complete = passages.every((passage) => passage.ready)
  const report = {
    status: "DRAFT",
    complete,
    settings: renderSettings,
    passages,
    normalization: plan.normalization,
    textSha256: plan.textSha256,
    provenance: plan.provenance,
    textReviewWarnings: plan.provenance?.textReviewWarnings ?? [
      "Synthetic fixture; not real speech",
    ],
    note: "Private preparation only. Not publication, rights approval or human listening acceptance.",
  }
  atomicJson(join(path, "coverage.json"), report)
  if (complete) atomicJson(join(path, "edition.json"), plan.edition)
  return report
}

export function cacheKey(text) {
  return sha256(JSON.stringify({ settings: renderSettings, text }))
}

function readCacheClip(cache, text) {
  const file = join(cache, `${cacheKey(text)}.wav`)
  assertNoSymlinkPath(file)
  return readFileSync(file).toString("base64")
}

export function privateRenderCache() {
  const cache = resolve(".private-audio/hosted/cache")
  assertNoSymlinkPath(cache)
  mkdirSync(cache, { recursive: true, mode: 0o700 })
  return cache
}

export function renderDraft(directory, { cacheOnly = false } = {}) {
  const path = privateDraft(directory)
  const plan = readDraft(path)
  // Path rejection must not be mistaken for an incomplete reusable pack.
  assertNoSymlinkPath(join(path, "audio"))
  for (const passage of plan.edition.chapters.flatMap((c) => c.passages)) {
    assertNoSymlinkPath(join(path, passage.audioUrl))
    assertNoSymlinkPath(join(path, `${passage.audioUrl}.receipt.json`))
  }
  rmSync(join(path, "edition.json"), { force: true })
  const cache = privateRenderCache()
  const pending = [],
    jobs = new Map()
  let reusedPassages = 0
  for (const passage of plan.edition.chapters.flatMap((c) => c.passages)) {
    try {
      checkPassage(path, passage)
      reusedPassages++
      continue
    } catch {
      /* incomplete render */
    }
    const catalog = passageCatalog(passage)
    pending.push({ passage, catalog })
    for (const text of Object.values(catalog.recordings)) {
      const key = cacheKey(text),
        file = join(cache, `${key}.wav`)
      assertNoSymlinkPath(file)
      if (existsSync(file)) {
        verifyRecordings(
          { [key]: readFileSync(file).toString("base64") },
          { hosted: true }
        )
      } else jobs.set(key, text)
    }
  }
  const missing = [...jobs].map(([key, text]) => ({ key, text }))
  if (!cacheOnly && missing.length) {
    const runtime = process.env.KOKORO_RUNTIME
    if (!runtime) throw new Error("Set KOKORO_RUNTIME; see docs/kokoro.md")
    execFileSync(
      join(runtime, ".venv/bin/python"),
      ["scripts/render-edition-kokoro.py", runtime, cache],
      {
        input: JSON.stringify({ settings: renderSettings, jobs: missing }),
        stdio: ["pipe", "inherit", "inherit"],
      }
    )
  }
  let assembledPassages = 0
  for (const { passage, catalog } of pending) {
    if (
      Object.values(catalog.recordings).some(
        (text) => !existsSync(join(cache, `${cacheKey(text)}.wav`))
      )
    )
      continue
    const { recordings, ...pack } = catalog
    pack.clips = Object.fromEntries(
      Object.entries(recordings).map(([key, text]) => [
        key,
        readCacheClip(cache, text),
      ])
    )
    verifyRecordings(validateAudioPack(pack, passage.text), { hosted: true })
    const file = join(path, passage.audioUrl)
    atomicJson(file, pack)
    atomicJson(`${file}.receipt.json`, {
      settings: renderSettings,
      catalogSha256: sha256(JSON.stringify(recordings)),
      packSha256: sha256(readFileSync(file)),
    })
    assembledPassages++
  }
  return {
    reusedPassages,
    assembledPassages,
    missingUtterances: missing.length,
  }
}
