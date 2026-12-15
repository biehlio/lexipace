// LOCAL EMULATOR ENTRY ONLY. Never imported by the production Worker entry.
import app from "../../.open-next/worker.js"
import { createHash } from "node:crypto"
import { excerpts } from "../../lib/practice/excerpt.ts"
import { voices, hostedCues } from "../../lib/practice/voice.ts"
import {
  GenerationLedger as BaseLedger,
  PassageGeneration as BaseWorkflow,
  ledger,
} from "../../worker/jobs.mjs"
import { generationHttp, json } from "../../worker/http.mjs"
import { immutablePut, waveFromPcm } from "../../worker/content.mjs"
import {
  readPcmResponse,
  openRouterSpeechRequest,
} from "../../worker/provider.mjs"

const digest = (body) => createHash("sha256").update(body).digest("hex")
function pcm(text, voice) {
  const samples = Math.round(
    (text.length > 100 ? 20 : text.includes(" ") ? 1.2 : 0.7) * 24000
  )
  const bytes = Buffer.alloc(samples * 2)
  const period = 20 + voices.findIndex((v) => v.id === voice) * 5
  for (let i = 0; i < samples; i++)
    bytes.writeInt16LE(
      Math.round(1200 * Math.sin((i * Math.PI) / period)),
      i * 2
    )
  return bytes
}
const metadata = { encoding: "pcm_s16le", sampleRate: 24000, channels: 1 }
const profiles = voices.map(({ id: voice }) => ({
  version: 1,
  voice,
  profileId: `fixture-${voice}-pcm-v1`,
  cueBankId: `fixture-${voice}-bank-v1`,
  provider: "synthetic-local",
  model: "deterministic-tone-not-speech",
  settings: { speed: 1, format: "pcm_s16le", sampleRate: 24000, channels: 1 },
  cueBankUrl: `/api/generation/banks/fixture-${voice}-bank-v1`,
}))
const bankBodies = profiles.map((profile) =>
  JSON.stringify({
    version: 1,
    voice: profile.voice,
    profileId: profile.profileId,
    cueBankId: profile.cueBankId,
    cues: hostedCues.map((text) => {
      const bytes = waveFromPcm(pcm(text, profile.voice), metadata)
      return { text, audio: bytes.toString("base64"), sha256: digest(bytes) }
    }),
  })
)
const alice = excerpts.find((p) => p.id === "alice")
export const fixtureCatalog = {
  passages: [
    {
      id: "synthetic-repeat",
      nextPassageId: "alice-excerpt",
      catalogId: "synthetic-generation-v1",
      text: "Go go. Go go.",
      source: "synthetic-test-only",
    },
    {
      id: "alice-excerpt",
      catalogId: "existing-excerpt-workload-v1",
      text: alice.text,
      source: {
        url: alice.source,
        label: alice.sourceLabel,
        kind: "existing-excerpt-not-pinned-edition-qualification",
      },
    },
  ],
  profiles,
  // Synthetic grants test behavior ONLY, not actual text/provider/public rights.
  textApprovals: ["synthetic-repeat", "alice-excerpt"],
  profileApprovals: profiles.map((p) => p.profileId),
  publicApprovals: {
    passages: profiles.flatMap((p) =>
      ["synthetic-repeat", "alice-excerpt"].map((id) => `${id}/${p.profileId}`)
    ),
    banks: profiles.map((p) => p.cueBankId),
  },
  banks: profiles.map((p, i) => ({
    id: p.cueBankId,
    profileId: p.profileId,
    qualified: true,
    held: false,
    sha256: digest(bankBodies[i]),
  })),
}
const edition = {
  version: 2,
  id: "synthetic-shared-generation-v1",
  title: "Synthetic shared preparation",
  author: "Local test fixture",
  source: "https://example.org/test-only",
  sourceLabel: "Synthetic approvals, no real release rights",
  voices: profiles,
  chapters: [
    {
      id: "fixture",
      title: "Local fixture",
      passages: [
        {
          id: "synthetic-repeat",
          text: "Go go. Go go.",
          preparation: Object.fromEntries(
            voices.map((v) => [v.id, "/api/generation/prepare"])
          ),
        },
      ],
    },
  ],
}
function catalogWithFault(fault) {
  const catalog = structuredClone(fixtureCatalog)
  if (fault === "changed-settings") catalog.profiles[0].settings.speed = 1.1
  if (fault === "changed-provider")
    catalog.profiles[0].provider = "synthetic-replacement"
  if (fault === "changed-model")
    catalog.profiles[0].model = "synthetic-replacement"
  if (fault === "changed-bank-checksum")
    catalog.banks[0].sha256 = "0".repeat(64)
  if (fault === "no-text-approval") catalog.textApprovals = []
  if (fault === "no-profile-approval") catalog.profileApprovals = []
  if (fault === "no-public-passage") catalog.publicApprovals.passages = []
  if (fault === "no-public-bank") catalog.publicApprovals.banks = []
  if (fault === "held-bank") catalog.banks[0].held = true
  if (fault === "wrong-bank-profile")
    catalog.banks[0].profileId = "different-profile"
  return catalog
}
export class GenerationLedger extends BaseLedger {
  get audioBucket() {
    const bucket = this.env.GENERATION_AUDIO
    return {
      get: (...args) => bucket.get(...args),
      list: (...args) => bucket.list(...args),
      delete: (...args) => bucket.delete(...args),
      put: async (...args) => {
        if (
          this.fault() === "conflicting-asset" &&
          args[0].startsWith("assets/") &&
          !(await bucket.head(args[0]))
        )
          await bucket.put(args[0], '{"incomplete":true}')
        const result = await bucket.put(...args)
        if (
          this.fault() === "lost-object-response" &&
          args[0].startsWith("responses/")
        ) {
          this.sql.exec(
            "INSERT INTO fixture (key,value) VALUES ('lost-write-responses','1') ON CONFLICT(key) DO UPDATE SET value=CAST(value AS INTEGER)+1"
          )
          throw new Error(
            "Synthetic R2 successful write followed by lost response"
          )
        }
        return result
      },
    }
  }
  now() {
    return Number(
      this.sql.exec("SELECT value FROM fixture WHERE key='time'").toArray()[0]
        ?.value ?? Date.now()
    )
  }
  async damageReceipt(id) {
    const job = this.read("jobs", id)
    const row = this.sql
      .exec("SELECT data FROM clips")
      .toArray()
      .map((row) => JSON.parse(row.data))
      .find((clip) => clip.jobId === id)
    const object = await this.env.GENERATION_AUDIO.get(row.responseKey)
    await this.env.GENERATION_AUDIO.put(
      row.responseKey,
      await object.arrayBuffer(),
      { customMetadata: { sha256: object.customMetadata.sha256 } }
    )
    return { epoch: job.epoch }
  }
  async setTime(value) {
    if (!Number.isSafeInteger(value)) throw new Error("Invalid fixture clock")
    this.sql.exec(
      "INSERT OR REPLACE INTO fixture (key,value) VALUES ('time',?)",
      String(value)
    )
    return true
  }
  async verifyAnonymous() {
    return this.env.LOCAL_GENERATION_FIXTURES === "synthetic-only"
  }
  fault() {
    return this.sql
      .exec("SELECT value FROM fixture WHERE key='fault'")
      .toArray()[0]?.value
  }
  get catalog() {
    return catalogWithFault(this.fault())
  }
  async render(text, profile) {
    this.sql.exec(
      "INSERT INTO fixture (key,value) VALUES ('provider-sends','1') ON CONFLICT(key) DO UPDATE SET value=CAST(value AS INTEGER)+1"
    )
    const fault = this.sql
      .exec("SELECT value FROM fixture WHERE key='fault'")
      .toArray()[0]?.value
    const sends = Number(
      this.sql
        .exec("SELECT value FROM fixture WHERE key='provider-sends'")
        .one().value
    )
    this.fixtureInFlight = (this.fixtureInFlight ?? 0) + 1
    const max = Number(
      this.sql
        .exec("SELECT value FROM fixture WHERE key='max-concurrent'")
        .toArray()[0]?.value ?? 0
    )
    this.sql.exec(
      "INSERT OR REPLACE INTO fixture (key,value) VALUES ('max-concurrent',?)",
      String(Math.max(max, this.fixtureInFlight))
    )
    const order = JSON.parse(
      this.sql
        .exec("SELECT value FROM fixture WHERE key='provider-order'")
        .toArray()[0]?.value ?? "[]"
    )
    if (order.at(-1) !== this.active()) order.push(this.active())
    this.sql.exec(
      "INSERT OR REPLACE INTO fixture (key,value) VALUES ('provider-order',?)",
      JSON.stringify(order)
    )
    try {
      if (
        fault === "slow-first" &&
        sends ===
          Number(
            this.sql
              .exec("SELECT value FROM fixture WHERE key='fault-sends'")
              .toArray()[0]?.value ?? 0
          ) +
            1
      )
        await new Promise((resolve) => setTimeout(resolve, 1000))
      if (fault === "lost-response")
        throw new Error("Synthetic charged send followed by lost response")
      await new Promise((resolve) => setTimeout(resolve, 15))
      let bytes =
        fault === "oversized"
          ? Buffer.alloc(2_880_002)
          : pcm(text, profile.voice)
      if (fault === "truncated-sentence" && text.length > 100)
        bytes = bytes.subarray(0, 960) // Non-silent 20 ms, with valid PCM metadata/receipt.
      if (fault === "odd-pcm") bytes = bytes.subarray(0, bytes.length - 1)
      if (fault === "silent") bytes.fill(0)
      const contentType =
        {
          "unknown-metadata": "audio/pcm",
          "wrong-rate": "audio/pcm;rate=22050;channels=1",
          stereo: "audio/pcm;rate=24000;channels=2",
        }[fault] ?? "audio/pcm;rate=24000;channels=1"
      const result = await readPcmResponse(
        new Response(bytes, {
          headers: {
            "Content-Type": contentType,
            ...(fault === "missing-generation"
              ? {}
              : {
                  "x-generation-id": `synthetic-${digest(text + profile.profileId)}`,
                }),
          },
        })
      )
      return {
        ...result,
        provenance: "synthetic fixture, not OpenRouter inference",
      }
    } finally {
      this.fixtureInFlight--
    }
  }
  constructor(ctx, env) {
    super(ctx, env)
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS fixture (key TEXT PRIMARY KEY, value TEXT)"
    )
  }
  async setFault(value) {
    this.sql.exec(
      "INSERT OR REPLACE INTO fixture (key,value) VALUES ('fault-sends',?)",
      String((await this.fixtureMetrics()).providerSends)
    )
    this.sql.exec(
      "INSERT OR REPLACE INTO fixture (key,value) VALUES ('fault',?)",
      value
    )
    return true
  }
  async releasePublication() {
    this.publicationRelease?.()
    this.publicationRelease = undefined
    return true
  }
  async safetyCheckpoint(name) {
    if (
      this.fault() === "publication-gap" &&
      name === "after-ready" &&
      !this.publicationGateEntered
    ) {
      this.publicationGateEntered = true
      const released = new Promise((resolve) => {
        this.publicationRelease = resolve
      })
      this.sql.exec(
        "INSERT OR REPLACE INTO fixture (key,value) VALUES ('gate-reached','true')"
      )
      await released
    }
    if (this.fault() === "hard-after-dispatch" && name === "after-dispatch") {
      this.sql.exec(
        "INSERT OR REPLACE INTO fixture (key,value) VALUES ('gate-reached','true')"
      )
      await this.ctx.storage.sync()
      await new Promise(() => {})
    }
    if (this.fault() === name) throw new Error(`Synthetic crash at ${name}`)
  }
  async fixtureMetrics() {
    return {
      gateReached:
        this.sql
          .exec("SELECT value FROM fixture WHERE key='gate-reached'")
          .toArray()[0]?.value === "true",
      lostWriteResponses: Number(
        this.sql
          .exec("SELECT value FROM fixture WHERE key='lost-write-responses'")
          .toArray()[0]?.value ?? 0
      ),
      maxConcurrent: Number(
        this.sql
          .exec("SELECT value FROM fixture WHERE key='max-concurrent'")
          .toArray()[0]?.value ?? 0
      ),
      jobOrder: JSON.parse(
        this.sql
          .exec("SELECT value FROM fixture WHERE key='provider-order'")
          .toArray()[0]?.value ?? "[]"
      ),
      providerSends: Number(
        this.sql
          .exec("SELECT value FROM fixture WHERE key='provider-sends'")
          .toArray()[0]?.value ?? 0
      ),
    }
  }
  async beforeReady() {
    if (
      this.sql.exec("SELECT value FROM fixture WHERE key='fault'").toArray()[0]
        ?.value === "before-ready"
    )
      throw new Error("Synthetic pointer publication interruption")
  }
  async reconcile(id) {
    return this.publish(id)
  }
}
export class PassageGeneration extends BaseWorkflow {
  get catalog() {
    return fixtureCatalog
  }
}
const fixtureWorker = {
  async fetch(request, env, ctx) {
    if (env.LOCAL_GENERATION_FIXTURES !== "synthetic-only")
      return json({ error: "Fixture interlock missing" }, 503)
    for (let i = 0; i < fixtureCatalog.banks.length; i++) {
      const bank = fixtureCatalog.banks[i]
      if (!(await env.GENERATION_AUDIO.head(`banks/${bank.id}.json`)))
        await immutablePut(
          env.GENERATION_AUDIO,
          `banks/${bank.id}.json`,
          bankBodies[i]
        )
    }
    const path = new URL(request.url).pathname
    if (path === "/__fixture/edition.json") return json(edition)
    if (path === "/__fixture/provider-contract")
      return json(
        openRouterSpeechRequest("Go", {
          ...profiles[0],
          provider: "openrouter/deepinfra/us",
          model: "hexgrad/kokoro-82m",
        })
      )
    const workflowId = path.match(
      /^\/__fixture\/workflows\/([a-zA-Z0-9-]{64,100})$/
    )?.[1]
    if (workflowId) {
      try {
        const instance = await env.PASSAGE_GENERATION.get(workflowId)
        return json(await instance.status())
      } catch {
        return json({ error: "No orchestration history" }, 404)
      }
    }
    if (path === "/__fixture/deliver" && request.method === "POST") {
      const input = await request.json()
      const id = `${input.id}-duplicate-${crypto.randomUUID().slice(0, 8)}`
      await env.PASSAGE_GENERATION.create({
        id,
        params: { id: input.id, epoch: input.epoch },
      })
      return json({ id })
    }
    if (path === "/__fixture/object" && request.method === "POST") {
      const input = await request.json()
      if (input.key !== "responses/orphan.wav" || input.bytes !== 12345)
        return json({ error: "Invalid fixture object" }, 400)
      await env.GENERATION_AUDIO.put(input.key, Buffer.alloc(input.bytes))
      return json({ key: input.key })
    }
    if (path === "/__fixture/damage-receipt" && request.method === "POST")
      return json(await ledger(env).damageReceipt((await request.json()).id))
    if (path === "/__fixture/time" && request.method === "POST")
      return json(await ledger(env).setTime(Number(await request.text())))
    if (path === "/__fixture/release-publication" && request.method === "POST")
      return json(await ledger(env).releasePublication())
    if (path === "/__fixture/metrics")
      return json(await ledger(env).fixtureMetrics())
    if (path === "/__fixture/fault" && request.method === "POST")
      return json(await ledger(env).setFault(await request.text()))
    const inspect = path.match(/^\/__fixture\/jobs\/([a-f0-9]{64})$/)
    if (inspect) return json(await ledger(env).inspect(inspect[1]))
    const reconcile = path.match(/^\/__fixture\/reconcile\/([a-f0-9]{64})$/)
    if (reconcile && request.method === "POST")
      return json(await ledger(env).reconcile(reconcile[1]))
    return (
      (await generationHttp(
        request,
        env,
        catalogWithFault(await ledger(env).fault())
      )) ?? app.fetch(request, env, ctx)
    )
  },
}
export default fixtureWorker
