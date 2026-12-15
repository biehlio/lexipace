import {
  canonical,
  contentIdentity,
  hash,
  validateBank,
  validatePack,
  bounds,
  QualityValidationError,
  validatorVersion,
} from "./content.mjs"
import { hostedCues } from "../lib/practice/voice.ts"
import { isOperationalEvidence } from "../lib/operational-evidence.mjs"

export class QualityError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}
const sourceChecksum =
  "01b38ea4c710a84bc18d0bd41271a5a1a92b94e97b2812f4dece97d4a694725e"

// Durable quality decisions are orthogonal to immutable bytes and the ready pointer.
export class GenerationQuality {
  constructor(owner) {
    this.owner = owner
    owner.sql.exec(
      "CREATE TABLE IF NOT EXISTS quality (id TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS quality_audit (sequence INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL)"
    )
  }
  read(id) {
    return this.owner.read("quality", id)
  }
  save(id, value) {
    this.owner.save("quality", id, value)
  }
  audit(command, authenticatedOperator = true) {
    const fields = [
      "action",
      "id",
      "scope",
      "subject",
      "revision",
      "fingerprint",
      "decision",
      "record",
      "reviewer",
      "verdict",
      "sha256",
      "evidence",
      "cues",
    ]
    const entry = Object.fromEntries(
      fields.filter((k) => command[k] !== undefined).map((k) => [k, command[k]])
    )
    this.owner.sql.exec(
      "INSERT INTO quality_audit (data) VALUES (?)",
      JSON.stringify({
        ...entry,
        authenticatedOperator,
        recordedAt: Date.now(),
      })
    )
  }
  control(id) {
    return this.read(`control:${id}`) ?? { revision: 0, state: "active" }
  }
  blocked(id) {
    return this.control(id).state !== "active"
  }
  epoch() {
    return this.owner.sql
      .exec("SELECT COALESCE(MAX(sequence),0) AS epoch FROM quality_audit")
      .one().epoch
  }
  flag(id, error) {
    if (!error.qualityCheck) return
    const current = this.control(id)
    if (current.state !== "withdrawn")
      this.save(`control:${id}`, {
        revision: current.revision + 1,
        state: "held",
        automated: true,
        evidence: error.message,
      })
    this.audit({ action: "automated-hold", id, evidence: error.message }, false)
  }
  compatible(profile, bank) {
    const priorProfile = this.read(`profile:${profile.profileId}`)
    const priorBank = this.read(`bank:${bank.id}`)
    return (
      (!priorProfile || priorProfile.identity === canonical(profile)) &&
      (!priorBank || priorBank.sha256 === bank.sha256)
    )
  }
  pin(profile, bank) {
    if (!this.compatible(profile, bank))
      throw new QualityError("Profile or bank changed under immutable ID", 409)
    this.save(`profile:${profile.profileId}`, { identity: canonical(profile) })
    this.save(`bank:${bank.id}`, { sha256: bank.sha256 })
  }
  record(job) {
    if (this.read(`pack:${job.id}`)) return
    const counter = this.read(`counter:${job.voice}`) ?? { generated: 0 }
    // Reassembly, duplicate publication and wholly reused clips are not new generation.
    if (job.dispatches > 0) counter.generated++
    this.save(`counter:${job.voice}`, counter)
    this.save(`pack:${job.id}`, {
      id: job.id,
      voice: job.voice,
      validated: true,
      validatorVersion,
      checks: [
        "exact-text",
        "word-offsets",
        "recording-coverage",
        "profile",
        "sha256",
        "canonical-base64",
        "pcm16-mono-24000",
        "non-silence",
        "size",
        "duration-plausibility",
      ],
      sha256: job.ready.sha256,
      generated: job.dispatches > 0,
      ordinal: job.dispatches > 0 ? counter.generated : null,
      sample: job.dispatches > 0 && counter.generated % 20 === 0,
    })
  }
  async descriptors() {
    const catalog = this.owner.catalog
    const descriptors = []
    const add = async (scope, subject, identity, seeded) => {
      const fingerprint = await hash(canonical(identity))
      const decision = this.read(`approval:${scope}:${subject}`)
      descriptors.push({
        scope,
        subject,
        fingerprint,
        revision: decision?.revision ?? 0,
        approved: decision
          ? decision.fingerprint === fingerprint &&
            decision.decision === "approve"
          : seeded,
      })
    }
    for (const passage of catalog.passages) {
      await add(
        "text",
        passage.id,
        passage,
        catalog.textApprovals.includes(passage.id)
      )
      for (const profile of catalog.profiles)
        await add(
          "publication",
          `${passage.id}/${profile.profileId}`,
          { passage, profile },
          catalog.publicApprovals.passages.includes(
            `${passage.id}/${profile.profileId}`
          )
        )
    }
    for (const profile of catalog.profiles)
      await add(
        "profile",
        profile.profileId,
        profile,
        catalog.profileApprovals.includes(profile.profileId)
      )
    for (const bank of catalog.banks) {
      const profile = catalog.profiles.find(
        (p) => p.profileId === bank.profileId && p.cueBankId === bank.id
      )
      await add(
        "bank",
        bank.id,
        {
          id: bank.id,
          profileId: bank.profileId,
          sha256: bank.sha256,
          profile,
        },
        catalog.publicApprovals.banks.includes(bank.id)
      )
    }
    return descriptors
  }
  async catalog() {
    const catalog = structuredClone(this.owner.catalog)
    const grants = (await this.descriptors()).filter((d) => d.approved)
    catalog.textApprovals = grants
      .filter((d) => d.scope === "text")
      .map((d) => d.subject)
    catalog.profileApprovals = grants
      .filter((d) => d.scope === "profile")
      .map((d) => d.subject)
    catalog.publicApprovals.passages = grants
      .filter((d) => d.scope === "publication")
      .map((d) => d.subject)
    catalog.publicApprovals.banks = grants
      .filter((d) => d.scope === "bank")
      .map((d) => d.subject)
    for (const bank of catalog.banks) bank.held ||= this.blocked(bank.id)
    return catalog
  }
  qualificationPassages() {
    // Only these first two actual passages of the pinned source qualify live profiles.
    return ["c01-p001", "c01-p002"]
      .map((id) =>
        this.owner.catalog.passages.find(
          (p) =>
            p.id === id &&
            p.catalogId === "alice-pg11-mf3" &&
            p.source?.sha256 === sourceChecksum
        )
      )
      .filter(Boolean)
  }
  async qualified(profile) {
    const passages = this.owner.qualificationPassages()
    if (passages.length !== 2) return false
    const bank = this.owner.catalog.banks.find(
      (b) => b.id === profile.cueBankId && b.profileId === profile.profileId
    )
    if (!bank) return false
    const fingerprint = await hash(canonical(profile))
    const bankReview = this.read(`review-bank:${bank.id}`)
    if (
      bankReview?.verdict !== "accepted" ||
      bankReview.sha256 !== bank.sha256 ||
      bankReview.profileFingerprint !== fingerprint ||
      this.blocked(bank.id)
    )
      return false
    for (const passage of passages) {
      const { id } = await contentIdentity(passage, profile, bank)
      const job = this.owner.read("jobs", id)
      const review = this.read(`review:${id}`)
      if (
        !job?.ready ||
        review?.verdict !== "accepted" ||
        review.sha256 !== job.ready.sha256 ||
        review.profileFingerprint !== fingerprint ||
        this.blocked(id)
      )
        return false
    }
    return true
  }
  async bankCandidate(bank, profile) {
    const object = await this.owner.env.GENERATION_AUDIO.get(
      `banks/${bank.id}.json`
    )
    if (!object) throw new QualityError("Validated bank missing", 404)
    try {
      if (object.size > bounds.packBytes)
        throw new QualityValidationError("Bank exceeds bounds")
      const body = await object.text()
      await validateBank(body, bank, profile)
      return JSON.parse(body)
    } catch (error) {
      this.flag(bank.id, error)
      throw error
    }
  }
  async bankEvidence(bank, profile) {
    const value = await this.bankCandidate(bank, profile)
    return value.cues.map(({ text, sha256 }) => ({ text, sha256 }))
  }
  async status() {
    const banks = []
    const profiles = []
    for (const profile of this.owner.catalog.profiles) {
      const bank = this.owner.catalog.banks.find(
        (b) => b.id === profile.cueBankId && b.profileId === profile.profileId
      )
      if (bank) {
        let cues = []
        try {
          cues = await this.bankEvidence(bank, profile)
        } catch {
          /* Invalid or unavailable bytes cannot be offered as listening evidence. */
        }
        banks.push({
          id: bank.id,
          voice: profile.voice,
          sha256: bank.sha256,
          control: this.control(bank.id),
          review: this.read(`review-bank:${bank.id}`),
          cues,
        })
      }
      profiles.push({
        voice: profile.voice,
        profileId: profile.profileId,
        fingerprint: await hash(canonical(profile)),
        qualified: await this.owner.qualified(profile),
      })
    }
    const values = this.owner.sql.exec("SELECT id,data FROM quality").toArray()
    return {
      version: 1,
      holds: values
        .filter(
          (r) =>
            r.id.startsWith("control:") && JSON.parse(r.data).state !== "active"
        )
        .map((r) => ({ id: r.id.slice(8), ...JSON.parse(r.data) })),
      approvals: await this.descriptors(),
      profiles,
      banks,
      packs: values
        .filter((r) => r.id.startsWith("pack:"))
        .map((r) => {
          const pack = JSON.parse(r.data)
          return {
            ...pack,
            control: this.control(pack.id),
            review: this.read(`review:${pack.id}`),
          }
        }),
      counters: values
        .filter((r) => r.id.startsWith("counter:"))
        .map((r) => ({ voice: r.id.slice(8), ...JSON.parse(r.data) })),
      audit: this.owner.sql
        .exec("SELECT data FROM quality_audit ORDER BY sequence")
        .toArray()
        .map((r) => JSON.parse(r.data)),
    }
  }
  update(key, input, value) {
    return this.owner.ctx.storage.transactionSync(() => {
      const current = this.read(key)
      const revision = current?.revision ?? 0
      if (input.revision !== revision)
        throw new QualityError("Quality revision conflict", 409)
      if (
        key.startsWith("control:") &&
        current?.state === "withdrawn" &&
        value.state !== "withdrawn"
      )
        throw new QualityError(
          "Withdrawal is permanent; use a new content identity",
          409
        )
      const next = { ...value, revision: revision + 1 }
      this.save(key, next)
      this.audit(input)
      return next
    })
  }
  async command(input) {
    if (input?.action === "status") return this.status()
    if (input?.action === "candidate") {
      const job = this.owner.read("jobs", input.id)
      if (!job?.ready)
        throw new QualityError("Validated candidate missing", 404)
      const object = await this.owner.env.GENERATION_AUDIO.get(job.ready.key)
      if (!object) throw new QualityError("Candidate missing", 404)
      try {
        if (object.size > bounds.packBytes)
          throw new QualityValidationError("Candidate exceeds bounds")
        const body = await object.text()
        if ((await hash(body)) !== job.ready.sha256)
          throw new QualityValidationError("Candidate hash mismatch")
        const pack = JSON.parse(body)
        await validatePack(
          pack,
          { text: job.contract.target },
          job.contract.profile
        )
        return {
          version: 1,
          id: job.id,
          sha256: job.ready.sha256,
          contract: job.contract,
          pack,
          notPublicApproval: true,
        }
      } catch (error) {
        this.flag(job.id, error)
        throw error
      }
    }
    if (input?.action === "candidate-bank") {
      const bank = this.owner.catalog.banks.find((b) => b.id === input.id)
      const profile = this.owner.catalog.profiles.find(
        (p) => p.cueBankId === input.id && p.profileId === bank?.profileId
      )
      if (!bank || !profile) throw new QualityError("Unknown bank", 404)
      const candidate = await this.bankCandidate(bank, profile)
      return {
        version: 1,
        id: bank.id,
        sha256: bank.sha256,
        bank: candidate,
        notPublicApproval: true,
      }
    }
    if (input?.action === "approval") {
      const descriptor = (await this.descriptors()).find(
        (d) => d.scope === input.scope && d.subject === input.subject
      )
      if (
        !descriptor ||
        !["approve", "withdraw"].includes(input.decision) ||
        !isOperationalEvidence(input.record)
      )
        throw new QualityError("Invalid versioned approval")
      if (input.scope === "profile") {
        const profile = this.owner.catalog.profiles.find(
          (p) => p.profileId === input.subject
        )
        const prior = this.read(`profile:${profile.profileId}`)
        if (prior && prior.identity !== canonical(profile))
          throw new QualityError("Changed profile requires a new ID", 409)
      }
      if (descriptor.fingerprint !== input.fingerprint)
        throw new QualityError("Approval identity conflict", 409)
      return this.update(`approval:${input.scope}:${input.subject}`, input, {
        fingerprint: input.fingerprint,
        decision: input.decision,
        record: input.record,
      })
    }
    if (["review", "review-bank"].includes(input?.action)) {
      if (
        input.reviewer !== "Matt" ||
        !["accepted", "rejected"].includes(input.verdict) ||
        !isOperationalEvidence(input.evidence)
      )
        throw new QualityError("Matt listening assertion and evidence required")
      let profile, sha256
      if (input.action === "review") {
        const job = this.owner.read("jobs", input.id)
        if (!job?.ready)
          throw new QualityError("Structurally validated candidate required")
        profile = job.contract.profile
        sha256 = job.ready.sha256
        const current = this.owner.catalog.profiles.find(
          (p) => p.profileId === profile.profileId
        )
        if (canonical(profile) !== canonical(current))
          throw new QualityError("Profile changed", 409)
      } else {
        const bank = this.owner.catalog.banks.find((b) => b.id === input.id)
        profile = this.owner.catalog.profiles.find(
          (p) => p.cueBankId === input.id && p.profileId === bank?.profileId
        )
        if (!bank || !profile) throw new QualityError("Unknown compatible bank")
        sha256 = bank.sha256
        const cues = await this.bankEvidence(bank, profile)
        if (
          !Array.isArray(input.cues) ||
          input.cues.length !== hostedCues.length ||
          input.cues.some(
            (c, i) =>
              c.text !== cues[i].text ||
              c.sha256 !== cues[i].sha256 ||
              !isOperationalEvidence(c.evidence)
          )
        )
          throw new QualityError("Exact nine cue listening records required")
      }
      if (input.sha256 !== sha256)
        throw new QualityError("Listening artifact conflict", 409)
      const profileFingerprint = await hash(canonical(profile))
      const result = this.update(`${input.action}:${input.id}`, input, {
        sha256,
        profileFingerprint,
        reviewer: "Matt",
        verdict: input.verdict,
        evidence: input.evidence,
        ...(input.cues ? { cues: input.cues } : {}),
      })
      if (input.verdict === "rejected") {
        // Rejection is a hold, not deletion of reusable validated bytes.
        const control = this.control(input.id)
        if (control.state !== "withdrawn")
          this.save(`control:${input.id}`, {
            revision: control.revision + 1,
            state: "held",
            evidence: input.evidence,
          })
      }
      return result
    }
    if (
      !["hold", "withdraw", "release"].includes(input?.action) ||
      !isOperationalEvidence(input.evidence)
    )
      throw new QualityError("Invalid quality command")
    if (
      !this.owner.read("jobs", input.id) &&
      !this.owner.catalog.banks.some((b) => b.id === input.id)
    )
      throw new QualityError("Unknown pack or bank", 404)
    if (
      input.action === "release" &&
      (this.read(`review:${input.id}`)?.verdict === "rejected" ||
        this.read(`review-bank:${input.id}`)?.verdict === "rejected")
    )
      throw new QualityError(
        "Rejected listening evidence requires a new accepted review before release",
        409
      )
    return this.update(`control:${input.id}`, input, {
      state:
        input.action === "release"
          ? "active"
          : input.action === "hold"
            ? "held"
            : "withdrawn",
      evidence: input.evidence,
    })
  }
}
