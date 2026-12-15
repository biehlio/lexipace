// Explicit private/local text preview, not publication or generation approval.
import { createServer } from "node:http"
import { once } from "node:events"
import { readFileSync, writeFileSync, rmSync, lstatSync } from "node:fs"
import { resolve, join } from "node:path"
import { pathToFileURL } from "node:url"
import {
  readDraft,
  privateDraft,
  assertNoSymlinkPath,
} from "./edition-pipeline.mjs"
import { loadHostedEdition } from "../lib/practice/hosted-edition.ts"

export function exportCatalog(directory, profiles) {
  const path = privateDraft(directory)
  const file = join(path, "catalog.json")
  assertNoSymlinkPath(file)
  rmSync(file, { force: true })
  const plan = readDraft(path)
  const catalog = {
    ...plan.edition,
    version: 2,
    voices: profiles,
    chapters: plan.edition.chapters.map((chapter) => ({
      ...chapter,
      passages: chapter.passages.map(({ id, text }) => ({ id, text })),
    })),
  }
  writeFileSync(file, JSON.stringify(catalog, null, 2) + "\n", {
    mode: 0o600,
    flag: "wx",
  })
  return catalog
}

export async function previewCatalog(directory) {
  const path = privateDraft(directory)
  readDraft(path)
  const server = createServer((request, response) => {
    response.setHeader("Access-Control-Allow-Origin", "*")
    response.setHeader("Cache-Control", "no-store")
    response.setHeader("Content-Type", "application/json")
    try {
      readDraft(path)
      const file = join(path, "catalog.json")
      if (request.url !== "/catalog.json" || lstatSync(file).isSymbolicLink())
        throw new Error("Unavailable")
      response.end(readFileSync(file))
    } catch {
      response.writeHead(404)
      response.end(JSON.stringify({ error: "No catalog" }))
    }
  }).listen(0, "127.0.0.1")
  await once(server, "listening")
  const url = `http://127.0.0.1:${server.address().port}/catalog.json`
  try {
    await loadHostedEdition(url)
  } catch (error) {
    server.closeAllConnections()
    server.close()
    throw error
  }
  return { server, url }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const [version, profilesFile] = process.argv.slice(2)
  if (!version || !/^[\w.-]+$/.test(version) || !profilesFile)
    throw new Error(
      "Use partial-edition-catalog.mjs <DRAFT version> <four-profile JSON path>; local text preview only"
    )
  const directory = resolve(".private-audio/hosted/DRAFT", version)
  exportCatalog(directory, JSON.parse(readFileSync(profilesFile, "utf8")))
  const { server, url } = await previewCatalog(directory)
  console.log(
    `Private text catalog; no rights or narration approval.\nALICE_EDITION_URL=${url}`
  )
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => {
      server.closeAllConnections()
      server.close()
    })
}
