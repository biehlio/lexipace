import assert from "node:assert/strict"
import { test } from "node:test"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { releaseInventory } from "../scripts/lib/cloudflare-release-audit.mjs"

async function project(run) {
  const root = mkdtempSync(join(tmpdir(), "release-audit-"))
  for (const dir of [
    ".open-next/assets",
    ".release/bundle",
    "worker",
    "lib",
    "public",
    "release-inputs/r2",
  ])
    mkdirSync(join(root, dir), { recursive: true })
  for (const path of [
    ".open-next/worker.js",
    ".release/bundle/entry.js",
    "worker/entry.mjs",
    "package.json",
    "package-lock.json",
    "open-next.config.ts",
  ])
    writeFileSync(join(root, path), "{}")
  writeFileSync(
    join(root, "wrangler.jsonc"),
    JSON.stringify({
      main: "worker/entry.mjs",
      assets: { directory: ".open-next/assets" },
    })
  )
  writeFileSync(
    join(root, "release-inputs/promotion.json"),
    JSON.stringify({
      version: 1,
      objects: [],
      approvals: [],
      quality: [],
      catalog: { passages: [], profiles: [], banks: [] },
    })
  )
  try {
    return await run(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test("release inventory binds exact final bytes and detects newly added deploy inputs", async () => {
  await project(async (root) => {
    const before = await releaseInventory(root)
    writeFileSync(join(root, ".open-next/assets/extra.txt"), "changed")
    const after = await releaseInventory(root)
    assert.notEqual(before.sha256, after.sha256)
    assert.ok(
      after.files.some((file) => file.path === ".open-next/assets/extra.txt")
    )
  })
})

test("final artifacts reject renamed audio, secret values, fixture markers and symlinks", async () => {
  const { symlinkSync, renameSync } = await import("node:fs")
  for (const payload of [
    "RIFF0000WAVEdata",
    'const key = "sk-or-v1-1234567890abcdef1234567890"',
    "fixture-preexisting",
    '"GENERATION_OPERATOR_TOKEN": "0123456789abcdef0123456789abcdef"',
  ]) {
    await project(async (root) => {
      writeFileSync(join(root, ".open-next/assets/leak.txt"), payload)
      await assert.rejects(
        releaseInventory(root),
        /Unapproved audio|Secret or provider fixture/
      )
    })
  }
  await project(async (root) => {
    writeFileSync(
      join(root, ".release/bundle/entry.js.map"),
      "fixture-preexisting"
    )
    await assert.rejects(releaseInventory(root), /Secret or provider fixture/)
  })
  await project(async (root) => {
    symlinkSync(
      join(root, "package.json"),
      join(root, ".open-next/assets/link")
    )
    await assert.rejects(releaseInventory(root), /Symlink/)
  })
  await project(async (root) => {
    renameSync(
      join(root, "release-inputs"),
      join(root, "release-inputs-original")
    )
    symlinkSync(
      join(root, "release-inputs-original"),
      join(root, "release-inputs")
    )
    await assert.rejects(releaseInventory(root), /Symlink/)
  })
  await project(async (root) => {
    mkdirSync(join(root, ".open-next/staging"))
    writeFileSync(join(root, ".open-next/staging/innocent.json"), "{}")
    await assert.rejects(releaseInventory(root), /Forbidden release path/)
  })
})

test("launch assertions require exact action, revision, artifact digest, main and a valid UTC window", async () => {
  const { verifyLaunchApproval } =
    await import("../scripts/lib/cloudflare-release-audit.mjs")
  const approval = {
    version: 1,
    approver: "Matt",
    action: "deploy",
    environment: "production",
    branch: "main",
    revision: "a".repeat(40),
    inputsSha256: "b".repeat(64),
    evidence: "Synthetic test assertion only, NOT authorization",
    issuedAt: "2026-12-15T10:00:00Z",
    expiresAt: "2026-12-15T11:00:00Z",
    gitBuildSettingsEvidence: "Synthetic provider configuration evidence only",
  }
  const context = {
    branch: "main",
    revision: approval.revision,
    inputsSha256: approval.inputsSha256,
    now: Date.parse("2026-12-15T10:30:00Z"),
  }
  verifyLaunchApproval(approval, context)
  // Launch assertions intentionally do not inherit the operational storage bound.
  verifyLaunchApproval({ ...approval, evidence: "x".repeat(2001) }, context)
  for (const patch of [
    { action: "preview" },
    { environment: "test" },
    { revision: "c".repeat(40) },
    { inputsSha256: "c".repeat(64) },
    { branch: "other" },
    { evidence: "" },
    { issuedAt: "2026-12-15T10:31:00Z" },
    { expiresAt: "2026-12-15T10:30:00Z" },
    { issuedAt: "not a time" },
    { issuedAt: "2026-02-30T10:00:00Z" },
  ])
    assert.throws(() =>
      verifyLaunchApproval({ ...approval, ...patch }, context)
    )
  assert.throws(() => verifyLaunchApproval(undefined, context))
  assert.throws(() =>
    verifyLaunchApproval(approval, { ...context, branch: "other" })
  )
  verifyLaunchApproval(
    { ...approval, gitBuildSettingsEvidence: "x".repeat(2001) },
    {
      ...context,
      provider: {
        branch: "main",
        revision: approval.revision,
        buildId: "fake-build",
      },
    }
  )
  assert.throws(() =>
    verifyLaunchApproval(approval, {
      ...context,
      provider: {
        branch: "other",
        revision: approval.revision,
        buildId: "fake-build",
      },
    })
  )
  assert.throws(() =>
    verifyLaunchApproval(approval, {
      ...context,
      provider: {
        branch: "main",
        revision: "different",
        buildId: "fake-build",
      },
    })
  )
})

async function syntheticPromotion(root, voice = "af_bella") {
  const { hash, canonical, contentIdentity, waveFromPcm, validatorVersion } =
    await import("../worker/content.mjs")
  const { hostedCues } = await import("../lib/practice/voice.ts")
  const { wordIndex } = await import("../lib/practice/word-index.ts")
  const { requiredRecordings } =
    await import("../lib/practice/prepared-audio-pack.ts")
  const profile = {
    voice,
    profileId: "release-test-profile",
    cueBankId: "release-test-bank",
    provider: "openrouter/deepinfra/us",
    model: "hexgrad/kokoro-82m",
    settings: { speed: 1, format: "pcm_s16le", sampleRate: 24000, channels: 1 },
  }
  const passage = {
    id: "release-test-passage",
    catalogId: "release-test-catalog",
    text: "Go go.",
    source: { sha256: "a".repeat(64) },
  }
  const pcm = Buffer.alloc(4800)
  for (let i = 0; i < pcm.length / 2; i++)
    pcm.writeInt16LE(Math.round(1000 * Math.sin(i / 20)), i * 2)
  const bytes = waveFromPcm(pcm, {
    encoding: "pcm_s16le",
    sampleRate: 24000,
    channels: 1,
  })
  const clip = { audio: bytes.toString("base64"), sha256: await hash(bytes) }
  const cues = hostedCues.map((text) => ({ text, ...clip }))
  const bankBody = JSON.stringify({
    version: 1,
    voice: profile.voice,
    profileId: profile.profileId,
    cueBankId: profile.cueBankId,
    cues,
  })
  const bank = {
    id: profile.cueBankId,
    profileId: profile.profileId,
    sha256: await hash(bankBody),
    qualified: true,
    held: false,
  }
  const packBody = JSON.stringify({
    version: 3,
    voice: profile.voice,
    profileId: profile.profileId,
    cueBankId: profile.cueBankId,
    target: passage.text,
    words: wordIndex(passage.text),
    clips: Object.fromEntries(
      [...requiredRecordings(passage.text, wordIndex(passage.text), 3)].map(
        ([key]) => [key, clip]
      )
    ),
  })
  const { id } = await contentIdentity(passage, profile, bank)
  const objects = [
    {
      kind: "bank",
      id: bank.id,
      profileId: profile.profileId,
      path: "release-inputs/r2/bank.json",
      key: `banks/${bank.id}.json`,
      sha256: bank.sha256,
    },
    {
      kind: "pack",
      id,
      profileId: profile.profileId,
      passageId: passage.id,
      path: "release-inputs/r2/pack.json",
      key: `assets/${id}/${await hash(packBody)}.json`,
      sha256: await hash(packBody),
    },
  ]
  const record =
    "Synthetic software assertion only; NOT real listening, rights or promotion"
  const approvals = await Promise.all(
    [
      ["text", passage.id, passage],
      ["profile", profile.profileId, profile],
      [
        "publication",
        `${passage.id}/${profile.profileId}`,
        { passage, profile },
      ],
      [
        "bank",
        bank.id,
        {
          id: bank.id,
          profileId: bank.profileId,
          sha256: bank.sha256,
          profile,
        },
      ],
    ].map(async ([scope, subject, identity]) => ({
      scope,
      subject,
      fingerprint: await hash(canonical(identity)),
      revision: 1,
      approved: true,
      record,
    }))
  )
  const quality = await Promise.all(
    objects.map(async (object) => ({
      id: object.id,
      sha256: object.sha256,
      profileSha256: await hash(canonical(profile)),
      validated: true,
      validatorVersion,
      qualified: true,
      control: { revision: 0, state: "active" },
      review: {
        reviewer: "Matt",
        verdict: "accepted",
        sha256: object.sha256,
        evidence: record,
        ...(object.kind === "bank"
          ? {
              cues: cues.map(({ text, sha256 }) => ({
                text,
                sha256,
                evidence: record,
              })),
            }
          : {}),
      },
      rightsRecord: record,
      promotionRecord: record,
    }))
  )
  writeFileSync(join(root, objects[0].path), bankBody)
  writeFileSync(join(root, objects[1].path), packBody)
  return {
    version: 1,
    catalog: { passages: [passage], profiles: [profile], banks: [bank] },
    objects,
    approvals,
    quality,
  }
}

test("explicit promotion validates complete synthetic pack/bank, exact independent approvals and current quality state", async () => {
  const { auditPromotion } =
    await import("../scripts/lib/cloudflare-release-audit.mjs")
  await project(async (root) => {
    const manifest = await syntheticPromotion(root)
    assert.equal(await auditPromotion(root, manifest), 2)
    for (const mutate of [
      (m) => {
        m.approvals[0].approved = false
      },
      (m) => {
        m.approvals[1].fingerprint = "b".repeat(64)
      },
      (m) => {
        m.catalog.passages[0].text = "Different exact text."
      },
      (m) => {
        m.catalog.profiles[0].voice = "bm_george"
      },
      (m) => {
        m.catalog.banks[0].qualified = false
      },
      (m) => {
        m.objects[1].sha256 = "c".repeat(64)
      },
      (m) => {
        m.objects[1].id = "d".repeat(64)
      },
      (m) => {
        m.objects[1].path = "release-inputs/r2/../private.json"
      },
      (m) => {
        m.objects[1].key = "staging/unapproved.json"
      },
      (m) => {
        m.quality[1].control.state = "held"
      },
      (m) => {
        m.quality[0].control.state = "withdrawn"
      },
      (m) => {
        m.quality[1].profileSha256 = "e".repeat(64)
      },
      (m) => {
        m.quality[1].validated = false
      },
      (m) => {
        m.quality[1].rightsRecord = ""
      },
      (m) => {
        m.quality[1].promotionRecord = ""
      },
      (m) => {
        m.quality[0].review.cues[0].sha256 = "f".repeat(64)
      },
    ]) {
      const changed = structuredClone(manifest)
      mutate(changed)
      await assert.rejects(auditPromotion(root, changed))
    }
    const unapprovedVoice = await syntheticPromotion(root, "af_heart")
    await assert.rejects(auditPromotion(root, unapprovedVoice), /voice/)
    writeFileSync(join(root, "release-inputs/r2/extra.json"), "{}")
    await assert.rejects(auditPromotion(root, manifest), /inventory mismatch/)
  })
})

test("promotion operational evidence accepts 2000 raw characters and rejects oversized or insubstantial records", async () => {
  const { auditPromotion } =
    await import("../scripts/lib/cloudflare-release-audit.mjs")
  await project(async (root) => {
    const manifest = await syntheticPromotion(root)
    const fields = [
      ...manifest.approvals.map((_, i) => ["approvals", i, "record"]),
      ...manifest.quality.flatMap((state, i) => [
        ["quality", i, "rightsRecord"],
        ["quality", i, "promotionRecord"],
        ["quality", i, "review", "evidence"],
        ...(state.review.cues ?? []).map((_, j) => [
          "quality",
          i,
          "review",
          "cues",
          j,
          "evidence",
        ]),
      ]),
    ]
    for (const path of fields) {
      for (const [value, accepted] of [
        ["x".repeat(2000), true],
        [" 12345678 ", true],
        [" 1234567 ", false],
        ["x".repeat(2001), false],
        [` ${"x".repeat(1999)} `, false],
        ["   short   ", false],
        ["        ", false],
        [null, false],
      ]) {
        const changed = structuredClone(manifest)
        const parent = path
          .slice(0, -1)
          .reduce((record, key) => record[key], changed)
        parent[path.at(-1)] = value
        if (accepted) assert.equal(await auditPromotion(root, changed), 2)
        else
          await assert.rejects(
            auditPromotion(root, changed),
            undefined,
            path.join(".")
          )
      }
    }
  })
})
