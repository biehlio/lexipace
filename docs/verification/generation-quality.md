# Generation qualification, review and withdrawal (#26)

## Scope and safety boundary

Branch `hosted-generation/issue-26` started clean at
`71534978ff8d88a5bec2dbf777300a90477b7b3e` on `cloudflare`. The complete GitHub
#26 and parent #17, repository agent/domain/ADR guidance, TDD skill and installed
Next 16.4.6 route-handler/platform guides were read. This extends the existing
HTTP → Workflow → SQLite Durable Object → **private local R2 emulator** seam;
there is no new resource, dashboard, UI framework or public upload endpoint.
Legacy private packs and the reader/session lifecycle are unchanged.

**This is synthetic software verification, not real listening acceptance or
release authorization.** Production still has an empty catalog, no approved
live text/profile/bank, and an unconditional code-level paid-provider lock.
No token or environment switch enables paid sends. No private audio, credentials
or `.env` files were read; no paid calls, real rendering, billing, cloud
provisioning, remote bindings, uploads, deployment, DNS, push or issue writes
were performed. Fixture tones and acceptance assertions are test state only.

## Independent states and identity

`worker/quality.mjs` owns durable approval decisions, listening records, holds,
immutable profile/bank pins and per-voice sampling. `worker/quality-http.mjs`
owns its authenticated command boundary. The existing ledger owns orchestration,
checkpoints and the immutable ready pointer; quality controls do not delete or
rewrite validated clip/candidate bytes.

These are distinct gates:

1. Exact text approval: fingerprint of the full passage/source/catalog contract.
2. Rendering-profile approval: fingerprint of the **complete** profile, including
   provider, model, voice, settings and profile/bank IDs.
3. Publication approval: fingerprint of the exact passage plus full profile.
4. Bank public-use approval: fingerprint of its immutable ID, profile, checksum
   and complete compatible profile. This is not listening acceptance.
5. Structural validation: exact target, offsets and required keys; profile/bank
   identity; canonical base64 and SHA-256; bounded, non-silent, sample-aligned
   PCM16 mono 24 kHz WAV; size and conservative duration/plausibility checks.
6. Matt's versioned listening assertions for the exact two opening packs and
   all nine exact bank cues, bound to artifact checksums and full profile hash.
7. No pack/bank hold or withdrawal; current approvals and full content identity
   must still match at status **and every delivery request**.
8. Browser fetching/decoding/activation, which cannot grant any server approval.

Approval decisions have compare-and-set `revision` and an exact SHA-256
`fingerprint`. A stale fingerprint or revision returns 409. Operator updates
supersede the corresponding configured approval, rather than mutating the
catalog or inventing text/provider inputs. Missing approvals are fail-closed.
The production configured approval arrays remain empty.

Live qualification accepts only `alice-pg11-mf3` passages `c01-p001` and
`c01-p002`, with `source.sha256` equal to the recorded pinned source checksum
in `scripts/alice-source.json`. Both exact content identities must have validated
candidates and accepted Matt records, and the matching bank must have accepted
records for **Uh!, Ah!, Eh!, Oo!, Ik!, Ut!, Ep!, Op!, Oi!**, in that order.
This trusts the separately reviewed frozen catalog/source mapping; it does not
re-import, independently verify or grant rights to a source. The old Alice excerpt
is not either of these actual opening passages.

Changing model/provider/voice/settings requires a new immutable profile ID and
fresh qualification. Once used, a profile ID is pinned to its full canonical
identity and a bank ID to its checksum; changed settings or bytes under an old
ID cannot be prepared. Old review hashes do not qualify a changed profile or
bank. No code replaces selected real Bella cue bytes, invents their unavailable
checksum manifest, or relabels private renderer receipts as hosted provenance.

## Operator HTTP commands (contract v1)

All commands are `POST /api/generation/operator/quality`, JSON, with the shared
`authorizeOperator(request, env)` contract. `GENERATION_OPERATOR_TOKEN` is
server-only, must be at least 24 characters, and the header must be exactly
`Authorization: Bearer <configured token>`. Missing configuration, absent or
wrong token returns JSON 401, including attempts to put a token in the query.
The canonical auth helper belongs to #24; this lane uses that same export and
binding. Tokens are not accepted in commands, catalogs or browser manifests.

Bodies are streamed and bounded to 16,384 bytes. Other methods return 405;
invalid commands return 400; unknown artifacts return 404; stale revisions,
identities or forbidden withdrawal reversal return 409. Responses are private,
no-store. These are authenticated **records of human assertions**, not a machine
proof that Matt listened, a legal adjudication or permission to spend/publish.

| `action`         | Required fields / behavior                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `status`         | Returns `version: 1`, approval fingerprints/current revisions, each profile's qualification, validated bank cue descriptors, validated packs/checks/sample selections, holds, per-voice counters and audit records. No candidate audio is included.                                                                                                                                                                                                          |
| `approval`       | `scope: text\|profile\|publication\|bank`, `subject`, exact `fingerprint`, current `revision`, `decision: approve\|withdraw`, and substantive `record`. Obtain the descriptor from `status`; preserve the scoped human review record referenced below.                                                                                                                                                                                                       |
| `prepare`        | Exactly `action`, `passageId`, `voice`. Authenticated qualification preparation may create a structurally validated **withheld** candidate, but still requires the independent configured/operator rights/profile/bank approvals. Calls the same `reserve` path with `{ qualification: true }`; it is not a new paid-send, retry, quota or reservation authority. One explicit passage per command; no automatic opening-passage/four-voice bulk generation. |
| `candidate`      | `id`. Authenticated inspection returns the exact private candidate pack, checksum and immutable contract, marked `notPublicApproval: true`; it creates no public asset URL.                                                                                                                                                                                                                                                                                  |
| `candidate-bank` | `id`. Authenticated inspection of strictly validated exact bank bytes, also marked `notPublicApproval: true`.                                                                                                                                                                                                                                                                                                                                                |
| `review`         | `id`, exact candidate `sha256`, current review `revision`, `reviewer: Matt`, `verdict: accepted\|rejected`, substantive `evidence`. An incomplete/unvalidated candidate or stale profile/hash cannot be accepted.                                                                                                                                                                                                                                            |
| `review-bank`    | Bank `id`, exact `sha256`, current review `revision`, `reviewer: Matt`, verdict/evidence, and **nine** ordered `cues: [{text, sha256, evidence}]`. Missing, reordered, substituted or hash-mismatched cue records are rejected.                                                                                                                                                                                                                              |
| `hold`           | Pack/bank `id`, current **control** `revision`, `evidence`; immediately withholds public delivery without deleting validated data.                                                                                                                                                                                                                                                                                                                           |
| `release`        | Pack/bank `id`, control revision, evidence. Reverses a hold, not withdrawal; a rejected listening record first needs a new accepted review. All other approval/qualification/identity gates still apply.                                                                                                                                                                                                                                                     |
| `withdraw`       | Pack/bank `id`, control revision, evidence. Permanent for this identity; releasing it returns 409. A replacement requires a new content/profile/bank identity and its approvals.                                                                                                                                                                                                                                                                             |

Example shape only (no real grant or credentials):

```json
{
  "action": "review",
  "id": "<exact content ID from authenticated status>",
  "sha256": "<exact candidate checksum>",
  "revision": 0,
  "reviewer": "Matt",
  "verdict": "accepted",
  "evidence": "<dated listening record, output device, observations and artifact reference>"
}
```

Review rejection creates a hold. Accepted review does **not** release a hold,
restore publication approval or reverse withdrawal. Automatic PCM/complete-pack
quality errors also create a durable automated hold while underlying dispatch
reconciliation/ownership stays reserved. Unknown paid-send outcomes remain
reconciliation, not a safe automatic retry. No quality action deletes the
safety ledger, buys a replacement call or repairs an ambiguous provider outcome.

The anonymous status/preparation envelope remains `{version:1,id,statusUrl,state,
reason?}`. `held` and `unqualified` never include `assetUrl` or a ready hash.
Anonymous unqualified preparation is rejected; an authorized qualification job
may be observed as preparing/unqualified, but its candidate is never anonymously
deliverable. The ordinary asset/bank paths respond with JSON 404, not app HTML,
for held/unqualified/unapproved content. They use private/no-store, not a long
cache lifetime that would defeat future withdrawal. Bytes already delivered to
a browser cannot be retroactively erased; enforcement covers subsequent server
status/delivery requests.

The full current content identity is still recomputed at status and delivery.
A durable quality audit epoch plus catalog snapshot prevents authorization
changes across asynchronous checks from returning stale bytes. Publication
stores immutable bytes before the authoritative pointer. A hold arriving before
that pointer may leave a reusable validated candidate, but no usable public
readiness. Delivery rechecks after R2 I/O, strict pack validation and the
fixture race boundary. A positively detected candidate checksum/strict-content
failure returns 404 and persists an identity-scoped automated hold. A corrupt
shared bank is held by bank identity, withholding dependent narration as well.
Transient R2 I/O/network exceptions are not classified as proven corruption;
no bytes or ready references are deleted. Shared exact-target/offset failures
retain their original validator error as the typed quality error's cause.

### Sampling

Successful first publication transactionally records the checks/validator and
pack checksum once, keyed by content ID. A pack with new dispatches advances its
voice's persisted generated count once; ordinals 20, 40, 60, … have `sample: true`
in operator status. Initial qualification packs count in that voice's sequence.
Cache hits, refresh, duplicate jobs/publication and new contracts assembled
entirely from reused clips do not advance the count. Failed work without a
validated pack does not count as a completed generated pack. Changing profiles
does not reset the voice counter.

Routine samples from otherwise approved/qualified, unflagged profiles deliver
without waiting for review. A rejection/hold/withdrawal immediately removes that
permission. Qualification, approval or hold checks are never skipped because a
pack was not selected for routine sampling. Structural/plausibility checks do
**not** prove intelligibility, language, loudness, faithful speech or legal use.

## Rights/source/provider/territory record and separate promotion

No live rights, voice or listening record was granted by this implementation.
Before any live approval, Matt must preserve an independently reviewed record
referenced by each scoped approval's `record`:

| Layer                 | Required exact review record                                                                                                                                          | Current state                                                                                                                             |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Source/text           | Pinned URL/revision/checksum, frozen normalized text/offsets, edition mapping and verification, credits, notices, Project Gutenberg/trademark treatment and anomalies | Existing provenance in `alice-preparation.md` / `scripts/alice-source.json`; not independent reverification or publication clearance here |
| Provider/model/output | Exact OpenRouter Kokoro/DeepInfra routing/profile/settings, applicable dated terms/authoritative clarifications, output-use conditions and residual-risk decisions    | No live authorization or additional legal determination                                                                                   |
| Voice                 | Each exact voice ID, available voice-source/documentation, permitted intended uses, unresolved layers and explicit owner risk decision                                | No new clearance; Apache weight licensing alone is not blanket clearance                                                                  |
| Territory             | Exact edition and narration distribution territories; worldwide pilot intent versus documented restrictions/authoritative advice                                      | No worldwide-clearance claim or silent US-only geoblocking                                                                                |
| Listening             | Matt, date, device/output, exact two actual opening identities/checksums and all nine cue hashes/observations per voice/profile revision                              | Fixture assertions only; **no actual voice qualified**                                                                                    |
| Public promotion      | Exact immutable promotion manifest, selected original Bella cue checksum equality, rights/listening records and Matt's explicit public-promotion/release decision     | Separate human gate; no upload/promotion command or permission supplied here                                                              |

Absence of legal/voice documentation is **neither proof of prohibition nor
clearance**. Resolve missing documentation with authoritative clarification or
an explicit recorded owner residual-risk decision. Technical provenance,
provider receipts, structural validation, listening preference, a successful
operator command and this implementation must not be substituted for each other.
Separate billing, rendering spend, provisioning, public asset promotion, release
and cutover approvals remain required.

## Verification evidence and limits

The focused real HTTP test first observed 405 instead of required unauthorized 401. After implementation it passed authenticated hold/release/withdraw, stale
revision 409, held/no-URL status and asset 404 while retaining validated bytes.
The qualification slice first failed because operator status lacked exact
approval fingerprints; green exercised independent scoped approvals, withheld
candidates, exact hashes, nine-cue evidence and eventual delivery. Four-voice,
sampling and validation guards extend this coverage; they are not all claimed
as independently observed production reds. The initial race check failed
because its fixture hook was not implemented; that harness setup red is not
claimed as a production bug.

All new audio is deterministic non-speech PCM. The quality fixture explicitly
substitutes synthetic `quality-first`/`quality-second` for the live pinned Alice
qualification mapping. Older generation scenarios have an explicit fixture-only
qualification bypass; the quality suite enables durable real gate behavior for
all four synthetic voices. Neither mechanism exists in the production entry.
No actual opening passage or selected private Bella recording was accessed.

Run history is deliberately not collapsed into a false complete pass:

- Initial focused quality suite: **6/6 passed**. Unit **165/165**, typecheck,
  adapter build and privacy audits passed; initial lint had one subsequently
  removed unused `_catalog` warning.
- Initial full generation command hit its **300-second tool timeout** during a
  representative voice workload. It was incomplete, not a pass. After session
  revival, verified issue-26 orphan Wrangler/workerd processes were stopped;
  no sibling process was touched.
- Authorized full retry: primary **5/5** and approvals **1/1** passed, then
  strict `JSON.parse` failed on formatted JSONC trailing commas. Shared
  `readWorkerConfig` now uses TypeScript's existing JSONC parser and rejects
  parser diagnostics. A focused regression accepts comments/trailing commas
  and rejects malformed configuration; it and the release-audit test passed.
- Next authorized full retry reached quality restart and failed solely on an
  unordered SQL counter-array comparison. All counts, qualification, holds and
  delivery assertions had passed. The test now compares counters by voice
  identity without sorting/mutating shared expected state.
- The next authorized unchanged-method full generation run completed **40
  passing tests**. Final self-review then identified that a known corrupted
  ready asset was denied but not persistently flagged. A new HTTP regression
  observed **6 passing / 1 failing** (`ready` instead of required `held` after
  delivery detected hash corruption). The bounded fix made this **7/7 passing**,
  including shared-bank dependent withdrawal and unchanged dispatch/pointer
  evidence. The strict-validator cause test likewise observed **7 passing /
  1 failing → 8 passing**. No transient I/O is labeled proven corruption.
- Final full generation rerun after that fix: **41 passed**, zero failures/skips,
  including existing actual browser decoding/playback, nine fail-closed provider
  modes, seven quality scenarios and persisted quality restart.
  `/tmp/issue26-generation-complete.log` is the final local execution log.

### Final verification

`git merge --no-edit cloudflare` reported **Already up to date** at the exact
baseline `71534978ff8d88a5bec2dbf777300a90477b7b3e`; no sibling branch was merged.
After that unchanged merge check and the bounded server-side integrity fix,
the following completed separately against the final sources/adapter output:

| Command                                                   | Observed result                                                                                         |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `npm test`                                                | **167 passed**, zero failures/skips, including JSONC and typed exact-content regressions                |
| `npm run lint`                                            | Passed, no warnings                                                                                     |
| `npm run typecheck`                                       | Passed                                                                                                  |
| `npm run build:worker`                                    | Passed, including both privacy/release audits; existing generated Base UI `??` warning remains nonfatal |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:generation` | **41 passed**, including 7 quality HTTP cases, persisted quality restart and existing browser playback  |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:worker`     | **58 passed** after the integrity fix: 7 private/practice, 8 legacy passage, 21 voice/cue, 22 edition   |
| `npm run check:private-audio`                             | Passed independently after the final adapter build/browser checks                                       |
| `git diff --check`                                        | Passed                                                                                                  |

Final local logs: `/tmp/issue26-unit-final.log`, `/tmp/issue26-build-final.log`,
`/tmp/issue26-worker-final.log`. The full generation command was
`PRACTICE_BROWSER_CHANNEL=chrome npm run test:generation`; all **41** tests
completed, including 8 nested identity subtests. Fixtures wrote only temporary
local emulator state; the controlled runners stopped their Workers and cleaned
generation persistence on completion. No production/runtime capacity or human
listening inference follows from these green synthetic/browser checks.

### Cross-lane integration and residual gates

#24 owns canonical auth, reservations/quotas/admission/recovery/pause and reader
session safety. Qualification preparation must continue through its same
`reserve(passageId, voice, {qualification:true})` policy, never bypass budget,
storage, launch fencing or paid-send locks. This branch is based on #23 and does
not independently implement or claim the parallel #24 controls. The supervisor
must preserve that third-option contract while integrating the lanes and rerun
combined safety/quality acceptance. #25 owns reader/session/catalog lifecycle;
its `held`/`unqualified` envelope has been preserved without changing UI code.

Production CPU/peak memory/concurrency, real provider metadata/latency/cost,
actual Alice source re-verification, private selected-cue checksum comparison,
real human listening, rights/territories, paid authorization and public promotion
remain unqualified. The existing generated Base UI `??` build warning remains
nonfatal; no dependency migration/audit upgrade was made. Independent supervisor
review/integration is required before acceptance or issue closure.

## #26 fresh-context review fixes

The bounded review-fix pass began at `87cec492` (implementation `c909886`).
Integration `cloudflare` remains exactly
`71534978ff8d88a5bec2dbf777300a90477b7b3e`; neither concurrent #24 nor #25 was
merged or edited. Repository/TDD guidance, the supplied #26/#17 specs and both
review reports were read. The approved acceptance seam remains real local
HTTP → Workflow → SQLite Durable Object → private R2, with synthetic provider
PCM only. No UI, sibling auth/API, production catalog or provider-lock changes
were made.

### Bounded changes

- Withdrawal is terminal inside the same compare-and-set transaction that checks
  the control revision. Both stale and current-revision `hold`/`release` attempts
  return 409 without consuming a revision or restoring pack/bank delivery.
- Workflow iteration takes only a bounded integer `utteranceCount` from the
  ledger's authoritative effective approval selection. It no longer consults a
  second static approval catalog. `begin` fences asynchronous selection/bank
  checks with the quality epoch and catalog snapshot; each clip and publication
  still reselect and verify exact identity. No audio/text payload was added to
  Workflow step results, and no retry or paid-send authorization was added.
- Operator candidate inspection validates the checksum and strict complete pack;
  bank inspection, bank listening evidence and status share strict bank checks.
  Typed proven integrity failures persist identity-scoped automated holds before
  reporting the inspection failure. Status includes the resulting hold and
  updated qualification in that same response. R2 read exceptions are not typed
  integrity failures and do not create holds. Ready pointers, dispatch journals
  and underlying bytes are retained; nothing deletes, regenerates or retries
  inference to repair corruption.

### Observed reds, greens and fixture limits

The new `tests/worker/generation-quality-review.test.mjs` runs in its own fresh
local persistence directory with **all configured approval arrays empty**
(`FIXTURE_EMPTY_APPROVALS:true`, isolated fixture entry only). Grants are recorded
solely through authenticated HTTP. Synthetic review records explicitly say they
are fixture assertions, **not actual listening**.

- Terminal withdrawal: **1 failing → 1 passing**; a current-revision `hold` after
  withdrawal originally returned 200 instead of 409. Green covers both pack and
  bank, stale/current revisions, unchanged withdrawal revision, missing public
  URL/hash and JSON 404 delivery, including dependent narration.
- HTTP-only approvals: a focused run observed **reconciliation instead of
  unqualified** after successful authenticated grants. The ledger-count fix
  yielded **2/2 passing**, including withheld first/second candidates and exact
  synthetic listening records. An earlier combined red also stranded the
  single active job and consequently paused the following case; that cascading
  pause is not a separate defect claim.
- Accepted opening corruption: **2 passing / 1 failing → 3 passing**. After
  authenticated inspection reported the checksum failure, status originally
  remained `ready`; it now reports `held` with no URL/hash and denies both pack
  and dependent bank. The same test first injects transient R2 read errors into
  candidate, candidate-bank and status inspection and verifies no hold/audit
  mutation. R2 checksum/size evidence and the original pointer/dispatch count
  remain unchanged after denial.
- Bank status corruption: **3 passing / 1 failing → 4 passing**. Operator status
  originally left a corrupt accepted bank active; it now reports the automated
  hold and unqualified profile immediately, denying both dependent opening
  packs while preserving their pointers, dispatch counts and corrupt bank bytes.
- Two additional guards passed on their first run and are **not claimed as
  independently observed production reds**: candidate-bank inspection rejects
  a checksum-matching but structurally invalid bank and holds it; revoking a
  durable publication grant during qualification publication prevents the ready
  pointer, and restoring that grant/refreshing never buys another send.

The original seven-case quality suite initially became **3 passing / 4 failing**:
its deliberate changed-bank-checksum status probe now correctly persists a hold,
so simply resetting the fixture catalog no longer restores authorization. The
fixture test now explicitly observes that automated hold and records an
HTTP-authenticated release only after restoring the original catalog/bytes.
The unchanged sampling/race/public-delivery integrity assertions then passed
**7/7**. This is intentional durable-hold behavior, not an automatic release or
weakened validator. Final new review coverage is **6/6 passing**.

### Review-fix final verification

Expensive commands ran separately with adequate timeouts; all completed. The
complete generation runner includes the new isolated empty-approval stage.

| Command                                                   | Observed result                                                                                                                     |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                                                | **167 passed**, zero failures/skips                                                                                                 |
| `npm run lint`                                            | Passed, no warnings                                                                                                                 |
| `npm run typecheck`                                       | Passed                                                                                                                              |
| `npm run build:worker`                                    | Passed, including privacy/release audits; existing generated Base UI `??` warning remains nonfatal                                  |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:generation` | **47 passed**, zero failures/skips; existing browser playback, all failure/identity/quality/restart cases and six new review guards |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:worker`     | **58 passed**, zero failures/skips across private/practice, legacy passage, voice/cue and edition browser suites                    |
| `npm run check:private-audio`                             | Passed independently after build/browser suites                                                                                     |
| `git diff --check`                                        | Passed                                                                                                                              |

Local logs are `/tmp/issue26-review-{unit,lint,typecheck,build,generation,worker}.log`;
focused red/green logs use `/tmp/issue26-review-*.log`, and the original quality
rerun is `/tmp/issue26-existing-quality-green.log`. Expected negative-fixture
Workflow errors (including approval withdrawal) appear in emulator logs; the
assertions verify fail-closed outcomes. No failed or timed-out final command is
represented as a pass.

All new audio remains deterministic non-speech test PCM. The strict-bank fixture
intentionally supplies invalid synthetic content with a matching configured
checksum; it is not a real qualification or a production mutation path. Only
local emulator state was written and cleaned by the runners. No cloud access,
paid inference, provisioning, private recordings, credentials/`.env`, uploads,
deployment, push, issue changes or sibling merges occurred. Real listening,
rights/provider/territory/public-promotion approval, production resource
qualification and combined #24/#25 integration remain separate gates. Supervisor
review/merge/acceptance is still required.

## Combined #24/#25/#26 follow-up

The standalone/provisional integration limitations above are superseded only by
[hosted-generation-integration.md](hosted-generation-integration.md), which
records the real combined admission/quality/reader runs and remaining independent
review gate. Provisional #25 session/purpose adapters and the #26 test-only
qualification override are removed; synthetic transport-status injections remain
transport-only evidence. No real rights/listening/publication or paid enablement
is implied by combined local tests.
