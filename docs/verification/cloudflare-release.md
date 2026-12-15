# Cloudflare Git release gate — #20 under #17

## Boundary and current status

**Tooling/configuration only; no launch approval.** Started from combined
`827db6d13c8243442503d01e51f36f5f089cc80c` on `hosted-generation/issue-20`.
`cloudflare` remains `d52be58ee0105472187672c287abba1f072695fe`. No merge to
that branch, push, Cloudflare Git connection, billing, provisioning, remote
binding, upload, DNS or public promotion was performed. No credentials, `.env`
or private recordings were opened. Tests use generated non-speech PCM/local
emulators, not paid inference. The production catalog/approvals remain empty,
bot verification closed, and `paidSpeech` unconditionally throws; no environment
variable enables it. #21 account/release and #27 real rights/listening remain
separate, uncompleted gates. This does not accept or close #24–26.

Owner's “Continue without playback acceptance” authorized tooling, **not bypassing
playback**. The prior real-clock freeze is recorded in
[combined integration](hosted-generation-integration.md). Unexpectedly, the first
real #20 release-flow invocation observed the unchanged clock advancing, then
passed every unchanged playback group. No host/audio-service/browser-flag or
assertion change was made. The reason for the environment's recovery is unknown;
prior failures are not retroactively passes. See local evidence below. Independent
review and acceptance remain required.

## Reproduce without publishing

Use **Node 24** (observed 24.10.0 / npm 11.6.1), `npm ci`, then install the locked
Playwright browser with `npx --no-install playwright-core install chromium`
(or use installed desktop Chrome via `PRACTICE_BROWSER_CHANNEL=chrome`). Linux
needs the corresponding Playwright system dependencies:
`npx --no-install playwright-core install --with-deps chromium`.
Do not put private packs, `.env*` or `.dev.vars*` into this checkout. The release
preflight checks filenames without reading credential files and refuses them.

- `node --test tests/cloudflare-release*.test.mjs`: deterministic orchestration
  and filesystem/strict-content audit tests. Successful orchestration uses only a
  **recording fake deploy subprocess**. A deliberately executed
  `node -e 'process.exit(23)'` replaces a required check and proves the fake
  deploy is never called. Every required failure position, signal/spawn error,
  selector sanitization and CLI bypass-argument rejection is covered.
- `npm run audit:release`: after an adapter build and the local bundle dry-run,
  audit all exact inputs and write ignored `.release/verified-inputs.json`.
  This is an inventory receipt, **not proof tests ran or a launch approval**.
- `npm run release:cloudflare`: the **real production-capable command**. It has
  no skip flags, alternate command arguments, environment skip switches or
  deploy-only path. Do not run it with a real launch record in ordinary CI or
  this task. With today's missing record it fails closed; it does not provision
  or upload as part of verification. Never supply a production record for a test.

The fixed sequential flow is:

1. Credential-free/config/Node preflight; clear only the previous local dry-run
   bundle and inventory, **never create/delete a launch approval**.
2. `npm run lint`, `npm run typecheck`, `npm test`.
3. `npm run build:worker` (OpenNext + Next + intermediate/final privacy audits),
   then independent `npm run check:private-audio`.
4. Locked `node_modules/.bin/wrangler deploy --dry-run --outdir .release/bundle
--config wrangler.jsonc`: **local bundling only**, no credentials forwarded,
   no upload. Audit/inventory the resulting bundle, source maps and full adapter
   tree, public assets, Worker/library sources, fixed config/lockfile and explicit
   R2 inputs; write exact SHA-256 receipt.
5. Real app-free WebAudio clock/natural-`onended` preflight. A failure stops here;
   do not wastefully run known-red broad playback suites or change assertions.
6. Unchanged `npm run test:worker` (**all four suites**),
   `npm run test:generation` (**all 48 subprocess groups**, including durable
   restart/crash, unknown paid outcome, quotas, recovery, quality, voice/bank,
   approval, ready/delivery and real browser scenarios), and
   `npm run test:partial` (**both original reader and combined browser suites**).
7. Independent privacy audit; recompute the file inventory and reject
   changed, removed or **new/untracked deploy inputs** observed by that comparison.
   Require clean Git,
   main/exact revision, current scoped launch assertion and the closed
   production narration policy.
8. Only then: locked `node_modules/.bin/wrangler deploy --config wrangler.jsonc`.
   **This actual deployment has NOT been executed.** Normal Wrangler rereads and
   rebundles source/config/adapter inputs with the locked tooling; no unsupported
   `--no-bundle` or separate unverified build hook is used.

Receipts are **point-in-time sequential file inventories**, not an atomic
filesystem snapshot or deployment-byte attestation. The final comparison detects
changes visible at each file's read; files changed after their final read are not
continuously guarded, including during Wrangler's later reread/rebundle. Use an
**isolated, non-mutating trusted release workspace**: no concurrent edits,
generators, dependency updates or other input writers throughout verification,
authorization and deployment (apart from the runner's prescribed build outputs).
The tooling does not provide a filesystem lock or snapshot guarantee.

The runner forwards only OS/browser-selection/build-metadata essentials to
verification children; it does not forward test filters (`TEST_PATTERN`,
`READER_*`, `GENERATION_*`), external practice URLs/packs, paid credentials or
Node preload options. Only the final real deploy child can receive
`CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID`. Local runtime tools still require
a trusted host; this is not a sandbox against a malicious checkout, dependency,
process environment or credential store. Do not run local emulators with account
credentials or unrelated secret files. Production interlocks remain unchanged.

## Cloudflare Git settings — human-only #21 work, NOT configured here

Workers Builds owns automatic deployment from **biehlio/lexipace, production
branch `main`**, root `/`. Preserve `.github/workflows/verify.yml` as independent
GitHub verification, **not a competing deployer**. A future authorized operator
must inspect/preserve existing account/DNS/services and configure:

| Setting                | Required value / evidence                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------ |
| Node                   | Pin 24.10.0 (not an automatic runtime/tool upgrade); use committed npm lockfile                              |
| Build command          | `npm ci && npx --no-install playwright-core install --with-deps chromium`                                    |
| Deploy command         | `npm run release:cloudflare` — NOT raw Wrangler/OpenNext deploy                                              |
| Preview triggers       | Disabled; no alternate preview/version upload command is authorized                                          |
| Build metadata         | Capture `WORKERS_CI`, `WORKERS_CI_BRANCH`, `WORKERS_CI_COMMIT_SHA`, `WORKERS_CI_BUILD_UUID`                  |
| Branch/config evidence | Retain provider settings showing repository/main, command strings, pinned runtime and disabled previews      |
| Authorization input    | Separately reviewed exact ignored launch assertion; secure delivery into that build remains #21 account work |

Workers' documented metadata allows detached checkouts only when branch is main,
commit equals Git HEAD, build ID exists, and the assertion references reviewed
Git-build settings. A named local branch must itself be main. Metadata is
**overridable** per provider docs, not authentication; the maintainer/provider
settings are the trust boundary, not an arbitrary local environment assertion.
No Pages variables are guessed. Local unit fixtures of metadata are not
provider-side proof. Retain actual provider logs showing checks and hashes in the
**same build**, stopped publication on an intentionally failed check, and exact
successful authorized version/deployment ID. None of that account evidence exists
here. Build timeout is 20 minutes: local success does not prove provider timing;
if it cannot fit, stop and obtain an approved design, never remove checks or rely
on a racing GitHub job.

### Exact launch assertion

The fixed ignored `.release/launch-approval.json` must contain `version: 1`,
`approver: "Matt"`, `action: "deploy"`, `environment: "production"`,
`branch: "main"`, exact 40-character Git `revision`, exact receipt
`inputsSha256`, substantive `evidence`, and UTC `issuedAt`/`expiresAt` spanning
the current time. Provider builds additionally need substantive
`gitBuildSettingsEvidence`. Approval binds revision + exact file inventory +
action + environment, not a boolean/env switch; expired/stale/missing records
fail at authorization time. Expiry is checked then, not continuously during the
subsequent deploy; it is not an ongoing authorization lock. Launch evidence uses
its own substantive dated-record policy, not the operational record-size bound
below. Tools **never generate this assertion**, print its full contents or ship
it. It is an explicit reviewed maintainer assertion, not a signature, legal
clearance, proof of listening, or billing approval. The digest excludes the
assertion itself and volatile timestamps. No usable production assertion is
included. A separately authorized human must decide delivery/expiry/review for
an actual build; generating one in tests or setting an env flag is not that gate.

## Artifact and explicit R2 promotion audit

`release-inputs/promotion.json` is a versioned **empty production manifest**.
Ignored `release-inputs/r2/` is the ONLY explicit future promotion-input directory;
no upload/promotion command is supplied. `auditPromotion` supports meaningful
nonempty **synthetic temporary** manifests now; normal production authorization
additionally rejects every nonempty narration promotion pending #27/#21. Merely
listing an audio filename never grants publication.

The exact manifest has `catalog: {passages, profiles, banks}`, `objects`,
`approvals`, `quality` and `version: 1`. Each object records `path`, R2 `key`,
`kind: pack|bank`, `id`, `profileId`, `sha256` (and `passageId` for packs).
Inventory must match **exactly**, including duplicates/extra files. Paths are
bounded under that directory, with no traversal/symlinks/private/staging inputs.
Keys reuse production `assets/<content-id>/<pack-hash>.json` and
`banks/<bank-id>.json`; matching bank bytes must be explicit inputs for a pack.

Validation recomputes #26 `canonical`/`hash` approval fingerprints separately for
exact text, full provider/model/voice/render profile, publication passage+profile,
and bank+full-profile+checksum. Each approval needs its matching scope/subject,
`approved: true`, revision and substantive review `record`. It recomputes
`contentIdentity`, validates provider routing/format with
`openRouterSpeechRequest` (no request sent), and reuses strict `validatePack` /
`validateBank`: exact text/offsets/coverage, all nine ordered cues, canonical
base64, WAV semantics/non-silence/plausibility, byte bounds and clip hashes.
Pack hashes must match the validator's canonical output, not just filenames.

Each object's separate quality snapshot requires exact id/hash/full-profile hash,
`validated: true`, current `validatorVersion`, `qualified: true`, and
`control: {state: "active", revision}`. Held/withdrawn/unqualified inputs fail.
Independent `rightsRecord` and `promotionRecord` are required, plus
`review: {reviewer: "Matt", verdict: "accepted", sha256, evidence}` and, for a
bank, nine exact `{text, sha256, evidence}` cue records. These snapshots assert
current reviewed state; they are not cryptographic proof, a live DO query, or
permission to copy selected private Bella cues. #27 still must supply the exact
actual opening qualification/rights/listening records and approved original Bella
checksum equality. Nothing here reads/replaces those private recordings.

Operational evidence uses one shared predicate for runtime quality commands and
promotion snapshots: strings need at least **8 trimmed characters** and at most
**2,000 raw characters**, including whitespace padding. This preserves the runtime
storage bound; a 2,001-character padded record fails even if its trimmed text is
shorter. It applies to scoped approval records, listening/cue evidence and the
snapshot's independent rights/promotion records, not launch assertions.

Final adapter/public/actual dry-run bundle trees (including source maps) reject
private pack/audio paths, raw/embedded WAV and common audio signatures, known
secret/provider fixture markers, staging/test-fixture paths and symlinks. The
existing indexed/working-tree privacy audit is retained unchanged. The new exact
receipt records every resolved deploy file's size/hash; a final re-inventory
catches mutations and added ignored inputs visible during its sequential reads,
subject to the timing/workspace limitations above. Content scanning is defense in
depth, not universal secret detection: keep all real secrets out of build inputs,
review the exact manifest/diff, and treat a suspected leak as a release blocker.
The launch assertion, receipts and R2 inputs are not static assets.

## Runtime variables, secrets and operator controls

Locked local versions: Next **16.4.6**, React/DOM **19.3.1**, OpenNext Cloudflare
**1.21.0**, Wrangler **4.173.1**, Miniflare **5.20261208.1**, workerd
**1.20261208.1**; `compatibility_date: 2026-05-08`, `nodejs_compat`,
`keep_names: false`. Installed Next deployment/platform/env/Playwright guidance
was read; Cloudflare is not a Next-verified adapter. No framework, lockfile or
infrastructure upgrade was made.

Current `wrangler.jsonc` has local candidate names only: private
`GENERATION_AUDIO` R2, SQLite `GENERATION_LEDGER`/migration, `PASSAGE_GENERATION`
Workflow, `WORKER_SELF_REFERENCE` and `ASSETS`. It disables workers.dev/preview
URLs and has no production route/domain. Actual resource names/bindings and
permissions require explicit account approval and a reviewed config change;
this ticket neither provisions nor claims these local names are production-ready.

`ALICE_EDITION_URL` and legacy `ALICE_PASSAGE_AUDIO_URL` are non-secret runtime
config; both reach browser props and must NEVER contain tokens/private URLs.
Build variables are not runtime bindings. `NEXT_PUBLIC_*`/Next config `env`
would inline into clients; do not use them for secrets. Server-only
`GENERATION_OPERATOR_TOKEN` is a runtime secret (minimum 24 characters), never
public/tracked/build fixture config. A future provider credential is server-only
and does not unlock today's code-level provider lock. Cloudflare deployment
credentials belong only to the separately authorized account-side deploy owner.

Authenticated POST command contracts and example JSON are maintained in
[generation-safety.md](generation-safety.md) and
[generation-quality.md](generation-quality.md). Supply Bearer auth via a trusted
operator client, never a URL/client manifest/logged command/token in Git. Status,
pause, inventory, bounded recovery/reconciliation, quota/price/period configure,
scoped approval, exact review, hold/withdraw and cleanup remain distinct. Public
Retry never authorizes a second unknown paid send. Initial enabled generation
would require separately approved actual catalog/profile/bank rights, all four
opening/cue qualifications, production bot verification, price/period/$1 limits,
1 GiB storage inventory, provider key limits/alerts, billing and code-lock change.
No ordinary build/test/operator example performs these account or human actions.

## Limits/pricing checked read-only (2026-12-15)

Authoritative Markdown sources (HTML requests returned 403; `index.md` succeeded):

- [Workers Git configuration](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/index.md)
  and [Builds limits/pricing](https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/index.md):
  paid 4 vCPU/8 GB/20 GB, 20-minute timeout, 6,000 included build minutes/month,
  then $0.005/minute. Account eligibility/actual build time unmeasured.
- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/index.md):
  128 MB/isolate, paid CPU default 30 s/configurable up to 5 min, paid 100,000
  static files and 25 MiB/file. Receipt enforces the static asset limits. Current
  page says **64 MiB uncompressed Worker, no compressed limit**, while
  [Workflows limits](https://developers.cloudflare.com/workflows/reference/limits/index.md)
  still says **10 MB script**, 1 MiB non-stream step result/event, 10,000 default
  paid steps and 7-day default completed retention. Until clarified the tooling
  enforces an explicitly **conservative 10,000,000-byte local module-sum policy**;
  this is NOT a claim that Cloudflare rejects that metric. Source maps are audited
  but excluded from module sum. Workflow payloads remain references, not packs;
  durable ledger outlives workflow history. No automatic limit increase.
- [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/index.md):
  $5/month minimum, 10M requests and 30M CPU-ms included; $0.30/M requests and
  $0.02/M CPU-ms overage. DO/Workflow/storage/other fees remain separately metered.
- [R2 pricing](https://developers.cloudflare.com/r2/pricing/index.md): Standard
  10 GB-month/1M Class A/10M Class B included; A $4.50/M, B $0.36/M, no egress
  fee. Announced Standard change $0.015→$0.0185/GB-month: new subscriptions from
  2027-01-01, existing from 2027-03-15 (contract terms may differ). Recheck at
  actual activation; no subscription status/actual charges were inspected.

Local dry-run measured **4,898.04 KiB uncompressed / 1,087.11 KiB gzip**;
actual emitted module file **5,015,594 bytes**. These are different metrics, not
remote receipts. Application 16 MB pack/12 MB clips/42 MB reservation and the
1 GiB managed-bucket cap are not proof of 128 MB peak memory or a $10 bill cap.
Production CPU/peak memory/startup/concurrency/subrequests, real provider
pricing/metadata/latency, actual account allowances, storage/billing and
provider-side build limits remain unmeasured. No paid TTS price was fetched or
asserted verified; authorization stays closed on unknown pricing.

## Rollback and launch checklist — human/account work only

Before authorized launch, retain the exact known-good provider version/deployment,
config, receipt, approved promotion snapshot and DO/migration compatibility plan.
Record privacy/readiness/no-resend smoke behavior and rehearsal evidence; local
unit tests do NOT prove production rollback. In an incident, a separately
approved operator first stops new generation (authenticated pause), stops new
Git releases, and inspects provider status/ledger/uncertain sends. Under explicit
incident authorization, use Cloudflare deployment history rollback (or locked
`wrangler rollback <known-good-version-id>`), then verify apex HTTPS,
www path/query redirect, catalog, all voices/cues, silent fallback, missing/held
asset JSON 404 and privacy. No live rollback was run here. Code rollback does not
roll back R2 bytes/quality withdrawals/DO schema/debt or authorize paid resends;
never delete debt/ready objects or undo terminal withdrawals to force recovery.
If schema/state is incompatible, remain paused and obtain a recovery decision.

Required before #21: independent code/standards acceptance; final combined
playback acceptance by the supervisor; actual #27 source/provider/voice/territory
and Matt listening records; exact selected Bella-byte promotion; explicit
subscriptions/provisioning/rendering/public-promotion/Git-connection/release/DNS
approvals; current account/price/capacity measurements; provider same-build failed
check/no-publication proof; known-good rollback and production smoke evidence.
$10/month planning target is not billing/publication authorization.

## Local execution evidence

The first real full command (`PRACTICE_BROWSER_CHANNEL=chrome npm run
release:cloudflare`, `/tmp/issue20-release-real.log`) passed lint/typecheck,
**189 unit**, adapter build/privacy, clock **1/1** (0→0.9706666667 s,
`onended: true`, Chrome 159.0.8154.59), Worker **58/58 across four**, generation
**83/83 across 48**, partial **23/23 plus combined 4/4**, and final privacy.
It stopped at **dirty working checkout authorization**, NOT the formerly frozen
clock; no deploy was invoked. No retries/force-green changes were made to audio.
A later authorized local-only dry-run and final bundle audit passed
(`/tmp/issue20-dry-run.log`, `/tmp/issue20-artifact-audit.log`). Introducing its
output exposed standalone ESLint scanning generated `.release/bundle`; adding
that generated directory beside the existing `.open-next` ignore fixes source
lint without weakening any release-output audit. The final post-commit same-flow
verification result is recorded in the completion report; it must stop without
a launch approval, regardless of green software checks. Provider/account/real
listening evidence is still absent.

### Final committed-code verification

At clean implementation commit `0b3b2e22e9011b3e4195fcf8611ef89f77d090a4`,
`PRACTICE_BROWSER_CHANNEL=chrome npm run release:cloudflare` completed the full
required local flow in **209.92 s** (`/tmp/issue20-release-final.log`):

| Required stage                                               | Observed result                                                                                  |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Lint / typecheck                                             | Passed                                                                                           |
| Unit                                                         | **190/190**, zero skips/failures (including ten new release tests)                               |
| Adapter build / existing privacy audits                      | Passed; existing compatibility-date suggestion and generated Base UI warning, no upgrade         |
| Account-free Wrangler dry-run                                | Passed; **4,898.04 KiB upload-size report / 1,087.10 KiB gzip**, no upload                       |
| Exact final artifact/promotion audit                         | **1,248 files**, **5,015,594 module bytes**; empty production promotion manifest                 |
| Real clock                                                   | **1/1**, running 0→0.9706666667 s, elapsed 1,007 ms, natural end; unchanged Chrome 159.0.8154.59 |
| Worker browser acceptance                                    | **58/58**, all four groups                                                                       |
| Durable generation/recovery/quota/quality/browser acceptance | **83/83**, all 48 groups                                                                         |
| Partial reader / combined browser                            | **23/23 + 4/4**, both groups                                                                     |
| Independent final privacy / exact inventory recheck          | Passed, unchanged inputs                                                                         |
| Launch authorization                                         | **Stopped: `Missing exact launch approval (.release/launch-approval.json)`**, exit 1             |
| Actual deployment                                            | **NOT INVOKED**                                                                                  |

Exact receipt SHA-256:
`e74e4c060d706dd95973d08cac89dc252a3eddc936efa47897234abbc3b6ff13`.
The subsequently committed change is this evidence-only record, not new runtime,
release logic, approval or deploy input. Formatter/diff/clean-index checks are
reported with completion. No residual owned Worker/browser processes were found.
This is local software evidence only: provider-side Git-build failure/success
proof, supervisor combined acceptance, #27 real audio/rights, account capacity,
billing, rollout/rollback and #21 release remain pending. The prior clock root
cause remains unknown, despite two successful current full-flow observations.

Final bounded self-review added red→green guards for JSON-quoted secret literals
and an independently approved but unsupported voice (`af_heart`); neither may
enter release inputs. At clean hardened-code commit
`8552c6a2b818e93f87f8a2ceddc4d7f4a6b3f32a`, the same complete production command
was rerun once (`/tmp/issue20-release-hardened-final.log`): **190 unit, clock 1,
58 Worker, 83 generation/48 groups, 23+4 partial**, lint/type/build/dry-run/all
audits passed, then **missing exact launch approval**, exit 1, **no deploy**;
**209.95 s** local wall time. Final receipt SHA-256:
`9033cff63d437e8b6802e1aacb226b9acc064fd1c91d359aec17109fd2ec30cc`.
This follow-up does not change any playback assertion, host, production binding,
provider lock or acceptance authority. The final commit after this run adds only
this evidence note.

### Bounded review-note fixes

The receipt-timing note above resolves the specification review's P2 without
adding a snapshot/locking guarantee. The standards P2 is resolved by a neutral,
dependency-free `lib/operational-evidence.mjs` shared by runtime quality and
promotion snapshots; runtime policy is unchanged (8 trimmed minimum, 2,000 **raw**
maximum), while launch assertions intentionally retain their separate dated
policy. No production/provider interlock or infrastructure changed.

The new promotion regression first failed against the prior implementation:
`Missing expected rejection: approvals.0.record` for 2,001 characters
(`/tmp/issue20-evidence-red.log`). After the fix, focused release tests passed
**11/11**. Real local-emulator quality/restart/review tests passed **7+1+6**
(`/tmp/issue20-quality-focused-final.log`), covering authenticated operational
approval, hold, pack/bank review and cue evidence at 2,000/2,001 raw characters,
padded oversized records and insubstantial text. An initial test attempt exceeded
the unchanged 16 KiB HTTP request cap by putting 2,000 characters in all nine
cues simultaneously; the fixture was corrected to test individual record bounds
within that cap. No runtime/request limit was changed to make it pass. The full
committed-code verification below supersedes these focused runs; earlier full
browser results above are inherited evidence, not this review-fix rerun.

At clean review-fix implementation commit
`d6f07fbb2eb6d9b64218f50d9b55ebf420ddcbb6`, the complete safe-gate invocation
`PRACTICE_BROWSER_CHANNEL=chrome npm run release:cloudflare` was **rerun**, not
inferred from inherited browser evidence
(`/tmp/issue20-review-fix-release-final.log`, **226.56 s**):

- Lint, typecheck, **191/191 unit**, adapter build and all privacy audits passed.
- Account-free local Wrangler dry-run passed: **4,898.14 KiB / 1,087.12 KiB gzip**;
  receipt **1,249 files / 5,015,692 module bytes**; empty production promotion.
- Unchanged real clock passed **1/1**, 0→0.9706666667 s, natural end in 1,010 ms,
  Chrome 159.0.8154.59; Worker **58/58 across four groups**, generation **83/83
  across all 48 groups**, and partial **23/23 + 4/4** passed with no skips/failures.
- Final independent privacy and sequential inventory comparison passed. The flow
  stopped at **`Missing exact launch approval (.release/launch-approval.json)`**,
  exit **1**, as required. **Actual deployment was not invoked.** No approval was
  created, credentials supplied, account action taken or paid speech enabled.

Receipt SHA-256:
`c2b83141a69d3c27952bb45e50e5ef9a6be2a986db67b3585cfc82afb70a7f50`.
Existing generated Base UI nullish-coalescing warning and compatibility-date
suggestion remain; no tool/runtime upgrade was made. This final documentation-only
evidence addition is not a deploy input or release-logic change, so it does not
invalidate the bounded committed-code run or require another complete run.
Independent re-review remains required; #21/#27/account/listening/billing/launch
and supervisor acceptance gates remain uncompleted.
