import { normalizeHostedEdition } from "../lib/practice/hosted-edition.ts"
import { isPrivateReviewPath } from "../lib/practice/private-review-path.ts"

const manifestPath = "/private-review/edition.json"
const indexKeyPattern = /^(?:[a-zA-Z0-9_][a-zA-Z0-9._-]*\/)+index\.json$/
const filenamePattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]*\.json$/
const digestPattern = /^[a-f0-9]{64}$/
const MiB = 1024 * 1024
const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "X-Content-Type-Options": "nosniff",
}

function unavailable(status) {
  return new Response(null, { status, headers })
}

async function verifiedBytes(bucket, key, expected, limit) {
  const object = await bucket.get(key)
  if (
    !Number.isSafeInteger(object?.size) ||
    object.size <= 0 ||
    object.size > limit
  )
    throw new Error("Invalid private object size")
  const bytes = await object.arrayBuffer()
  if (bytes.byteLength !== object.size)
    throw new Error("Incomplete private object")
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  const hex = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("")
  if (hex !== expected) throw new Error("Private object checksum mismatch")
  return bytes
}

function json(bytes) {
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
}

async function inventory(bucket, key, pin) {
  if (
    typeof key !== "string" ||
    !indexKeyPattern.test(key) ||
    typeof pin !== "string" ||
    !digestPattern.test(pin)
  )
    throw new Error("Private index is not configured")
  // Never parse the index or use a key from it before checking its raw pin.
  const index = json(await verifiedBytes(bucket, key, pin, 64 * 1024))
  if (
    index?.version !== 1 ||
    !index.files ||
    typeof index.files !== "object" ||
    Array.isArray(index.files)
  )
    throw new Error("Invalid private index")
  const prefix = key.slice(0, key.lastIndexOf("/") + 1)
  const files = new Map()
  const counts = { edition: 0, bank: 0, pack: 0 }
  for (const [name, entry] of Object.entries(index.files)) {
    if (
      !filenamePattern.test(name) ||
      name === "index.json" ||
      !entry ||
      typeof entry.kind !== "string" ||
      !Object.hasOwn(counts, entry.kind) ||
      typeof entry.sha256 !== "string" ||
      !digestPattern.test(entry.sha256)
    )
      throw new Error("Invalid private inventory entry")
    counts[entry.kind]++
    files.set(name, {
      kind: entry.kind,
      sha256: entry.sha256,
      key: prefix + name,
    })
  }
  if (
    files.get("edition.json")?.kind !== "edition" ||
    counts.edition !== 1 ||
    counts.bank !== 4 ||
    counts.pack !== 8
  )
    throw new Error("Incomplete private inventory")
  return files
}

async function catalog(bucket, url, files) {
  const manifest = files.get("edition.json")
  const raw = json(
    await verifiedBytes(bucket, manifest.key, manifest.sha256, 2 * MiB)
  )
  const edition = normalizeHostedEdition(raw, new URL(manifestPath, url).href)
  if (edition.version !== 2) throw new Error("Expected a four-voice edition")
  const routes = new Map()
  const used = new Set()
  let namespace
  function register(path, kind) {
    if (
      typeof path !== "string" ||
      !isPrivateReviewPath(path) ||
      path === manifestPath
    )
      throw new Error("Invalid private reference")
    const [, group, name] = path.split("/")
    namespace ??= group
    const file = files.get(name)
    if (group !== namespace || file?.kind !== kind || used.has(name))
      throw new Error("Private reference does not match the inventory")
    used.add(name)
    routes.set(path, file)
    return path
  }
  for (const [i, profile] of edition.voices.entries())
    profile.cueBankUrl = register(raw.voices[i].cueBankUrl, "bank")
  let narratedPassages = 0
  for (const [i, chapter] of edition.chapters.entries()) {
    for (const [j, passage] of chapter.passages.entries()) {
      const voices = Object.keys(passage.audio)
      if (voices.length === 0) continue
      if (
        voices.length !== edition.voices.length ||
        !edition.voices.every(({ voice }) => Object.hasOwn(passage.audio, voice))
      )
        throw new Error("Private narration must cover every edition voice")
      narratedPassages++
      const original = raw.chapters[i].passages[j]
      for (const voice of voices)
        passage.audio[voice] = register(original.audio[voice], "pack")
    }
  }
  if (narratedPassages !== 2 || used.size !== files.size - 1)
    throw new Error("Incomplete private catalog")
  return { edition, routes }
}

export async function reviewData(request, url, env) {
  if (request.method !== "GET" && request.method !== "HEAD")
    return unavailable(405)
  if (url.search || url.href.endsWith("?") || url.hash) return unavailable(404)
  const head = request.method === "HEAD"
  try {
    const bucket = env.PRIVATE_REVIEW_AUDIO
    const files = await inventory(
      bucket,
      env.PRIVATE_REVIEW_INDEX_KEY,
      env.PRIVATE_REVIEW_INDEX_SHA256
    )
    const { edition, routes } = await catalog(bucket, url, files)
    if (url.pathname === manifestPath)
      return new Response(head ? null : JSON.stringify(edition), { headers })
    const file = routes.get(url.pathname)
    if (!file) return unavailable(404)
    const bytes = await verifiedBytes(bucket, file.key, file.sha256, 32 * MiB)
    return new Response(head ? null : bytes, { headers })
  } catch {
    return unavailable(503)
  }
}
