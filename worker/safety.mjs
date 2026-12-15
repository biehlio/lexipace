import { hash, canonical, utterances } from "./content.mjs"

export const safetyDefaults = Object.freeze({
  version: 1,
  paused: true,
  monthlyMicrodollars: 1_000_000,
  storageBytes: 1_073_741_824,
  maxCalls: 2000,
  maxCharacters: 100_000,
  queueLimit: 4,
  sessionJobsPerDay: 4,
  ipJobsPerDay: 8,
  issuesPerHour: 4,
  sessionChangesPerHour: 12,
  globalIssuesPerHour: 32,
  maxSessions: 256,
})
export const periodNow = (now = Date.now()) =>
  new Date(now).toISOString().slice(0, 7)
export const jobStorageReservation = 42_000_000

export class GenerationSafety {
  constructor(owner) {
    this.owner = owner
    owner.sql.exec(
      "CREATE TABLE IF NOT EXISTS safety (id TEXT PRIMARY KEY, data TEXT NOT NULL)"
    )
  }
  get(id, fallback) {
    return this.owner.read("safety", id) ?? fallback
  }
  put(id, value) {
    this.owner.save("safety", id, value)
  }
  period() {
    return periodNow(this.owner.now())
  }
  policy() {
    return this.get("policy", { ...safetyDefaults })
  }
  status() {
    return {
      version: 1,
      policy: this.policy(),
      active: this.owner.active(),
      dispatch: this.owner.sql
        .exec("SELECT clip FROM dispatch_lock WHERE id=1")
        .one().clip,
      accounting: this.get(`period:${this.period()}`, {
        calls: 0,
        characters: 0,
        microdollars: 0,
      }),
      storage: this.get("storage", {
        used: 0,
        reserved: 0,
        inventoried: false,
      }),
      jobs: this.owner.sql
        .exec("SELECT data FROM jobs")
        .toArray()
        .map(({ data }) => {
          const job = JSON.parse(data)
          return {
            ...this.owner.publicStatus(job),
            phase: job.phase,
            epoch: job.epoch,
            dispatches: job.dispatches,
            reservation: job.reservation,
            workflowId: job.workflowId,
          }
        }),
    }
  }
  available() {
    const p = this.policy()
    if (p.paused) return "Generation paused by operator"
    if (p.period !== this.period())
      return "Accounting period requires explicit authorization"
    if (
      !p.price ||
      p.price.verifiedUntil <= this.owner.now() ||
      !Number.isSafeInteger(p.price.perCallMicrodollars) ||
      p.price.perCallMicrodollars < 1 ||
      !Number.isSafeInteger(p.price.perCharacterMicrodollars) ||
      p.price.perCharacterMicrodollars < 1
    )
      return "Pricing or authorization unknown"
    const accounting = this.get(`period:${this.period()}`, {
      calls: 0,
      characters: 0,
      microdollars: 0,
    })
    if (
      accounting.calls > p.maxCalls ||
      accounting.characters > p.maxCharacters ||
      accounting.microdollars > p.monthlyMicrodollars
    )
      return "Reserved TTS exceeds reduced allowance"
    const storage = this.get("storage", { used: 0, reserved: 0 })
    if (!storage.inventoried) return "Managed storage inventory unknown"
    if (storage.used + storage.reserved > p.storageBytes)
      return "Reserved storage exceeds reduced allowance"
    return undefined
  }
  limit(key, limit, window) {
    const bucket = Math.floor(this.owner.now() / window)
    const id = `limit:${key}:${bucket}`
    const count = this.get(id, { count: 0 }).count
    if (count >= limit) throw new Error("Anonymous issuance limit reached")
    this.put(id, { count: count + 1, expires: (bucket + 1) * window })
  }
  prune() {
    const expired = this.owner.sql
      .exec(
        "SELECT id,data FROM safety WHERE id LIKE 'session:%' OR id LIKE 'limit:%'"
      )
      .toArray()
      .filter((row) => JSON.parse(row.data).expires < this.owner.now())
    for (const row of expired)
      this.owner.sql.exec("DELETE FROM safety WHERE id=?", row.id)
  }
  async session(passageId, ip, token, advance = false) {
    const owner = this.owner
    const epoch = owner.quality.epoch()
    const snapshot = canonical(owner.catalog)
    const catalog = await owner.quality.catalog()
    const passage = catalog.passages.find((p) => p.id === passageId)
    if (!passage || !catalog.textApprovals.includes(passageId))
      throw new Error("Unapproved current passage")
    const ipHash = await hash(ip)
    return owner.ctx.storage.transactionSync(() => {
      if (
        epoch !== owner.quality.epoch() ||
        snapshot !== canonical(owner.catalog)
      )
        throw new Error("Text approval changed during issuance")
      const policy = this.policy()
      let session = token && this.get(`session:${token}`)
      if (
        session &&
        (session.ipHash !== ipHash || session.expires < this.owner.now())
      )
        session = undefined
      if (advance && !session) throw new Error("Session required")
      if (
        advance &&
        passageId !== session.current &&
        passageId !== session.next
      )
        throw new Error("Only immediate successor may advance")
      this.limit(`cursor-ip:${ipHash}`, policy.sessionChangesPerHour, 3600_000)
      if (!session) {
        this.prune()
        if (
          this.owner.sql
            .exec(
              "SELECT COUNT(*) AS count FROM safety WHERE id LIKE 'session:%'"
            )
            .one().count >= policy.maxSessions
        )
          throw new Error("Session capacity reached")
        this.limit("issue-global", policy.globalIssuesPerHour, 3600_000)
        this.limit(`issue:${ipHash}`, policy.issuesPerHour, 3600_000)
        token = crypto.randomUUID()
        session = {
          token,
          ipHash,
          revision: 0,
          expires: this.owner.now() + 86400_000,
        }
      }
      this.limit(
        `cursor-session:${token}`,
        policy.sessionChangesPerHour,
        3600_000
      )
      session.current = passageId
      const ordered = owner.catalog.passages.filter(
        (p) => p.catalogId === passage.catalogId
      )
      // Explicit successor wins; otherwise catalog order defines passage order.
      session.next =
        passage.nextPassageId ??
        ordered[ordered.findIndex((p) => p.id === passageId) + 1]?.id ??
        null
      session.revision++
      this.put(`session:${token}`, session)
      return {
        version: 1,
        token,
        current: session.current,
        next: session.next,
        revision: session.revision,
      }
    })
  }
  async admit(passageId, context) {
    const session = context?.token && this.get(`session:${context.token}`)
    if (
      !session ||
      session.expires < this.owner.now() ||
      session.ipHash !== (await hash(context.ip))
    )
      throw new Error("Session required")
    if (
      context.purpose === "lookahead"
        ? passageId !== session.next
        : passageId !== session.current
    )
      throw new Error("Passage outside current/next allowance")
    return session
  }
  assertSession(session) {
    if (!session) return
    const current = this.get(`session:${session.token}`)
    if (
      !current ||
      current.revision !== session.revision ||
      current.expires < this.owner.now()
    )
      throw new Error("Generation cursor changed")
  }
  async configure(input) {
    const old = this.policy()
    const next = { ...old }
    const maxima = {
      monthlyMicrodollars: 1_000_000,
      storageBytes: 1_073_741_824,
      maxCalls: 10_000,
      maxCharacters: 1_000_000,
      queueLimit: 16,
      sessionJobsPerDay: 32,
      ipJobsPerDay: 128,
      issuesPerHour: 128,
      sessionChangesPerHour: 256,
      globalIssuesPerHour: 128,
      maxSessions: 256,
    }
    if (
      Object.keys(input).some(
        (key) =>
          !["command", "price", "period", ...Object.keys(maxima)].includes(key)
      )
    )
      throw new Error("Unknown quota setting")
    for (const [key, max] of Object.entries(maxima))
      if (key in input) {
        if (
          !Number.isSafeInteger(input[key]) ||
          input[key] < 0 ||
          input[key] > max
        )
          throw new Error("Invalid quota")
        next[key] = input[key]
      }
    if ("period" in input) {
      if (input.period !== this.period())
        throw new Error("Only current month can be authorized")
      next.period = input.period
    }
    if ("price" in input) {
      const price = input.price
      if (price === null) next.price = null
      else {
        if (
          !price ||
          !Number.isSafeInteger(price.verifiedUntil) ||
          price.verifiedUntil <= this.owner.now() ||
          price.verifiedUntil > this.owner.now() + 31 * 86400_000 ||
          !Number.isSafeInteger(price.perCallMicrodollars) ||
          price.perCallMicrodollars < 1 ||
          !Number.isSafeInteger(price.perCharacterMicrodollars) ||
          price.perCharacterMicrodollars < 1 ||
          !Array.isArray(price.profiles) ||
          !price.profiles.length
        )
          throw new Error("Unknown pricing")
        const profileHashes = []
        for (const id of price.profiles) {
          const profile = this.owner.catalog.profiles.find(
            (p) => p.profileId === id
          )
          if (!profile) throw new Error("Unknown price profile")
          profileHashes.push(await hash(canonical(profile)))
        }
        next.price = { ...price, profileHashes }
      }
    }
    // Re-read after asynchronous hashing; never overwrite concurrent operator changes.
    if (canonical(old) !== canonical(this.policy()))
      throw new Error("Policy changed")
    this.put("policy", next)
    return this.status()
  }
  reserve(job, profileHash) {
    const reason = this.available()
    if (reason) throw new Error(reason)
    const policy = this.policy()
    if (!policy.price.profileHashes.includes(profileHash))
      throw new Error("Profile price not authorized")
    const items = utterances(job.contract.target)
    const calls = items.length
    const characters = items.reduce((n, item) => n + item.text.length, 0)
    const microdollars =
      calls * policy.price.perCallMicrodollars +
      characters * policy.price.perCharacterMicrodollars
    if (!Number.isSafeInteger(microdollars)) throw new Error("Unbounded price")
    const period = this.period()
    const accounting = this.get(`period:${period}`, {
      calls: 0,
      characters: 0,
      microdollars: 0,
    })
    if (
      accounting.calls + calls > policy.maxCalls ||
      accounting.characters + characters > policy.maxCharacters ||
      accounting.microdollars + microdollars > policy.monthlyMicrodollars
    )
      throw new Error("TTS allowance exhausted")
    const storage = this.get("storage", {
      used: 0,
      reserved: 0,
      inventoried: false,
    })
    if (
      !storage.inventoried ||
      storage.used + storage.reserved + jobStorageReservation >
        policy.storageBytes
    )
      throw new Error("Managed storage allowance exhausted or unknown")
    storage.reserved += jobStorageReservation
    this.put("storage", storage)
    this.put(`period:${period}`, {
      calls: accounting.calls + calls,
      characters: accounting.characters + characters,
      microdollars: accounting.microdollars + microdollars,
    })
    job.reservation = {
      period,
      calls,
      characters,
      microdollars,
      storageBytes: jobStorageReservation,
      profileHash,
      price: canonical(policy.price),
    }
  }
  async inventory(releaseJob) {
    const owner = this.owner
    if (owner.inventoryRunning) throw new Error("Inventory already running")
    owner.inventoryRunning = true
    this.put("storage", {
      ...this.get("storage", { used: 0, reserved: 0 }),
      inventoried: false,
    })
    try {
      let cursor,
        used = 0,
        count = 0
      do {
        const page = await owner.audioBucket.list({
          limit: 1000,
          ...(cursor ? { cursor } : {}),
        })
        for (const object of page.objects) {
          used += object.size
          count++
        }
        if (count > 10_000)
          throw new Error("Inventory exceeds pilot object bound")
        cursor = page.truncated ? page.cursor : undefined
      } while (cursor)
      owner.ctx.storage.transactionSync(() => {
        const storage = this.get("storage", { used: 0, reserved: 0 })
        if (releaseJob) {
          const job = owner.read("jobs", releaseJob)
          storage.reserved -= job.reservation.storageBytes
          job.reservation.storageBytes = 0
          owner.save("jobs", releaseJob, job)
        }
        this.put("storage", { ...storage, used, inventoried: true })
      })
      return { used, count }
    } finally {
      owner.inventoryRunning = false
    }
  }
  chargeIssuance(session) {
    if (!session) return
    const p = this.policy()
    this.limit(`job-ip:${session.ipHash}`, p.ipJobsPerDay, 86400_000)
    this.limit(`job-session:${session.token}`, p.sessionJobsPerDay, 86400_000)
  }
}
