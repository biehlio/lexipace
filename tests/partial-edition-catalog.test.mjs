import assert from "node:assert/strict"
import { test } from "node:test"
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { resolve, join } from "node:path"
import { planEdition, writeDraft } from "../scripts/edition-pipeline.mjs"
import fixture from "./fixtures/pipeline-edition.json" with { type: "json" }
import { voices } from "../lib/practice/voice.ts"

const profiles = voices.map(({ id: voice }) => ({
  version: 1,
  voice,
  profileId: `test-${voice}`,
  cueBankId: `bank-${voice}`,
  provider: "synthetic",
  model: "tone",
  settings: { speed: 1, format: "pcm_s16le", sampleRate: 24000, channels: 1 },
}))

test("ordered exact catalog exports and loads locally without any narration; damaged text never exports", async () => {
  const { exportCatalog, previewCatalog } =
    await import("../scripts/partial-edition-catalog.mjs")
  const { loadHostedEdition } =
    await import("../lib/practice/hosted-edition.ts")
  const root = resolve(".private-audio/hosted/DRAFT")
  mkdirSync(root, { recursive: true })
  const directory = mkdtempSync(join(root, "catalog-test-"))
  rmSync(directory, { recursive: true })
  let server
  try {
    writeDraft(directory, planEdition(fixture))
    exportCatalog(directory, profiles)
    const preview = await previewCatalog(directory)
    server = preview.server
    const catalog = await loadHostedEdition(preview.url)
    assert.deepEqual(
      catalog.chapters.map((c) => c.id),
      ["c01", "c02"]
    )
    assert.equal(
      catalog.chapters[0].passages[0].text,
      "A clock rang. A small bird woke.\n\nThe day began."
    )
    assert.equal(catalog.chapters[1].passages[0].id, "c02-p001")
    assert.deepEqual(catalog.chapters[0].passages[0].audio, {})
    assert.equal(catalog.chapters[0].passages[0].preparation, undefined)
    assert.equal(
      (await fetch(new URL("audio/c01-p001.json", preview.url))).status,
      404
    )
    const plan = JSON.parse(readFileSync(join(directory, "plan.json")))
    plan.edition.chapters[0].passages[0].text = "Changed."
    writeFileSync(join(directory, "plan.json"), JSON.stringify(plan))
    assert.throws(() => exportCatalog(directory, profiles), /coverage/)
    assert.equal(
      (await fetch(preview.url)).status,
      404,
      "stale catalog withheld after invalid plan"
    )
  } finally {
    server?.closeAllConnections()
    server?.close()
    rmSync(directory, { recursive: true, force: true })
  }
})
