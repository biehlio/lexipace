import assert from "node:assert/strict"
import { test } from "node:test"
import fixture from "./fixtures/pipeline-edition.json" with { type: "json" }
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
    const wav = Buffer.alloc(48)
    wav.write("RIFF")
    wav.writeUInt32LE(40, 4)
    wav.write("WAVEfmt ", 8)
    wav.writeUInt32LE(16, 16)
    wav.writeUInt16LE(1, 20)
    wav.writeUInt16LE(1, 22)
    wav.writeUInt32LE(24000, 24)
    wav.writeUInt32LE(48000, 28)
    wav.writeUInt16LE(2, 32)
    wav.writeUInt16LE(16, 34)
    wav.write("data", 36)
    wav.writeUInt32LE(4, 40)
    wav.writeInt16LE(42, 44)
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
  const wav = Buffer.alloc(48)
  wav.write("RIFF")
  wav.writeUInt32LE(40, 4)
  wav.write("WAVEfmt ", 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(24000, 24)
  wav.writeUInt32LE(48000, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write("data", 36)
  wav.writeUInt32LE(4, 40)
  wav.writeInt16LE(42, 44)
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
