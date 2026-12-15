import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import {
  canonical,
  hash,
  contentIdentity,
  validatePack,
  validateBank,
  validatorVersion,
} from "../../worker/content.mjs"
import { openRouterSpeechRequest } from "../../worker/provider.mjs"
import { isVoice } from "../../lib/practice/voice.ts"
import { isOperationalEvidence } from "../../lib/operational-evidence.mjs"

const forbiddenPath =
  /(?:^|\/)(?:\.env[^/]*|\.dev\.vars[^/]*|\.private-audio|tests?|fixtures?|staging|responses)(?:\/|$)|\.lexipace-audio\.json$|\.(?:pem|key|wav|mp3|ogg|zip|gz)$/i
const forbiddenContent =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:sk-or-v1-|sk_live_)[A-Za-z0-9_-]{16,}|(?:OPENROUTER_API_KEY|CLOUDFLARE_API_TOKEN|GENERATION_OPERATOR_TOKEN)["']?\s*[=:]\s*["'][^"']{16,}["']|synthetic-shared-generation-v1|deterministic-tone-not-speech|seed-qualification|fixture-preexisting|Synthetic preexisting fixture assertion|tests\/fixtures\/generation-worker/
function requireValue(condition, message) {
  if (!condition) throw new Error(message)
}
function checkedPath(root, path) {
  const parts = path.split("/")
  requireValue(
    parts.every((part) => part && part !== "." && part !== "..") &&
      !forbiddenPath.test(path),
    `Forbidden release path: ${path}`
  )
  let full = root
  for (const part of parts) {
    full = join(full, part)
    requireValue(
      !lstatSync(full).isSymbolicLink(),
      `Symlink in release input: ${path}`
    )
  }
  return full
}
function read(root, path) {
  const full = checkedPath(root, path)
  requireValue(
    lstatSync(full).isFile(),
    `Regular release file required: ${path}`
  )
  return readFileSync(full)
}
function paths(root, dir) {
  if (dir === "release-inputs/r2" && !existsSync(join(root, dir))) return []
  requireValue(
    lstatSync(checkedPath(root, dir)).isDirectory(),
    `Regular directory required: ${dir}`
  )
  return readdirSync(join(root, dir))
    .sort()
    .flatMap((name) => {
      const path = `${dir}/${name}`
      requireValue(!forbiddenPath.test(path), `Forbidden release path: ${path}`)
      const stat = lstatSync(join(root, path))
      requireValue(!stat.isSymbolicLink(), `Symlink in release input: ${path}`)
      return stat.isDirectory() ? paths(root, path) : [path]
    })
}
function inspect(bytes, path, audio = false) {
  const text = bytes.toString("utf8")
  requireValue(
    !forbiddenContent.test(text),
    `Secret or provider fixture in release input: ${path}`
  )
  if (!audio)
    requireValue(
      !/RIFF[\s\S]{4}WAVE|^fLaC|^OggS|^ID3|UklGR[A-Za-z0-9+/]{6}XQVZF|"audio"\s*:\s*"[A-Za-z0-9+/=]{40,}"/.test(
        text
      ),
      `Unapproved audio in release artifact: ${path}`
    )
}
// Launch assertions have their own substantive-record and dated authorization policy.
const launchEvidence = (value) =>
  typeof value === "string" && value.trim().length >= 8

// Snapshot records are reviewed maintainer assertions, not signatures or listening proof.
export async function auditPromotion(root, manifest) {
  requireValue(
    manifest.version === 1 &&
      Array.isArray(manifest.objects) &&
      Array.isArray(manifest.approvals) &&
      Array.isArray(manifest.quality),
    "Invalid promotion manifest"
  )
  const { passages, profiles, banks } = manifest.catalog
  requireValue(
    [passages, profiles, banks].every(Array.isArray),
    "Missing exact catalog snapshot"
  )
  const actual = paths(root, "release-inputs/r2")
  const expected = manifest.objects.map((object) => object.path).sort()
  requireValue(
    new Set(expected).size === expected.length &&
      canonical(actual) === canonical(expected),
    "R2 promotion inventory mismatch"
  )
  const keys = new Set()
  async function approval(scope, subject, identity) {
    const fingerprint = await hash(canonical(identity))
    const matches = manifest.approvals.filter(
      (record) => record.scope === scope && record.subject === subject
    )
    requireValue(
      matches.length === 1 &&
        matches[0].fingerprint === fingerprint &&
        matches[0].approved === true &&
        Number.isInteger(matches[0].revision) &&
        matches[0].revision >= 0 &&
        isOperationalEvidence(matches[0].record),
      `Missing exact ${scope} approval: ${subject}`
    )
  }
  for (const object of manifest.objects) {
    requireValue(
      typeof object.path === "string" &&
        /^release-inputs\/r2\/[a-zA-Z0-9/_-]+\.json$/.test(object.path) &&
        !object.path.split("/").includes(".."),
      "Invalid promotion path"
    )
    requireValue(
      typeof object.key === "string" &&
        /^(?:assets\/[a-f0-9]{64}\/[a-f0-9]{64}|banks\/[a-zA-Z0-9_-]+)\.json$/.test(
          object.key
        ) &&
        !keys.has(object.key),
      "Invalid or duplicate promotion key"
    )
    keys.add(object.key)
    const profile = profiles.find(
      (value) => value.profileId === object.profileId
    )
    requireValue(profile, "Missing exact profile")
    requireValue(isVoice(profile.voice), "Unapproved release voice")
    openRouterSpeechRequest("Profile audit", profile)
    const profileSha256 = await hash(canonical(profile))
    const bank = banks.find(
      (value) =>
        value.id === profile.cueBankId && value.profileId === profile.profileId
    )
    requireValue(
      bank && bank.qualified === true && !bank.held,
      "Unqualified or held bank"
    )
    await approval("profile", profile.profileId, profile)
    await approval("bank", bank.id, {
      id: bank.id,
      profileId: bank.profileId,
      sha256: bank.sha256,
      profile,
    })
    const bytes = read(root, object.path)
    inspect(bytes, object.path, true)
    requireValue(
      (await hash(bytes)) === object.sha256,
      "Promotion byte checksum mismatch"
    )
    if (object.kind === "pack") {
      const passage = passages.find((value) => value.id === object.passageId)
      requireValue(passage, "Missing exact passage")
      const identity = await contentIdentity(passage, profile, bank)
      requireValue(
        identity.id === object.id &&
          object.key === `assets/${object.id}/${object.sha256}.json`,
        "Promotion content identity mismatch"
      )
      requireValue(
        manifest.objects.some(
          (entry) =>
            entry.kind === "bank" &&
            entry.id === bank.id &&
            entry.sha256 === bank.sha256 &&
            entry.profileId === profile.profileId
        ),
        "Matching bank must be an explicit promotion input"
      )
      await approval("text", passage.id, passage)
      await approval("publication", `${passage.id}/${profile.profileId}`, {
        passage,
        profile,
      })
      const validated = await validatePack(JSON.parse(bytes), passage, profile)
      requireValue(
        validated.sha256 === object.sha256,
        "Pack must use canonical validated bytes"
      )
    } else {
      requireValue(
        object.kind === "bank" &&
          object.id === bank.id &&
          object.key === `banks/${bank.id}.json`,
        "Promotion bank identity mismatch"
      )
      await validateBank(bytes.toString("utf8"), bank, profile)
    }
    const states = manifest.quality.filter((value) => value.id === object.id)
    const state = states[0]
    requireValue(
      states.length === 1 &&
        state.sha256 === object.sha256 &&
        state.profileSha256 === profileSha256 &&
        state.validated === true &&
        state.validatorVersion === validatorVersion &&
        state.qualified === true &&
        state.control?.state === "active" &&
        Number.isInteger(state.control.revision) &&
        state.control.revision >= 0,
      "Missing exact active quality snapshot"
    )
    requireValue(
      state.review?.reviewer === "Matt" &&
        state.review.verdict === "accepted" &&
        state.review.sha256 === object.sha256 &&
        isOperationalEvidence(state.review.evidence) &&
        isOperationalEvidence(state.rightsRecord) &&
        isOperationalEvidence(state.promotionRecord),
      "Missing independent listening/rights/promotion evidence"
    )
    if (object.kind === "bank") {
      const cues = JSON.parse(bytes).cues
      requireValue(
        Array.isArray(state.review.cues) &&
          state.review.cues.length === 9 &&
          cues.every(
            (cue, i) =>
              state.review.cues[i].text === cue.text &&
              state.review.cues[i].sha256 === cue.sha256 &&
              isOperationalEvidence(state.review.cues[i].evidence)
          ),
        "Missing exact nine-cue listening evidence"
      )
    }
  }
  return manifest.objects.length
}

export async function releaseInventory(root) {
  const manifestBytes = read(root, "release-inputs/promotion.json")
  const manifest = JSON.parse(manifestBytes)
  await auditPromotion(root, manifest)
  const files = []
  const inputs = [
    "wrangler.jsonc",
    "package.json",
    "package-lock.json",
    "open-next.config.ts",
    "release-inputs/promotion.json",
    ...paths(root, "worker"),
    ...paths(root, "lib"),
    ...paths(root, "public"),
    ...paths(root, ".open-next"),
    ...paths(root, ".release/bundle"),
    ...paths(root, "release-inputs/r2"),
  ].sort()
  for (const path of inputs) {
    const bytes = read(root, path)
    inspect(bytes, path, path.startsWith("release-inputs/r2/"))
    files.push({ path, bytes: bytes.length, sha256: await hash(bytes) })
  }
  requireValue(
    files.some((file) => file.path === ".open-next/worker.js"),
    "Adapter build missing"
  )
  const bundle = files.filter(
    (file) =>
      file.path.startsWith(".release/bundle/") &&
      /\.(?:js|mjs|wasm|bin)$/.test(file.path)
  )
  const bundleModuleBytes = bundle.reduce((sum, file) => sum + file.bytes, 0)
  requireValue(
    bundle.length > 0 && bundleModuleBytes <= 10_000_000,
    "Conservative 10 MB release module policy exceeded or bundle missing"
  )
  const assets = files.filter((file) =>
    file.path.startsWith(".open-next/assets/")
  )
  requireValue(
    assets.length <= 100000 &&
      assets.every((file) => file.bytes <= 25 * 1024 * 1024),
    "Paid static asset limits exceeded"
  )
  return {
    version: 1,
    sha256: await hash(canonical(files)),
    files,
    promotionObjects: manifest.objects.length,
    bundleModuleBytes,
  }
}

export function verifyLaunchApproval(
  approval,
  { revision, inputsSha256, branch, now = Date.now(), provider }
) {
  requireValue(branch === "main", "Production release requires main")
  if (provider)
    requireValue(
      provider.branch === "main" &&
        provider.revision === revision &&
        launchEvidence(approval?.gitBuildSettingsEvidence) &&
        provider.buildId,
      "Missing exact Workers Git main build evidence"
    )
  requireValue(
    approval?.version === 1 &&
      approval.approver === "Matt" &&
      approval.action === "deploy" &&
      approval.environment === "production" &&
      approval.branch === "main" &&
      approval.revision === revision &&
      /^[a-f0-9]{40}$/.test(revision) &&
      approval.inputsSha256 === inputsSha256 &&
      /^[a-f0-9]{64}$/.test(inputsSha256) &&
      launchEvidence(approval.evidence),
    "Missing exact release approval"
  )
  const utc = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/
  const start = Date.parse(approval.issuedAt),
    end = Date.parse(approval.expiresAt)
  requireValue(
    utc.test(approval.issuedAt) &&
      utc.test(approval.expiresAt) &&
      Number.isFinite(start) &&
      Number.isFinite(end) &&
      new Date(start).toISOString().replace(".000Z", "Z") ===
        approval.issuedAt.replace(".000Z", "Z") &&
      new Date(end).toISOString().replace(".000Z", "Z") ===
        approval.expiresAt.replace(".000Z", "Z") &&
      start <= now &&
      now < end &&
      end > start,
    "Release approval expired or invalid"
  )
}

export function assertNoLocalSecrets(root) {
  // Check names only: never open local credential files, including ignored ones.
  if (existsSync(join(root, ".release")))
    requireValue(
      lstatSync(join(root, ".release")).isDirectory() &&
        !lstatSync(join(root, ".release")).isSymbolicLink(),
      "Regular release evidence directory required"
    )
  requireValue(
    !readdirSync(root).some((name) => /^\.env|^\.dev\.vars/.test(name)),
    "Release requires a credential-file-free checkout"
  )
  requireValue(
    !existsSync(join(root, "wrangler.toml")) &&
      !existsSync(join(root, "wrangler.json")),
    "Ambiguous Wrangler configuration"
  )
}
