import { DurableObject, WorkflowEntrypoint } from "cloudflare:workers"
import { wordIndex } from "../lib/practice/word-index.ts"
import {
  canonical,
  hash,
  utterances,
  contentIdentity,
  clipIdentity,
  waveFromPcm,
  validateWave,
  validatePack,
  immutablePut,
  bounds,
  validatorVersion,
  validateBank,
} from "./content.mjs"
import { paidSpeech } from "./provider.mjs"

// Empty until separately approved exact text, rendering profiles, public use and banks exist.
export const closedCatalog = Object.freeze({
  passages: [],
  profiles: [],
  textApprovals: [],
  profileApprovals: [],
  publicApprovals: { passages: [], banks: [] },
  banks: [],
})
export function approved(catalog, passageId, voice) {
  const passage = catalog.passages.find((p) => p.id === passageId)
  const profile = catalog.profiles.find((p) => p.voice === voice)
  if (!passage || !profile) return
  const bank = catalog.banks.find(
    (b) =>
      b.id === profile.cueBankId &&
      b.profileId === profile.profileId &&
      b.qualified &&
      !b.held
  )
  if (
    !catalog.textApprovals.includes(passage.id) ||
    !catalog.profileApprovals.includes(profile.profileId) ||
    !catalog.publicApprovals.passages.includes(
      `${passage.id}/${profile.profileId}`
    ) ||
    !bank ||
    !catalog.publicApprovals.banks.includes(bank.id)
  )
    return
  return { passage, profile, bank }
}
export function ledger(env) {
  return env.GENERATION_LEDGER.getByName("shared-generation-v1")
}
const noRetry = {
  retries: { limit: 0, delay: "1 second" },
  timeout: "5 minutes",
}

export class GenerationLedger extends DurableObject {
  get catalog() {
    return closedCatalog
  }
  constructor(ctx, env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS clips (id TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS coordinator (id INTEGER PRIMARY KEY, active TEXT)"
    )
    this.sql.exec(
      "INSERT OR IGNORE INTO coordinator (id,active) VALUES (1,NULL)"
    )
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS dispatch_lock (id INTEGER PRIMARY KEY, clip TEXT); INSERT OR IGNORE INTO dispatch_lock (id,clip) VALUES (1,NULL)"
    )
  }
  read(table, id) {
    const row = this.sql
      .exec(`SELECT data FROM ${table} WHERE id = ?`, id)
      .toArray()[0]
    return row ? JSON.parse(row.data) : undefined
  }
  save(table, id, data) {
    this.sql.exec(
      `INSERT OR REPLACE INTO ${table} (id,data) VALUES (?,?)`,
      id,
      JSON.stringify(data)
    )
  }
  async reserve(passageId, voice) {
    const selected = approved(this.catalog, passageId, voice)
    if (!selected) return { error: "Unapproved passage or voice" }
    const { id, contract } = await contentIdentity(
      selected.passage,
      selected.profile,
      selected.bank
    )
    return this.ctx.storage.transactionSync(() => {
      const existing = this.read("jobs", id)
      if (existing) return { job: this.publicStatus(existing), launch: false }
      if (
        this.sql.exec("SELECT active FROM coordinator WHERE id=1").one().active
      )
        return {
          job: this.publicStatus({
            id,
            state: "paused",
            reason: "Shared generation is busy",
          }),
          launch: false,
        }
      const job = {
        id,
        passageId,
        voice,
        contract,
        state: "preparing",
        phase: "launch-journaled",
        dispatches: 0,
        createdAt: Date.now(),
      }
      this.save("jobs", id, job)
      this.sql.exec("UPDATE coordinator SET active=? WHERE id=1", id)
      return { job: this.publicStatus(job), launch: true }
    })
  }
  publicStatus(job) {
    return {
      version: 1,
      id: job.id,
      state: job.state,
      statusUrl: `/api/generation/jobs/${job.id}`,
      ...(job.reason ? { reason: job.reason } : {}),
      ...(job.ready
        ? {
            assetUrl: `/api/generation/assets/${job.id}`,
            sha256: job.ready.sha256,
          }
        : {}),
    }
  }
  async status(id) {
    const job = this.read("jobs", id)
    if (job?.state === "ready") {
      const selected = approved(this.catalog, job.passageId, job.voice)
      if (
        !selected ||
        (
          await contentIdentity(
            selected.passage,
            selected.profile,
            selected.bank
          )
        ).id !== id
      )
        return this.publicStatus({
          ...job,
          state: "paused",
          ready: undefined,
          reason: "Audio approval or identity withheld",
        })
    }
    return job ? this.publicStatus(job) : undefined
  }
  async inspect(id) {
    return this.read("jobs", id)
  }
  async begin(id) {
    const job = this.read("jobs", id)
    if (!job || job.state !== "preparing") throw new Error("Job not runnable")
    const selected = approved(this.catalog, job.passageId, job.voice)
    if (
      !selected ||
      (await contentIdentity(selected.passage, selected.profile, selected.bank))
        .id !== id
    )
      throw new Error("Approval or identity changed")
    await this.checkBank(selected)
    job.phase = "running"
    this.save("jobs", id, job)
    return { passageId: job.passageId, voice: job.voice }
  }
  async fail(id, reason, state = "reconciliation") {
    const job = this.read("jobs", id)
    if (!job || job.state === "ready") return
    job.state = state
    job.reason = reason
    this.save("jobs", id, job)
    // Unknown outcomes retain global ownership. No next paid work can bypass it.
    if (state === "failed")
      this.sql.exec("UPDATE coordinator SET active=NULL WHERE active=?", id)
  }
  async render(text, profile) {
    return paidSpeech(text, profile)
  }
  async clip(id, index) {
    let job = this.read("jobs", id)
    if (!job || job.state !== "preparing") throw new Error("Job is stopped")
    const { passage, profile } =
      approved(this.catalog, job.passageId, job.voice) ?? {}
    if (!passage) throw new Error("Approval missing")
    const item = utterances(passage.text)[index]
    if (!item) throw new Error("Invalid utterance")
    const clipId = await clipIdentity(item.text, profile)
    const key = `clips/${clipId}.wav`
    const stored = await this.env.GENERATION_AUDIO.get(key)
    if (stored) {
      if (stored.size > bounds.clipBytes)
        throw new Error("Oversized checkpoint")
      const bytes = Buffer.from(await stored.arrayBuffer())
      validateWave(bytes, item.text)
      const receipt = JSON.parse(stored.customMetadata.receipt ?? "null")
      if (
        (await hash(bytes)) !== stored.customMetadata.sha256 ||
        receipt?.clipId !== clipId ||
        receipt?.text !== item.text ||
        typeof receipt.generationId !== "string" ||
        !receipt.generationId ||
        receipt.version !== 1 ||
        receipt.validatorVersion !== validatorVersion ||
        canonical(receipt.profile) !== canonical(profile)
      )
        throw new Error("Invalid checkpoint receipt")
      const ref = { key, sha256: stored.customMetadata.sha256, receipt }
      this.ctx.storage.transactionSync(() => {
        this.save("clips", clipId, { state: "complete", ref })
        this.sql.exec("UPDATE dispatch_lock SET clip=NULL WHERE clip=?", clipId)
      })
      return { key, sha256: ref.sha256 }
    }
    const claimed = this.ctx.storage.transactionSync(() => {
      if (
        this.read("clips", clipId) ||
        this.sql.exec("SELECT clip FROM dispatch_lock WHERE id=1").one().clip
      )
        return false
      const current = this.read("jobs", id)
      if (
        current.state !== "preparing" ||
        this.sql.exec("SELECT active FROM coordinator WHERE id=1").one()
          .active !== id
      )
        return false
      this.sql.exec("UPDATE dispatch_lock SET clip=? WHERE id=1", clipId)
      this.save("clips", clipId, {
        state: "dispatched",
        jobId: id,
        text: item.text,
        profile,
        dispatchedAt: Date.now(),
      })
      job = this.read("jobs", id)
      job.dispatches++
      this.save("jobs", id, job)
      return true
    })
    if (!claimed)
      throw new Error("Dispatch outcome unknown; reconciliation required")
    // Explicitly flush journal before crossing the non-idempotent provider boundary.
    await this.ctx.storage.sync()
    const result = await this.render(item.text, profile)
    const bytes = waveFromPcm(result.bytes, result.metadata)
    validateWave(bytes, item.text)
    if (!result.generationId) throw new Error("Missing generation identity")
    const receipt = {
      version: 1,
      clipId,
      text: item.text,
      profile,
      generationId: result.generationId,
      provenance: result.provenance,
      validatorVersion,
    }
    const ref = await immutablePut(this.env.GENERATION_AUDIO, key, bytes, {
      receipt: JSON.stringify(receipt),
    })
    this.ctx.storage.transactionSync(() => {
      this.save("clips", clipId, {
        state: "complete",
        ref: { ...ref, receipt },
      })
      this.sql.exec("UPDATE dispatch_lock SET clip=NULL WHERE clip=?", clipId)
    })
    return ref
  }
  async checkBank({ bank, profile }) {
    const bankObject = await this.env.GENERATION_AUDIO.get(
      `banks/${bank.id}.json`
    )
    if (!bankObject || bankObject.size > bounds.packBytes)
      throw new Error("Matching bank missing")
    await validateBank(await bankObject.text(), bank, profile)
  }
  async publish(id) {
    const job = this.read("jobs", id)
    if (job?.state === "ready") return this.publicStatus(job)
    if (!job || !["preparing", "reconciliation"].includes(job.state))
      throw new Error("Job is stopped")
    const selected = approved(this.catalog, job.passageId, job.voice)
    if (
      !selected ||
      (await contentIdentity(selected.passage, selected.profile, selected.bank))
        .id !== id
    )
      throw new Error("Approval changed")
    const { passage, profile } = selected
    await this.checkBank(selected)
    const clips = {}
    let total = 0
    const provenance = []
    for (const item of utterances(passage.text)) {
      const clipId = await clipIdentity(item.text, profile)
      const checkpoint = this.read("clips", clipId)
      if (checkpoint?.state !== "complete")
        throw new Error("Incomplete clip checkpoints")
      const stored = await this.env.GENERATION_AUDIO.get(checkpoint.ref.key)
      if (
        !stored ||
        stored.size > bounds.clipBytes ||
        (total += stored.size * item.keys.length) > bounds.totalClipBytes
      )
        throw new Error("Missing or oversized checkpoint")
      const bytes = Buffer.from(await stored.arrayBuffer())
      if ((await hash(bytes)) !== checkpoint.ref.sha256)
        throw new Error("Checkpoint checksum mismatch")
      const recording = {
        audio: bytes.toString("base64"),
        sha256: checkpoint.ref.sha256,
      }
      for (const key of item.keys) clips[key] = recording
      provenance.push(checkpoint.ref.receipt)
    }
    const pack = {
      version: 3,
      voice: profile.voice,
      profileId: profile.profileId,
      cueBankId: profile.cueBankId,
      target: passage.text,
      words: wordIndex(passage.text),
      clips,
    }
    const validated = await validatePack(pack, passage, profile)
    const assetKey = `assets/${id}/${validated.sha256}.json`
    const ref = await immutablePut(
      this.env.GENERATION_AUDIO,
      assetKey,
      validated.body,
      { contentId: id }
    )
    await immutablePut(
      this.env.GENERATION_AUDIO,
      `provenance/${id}.json`,
      canonical({ contract: job.contract, clips: provenance })
    )
    await this.beforeReady(id, ref)
    // Recheck approvals after all I/O; immutable bytes first, authoritative durable pointer last.
    if (!approved(this.catalog, job.passageId, job.voice))
      throw new Error("Approval withdrawn")
    job.ready = ref
    job.state = "ready"
    job.phase = "published"
    delete job.reason
    this.ctx.storage.transactionSync(() => {
      this.save("jobs", id, job)
      this.sql.exec("UPDATE coordinator SET active=NULL WHERE active=?", id)
    })
    return this.publicStatus(job)
  }
  async beforeReady() {}
  async delivery(id) {
    const job = this.read("jobs", id)
    if (!job?.ready || job.state !== "ready") return
    const selected = approved(this.catalog, job.passageId, job.voice)
    if (
      !selected ||
      (await contentIdentity(selected.passage, selected.profile, selected.bank))
        .id !== id
    )
      return
    const object = await this.env.GENERATION_AUDIO.get(job.ready.key)
    if (!object || object.size > bounds.packBytes) return
    const body = await object.text()
    if ((await hash(body)) !== job.ready.sha256) return
    await validatePack(JSON.parse(body), selected.passage, selected.profile)
    return body
  }
}
export class PassageGeneration extends WorkflowEntrypoint {
  get catalog() {
    return closedCatalog
  }
  async run(event, step) {
    const id = event.payload.id
    const shared = ledger(this.env)
    try {
      const info = await step.do("begin", noRetry, () => shared.begin(id))
      const selected = approved(this.catalog, info.passageId, info.voice)
      if (!selected) throw new Error("Approval missing")
      for (
        let index = 0;
        index < utterances(selected.passage.text).length;
        index++
      )
        await step.do(`clip-${index}`, noRetry, () => shared.clip(id, index))
      return await step.do("publish", noRetry, () => shared.publish(id))
    } catch {
      await shared.fail(
        id,
        "Preparation stopped; operator reconciliation required"
      )
      return { id, state: "reconciliation" }
    }
  }
}
