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
  QualityValidationError,
} from "./content.mjs"
import { GenerationQuality } from "./quality.mjs"
import { paidSpeech } from "./provider.mjs"
import { GenerationSafety } from "./safety.mjs"
import { launchGeneration } from "./launch-generation.mjs"

// Empty until separately approved exact text, rendering profiles, public use and banks exist.
export const closedCatalog = Object.freeze({
  passages: [],
  profiles: [],
  textApprovals: [],
  profileApprovals: [],
  publicApprovals: { passages: [], banks: [] },
  banks: [],
})
export function approved(catalog, passageId, voice, qualification = false) {
  const passage = catalog.passages.find((p) => p.id === passageId)
  const profile = catalog.profiles.find((p) => p.voice === voice)
  if (!passage || !profile) return
  const bank = catalog.banks.find(
    (b) =>
      b.id === profile.cueBankId &&
      b.profileId === profile.profileId &&
      (qualification || b.qualified) &&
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
    this.safety = new GenerationSafety(this)
    this.quality = new GenerationQuality(this)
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
  async qualityCommand(input) {
    try {
      return await this.quality.command(input)
    } catch (error) {
      return { error: error.message, status: error.status ?? 400 }
    }
  }
  qualificationPassages() {
    return this.quality.qualificationPassages()
  }
  async qualified(profile) {
    return this.quality.qualified(profile)
  }
  async select(passageId, voice, { qualification = false } = {}) {
    const selected = approved(
      await this.quality.catalog(),
      passageId,
      voice,
      true
    )
    if (
      !selected ||
      !this.quality.compatible(selected.profile, selected.bank) ||
      (!qualification && !(await this.qualified(selected.profile)))
    )
      return
    return selected
  }
  authorizationSnapshot() {
    return { epoch: this.quality.epoch(), catalog: canonical(this.catalog) }
  }
  assertAuthorization(snapshot, id, allowHeld = false) {
    if (
      snapshot.epoch !== this.quality.epoch() ||
      snapshot.catalog !== canonical(this.catalog) ||
      (!allowHeld && this.quality.blocked(id))
    )
      throw new Error("Quality authorization changed during operation")
  }
  get audioBucket() {
    return this.env.GENERATION_AUDIO
  }
  now() {
    return Date.now()
  }
  async verifyAnonymous() {
    return false
  }
  async issueSession(passageId, context, advance) {
    return this.safety.session(passageId, context.ip, context.token, advance)
  }
  async operate(input) {
    if (input.command === "status") return this.safety.status()
    if (input.command === "configure") return this.safety.configure(input)
    if (input.command === "objects") {
      if (
        input.cursor !== undefined &&
        (typeof input.cursor !== "string" || input.cursor.length > 2048)
      )
        throw new Error("Invalid object cursor")
      const page = await this.audioBucket.list({
        limit: 100,
        ...(input.cursor ? { cursor: input.cursor } : {}),
      })
      return {
        objects: page.objects.map(({ key, size }) => ({ key, size })),
        ...(page.truncated ? { cursor: page.cursor } : {}),
      }
    }
    if (input.command === "pause") {
      if (typeof input.paused !== "boolean")
        throw new Error("Pause value required")
      this.safety.put("policy", {
        ...this.safety.policy(),
        paused: input.paused,
      })
      return this.safety.status()
    }
    if (input.command === "inventory") {
      if (this.active()) throw new Error("Stop and reconcile active work first")
      return this.safety.inventory()
    }
    if (input.command === "drain") return { launch: await this.schedule(false) }
    if (input.command === "cancel") return this.cancelQueued(input.id)
    if (
      ["stop", "reconcile", "resume", "retry", "abandon"].includes(
        input.command
      )
    )
      return this.recover(input)
    if (input.command === "cleanup") {
      if (
        !this.safety.policy().paused ||
        this.active() ||
        this.inventoryRunning ||
        input.confirmDeletion !== true ||
        !Array.isArray(input.keys) ||
        !input.keys.length ||
        input.keys.length > 100 ||
        input.keys.some(
          (key) =>
            typeof key !== "string" ||
            !/^(responses|clips|assets|provenance|banks)\/[a-zA-Z0-9/._-]+$/.test(
              key
            )
        )
      )
        throw new Error("Explicit bounded idle cleanup required")
      this.inventoryRunning = true
      try {
        await this.audioBucket.delete(input.keys)
      } finally {
        this.inventoryRunning = false
      }
      return this.safety.inventory()
    }
    throw new Error("Unknown operator command")
  }
  cancelQueued(id) {
    return this.ctx.storage.transactionSync(() => {
      const job = this.read("jobs", id)
      if (
        !job ||
        job.state !== "preparing" ||
        job.phase !== "queued" ||
        job.dispatches !== 0 ||
        job.epoch !== 1 ||
        this.active() === job.id
      )
        throw new Error("Never-started queued job required")
      const storage = this.safety.get("storage")
      storage.reserved -= job.reservation.storageBytes
      job.reservation.storageBytes = 0
      job.epoch++
      job.state = "failed"
      job.phase = "cancelled"
      job.reason = "Queued generation cancelled by operator"
      this.save("jobs", job.id, job)
      this.safety.put("storage", storage)
      // TTS accounting is deliberately retained, including old periods.
      return this.safety.status()
    })
  }
  active() {
    return this.sql.exec("SELECT active FROM coordinator WHERE id=1").one()
      .active
  }
  assertCurrent(job, allowHeld = false) {
    const passage = this.catalog.passages.find((p) => p.id === job.passageId)
    const profile = this.catalog.profiles.find((p) => p.voice === job.voice)
    const bank = this.catalog.banks.find((b) => b.id === profile?.cueBankId)
    const selected =
      passage && profile && bank ? { passage, profile, bank } : undefined
    if (
      (!allowHeld && this.quality.blocked(job.id)) ||
      this.quality.blocked(bank?.id)
    )
      throw new Error("Audio held or withdrawn")
    const contract = job.contract
    if (
      !selected ||
      selected.passage.text !== contract.target ||
      selected.passage.id !== contract.passageId ||
      selected.passage.catalogId !== contract.catalog ||
      canonical(selected.passage.source) !== canonical(contract.source) ||
      canonical(selected.profile) !== canonical(contract.profile) ||
      canonical({
        id: selected.bank.id,
        profileId: selected.bank.profileId,
        sha256: selected.bank.sha256,
      }) !== canonical(contract.cueBank)
    )
      throw new Error("Approval or content identity changed")
  }
  runnable(id, epoch, authorization) {
    if (authorization) this.assertAuthorization(authorization, id)
    const job = this.read("jobs", id)
    if (
      !job ||
      job.state !== "preparing" ||
      this.active() !== id ||
      (epoch !== undefined && epoch !== job.epoch)
    )
      throw new Error("Stale or stopped job")
    this.assertCurrent(job)
    const reason = this.safety.available()
    if (
      reason ||
      job.reservation?.period !== this.safety.policy().period ||
      job.reservation.price !== canonical(this.safety.policy().price) ||
      !this.safety
        .policy()
        .price.profileHashes.includes(job.reservation.profileHash)
    )
      throw new Error(reason ?? "Reservation authorization changed")
    return job
  }
  async reserve(passageId, voice, context = {}) {
    const authorization = this.authorizationSnapshot()
    const qualification = context.qualification === true
    let session
    try {
      session = await this.safety.admit(passageId, context)
    } catch {
      return { error: "Session or current/next passage required", status: 403 }
    }
    const selected = await this.select(passageId, voice, { qualification })
    if (!selected) return { error: "Unapproved passage or voice" }
    const { id, contract } = await contentIdentity(
      selected.passage,
      selected.profile,
      selected.bank
    )
    const profileHash = await hash(canonical(selected.profile))
    try {
      return this.ctx.storage.transactionSync(() => {
        this.assertAuthorization(authorization, id)
        this.quality.pin(selected.profile, selected.bank)
        const existing = this.read("jobs", id)
        this.safety.assertSession(session)
        if (existing) {
          if (existing.phase === "queued" && context?.purpose !== "lookahead") {
            existing.priority = "current"
            this.save("jobs", id, existing)
          }
          return {
            job: this.publicStatus(existing),
            launch: this.selectQueued(),
          }
        }
        const reason = this.safety.available()
        if (reason)
          return {
            job: this.publicStatus({ id, state: "paused", reason }),
            launch: false,
          }
        if (this.inventoryRunning)
          throw new Error("Storage reconciliation in progress")
        const busy = this.active()
        if (busy && this.read("jobs", busy)?.state === "reconciliation")
          throw new Error("Shared generation awaits operator reconciliation")
        this.safety.chargeIssuance(session)
        const job = {
          id,
          passageId,
          voice,
          contract,
          qualification,
          state: "preparing",
          phase: "queued",
          reason: "Queued behind shared generation",
          priority: context?.purpose === "lookahead" ? "lookahead" : "current",
          epoch: 1,
          workflowId: id,
          dispatches: 0,
          createdAt: Date.now(),
        }
        this.safety.reserve(job, profileHash)
        this.save("jobs", id, job)
        const launch = this.selectQueued()
        const queued = this.sql
          .exec("SELECT data FROM jobs")
          .toArray()
          .filter((row) => JSON.parse(row.data).phase === "queued").length
        if (queued > this.safety.policy().queueLimit)
          throw new Error("Shared generation queue is full")
        return {
          job: {
            ...this.publicStatus(this.read("jobs", id)),
            epoch: job.epoch,
            workflowId: job.workflowId,
          },
          launch,
        }
      })
    } catch (error) {
      return {
        job: this.publicStatus({ id, state: "paused", reason: error.message }),
        launch: false,
      }
    }
  }
  // Called only inside the admission/scheduling transaction. Even idle
  // admissions join this selector so priority and streak accounting cannot race.
  selectQueued() {
    if (
      this.active() ||
      this.safety.available() ||
      this.inventoryRunning ||
      this.recoveryRunning
    )
      return
    const queue = this.sql
      .exec("SELECT data FROM jobs")
      .toArray()
      .map((row) => JSON.parse(row.data))
      .filter((job) => job.phase === "queued" && job.state === "preparing")
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
    if (!queue.length) return
    const streak = this.safety.get("current-streak", { count: 0 }).count
    const job =
      (streak >= 3 && queue.find((job) => job.priority === "lookahead")) ||
      queue.find((job) => job.priority === "current") ||
      queue[0]
    if (job.reservation.period !== this.safety.policy().period) return
    this.safety.put("current-streak", {
      count: job.priority === "current" ? streak + 1 : 0,
    })
    job.phase = "launch-journaled"
    delete job.reason
    this.save("jobs", job.id, job)
    this.sql.exec("UPDATE coordinator SET active=? WHERE id=1", job.id)
    return { id: job.id, epoch: job.epoch, workflowId: job.workflowId }
  }
  async schedule(launch = true) {
    const next = this.ctx.storage.transactionSync(() => this.selectQueued())
    if (next && launch) await launchGeneration(this.env, next, this)
    return next
  }
  async workflowStopped(job) {
    if (this.inFlight) throw new Error("Provider boundary still active")
    try {
      const instance = await this.env.PASSAGE_GENERATION.get(job.workflowId)
      const status = await instance.status()
      if (!["complete", "errored", "terminated"].includes(status.status))
        throw new Error("Workflow still live")
    } catch (error) {
      // History absence is not proof of an unsent request, but explicit recovery can fence it.
      if (
        error.message !== "instance.not_found" &&
        !/not found|does not exist|404/i.test(error.message)
      )
        throw error
    }
  }
  async recover(input) {
    if (this.recoveryRunning || (this.operations && input.command !== "stop"))
      throw new Error("Generation operation still active")
    this.recoveryRunning = true
    try {
      return await this.recoverWork(input)
    } finally {
      this.recoveryRunning = false
    }
  }
  async recoverWork(input) {
    let job = this.read("jobs", input.id)
    if (!job) throw new Error("Unknown job")
    if (input.command === "stop") {
      if (["ready", "failed"].includes(job.state) || job.phase === "queued")
        throw new Error("Cannot stop this job")
      await this.fail(job.id, "Stopped by operator")
      try {
        const instance = await this.env.PASSAGE_GENERATION.get(job.workflowId)
        await instance.terminate()
      } catch (error) {
        if (error.message !== "instance.not_found") throw error
      }
      return this.safety.status()
    }
    if (job.state === "ready" && input.command === "reconcile")
      return this.publicStatus(job)
    if (job.state !== "reconciliation")
      throw new Error("Stopped reconciliation job required")
    await this.workflowStopped(job)
    job = this.read("jobs", input.id)
    if (job.state !== "reconciliation" || this.active() !== job.id)
      throw new Error("Recovery owner changed")
    if (input.command === "reconcile") {
      for (let i = 0; i < utterances(job.contract.target).length; i++)
        await this.clipWork(job.id, i, job.epoch, true)
      return this.publishWork(job.id, job.epoch)
    }
    if (input.command === "abandon") {
      if (
        input.providerStopped !== true ||
        input.acceptLostReservation !== true
      )
        throw new Error(
          "Explicit provider-stop and loss acknowledgement required"
        )
      await this.safety.inventory(job.id)
      job = this.read("jobs", job.id)
      job.epoch++
      job.state = "failed"
      job.phase = "abandoned"
      this.save("jobs", job.id, job)
      this.sql.exec("UPDATE coordinator SET active=NULL WHERE active=?", job.id)
      this.sql.exec("UPDATE dispatch_lock SET clip=NULL WHERE id=1")
      return this.safety.status()
    }
    const lock = this.sql
      .exec("SELECT clip FROM dispatch_lock WHERE id=1")
      .one().clip
    if (input.command === "resume" && lock)
      throw new Error("Unknown dispatch cannot resume")
    if ((job.recoveries ?? 0) >= 2) throw new Error("Recovery limit reached")
    const authorization = this.authorizationSnapshot()
    const selected = await this.select(job.passageId, job.voice, {
      qualification: job.qualification,
    })
    if (
      !selected ||
      (await contentIdentity(selected.passage, selected.profile, selected.bank))
        .id !== job.id
    )
      throw new Error("Approval changed")
    return this.ctx.storage.transactionSync(() => {
      this.assertAuthorization(authorization, job.id)
      job = this.ownership(job.id, job.epoch)
      if (input.command === "retry") {
        if (
          !lock ||
          input.providerStopped !== true ||
          input.acceptPossibleDuplicateCharge !== true ||
          (job.retries ?? 0) >= 1
        )
          throw new Error("Bounded explicit uncertain-send retry required")
        const priorStorage = job.reservation.storageBytes
        this.safety.reserve(job, job.reservation.profileHash)
        if (
          !Number.isSafeInteger(input.maxAdditionalMicrodollars) ||
          job.reservation.microdollars > input.maxAdditionalMicrodollars
        )
          throw new Error("Retry allowance not authorized")
        job.reservation.storageBytes += priorStorage
        job.retries = (job.retries ?? 0) + 1
        this.sql.exec("DELETE FROM clips WHERE id=?", lock)
        this.sql.exec("UPDATE dispatch_lock SET clip=NULL WHERE clip=?", lock)
      } else if (this.safety.available())
        throw new Error("Generation not authorized")
      job.recoveries = (job.recoveries ?? 0) + 1
      job.epoch++
      job.workflowId = `${job.id}-attempt-${job.epoch}`
      job.state = "preparing"
      job.phase = "launch-journaled"
      delete job.reason
      this.save("jobs", job.id, job)
      return {
        launch: { id: job.id, epoch: job.epoch, workflowId: job.workflowId },
      }
    })
  }
  publicStatus(job) {
    if (job.state === "preparing") {
      const reason =
        this.safety.available() ??
        (job.reservation?.period !== this.safety.period()
          ? "Queued reservation requires current-period authorization"
          : undefined)
      if (reason)
        return this.publicStatus({
          ...job,
          state: "paused",
          reason,
          ready: undefined,
        })
    }
    return {
      version: 1,
      id: job.id,
      state: job.state,
      statusUrl: `/api/generation/jobs/${job.id}`,
      ...(job.reason ? { reason: job.reason } : {}),
      ...(job.ready && job.state === "ready"
        ? {
            assetUrl: `/api/generation/assets/${job.id}`,
            sha256: job.ready.sha256,
          }
        : {}),
    }
  }
  async status(id) {
    const epoch = this.quality.epoch()
    const catalogSnapshot = canonical(this.catalog)
    const job = this.read("jobs", id)
    if (job && this.quality.blocked(id))
      return this.publicStatus({
        ...job,
        state: "held",
        ready: undefined,
        reason: "Audio held or withdrawn",
      })
    if (job?.state === "ready") {
      if (!(await this.qualified(job.contract.profile)))
        return this.publicStatus({
          ...job,
          state: "unqualified",
          ready: undefined,
          reason:
            "Profile requires exact opening passages and nine-cue Matt listening acceptance",
        })
      const selected = await this.select(job.passageId, job.voice)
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
    if (
      job &&
      (epoch !== this.quality.epoch() ||
        catalogSnapshot !== canonical(this.catalog))
    )
      return this.publicStatus({
        ...job,
        state: "held",
        ready: undefined,
        reason: "Quality authorization changed during status; refresh",
      })
    return job ? this.publicStatus(job) : undefined
  }
  async inspect(id) {
    return this.read("jobs", id)
  }
  async withOperation(work) {
    if (this.recoveryRunning) throw new Error("Operator recovery in progress")
    this.operations = (this.operations ?? 0) + 1
    try {
      return await work()
    } finally {
      this.operations--
    }
  }
  async begin(id, epoch) {
    return this.withOperation(() => this.beginWork(id, epoch))
  }
  async beginWork(id, epoch) {
    let job = this.runnable(id, epoch)
    await this.safetyCheckpoint("after-reservation", id)
    const authorization = this.authorizationSnapshot()
    const selected = await this.select(job.passageId, job.voice, {
      qualification: job.qualification,
    })
    if (
      !selected ||
      (await contentIdentity(selected.passage, selected.profile, selected.bank))
        .id !== id
    )
      throw new Error("Approval or identity changed")
    await this.checkBank(selected)
    job = this.runnable(id, epoch, authorization)
    job.phase = "running"
    delete job.reason
    this.save("jobs", id, job)
    return { utteranceCount: utterances(selected.passage.text).length }
  }
  async fail(id, reason, state = "reconciliation", epoch) {
    const job = this.read("jobs", id)
    if (
      !job ||
      ["ready", "failed"].includes(job.state) ||
      (epoch !== undefined && epoch !== job.epoch)
    )
      return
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
  async safetyCheckpoint() {}
  ownership(id, epoch) {
    const job = this.read("jobs", id)
    if (
      !job ||
      !["preparing", "reconciliation"].includes(job.state) ||
      this.active() !== id ||
      (epoch !== undefined && epoch !== job.epoch)
    )
      throw new Error("Stale generation owner")
    return job
  }
  async clip(id, index, epoch) {
    return this.withOperation(async () => {
      try {
        return await this.clipWork(id, index, epoch)
      } catch (error) {
        this.quality.flag(id, error)
        throw error
      }
    })
  }
  async clipWork(id, index, epoch, recoveryOnly = false) {
    let job = this.ownership(id, epoch)
    const authorization = this.authorizationSnapshot()
    const selected = await this.select(job.passageId, job.voice, {
      qualification: job.qualification,
    })
    if (
      !selected ||
      (await contentIdentity(selected.passage, selected.profile, selected.bank))
        .id !== id
    )
      throw new Error("Approval or identity changed")
    const { passage, profile } = selected
    const item = utterances(passage.text)[index]
    if (!item) throw new Error("Invalid utterance")
    const clipId = await clipIdentity(item.text, profile)
    const key = `clips/${clipId}.wav`
    const previous = this.read("clips", clipId)
    const responseKey =
      previous?.responseKey ?? `responses/${id}/${job.epoch}/${clipId}.wav`
    let stored = await this.audioBucket.get(key)
    let fromResponse = false
    if (!stored && previous?.jobId === id) {
      stored = await this.audioBucket.get(responseKey)
      fromResponse = !!stored
    }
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
      this.assertAuthorization(authorization, id)
      this.ownership(id, epoch)
      const ref = fromResponse
        ? await immutablePut(this.audioBucket, key, bytes, {
            receipt: JSON.stringify(receipt),
          })
        : { key, sha256: stored.customMetadata.sha256 }
      this.checkpointClip(id, epoch, clipId, bytes.length, { ...ref, receipt })
      return { key, sha256: ref.sha256 }
    }
    if (recoveryOnly)
      throw new Error(
        "No recoverable receipt; inference not permitted by reconciliation"
      )
    this.ctx.storage.transactionSync(() => {
      job = this.runnable(id, epoch, authorization)
      if (
        this.read("clips", clipId) ||
        this.sql.exec("SELECT clip FROM dispatch_lock WHERE id=1").one().clip
      )
        throw new Error("Dispatch outcome unknown; reconciliation required")
      this.sql.exec("UPDATE dispatch_lock SET clip=? WHERE id=1", clipId)
      this.save("clips", clipId, {
        state: "dispatched",
        jobId: id,
        epoch: job.epoch,
        text: item.text,
        profile,
        responseKey,
        dispatchedAt: Date.now(),
      })
      job.dispatches++
      this.save("jobs", id, job)
    })
    await this.ctx.storage.sync()
    await this.safetyCheckpoint("before-dispatch", id)
    this.runnable(id, epoch, authorization)
    this.inFlight = (this.inFlight ?? 0) + 1
    let result
    try {
      result = await this.render(item.text, profile)
    } finally {
      this.inFlight--
    }
    await this.safetyCheckpoint("after-dispatch", id)
    this.runnable(id, epoch, authorization)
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
    if (Buffer.byteLength(JSON.stringify(receipt)) > 2048)
      throw new Error("Oversized receipt")
    job = this.runnable(id, epoch, authorization)
    if (
      Object.values(job.checkpoints ?? {}).reduce((a, b) => a + b, 0) +
        bytes.length >
      bounds.totalClipBytes
    )
      throw new Error("Clip storage reservation exceeded")
    await immutablePut(this.audioBucket, responseKey, bytes, {
      receipt: JSON.stringify(receipt),
    })
    await this.safetyCheckpoint("after-response", id)
    this.assertAuthorization(authorization, id)
    this.ownership(id, epoch)
    const ref = await immutablePut(this.audioBucket, key, bytes, {
      receipt: JSON.stringify(receipt),
    })
    await this.safetyCheckpoint("after-clip-object", id)
    this.checkpointClip(id, epoch, clipId, bytes.length, { ...ref, receipt })
    await this.safetyCheckpoint("after-checkpoint", id)
    return ref
  }
  checkpointClip(id, epoch, clipId, size, ref) {
    this.ctx.storage.transactionSync(() => {
      const job = this.ownership(id, epoch)
      const checkpoints = { ...job.checkpoints, [clipId]: size }
      if (
        Object.values(checkpoints).reduce((a, b) => a + b, 0) >
        bounds.totalClipBytes
      )
        throw new Error("Clip storage reservation exceeded")
      job.checkpoints = checkpoints
      this.save("jobs", id, job)
      this.save("clips", clipId, { state: "complete", ref })
      this.sql.exec("UPDATE dispatch_lock SET clip=NULL WHERE clip=?", clipId)
    })
  }
  async checkBank({ bank, profile }) {
    const bankObject = await this.audioBucket.get(`banks/${bank.id}.json`)
    if (!bankObject || bankObject.size > bounds.packBytes)
      throw new Error("Matching bank missing")
    await validateBank(await bankObject.text(), bank, profile)
  }
  async publish(id, epoch) {
    return this.withOperation(async () => {
      try {
        return await this.publishWork(id, epoch)
      } catch (error) {
        this.quality.flag(id, error)
        throw error
      }
    })
  }
  async publishWork(id, epoch) {
    const job = this.read("jobs", id)
    if (job?.state === "ready") return this.status(id)
    if (!job || !["preparing", "reconciliation"].includes(job.state))
      throw new Error("Job is stopped")
    const selected = await this.select(job.passageId, job.voice, {
      qualification: job.qualification,
    })
    if (
      !selected ||
      (await contentIdentity(selected.passage, selected.profile, selected.bank))
        .id !== id
    )
      throw new Error("Approval changed")
    this.ownership(id, epoch)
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
      const stored = await this.audioBucket.get(checkpoint.ref.key)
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
    this.ownership(id, epoch)
    const ref = await immutablePut(this.audioBucket, assetKey, validated.body, {
      contentId: id,
    })
    await this.safetyCheckpoint("after-asset", id)
    this.ownership(id, epoch)
    const provenanceBody = canonical({
      contract: job.contract,
      clips: provenance,
    })
    if (Buffer.byteLength(provenanceBody) > 2_000_000)
      throw new Error("Provenance exceeds reservation")
    await immutablePut(
      this.audioBucket,
      `provenance/${id}.json`,
      provenanceBody
    )
    await this.beforeReady(id, ref)
    this.ownership(id, epoch)
    await this.safety.inventory(id)
    this.ownership(id, epoch)
    job.reservation = this.read("jobs", id).reservation
    // Recheck approvals after all I/O; immutable bytes first, authoritative durable pointer last.
    const publicationAuthorization = this.authorizationSnapshot()
    const latest = await this.select(job.passageId, job.voice, {
      qualification: job.qualification,
    })
    if (
      !latest ||
      (await contentIdentity(latest.passage, latest.profile, latest.bank))
        .id !== id
    )
      throw new Error("Approval or identity withdrawn")
    this.assertAuthorization(publicationAuthorization, id, true)
    this.ownership(id, epoch)
    this.assertCurrent(job, true)
    job.ready = ref
    job.state = "ready"
    job.phase = "published"
    delete job.reason
    this.ctx.storage.transactionSync(() => {
      this.save("jobs", id, job)
      this.quality.record(job)
      this.sql.exec("UPDATE coordinator SET active=NULL WHERE active=?", id)
    })
    await this.safetyCheckpoint("after-ready", id)
    return this.status(id)
  }
  async beforeReady() {}
  async bankDelivery(id) {
    const epoch = this.quality.epoch()
    const snapshot = canonical(this.catalog)
    const catalog = await this.quality.catalog()
    const profile = catalog.profiles.find((p) => p.cueBankId === id)
    const bank = catalog.banks.find(
      (b) => b.id === id && b.profileId === profile?.profileId
    )
    if (
      !profile ||
      !bank ||
      bank.held ||
      !catalog.profileApprovals.includes(profile.profileId) ||
      !catalog.publicApprovals.banks.includes(id) ||
      !(await this.qualified(profile))
    )
      return
    const object = await this.env.GENERATION_AUDIO.get(`banks/${id}.json`)
    if (!object || object.size > bounds.packBytes) return
    const body = await object.text()
    try {
      await validateBank(body, bank, profile)
    } catch (error) {
      if (!error.qualityCheck) throw error
      this.quality.flag(id, error)
      return
    }
    if (
      this.quality.blocked(id) ||
      !(await this.qualified(profile)) ||
      epoch !== this.quality.epoch() ||
      snapshot !== canonical(this.catalog)
    )
      return
    return body
  }
  async beforeDelivery() {}
  async delivery(id) {
    const epoch = this.quality.epoch()
    const snapshot = canonical(this.catalog)
    const job = this.read("jobs", id)
    if (!job?.ready || job.state !== "ready" || this.quality.blocked(id)) return
    const selected = await this.select(job.passageId, job.voice)
    if (
      !selected ||
      (await contentIdentity(selected.passage, selected.profile, selected.bank))
        .id !== id
    )
      return
    const object = await this.env.GENERATION_AUDIO.get(job.ready.key)
    if (!object || object.size > bounds.packBytes) return
    const body = await object.text()
    if ((await hash(body)) !== job.ready.sha256) {
      this.quality.flag(
        id,
        new QualityValidationError("Ready candidate checksum mismatch")
      )
      return
    }
    try {
      await validatePack(JSON.parse(body), selected.passage, selected.profile)
    } catch (error) {
      if (!error.qualityCheck) throw error
      this.quality.flag(id, error)
      return
    }
    await this.beforeDelivery(id)
    const latest = await this.select(job.passageId, job.voice)
    if (
      this.quality.blocked(id) ||
      !latest ||
      (await contentIdentity(latest.passage, latest.profile, latest.bank))
        .id !== id ||
      epoch !== this.quality.epoch() ||
      snapshot !== canonical(this.catalog)
    )
      return
    return body
  }
}
export class PassageGeneration extends WorkflowEntrypoint {
  async run(event, step) {
    const id = event.payload.id
    const epoch = event.payload.epoch ?? 1
    const shared = ledger(this.env)
    try {
      const { utteranceCount } = await step.do("begin", noRetry, () =>
        shared.begin(id, epoch)
      )
      if (
        !Number.isSafeInteger(utteranceCount) ||
        utteranceCount < 1 ||
        utteranceCount > bounds.utterances
      )
        throw new Error("Invalid utterance count")
      for (let index = 0; index < utteranceCount; index++)
        await step.do(`clip-${index}`, noRetry, () =>
          shared.clip(id, index, epoch)
        )
      return await step.do("publish", noRetry, () => shared.publish(id, epoch))
    } catch {
      await shared.fail(
        id,
        "Preparation stopped; operator reconciliation required",
        "reconciliation",
        epoch
      )
      return { id, state: "reconciliation" }
    } finally {
      await shared.schedule()
    }
  }
}
