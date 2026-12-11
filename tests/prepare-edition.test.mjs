import assert from "node:assert/strict"
import { test } from "node:test"
import fixture from "./fixtures/pipeline-edition.json" with { type: "json" }
import { pcm16Wave } from "./helpers/pcm-wave.mjs"
import { planEdition } from "../scripts/edition-pipeline.mjs"

test("pipeline imports chapters and preserves verse including framed variant lines exactly once", () => {
  const plan = planEdition(fixture)
  assert.deepEqual(
    plan.edition.chapters.map((c) => c.id),
    ["c01", "c02"]
  )
  assert.equal(
    plan.edition.chapters[0].passages[0].text,
    "A clock rang. A small bird woke.\n\nThe day began."
  )
  assert.equal(
    plan.edition.chapters[1].passages[0].text,
    "Stars shine,\nWinds sing.\n\nClouds drift,\nBells ring.\n\nThe story ends."
  )
  assert.equal(plan.edition.chapters[1].passages[0].id, "c02-p001")
})

test("pipeline normalizes keyboard text once without changing wording or case", () => {
  const plan = planEdition({
    ...fixture,
    chapters: [
      {
        title: "Quotes",
        body: "“It’s _very_ warm”—said Où.\r\nA new line.\r\n\r\nNext paragraph.",
      },
    ],
  })
  assert.equal(
    plan.edition.chapters[0].passages[0].text,
    '"It\'s very warm"--said Ou. A new line.\n\nNext paragraph.'
  )
  assert.equal(plan.normalization, "ascii-lf-v1")
})

test("pipeline sizes prose at sentence boundaries and never splits long stanzas or loses text", () => {
  const sentence = "First " + Array(59).fill("word").join(" ") + "."
  const stanza = Array(220).fill("sing").join("\n")
  const plan = planEdition({
    ...fixture,
    chapters: [
      {
        title: "Long",
        body: `${sentence} ${sentence} ${sentence} ${sentence}\n\n${stanza}\n\nLast words.`,
        verseParagraphs: [1],
      },
    ],
  })
  const passages = plan.edition.chapters[0].passages
  assert.deepEqual(
    passages.map((p) => p.text),
    [`${sentence} ${sentence} ${sentence}`, sentence, stanza, "Last words."]
  )
  assert.equal(
    plan.texts[0].text,
    `${sentence} ${sentence} ${sentence} ${sentence}\n\n${stanza}\n\nLast words.`
  )
  assert.ok(
    plan.coverage[0].every(
      (span, i) =>
        plan.texts[0].text.slice(span.start, span.end) === passages[i].text
    )
  )
})

test("pipeline rejects a changed fixed source before import and refuses unsupported text", async () => {
  const { importAlice } = await import("../scripts/edition-pipeline.mjs")
  assert.throws(() => importAlice(Buffer.from("untrusted source")), /checksum/)
  assert.throws(
    () =>
      planEdition({
        ...fixture,
        chapters: [{ title: "Unsupported", body: "Snowman ☃" }],
      }),
    /Unsupported/
  )
})

test("offline prepare gate writes coverage and exposes only a complete private preview, rejecting broken clips", async () => {
  const {
    mkdtempSync,
    mkdirSync,
    readFileSync,
    writeFileSync,
    existsSync,
    rmSync,
  } = await import("node:fs")
  const { resolve, join } = await import("node:path")
  const { writeDraft, checkDraft, sha256, renderSettings, renderDraft } =
    await import("../scripts/edition-pipeline.mjs")
  const { previewDraft } = await import("../scripts/prepare-edition.mjs")
  const { loadHostedEdition } =
    await import("../lib/practice/hosted-edition.ts")
  const { loadPassageAudio } = await import("../lib/practice/hosted-passage.ts")
  const { requiredRecordings } =
    await import("../lib/practice/prepared-audio-pack.ts")
  const { wordIndex } = await import("../lib/practice/word-index.ts")
  const root = resolve(".private-audio/hosted/DRAFT")
  mkdirSync(root, { recursive: true })
  const directory = mkdtempSync(join(root, "fixture-"))
  rmSync(directory, { recursive: true })
  try {
    const plan = planEdition(fixture)
    writeDraft(directory, plan)
    assert.throws(() => writeDraft(directory, plan), /exists/)
    assert.equal(checkDraft(directory).complete, false)
    assert.equal(existsSync(join(directory, "edition.json")), false)
    await assert.rejects(previewDraft(directory), /Incomplete DRAFT/)
    assert.throws(
      () => writeDraft(resolve("public/draft"), plan),
      /isolated version/
    )
    // Real non-silent 24 kHz PCM, synthetic speech substitute; no Kokoro in CI.
    const wav = pcm16Wave([42, 0])
    let firstPack, firstReceipt, firstFile
    for (const chapter of plan.edition.chapters)
      for (const passage of chapter.passages) {
        const words = wordIndex(passage.text)
        const catalog = Object.fromEntries(
          requiredRecordings(passage.text, words, 2)
        )
        const pack = {
          version: 2,
          target: passage.text,
          words,
          clips: Object.fromEntries(
            Object.keys(catalog).map((key) => [key, wav.toString("base64")])
          ),
        }
        const file = join(directory, passage.audioUrl)
        const encoded = JSON.stringify(pack)
        const receipt = {
          settings: renderSettings,
          catalogSha256: sha256(JSON.stringify(catalog)),
          packSha256: sha256(encoded),
        }
        writeFileSync(file, encoded)
        writeFileSync(`${file}.receipt.json`, JSON.stringify(receipt))
        if (!firstFile) {
          firstPack = pack
          firstReceipt = receipt
          firstFile = file
        }
      }
    assert.equal(checkDraft(directory).complete, true)
    assert.equal(existsSync(join(directory, "edition.json")), true)
    assert.deepEqual(renderDraft(directory, { cacheOnly: true }), {
      reusedPassages: 2,
      assembledPassages: 0,
      missingUtterances: 0,
    })
    assert.equal(checkDraft(directory).complete, true)
    const { server, url } = await previewDraft(directory)
    try {
      const loaded = await loadHostedEdition(url)
      assert.equal(loaded.id, "synthetic-pipeline")
      for (const chapter of loaded.chapters)
        for (const passage of chapter.passages)
          assert.ok(
            Object.keys(await loadPassageAudio(passage.audioUrl, passage.text))
              .length > 0
          )
      assert.equal((await fetch(new URL("coverage.json", url))).status, 200)
      assert.equal((await fetch(new URL("plan.json", url))).status, 404)
      assert.equal((await fetch(new URL("source/pg11.txt", url))).status, 404)
    } finally {
      server.closeAllConnections()
      server.close()
    }
    const manifest = readFileSync(join(directory, "edition.json"), "utf8")
    assert.equal(
      JSON.parse(manifest).chapters[1].passages[0].text,
      "Stars shine,\nWinds sing.\n\nClouds drift,\nBells ring.\n\nThe story ends."
    )
    const original = structuredClone(firstPack)
    for (const breakPack of [
      (pack) => {
        delete pack.clips["word:clock"]
      },
      (pack) => {
        pack.target = "Wrong edition."
      },
      (pack) => {
        pack.clips["word:clock"] = "not wav"
      },
      (pack) => {
        pack.version = 1
      },
      (pack) => {
        pack.words[0].start = 1
      },
    ]) {
      const broken = structuredClone(original)
      breakPack(broken)
      const encoded = JSON.stringify(broken)
      writeFileSync(firstFile, encoded)
      writeFileSync(
        `${firstFile}.receipt.json`,
        JSON.stringify({ ...firstReceipt, packSha256: sha256(encoded) })
      )
      const report = checkDraft(directory)
      assert.equal(report.complete, false)
      assert.equal(existsSync(join(directory, "edition.json")), false)
      assert.equal(report.passages.filter((p) => p.ready).length, 1)
      assert.ok(report.passages[0].error)
    }
    writeFileSync(firstFile, JSON.stringify(original))
    writeFileSync(
      `${firstFile}.receipt.json`,
      JSON.stringify({ ...firstReceipt, catalogSha256: "wrong" })
    )
    assert.equal(checkDraft(directory).complete, false)
    assert.equal(
      JSON.parse(readFileSync(join(directory, "coverage.json"))).complete,
      false
    )
    const damagedPlan = structuredClone(plan)
    damagedPlan.edition.chapters[0].passages = []
    writeFileSync(join(directory, "plan.json"), JSON.stringify(damagedPlan))
    const invalidCoverage = checkDraft(directory)
    assert.equal(invalidCoverage.complete, false)
    assert.match(invalidCoverage.error, /coverage/)
    assert.equal(existsSync(join(directory, "edition.json")), false)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("offline CLI reuses unchanged utterances across DRAFT versions and withholds changed text until rendered", async () => {
  const { execFileSync, spawnSync } = await import("node:child_process")
  const {
    mkdtempSync,
    mkdirSync,
    writeFileSync,
    readFileSync,
    rmSync,
    existsSync,
  } = await import("node:fs")
  const { tmpdir } = await import("node:os")
  const { resolve, join } = await import("node:path")
  const { passageCatalog, cacheKey } =
    await import("../scripts/edition-pipeline.mjs")
  const directory = mkdtempSync(join(tmpdir(), "lexipace-pipeline-"))
  const cli = resolve("scripts/prepare-edition.mjs")
  const cache = join(directory, ".private-audio/hosted/cache")
  mkdirSync(cache, { recursive: true })
  const plan = planEdition(fixture)
  // Synthetic cache stays inside this isolated subprocess cwd, never the real renderer's cache.
  const wav = pcm16Wave([42, 0])
  for (const chapter of plan.edition.chapters)
    for (const passage of chapter.passages)
      for (const text of Object.values(passageCatalog(passage).recordings))
        writeFileSync(join(cache, `${cacheKey(text)}.wav`), wav)
  function version(name, value) {
    const path = join(directory, ".private-audio/hosted/DRAFT", name)
    mkdirSync(join(path, "audio"), { recursive: true })
    writeFileSync(join(path, "plan.json"), JSON.stringify(value))
    return path
  }
  try {
    for (const name of ["v1", "v2"]) {
      const path = version(name, plan)
      const output = execFileSync(
        process.execPath,
        [cli, "render", name, "--cache-only"],
        { cwd: directory, encoding: "utf8" }
      )
      assert.match(output, /assembledPassages: 2/)
      assert.equal(
        JSON.parse(readFileSync(join(path, "coverage.json"))).complete,
        true
      )
      assert.equal(
        JSON.parse(readFileSync(join(path, "edition.json"))).chapters[0]
          .passages[0].id,
        "c01-p001"
      )
    }
    const changed = planEdition({
      ...fixture,
      chapters: [{ title: "New", body: "New words." }],
    })
    const path = version("corrected", changed)
    const missing = spawnSync(
      process.execPath,
      [cli, "render", "corrected", "--cache-only"],
      { cwd: directory, encoding: "utf8" }
    )
    assert.equal(missing.status, 1)
    assert.equal(existsSync(join(path, "edition.json")), false)
    assert.equal(
      JSON.parse(readFileSync(join(path, "coverage.json"))).complete,
      false
    )
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

// All adversarial paths and synthetic cache bytes stay in a subprocess's temp cwd.
// In particular, fake-public is never this repository's public directory.
async function isolatedDraft(t, plan = planEdition(fixture)) {
  const fs = await import("node:fs")
  const { tmpdir } = await import("node:os")
  const { resolve, join } = await import("node:path")
  const { spawnSync } = await import("node:child_process")
  const { passageCatalog, cacheKey } =
    await import("../scripts/edition-pipeline.mjs")
  const root = fs.mkdtempSync(join(tmpdir(), "lexipace-boundary-"))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const draft = join(root, ".private-audio/hosted/DRAFT/test")
  const cache = join(root, ".private-audio/hosted/cache")
  const fakePublic = join(root, "fake-public")
  fs.mkdirSync(join(draft, "audio"), { recursive: true })
  fs.mkdirSync(cache, { recursive: true })
  fs.mkdirSync(fakePublic)
  fs.writeFileSync(join(fakePublic, "sentinel"), "unchanged")
  fs.writeFileSync(join(draft, "plan.json"), JSON.stringify(plan))
  return {
    ...fs,
    root,
    draft,
    cache,
    fakePublic,
    join,
    run: (...args) =>
      spawnSync(
        process.execPath,
        [resolve("scripts/prepare-edition.mjs"), ...args],
        {
          cwd: root,
          encoding: "utf8",
          env: { ...process.env, KOKORO_RUNTIME: join(root, "no-runtime") },
        }
      ),
    populateCache(wav = pcm16Wave([42, 0])) {
      for (const chapter of plan.edition.chapters)
        for (const passage of chapter.passages)
          for (const text of Object.values(passageCatalog(passage).recordings))
            fs.writeFileSync(join(cache, `${cacheKey(text)}.wav`), wav)
    },
  }
}

test("cache-only render rejects a symlink audio directory before writing packs into fake-public", async (t) => {
  const f = await isolatedDraft(t)
  f.populateCache()
  f.rmSync(f.join(f.draft, "audio"), { recursive: true })
  f.symlinkSync(f.fakePublic, f.join(f.draft, "audio"))
  const result = f.run("render", "test", "--cache-only")
  assert.deepEqual(f.readdirSync(f.fakePublic), ["sentinel"])
  assert.equal(
    f.readFileSync(f.join(f.fakePublic, "sentinel"), "utf8"),
    "unchanged"
  )
  assert.equal(result.status, 1)
  assert.match(result.stderr, /symlink/i)
})

test("calibration rejects a symlink cache before invoking even a fake renderer", async (t) => {
  const plan = planEdition({
    ...fixture,
    chapters: [
      {
        title: "Calibration",
        body: [
          "Amber",
          "Blue",
          "Coral",
          "Dark",
          "Emerald",
          "Fair",
          "Golden",
          "Happy",
        ]
          .map((word) => `${word} birds sing at dawn.`)
          .join(" "),
      },
    ],
  })
  const f = await isolatedDraft(t, plan)
  f.rmSync(f.cache, { recursive: true })
  f.symlinkSync(f.fakePublic, f.cache)
  const runtime = f.join(f.root, "no-runtime/.venv/bin")
  f.mkdirSync(runtime, { recursive: true })
  const invoked = f.join(f.root, "renderer-invoked")
  f.writeFileSync(
    f.join(runtime, "python"),
    `#!/bin/sh\nprintf invoked > '${invoked}'\n`,
    { mode: 0o700 }
  )
  const result = f.run("calibrate", "test")
  assert.equal(f.existsSync(invoked), false, "renderer must not be invoked")
  assert.deepEqual(f.readdirSync(f.fakePublic), ["sentinel"])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /symlink/i)
})

test("private preview refuses an audio path replaced by a symlink after startup", async (t) => {
  const { spawn } = await import("node:child_process")
  const { resolve } = await import("node:path")
  const { once } = await import("node:events")
  const f = await isolatedDraft(t)
  f.populateCache()
  assert.equal(f.run("render", "test", "--cache-only").status, 0)
  const child = spawn(
    process.execPath,
    [resolve("scripts/prepare-edition.mjs"), "preview", "test"],
    { cwd: f.root, stdio: ["ignore", "pipe", "pipe"] }
  )
  t.after(async () => {
    if (child.exitCode !== null || child.signalCode) return
    const exited = once(child, "exit")
    child.kill("SIGTERM")
    await exited
  })
  const url = await new Promise((resolveUrl, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Preview startup timeout")),
      10000
    )
    let output = ""
    child.stdout.on("data", (chunk) => {
      output += chunk
      const match = output.match(/ALICE_EDITION_URL=(http:\/\/\S+)/)
      if (match) {
        clearTimeout(timer)
        resolveUrl(match[1])
      }
    })
    child.once("exit", () => {
      clearTimeout(timer)
      reject(new Error(`Preview exited: ${output}`))
    })
  })
  const pack = "c01-p001.json"
  f.copyFileSync(f.join(f.draft, "audio", pack), f.join(f.fakePublic, pack))
  f.rmSync(f.join(f.draft, "audio"), { recursive: true })
  f.symlinkSync(f.fakePublic, f.join(f.draft, "audio"))
  assert.equal((await fetch(new URL(`audio/${pack}`, url))).status, 404)
})

async function assertHostedWaveRejected(t, wav) {
  const { sha256 } = await import("../scripts/edition-pipeline.mjs")
  await t.test("cached clips cannot be assembled or receipted", async (t) => {
    const f = await isolatedDraft(t)
    f.populateCache(wav)
    const result = f.run("render", "test", "--cache-only")
    assert.equal(result.status, 1, result.stdout + result.stderr)
    assert.match(result.stderr, /recording/i)
    assert.deepEqual(f.readdirSync(f.join(f.draft, "audio")), [])
    assert.equal(f.existsSync(f.join(f.draft, "edition.json")), false)
  })
  await t.test(
    "packs with matching receipts still fail the prepare gate",
    async (t) => {
      const f = await isolatedDraft(t)
      f.populateCache()
      assert.equal(f.run("render", "test", "--cache-only").status, 0)
      const file = f.join(f.draft, "audio/c01-p001.json")
      const pack = JSON.parse(f.readFileSync(file))
      pack.clips[Object.keys(pack.clips)[0]] = wav.toString("base64")
      const encoded = JSON.stringify(pack)
      f.writeFileSync(file, encoded)
      const receipt = JSON.parse(f.readFileSync(`${file}.receipt.json`))
      receipt.packSha256 = sha256(encoded)
      f.writeFileSync(`${file}.receipt.json`, JSON.stringify(receipt))
      const result = f.run("check", "test")
      assert.equal(result.status, 1, result.stdout + result.stderr)
      const report = JSON.parse(
        f.readFileSync(f.join(f.draft, "coverage.json"))
      )
      assert.equal(report.complete, false)
      assert.match(report.passages[0].error, /recording/i)
      assert.equal(f.existsSync(f.join(f.draft, "edition.json")), false)
    }
  )
}

test("hosted preparation rejects legacy 22050 Hz cache and packs despite pinned 24 kHz receipts", async (t) => {
  await assertHostedWaveRejected(t, pcm16Wave([42, 0], { sampleRate: 22050 }))
})

test("hosted preparation rejects inconsistent PCM16 block alignment and byte rate", async (t) => {
  for (const [field, offset, value, width] of [
    ["block alignment", 32, 4, 2],
    ["byte rate", 28, 44100, 4],
  ]) {
    await t.test(field, async (t) => {
      const wav = pcm16Wave([42, 0])
      if (width === 2) wav.writeUInt16LE(value, offset)
      else wav.writeUInt32LE(value, offset)
      await assertHostedWaveRejected(t, wav)
    })
  }
})

test("hosted preparation rejects ambiguous duplicate WAV format/data chunks and missing chunk padding", async (t) => {
  const wav = pcm16Wave([42, 0])
  for (const [name, bytes] of [
    [
      "duplicate format",
      Buffer.concat([
        wav.subarray(0, 12),
        wav.subarray(12, 36),
        wav.subarray(12),
      ]),
    ],
    ["duplicate data", Buffer.concat([wav, wav.subarray(36)])],
    [
      "missing odd-chunk padding",
      Buffer.concat([wav, Buffer.from("4a554e4b0100000001", "hex")]),
    ],
  ]) {
    bytes.writeUInt32LE(bytes.length - 8, 4)
    await t.test(name, (t) => assertHostedWaveRejected(t, bytes))
  }
})

test("hosted path guards also reject dangling links, cache indirection and pack/receipt links", async (t) => {
  for (const location of [
    "dangling audio",
    "cache",
    "cache clip",
    "pack",
    "receipt",
    "hosted ancestor",
    "coverage",
  ]) {
    await t.test(location, async (t) => {
      const f = await isolatedDraft(t)
      f.populateCache()
      let link,
        target = f.join(f.fakePublic, "sentinel")
      if (location === "dangling audio") {
        link = f.join(f.draft, "audio")
        target = f.join(f.fakePublic, "missing")
      } else if (location === "cache") {
        link = f.cache
        target = f.fakePublic
      } else if (location === "cache clip") {
        link = f.join(f.cache, f.readdirSync(f.cache)[0])
      } else if (location === "hosted ancestor") {
        link = f.join(f.root, ".private-audio/hosted")
        f.renameSync(link, `${link}-original`)
        target = f.fakePublic
      } else if (location === "coverage") {
        link = f.join(f.draft, "coverage.json")
      } else {
        link = f.join(
          f.draft,
          `audio/c01-p001.json${location === "receipt" ? ".receipt.json" : ""}`
        )
      }
      f.rmSync(link, { recursive: true, force: true })
      f.symlinkSync(target, link)
      const result =
        location === "coverage"
          ? f.run("check", "test")
          : f.run("render", "test", "--cache-only")
      assert.equal(result.status, 1)
      assert.match(result.stderr, /symlink/i)
      assert.deepEqual(f.readdirSync(f.fakePublic), ["sentinel"])
      assert.equal(
        f.readFileSync(f.join(f.fakePublic, "sentinel"), "utf8"),
        "unchanged"
      )
    })
  }
})

test("hosted assembly validates newly produced WAV bytes before packs or receipts are written", async (t) => {
  const f = await isolatedDraft(t)
  const runtime = f.join(f.root, "no-runtime/.venv/bin")
  f.mkdirSync(runtime, { recursive: true })
  // Fixture writer at the external process boundary, never Kokoro or real synthesis.
  const wav = pcm16Wave([42, 0], { sampleRate: 22050 })
  f.writeFileSync(
    f.join(runtime, "python"),
    `#!${process.execPath}
const fs = require("node:fs")
const path = require("node:path")
const job = JSON.parse(fs.readFileSync(0, "utf8"))
for (const { key } of job.jobs)
  fs.writeFileSync(path.join(process.argv[4], key + ".wav"), Buffer.from("${wav.toString("hex")}", "hex"))
`,
    { mode: 0o700 }
  )
  const result = f.run("render", "test")
  assert.equal(result.status, 1)
  assert.match(result.stderr, /recording/i)
  assert.ok(
    f.readdirSync(f.cache).length > 0,
    "fixture writer exercised post-render assembly"
  )
  assert.deepEqual(f.readdirSync(f.join(f.draft, "audio")), [])
})

test("hosted format gate retains RIFF, PCM, mono, sample width, non-silence and chunk bounds checks", async (t) => {
  for (const [name, offset, value, width] of [
    ["RIFF size", 4, 0, 4],
    ["PCM encoding", 20, 3, 2],
    ["mono channels", 22, 2, 2],
    ["16-bit samples", 34, 8, 2],
    ["data bounds", 40, 100, 4],
    ["silent payload", 44, 0, 2],
  ]) {
    const wav = pcm16Wave([42, 0])
    if (width === 2) wav.writeUInt16LE(value, offset)
    else wav.writeUInt32LE(value, offset)
    await t.test(name, (t) => assertHostedWaveRejected(t, wav))
  }
})
