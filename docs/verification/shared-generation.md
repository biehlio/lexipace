# Shared durable passage preparation — #23

## Scope, baseline and authorization

Branch `hosted-generation/issue-23` began clean at integration
`544702bfd11d6c420c66b25669b6cc9d30702a08`. `git merge --no-edit cloudflare`
reported already up to date before final checks. GitHub #23 and parent #17 were
read in full, together with repository instructions, the UI ADR, local Workers
and voice/cue verification records, TDD skill and supplied read-only design and
experiment reports. Installed Next **16.4.6** deployment, platform, route,
environment-variable and server/client guidance was read before application
changes. shadcn MCP was unavailable; official CLI registry search/docs and Base
UI Button examples were inspected. Existing components/default styling remain.

This is a **local deterministic implementation**, not a public narrated release,
rights clearance, real-voice qualification, paid inference authorization or
production resource qualification. No credentials, `.env` files or private audio
were read; no paid calls, uploads, login, cloud provisioning, DNS, deployment,
push, PR or issue closure occurred. The supplied private experiment report was
context only; its recordings were neither opened nor copied.

The production entry has **no approved catalog entries**. The paid provider
boundary has a code-level throwing interlock, not an environment-variable
switch. Providing `ENABLE_PAID_GENERATION=true` or the fixture variable to the
default Worker still cannot generate or publish test approvals. Replacing that
interlock requires #24 safety/recovery work and separate owner authorization.
No selected real Bella cues were regenerated or promoted; exact private cue
checksums/promotion remain a separate owner-provided gate.

## Runtime candidate and primary API evidence

`worker/entry.mjs` delegates the existing Next/OpenNext application and handles
only the same-origin generation HTTP namespace. It exports `PassageGeneration`
(Cloudflare Workflows) and `GenerationLedger` (SQLite Durable Object).
`GENERATION_AUDIO` is a private **local R2 emulator** binding. No Queue, D1, KV,
external assembly service or native subprocess was added. Configuration names
are local placeholders, not provisioned resource IDs or deployment permission.

Primary documentation fetched read-only before implementation:

- [Workflows Worker API](https://developers.cloudflare.com/workflows/build/workers-api/): instance creation, unique instance IDs within history retention, step serialization and bindings.
- [Workflows retries](https://developers.cloudflare.com/workflows/build/sleeping-and-retrying/): default retries exist, so every implemented step explicitly sets retry limit **0**.
- [Workflows limits](https://developers.cloudflare.com/workflows/reference/limits/): ordinary serialized step-result limits (1 MiB), CPU/memory and retained-history limits still apply.
- [Durable Object storage](https://developers.cloudflare.com/durable-objects/api/storage-api/) and [SQLite storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/): synchronous SQL transactions, input/output gates and `storage.sync()`.
- [R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/): strongly consistent reads/writes, `onlyIf: { etagDoesNotMatch: "*" }`, and declined conditional writes returning no object.
- [OpenRouter speech API](https://openrouter.ai/docs/api/api-reference/tts/create-speech): raw PCM is 16-bit little-endian; routing supports `provider.only` and `allow_fallbacks`.

The actual local APIs above were exercised together, not replaced by mocked
Workflow/DO classes. Provider audio is synthetic. Neither these docs nor a local
emulator imply an atomic transaction between inference, R2 and the ledger, or
exactly-once paid inference. History retention is not the durable cache: the
ledger and R2 retain completed identity independently. Acceptance restarts the
Worker against unchanged DO/R2 state but a different Workflow name, observes
404 for the old orchestration history, and still reuses ready audio without
another dispatch. This simulates history unavailability; it does not wait for
Cloudflare's real retention clock to expire.

## Public contracts and handoff seams

### Catalog, approvals and identity (#26)

The #22 edition **v2**, passage pack **v3**, and independent cue bank **v1** are
retained. Edition v1/private pack behavior is intentionally unchanged. Edition
v2 passages may additionally contain:

```ts
preparation?: Partial<Record<Voice, string>>
```

Each preparation URL must resolve to the edition origin's exact
`/api/generation/prepare` endpoint, without query/hash/userinfo. It is **not** an
audio URL. An existing actual `audio[voice]` URL takes precedence. A missing
preparation/audio entry does not start work. The default app does not publish a
fixture catalog or automatically generate a book.

The server catalog separately records exact passage/source/catalog identity,
profiles, text approvals, profile approvals, public passage/profile approvals,
public bank approvals, and immutable bank descriptors/checksums/qualification/
holds. Both public bank approval and matching qualified non-held bank are
required; speech qualification is not a public distribution grant. Bank bytes
are checked before clips and again before ready publication. Ready status and
delivery recompute the full current content identity and withhold old content
when approvals disappear or the identity changes, even with unchanged voice,
profile and bank IDs. This is a static contract for #26, not its authenticated
management, sampling or full rights-review implementation.

Content IDs are SHA-256 of canonical sorted-key JSON containing exact catalog,
passage and source identity, exact target and text hash, **complete profile**
(provider/model/voice/render settings/profile and bank IDs), bank checksum and
profile compatibility, pack v3, bank v1 and `hosted-pcm-v1` validator identity.
There is no reader/session ID. Changes cannot silently reuse a prior content
identity. Provider provenance does not claim an upstream revision was proven by
local model hashes.

### HTTP and durable journal (#24)

- `POST /api/generation/prepare` accepts only `{ passageId, voice }`, at most
  256 streamed request bytes. Arbitrary text/audio, extra keys, bulk input,
  unknown passages and disallowed voices are rejected with JSON 400.
- The response is version **1** with `id`, `state`, and
  `statusUrl: /api/generation/jobs/<id>`. HTTP 200 means ready; HTTP 202 reports
  preparation, reconciliation or pause. `ready` also supplies `assetUrl` and
  the complete serialized pack's `sha256`. No staging URL is returned.
- `GET /api/generation/jobs/<id>` reads the durable ledger, not Workflow
  history. Unknown IDs return JSON 404. The status union is `preparing`,
  `ready`, `failed`, `paused`, `reconciliation`. Current execution conservatively
  stops uncertain/error outcomes in reconciliation rather than auto-retrying.
- `GET /api/generation/assets/<id>` serves only a ready, currently approved,
  hash-checked complete v3 pack. Missing/unready assets return JSON 404, never
  application HTML. `GET /api/generation/banks/<bankId>` independently delivers
  approved matching bank bytes. Both are private/no-store responses so future
  approval withdrawal is not defeated by a year-long browser asset cache.

All jobs share the DO name `shared-generation-v1`. A SQL transaction joins an
existing identity or reserves the single global job; incompatible demand gets
`paused` without creating an unbounded pending queue. `jobs` stores the immutable
contract, workflow launch journal, phase/status and final ready reference.
`clips` stores dispatch state or small validated object/receipt references.
`coordinator` and `dispatch_lock` conservatively serialize one job and one
provider boundary globally, including compatible clip reuse across jobs.

Launch is journaled before Workflow creation. Each clip claim journals exact
text/profile and dispatch before `storage.sync()` and the provider boundary.
No automatic retry surrounds a send; uncertain dispatch retains the global
lock. Refresh and browser Retry can only join the same stopped identity, not
create another inference attempt. Unknown launch/crash outcomes can strand work
for an operator; public requests do not repair them by sending again. This is
intentional fail-closed behavior, not comprehensive #24 recovery.

Clip keys hash exact utterance plus compatible full profile and validator.
Identical compatible utterance text is synthesized once while retaining every
word, connected-pair and sentence recording key. Exact original word offsets
are retained; case folding/normalization is not introduced. The repeated target
`Go go. Go go.` has five recording keys, four dispatches and offsets
`0–2, 3–5, 7–9, 10–12`; both sentence-offset keys reference the same recording.
Cues are not synthesized by passage jobs.

R2 clip WAVs retain actual generation identity and exact profile/text provenance
in receipts, with checksums; the ledger checkpoints only references. Workflow
step results contain IDs/references/status, **never whole base64 packs**.
Assembly/validation occurs in the DO. Complete pack bytes are conditionally
created at `assets/<contentId>/<packSha256>.json`, followed by immutable
provenance, followed **last** by the authoritative transactional ready pointer.
A declined or lost R2 write response is reconciled against actual bytes/hash
and expected metadata. The candidate-before-pointer interruption test repeats
conditional writes, verifies reconciliation, and observes no additional sends.
Ordinary HTTP cannot invoke publication repair; the unauthenticated repair
endpoint exists only in the explicitly isolated fixture entry. #24 must add
proper authenticated bounded operator recovery, reservations/quotas/rate and
abuse controls, fairness, cleanup and comprehensive crash/fencing coverage.

### Provider and validation

The adapter constructs only Kokoro `hexgrad/kokoro-82m`, DeepInfra
`deepinfra/us`, speed 1, PCM requests with fallbacks disabled. Its production
send function **always throws without network I/O**. The response boundary
requires an actual nonempty generation identity header (`x-generation-id`),
explicit `audio/pcm;rate=24000;channels=1`, bounded streamed bytes, and the
API's PCM16 little-endian interpretation. Missing/incompatible metadata is
not relabeled by writing a WAV header. Real provider header availability and
receipt reconciliation must be verified under separate future authorization;
no successful real-provider adapter invocation is claimed here.

Bounds are explicit: 2,000 target characters, 400 distinct utterances, at most
2,880,044 WAV bytes per clip (60 seconds), 12,000,000 total decoded clip bytes
counting recording-key coverage, and 16,000,000 serialized pack bytes. PCM must
be sample-aligned, non-silent and at least 20 ms. WAV validation verifies the
canonical RIFF/fmt/data sizes, PCM16/mono/24k/block alignment/byte rate, non-silence,
and conservative text-length lower/upper duration bounds. The lower bound is
`max(0.02, (text.length - 12) / 50)` seconds: 12 characters of grace preserve
short sounds, followed by a deliberately fast 50 characters/second allowance.
It applies to newly wrapped PCM, reused WAV checkpoints, complete packs and
bank cues through the same WAV validation. Exact target, offsets,
complete keys/no extra cues, voice/profile/bank identity, canonical base64 and
all clip/full-pack SHA-256 checks precede publication. These are structural and
broad plausibility checks, **not** intelligibility, language, loudness or actual
speech-fidelity qualification. Per-pack bounds are not a global storage/spend
quota; #24 owns those controls before real sends can be enabled.

### Browser lifecycle (#25)

The existing player activates its AudioContext from the user's book-opening
action, requests preparation once, polls status with 250 ms exponential backoff
capped at 2 seconds, and limits polling to 100 checks/180 seconds. It pins the
content ID and same-origin status/asset path. Disposing/navigation aborts only
that reader's fetch/timer, never the shared job. Existing session ownership
prevents stale decoding from replacing a later passage/voice. Matching bank
loading remains independently shared through #22's store.

Existing preparation/error/ready controls are reused, with no new styling or
control framework. Failed preparation preserves typed input and offers silent
practice; Retry does not grant a new paid attempt. Nothing plays before typing.
The #22 safe temporary late-readiness rule remains: after a character attempt,
new narration stays off until a fresh passage or restart. Full safe next-sentence
activation/final-sentence deferral, partial-book lifecycle and automatic
lookahead generation remain **#25**, not implemented or claimed here.

## Fixture/release isolation

`tests/fixtures/wrangler.generation.jsonc` explicitly selects the separate
synthetic Worker entry; the production entry imports no fixture catalog,
renderer, grants or operator endpoints. The fixture also requires its named
local test variable. This is build/config isolation, not authorization based on
a spoofable Host header. Test configuration is **local use only**, not a secure
remote deployment mode; intentionally deploying that entry is prohibited.

Fixtures generate non-speech tones in memory and separately seed immutable
nine-cue bank assets in local R2. Their synthetic approvals do not imply real
rights/listening acceptance. The existing Alice excerpt exercises representative
size/key coverage only: it is not the first passage of the pinned full edition,
source re-verification, real narration or first-two-passages qualification.

`check:private-audio` additionally audits the production entry/config and
production input/output trees for fixture grant markers. Negative tests reject
a fixture entry, fixture import, fixture variable and accidentally bundled
synthetic approval. Existing raw/base64/private-pack publication auditing stays
in place. Nested `.wrangler/` output is ignored by Git and ESLint; no emulator
state is indexed or shipped. Test runner persistence is temporary and removed
on normal completion. Interrupted local emulator directories remain ignored.

## Observed red/green and final checks

True observed production slices:

1. Actual Worker arbitrary generation request: **404 → 400 JSON**.
2. Concurrent approved fixture preparation: **400 → one shared durable job,
   complete private-R2 v3 asset**, four sends/five keys and ready reuse.
3. Browser opening of generated edition: missing book button/time-out → actual
   preparation, R2 delivery, decoding and typing-driven playback.
4. Release-audit command absent/failing → clean input accepted and four fixture
   publication paths rejected.

Additional failure/approval/hash guards were added as coverage expansions, not
all claimed as red-first discoveries. The approval fault harness initially did
not alter approvals; implementing its fixture controls fixed that harness issue.
One test expected sentence ordinal `1` instead of the existing start-offset key
`7`; the expectation was corrected. Browser ready playback initially typed before
decode completed; waiting for preparation to finish fixed synchronization. The
failure-browser locator initially required exact text while the UI prefixes the
progress-preservation explanation; the locator was corrected, with no production
failure handling change.

The first implementation session hit its orchestration time limit; sources and
logs were retained. After authorized same-method continuation, full generation
acceptance passed. Final lint initially inspected generated nested emulator
bundles; extending the existing `.wrangler` ignore to every depth corrected
that output-only lint issue. A combined final build+legacy acceptance command
hit its 220-second tool wall bound during the final edition suite, without an
observed failed assertion. Supervisor explicitly authorized the unchanged
standalone legacy command once at 240 seconds; that complete run passed. Neither
partial/timeout run is reported as a complete pass.

Initial implementation checks (before the review-fix rerun below):

| Command                                                            | Observed result                                                                                                         |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `npm run lint`                                                     | Passed, no warnings after nested emulator exclusion                                                                     |
| `npm run typecheck`                                                | Passed                                                                                                                  |
| `npm test`                                                         | **158 passed**, zero failures/skips                                                                                     |
| `npm run build:worker`                                             | Passed, including both privacy/release audits; existing generated Base UI suspicious `??` warning remains nonfatal      |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:generation`          | **19 passed**: 5 primary HTTP, approvals, restart/history, 3 browser, 8 failure-mode checks, default closed-entry check |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:worker` (standalone) | **58 passed**: 7 private/practice, 8 legacy passage, 21 voice/cue, 22 edition                                           |
| `git diff --check`                                                 | Passed                                                                                                                  |

Failure modes run through actual HTTP/Workflow/DO/R2 include a synthetic charged
send with lost response, unknown metadata, wrong rate, stereo, odd PCM, silence,
oversize and missing generation identity. Every case stops with one journaled
send, no ready delivery, no second send on refresh, and global new work paused.
Publication interruption verifies immutable candidate invisibility until ready
reconciliation. Browser checks observe actual AudioContext/source playback,
late-readiness progress retention and failure/Retry/silent behavior. Ordinary CI
runs the new local acceptance command without provider credentials.

### Measured representative local workload

Initial implementation measurements over the existing 86-word Alice excerpt:

| Voice label | HTTP preparation + validated delivery wall time | Pack bytes | Keys / distinct sends |
| ----------- | ----------------------------------------------: | ---------: | --------------------: |
| af_bella    |                                        7,754 ms | 10,989,268 |             136 / 136 |
| am_michael  |                                        7,626 ms | 10,989,274 |             136 / 136 |
| bf_emma     |                                        7,430 ms | 10,989,265 |             136 / 136 |
| bm_george   |                                        7,652 ms | 10,989,271 |             136 / 136 |

These include synthetic provider delay, Workflow scheduling, DO/R2 I/O, bounded
assembly, strict checks, publication and HTTP readback. They are **wall time,
not isolate CPU**. Peak isolate memory, production CPU enforcement, actual paid
latency/cost, subrequest/connection limits at scale, real R2 and production
concurrency remain unmeasured. Four synthetic profiles are not four qualified
real voices. No production feasibility, intelligibility, rights, billing or
public-launch acceptance follows from these local results.

## #23 review-fix evidence

The fresh-context fix began clean at `65c7d4c` on
`hosted-generation/issue-23`; integration `cloudflare` remained at `544702b`.
Repository/TDD instructions, #23/#17, both supplied reviews and installed Next
16.4.6 route-handler/platform guidance were read before changes. The accepted
seams remain actual local HTTP → Workflow → SQLite DO → private R2, plus the
strict complete-pack validator with synthetic PCM. No UI, legacy browser,
resource architecture, production catalog or provider interlock changes were
made. #24 recovery/safety, #25 lifecycle and #26 qualification remain deferred.

### Observed focused reds and greens

- `PRACTICE_URL=<local fixture> node --test tests/worker/shared-generation-identity.test.mjs`:
  **12 failing → 12 passing** (four parent cases plus eight boundary subtests).
  Each case starts with persisted ready audio, changes settings, provider,
  model or bank checksum without changing voice/profile/bank IDs, and independently
  checks status and delivery. Red observed `ready`/HTTP 200; green observes
  `paused`, no asset URL/hash, and JSON 404 delivery. Restoring the exact original
  contract restores ready delivery. Immutable contract/ready references and
  dispatch counts remain unchanged: reading/reconciling old content buys no
  new inference. The final full suite runs these checks **after Worker restart
  with unavailable old Workflow history**, against preserved DO/R2 state.
- `PRACTICE_URL=<local fixture> GENERATION_FAULT=truncated-sentence node --test tests/worker/shared-generation-failure.test.mjs`:
  **1 failing → 1 passing**. The fixture supplies correctly tagged, non-silent,
  sample-aligned 20-ms PCM with a generation ID for Alice's first 162-character
  sentence, after 134 valid word/pair sends. Red incorrectly published ready;
  green stops in reconciliation after send 135, has no ready pointer and returns
  asset 404. Three repeated preparation requests do not resend; incompatible
  new work stays paused. No inference-based repair or automatic retry was added.
- `node --test tests/generation-content.test.mjs`: **5 passing / 2 failing →
  7 passing**. Correctly hashed 20-ms and 639-ms sentence WAVs were initially
  accepted and now rejected by strict complete-pack validation. Positive cases
  retain a 20-ms short sound, 80-ms word, 150-ms short sentence, the conservative
  640-ms lower boundary for a 44-character sentence, and a plausible 2.5-second
  rendition. All bytes are generated non-speech tones, not private recordings.

`clipIdentity(text, profile)` now lives beside `contentIdentity` and is shared by
rendering and publication, preserving the exact canonical hash definition.
Existing HTTP deduplication/publication/restart tests cover the refactor; no
implementation-coupled helper tests or broad abstraction were added.

### Final review-fix rerun

Expensive commands were executed as separate tool calls with 240–300-second
limits. Every command completed, with no timeouts or failed final assertions.

| Command                                                   | Observed result                                                                                                                                                               |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                                                | **165 passed**, zero failures/skips, including seven new strict-pack duration cases                                                                                           |
| `npm run lint`                                            | Passed                                                                                                                                                                        |
| `npm run typecheck`                                       | Passed                                                                                                                                                                        |
| `npm run build:worker`                                    | Passed, including both privacy/release audits; existing generated Base UI `??` warning remains nonfatal                                                                       |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:generation` | **32 passed** (24 top-level + 8 subtests): 5 primary HTTP, approval gate, restart/history, 12 identity cases/subtests, 3 browser, 9 failure modes, default closed-entry check |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:worker`     | **58 passed**: 7 private/practice, 8 legacy passage, 21 voice/cue, 22 edition                                                                                                 |
| `git diff --check`                                        | Passed                                                                                                                                                                        |

The representative four-voice workloads again delivered 136 keys / 136 distinct
sends and unchanged pack byte counts. Latest wall times were 3,385 / 3,496 /
3,371 / 3,345 ms for Bella / Michael / Emma / George respectively. These are
local synthetic wall-time observations, not CPU or production capacity evidence.
Expected negative-fixture Workflow validation errors appear in emulator logs;
the assertions verify fail-closed outcomes rather than suppressing those errors.

No paid calls, cloud provisioning/remote resource access, secrets/`.env` reads,
private audio access, uploads, deploys, push or issue edits occurred. Only local
synthetic fixtures wrote local emulator R2/DO state, removed by test cleanup.
The production paid-send code lock and empty catalog remain intact. Duration
bounds detect gross truncation only: they do **not** establish intelligibility,
language, full sentence content, listening qualification or rights. Real-provider
metadata/latency, production CPU/memory/concurrency, public approval and the
pending #24/#25/#26 gates remain unqualified. Independent review/integration
is still the supervisor's gate.

## #26 quality contract follow-up

The static-approval limitation above is superseded by
[generation-quality.md](generation-quality.md): authenticated versioned approvals,
operator-only withheld qualification candidates, exact listening assertions,
persisted per-voice sampling and hold/withdrawal checks now wrap the existing
ledger/identity/delivery seam. `held` and `unqualified` preserve the version-1
status envelope without an asset URL/hash. Parallel #24 safety and #25 lifecycle
integration, real listening, rights and public promotion remain separate gates;
no live catalog or paid provider path is enabled.

## Combined #24/#25/#26 follow-up

The standalone/provisional integration limitations above are superseded only by
[hosted-generation-integration.md](hosted-generation-integration.md), which
records the real combined admission/quality/reader runs and remaining independent
review gate. Provisional #25 session/purpose adapters and the #26 test-only
qualification override are removed; synthetic transport-status injections remain
transport-only evidence. No real rights/listening/publication or paid enablement
is implied by combined local tests.
