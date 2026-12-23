import { createHash, createHmac } from "node:crypto"
import {
  voiceBank,
  voiceEdition,
  voicePack,
} from "../browser/hosted-fixture.mjs"

export const epoch = () => Math.floor(Date.now() / 1000)
export const manifestPath = "/private-review/edition.json"
export const assetNamespace = "/_synthetic-recordings/"
export const storagePrefix = "test-fixture/revision/"
export const indexKey = storagePrefix + "index.json"

export function credential(
  kind,
  origin,
  key,
  issued = epoch(),
  expires = issued + 60
) {
  const signature = createHmac("sha256", Buffer.from(key, "hex"))
    .update(
      `lexipace-private-preview:${kind}:v1:${origin}:${issued}:${expires}`
    )
    .digest("hex")
  return `${issued}.${expires}.${signature}`
}

export function bankPath(voice) {
  return `${assetNamespace}cues-${voice}.json`
}

export function packPath(voice, id) {
  return `${assetNamespace}narration-${id}-${voice}.json`
}

const [opening] = voiceEdition.chapters
export const privateEdition = {
  ...voiceEdition,
  voices: voiceEdition.voices.map((profile) => ({
    ...profile,
    cueBankUrl: bankPath(profile.voice),
  })),
  chapters: [
    { ...opening, passages: [opening.passages[0]] },
    {
      id: "next",
      title: "Next chapter",
      passages: [opening.passages[1], { id: "unprepared", text: "Not yet." }],
    },
  ].map((chapter) => ({
    ...chapter,
    passages: chapter.passages.map((passage) => ({
      ...passage,
      audio: Object.fromEntries(
        Object.keys(passage.audio ?? {}).map((voice) => [
          voice,
          packPath(voice, passage.id),
        ])
      ),
    })),
  })),
}

export function reviewFixture({
  edition: sourceEdition = privateEdition,
  editEdition,
  editIndex,
  makePack = voicePack,
} = {}) {
  const edition = structuredClone(sourceEdition)
  const bodies = new Map()
  const files = {}
  function add(path, kind, value) {
    const name = path.split("/").at(-1)
    const body = JSON.stringify(value)
    files[name] = {
      kind,
      sha256: createHash("sha256").update(body).digest("hex"),
    }
    bodies.set(storagePrefix + name, body)
  }
  for (const { voice, cueBankUrl } of edition.voices) {
    add(cueBankUrl, "bank", voiceBank(voice))
    for (const { passages } of edition.chapters)
      for (const passage of passages)
        if (passage.audio[voice])
          add(passage.audio[voice], "pack", makePack(passage.text, voice))
  }
  editEdition?.(edition)
  add(manifestPath, "edition", edition)
  const index = { version: 1, files }
  editIndex?.(index)
  const indexBody = JSON.stringify(index)
  bodies.set(indexKey, indexBody)
  const reads = []
  return {
    bodies,
    reads,
    vars: {
      PRIVATE_REVIEW_INDEX_KEY: indexKey,
      PRIVATE_REVIEW_INDEX_SHA256: createHash("sha256")
        .update(indexBody)
        .digest("hex"),
    },
    bucket: {
      async get(key) {
        reads.push(key)
        const body = bodies.get(key)
        if (body === undefined) return null
        return {
          size: Buffer.byteLength(body),
          async arrayBuffer() {
            return new Response(body).arrayBuffer()
          },
        }
      },
    },
  }
}
