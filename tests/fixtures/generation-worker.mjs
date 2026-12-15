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
const invalidBankBody = JSON.stringify({
  ...JSON.parse(bankBodies[2]),
  version: 2,
})
const alice = excerpts.find((p) => p.id === "alice")
export const fixtureCatalog = {
  passages: [
    {
      id: "synthetic-repeat",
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
fixtureCatalog.passages.push(
  ...[
    "quality-first",
    "quality-second",
    ...Array.from({ length: 22 }, (_, i) => `quality-sample-${i}`),
  ].map((id, i) => ({
    id,
    catalogId: "synthetic-quality-v1",
    text: `Test ${i} go.`,
    source: "synthetic-qualification-not-actual-Alice",
  }))
)
fixtureCatalog.textApprovals = fixtureCatalog.passages.map((p) => p.id)
fixtureCatalog.publicApprovals.passages = profiles.flatMap((p) =>
  fixtureCatalog.passages.map((v) => `${v.id}/${p.profileId}`)
)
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
function catalogWithFault(fault, emptyApprovals = false) {
  const catalog = structuredClone(fixtureCatalog)
  if (emptyApprovals) {
    catalog.textApprovals = []
    catalog.profileApprovals = []
    catalog.publicApprovals = { passages: [], banks: [] }
  }
  if (fault === "changed-settings") catalog.profiles[0].settings.speed = 1.1
  if (fault === "changed-provider")
    catalog.profiles[0].provider = "synthetic-replacement"
  if (fault === "changed-model")
    catalog.profiles[0].model = "synthetic-replacement"
  if (fault === "changed-bank-checksum")
    catalog.banks[0].sha256 = "0".repeat(64)
  if (fault === "strict-invalid-bank")
    catalog.banks[2].sha256 = digest(invalidBankBody)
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
  fault() {
    return this.sql
      .exec("SELECT value FROM fixture WHERE key='fault'")
      .toArray()[0]?.value
  }
  get catalog() {
    return catalogWithFault(
      this.fault(),
      this.env.FIXTURE_EMPTY_APPROVALS === "true"
    )
  }
  qualificationPassages() {
    return ["quality-first", "quality-second"].map((id) =>
      this.catalog.passages.find((p) => p.id === id)
    )
  }
  async qualified(profile) {
    if (
      !this.sql
        .exec("SELECT value FROM fixture WHERE key='quality-enabled'")
        .toArray()[0]?.value
    )
      return true // Test-only baseline compatibility, never a live qualification.
    return super.qualified(profile)
  }
  async render(text, profile) {
    const fault = this.sql
      .exec("SELECT value FROM fixture WHERE key='fault'")
      .toArray()[0]?.value
    if (fault === "lost-response")
      throw new Error("Synthetic charged send followed by lost response")
    await new Promise((resolve) => setTimeout(resolve, 15))
    let bytes =
      fault === "oversized" ? Buffer.alloc(2_880_002) : pcm(text, profile.voice)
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
  }
  constructor(ctx, env) {
    super(ctx, env)
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS fixture (key TEXT PRIMARY KEY, value TEXT)"
    )
    this.env = {
      ...env,
      GENERATION_AUDIO: new Proxy(env.GENERATION_AUDIO, {
        get: (bucket, property) => {
          if (property === "get")
            return (key) => {
              if (this.fault() === "r2-read-error")
                throw new Error("Synthetic transient R2 read failure")
              return bucket.get(key)
            }
          const value = bucket[property]
          return typeof value === "function" ? value.bind(bucket) : value
        },
      }),
    }
  }
  async setFault(value) {
    if (value === "strict-invalid-bank")
      await this.env.GENERATION_AUDIO.put(
        `banks/${profiles[2].cueBankId}.json`,
        invalidBankBody
      )
    if (value === "quality-mode")
      this.sql.exec(
        "INSERT OR REPLACE INTO fixture (key,value) VALUES ('quality-enabled','true')"
      )
    this.sql.exec(
      "INSERT OR REPLACE INTO fixture (key,value) VALUES ('fault',?)",
      value
    )
    return true
  }
  async beforeDelivery(id) {
    if (this.fault() === "withdraw-during-delivery")
      await this.quality.command({
        action: "withdraw",
        id,
        revision: this.quality.control(id).revision,
        evidence: "Synthetic withdrawal during delivery I/O",
      })
  }
  async beforeReady(id) {
    if (this.fault() === "revoke-before-ready") {
      const job = this.read("jobs", id)
      const grant = (await this.quality.descriptors()).find(
        (a) =>
          a.scope === "publication" &&
          a.subject === `${job.passageId}/${job.contract.profile.profileId}`
      )
      await this.quality.command({
        action: "approval",
        ...grant,
        decision: "withdraw",
        record: "Synthetic approval revocation during publication I/O",
      })
    }
    if (this.fault() === "hold-before-ready")
      await this.quality.command({
        action: "hold",
        id,
        revision: this.quality.control(id).revision,
        evidence: "Synthetic hold before ready pointer",
      })
    if (
      this.sql.exec("SELECT value FROM fixture WHERE key='fault'").toArray()[0]
        ?.value === "before-ready"
    )
      throw new Error("Synthetic pointer publication interruption")
  }
  async assetEvidence(id) {
    const job = this.read("jobs", id)
    const key = job?.ready?.key ?? `banks/${id}.json`
    const object = await this.env.GENERATION_AUDIO.get(key)
    if (!object) return { missing: true }
    return { size: object.size, sha256: digest(await object.text()) }
  }
  async corruptAsset(id) {
    const job = this.read("jobs", id)
    const key = job?.ready?.key ?? `banks/${id}.json`
    const object = await this.env.GENERATION_AUDIO.get(key)
    if (!object) throw new Error("Fixture candidate missing")
    await this.env.GENERATION_AUDIO.put(key, `${await object.text()} `, {
      customMetadata: object.customMetadata,
    })
    return true
  }
  async reconcile(id) {
    return this.publish(id)
  }
}
export class PassageGeneration extends BaseWorkflow {}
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
      /^\/__fixture\/workflows\/([a-f0-9]{64})$/
    )?.[1]
    if (workflowId) {
      try {
        const instance = await env.PASSAGE_GENERATION.get(workflowId)
        return json(await instance.status())
      } catch {
        return json({ error: "No orchestration history" }, 404)
      }
    }
    if (path === "/__fixture/fault" && request.method === "POST")
      return json(await ledger(env).setFault(await request.text()))
    const inspect = path.match(/^\/__fixture\/jobs\/([a-f0-9]{64})$/)
    if (inspect) return json(await ledger(env).inspect(inspect[1]))
    const evidence = path.match(/^\/__fixture\/evidence\/([\w.-]+)$/)
    if (evidence) return json(await ledger(env).assetEvidence(evidence[1]))
    const corrupt = path.match(/^\/__fixture\/corrupt\/([\w.-]+)$/)
    if (corrupt && request.method === "POST")
      return json(await ledger(env).corruptAsset(corrupt[1]))
    const reconcile = path.match(/^\/__fixture\/reconcile\/([a-f0-9]{64})$/)
    if (reconcile && request.method === "POST")
      return json(await ledger(env).reconcile(reconcile[1]))
    return (
      (await generationHttp(
        request,
        env,
        catalogWithFault(
          await ledger(env).fault(),
          env.FIXTURE_EMPTY_APPROVALS === "true"
        )
      )) ?? app.fetch(request, env, ctx)
    )
  },
}
export default fixtureWorker
