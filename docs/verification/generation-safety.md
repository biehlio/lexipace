# Anonymous generation safety and recovery (#24)

## Scope and authority

Branch `hosted-generation/issue-24` started clean at integration
`71534978ff8d88a5bec2dbf777300a90477b7b3e`. GitHub #24/#17, repository
instructions/domain/UI ADR, shared-generation and voice/cue verification,
TDD guidance, and installed Next 16.4.6 route-handler/deployment/environment
variable guides were read. No UI redesign, approval subsystem or new cloud
service was added. `approved()`, content/clip identity and strict validators
remain the eligibility/identity seams for #26.

**Paid inference remains code-locked**, with an empty production catalog and
closed production anonymous verification. No environment variable unlocks it.
No real provider requests, private audio/credentials/`.env` reads, cloud login,
provisioning, remote bindings, uploads, deployments, DNS, pushes or issue edits
were performed. Synthetic tones and grants exist only in the isolated local
fixture entry. They are not rights, listening, provider, production-capacity or
billing approval. This is application reservation enforcement, **not an exact
external/cloud bill ceiling** or exactly-once external inference.

## Public HTTP/cursor contract

The generation namespace is same-origin and no-store. Existing pack v3, bank
v1, content identities and generation status **version 1** are unchanged.
Unready responses have `id`, `state`, `statusUrl`, optional `reason`, and never
an asset URL/hash. Queue entries use `state: "preparing"` plus a queue reason;
safety/period pauses report `paused`. Delivery/status independently recheck the
current approved identity, and ready delivery remains available during a
spend/storage/operator pause. Silent practice has no admission dependency.

- `POST /api/generation/session` accepts exactly `{passageId}`. It binds or
  rebinds an approved current passage, including chapter jumps and saved-place
  reopen. Response: `{version:1,current,next:string|null,revision:number}`.
- `POST /api/generation/advance` accepts the same body and allows only the
  existing current passage (idempotent selection) or its immediate successor.
- `POST /api/generation/prepare` accepts `{passageId,voice}` for current demand,
  or adds exactly `purpose:"lookahead"` for that single successor. No arbitrary
  text/audio, batch, extra keys or unapproved voice is accepted. Body bound is
  256 streamed bytes. Missing/wrong/expired session or out-of-cursor target:
  JSON 403. Issuance/cursor rejection: JSON 429. Duplicate requests join the
  durable identity without a new reservation or paid attempt.

Catalog ordering within `catalogId` defines the successor unless the trusted
catalog supplies `nextPassageId`. An explicit successor still must pass normal
passage/voice approvals. A new session does not make an unapproved target valid.

The opaque `lexipace-generation` cookie is HttpOnly, SameSite=Strict,
Path=/api/generation, 24-hour expiry, Secure on HTTPS. Its token stays stable
on ordinary rebind; only issuance/replacement sets a cookie. Cursor revision
increases durably. Preparation rechecks the admitted revision after asynchronous
identity work, so an obsolete in-flight request cannot admit work against an
already replaced cursor. Cross-origin issuance is rejected. IP linkage uses
Cloudflare's trusted `CF-Connecting-IP` header, stored as a hash, not a raw IP.
Local fixtures explicitly supply example IPs and a deterministic bot verifier.
The production verifier always rejects, pending separately approved integration.

`lib/practice/generation-session.ts` exports:

```ts
type GenerationCursor = {
  version: 1
  current: string
  next: string | null
  revision: number
}
beginGenerationSession(passageId: string): Promise<GenerationCursor>
advanceGenerationSession(passageId: string): Promise<GenerationCursor>
```

Both low-level functions POST with `credentials:"same-origin"`, never abort a
cookie-changing request, never retry grants, and throw on HTTP/schema errors.
**#25 owns serialization** in `generation-cursor.ts`: queue cookie-changing
requests in navigation order, including their complete responses; aborting a
reader's audio fetch must not abort issuance. The standalone current transport
calls begin only when no `authorize?:()=>Promise<unknown>` callback is provided.
A supplied callback replaces that begin. Lookahead must use the callback and
`purpose:"lookahead"`; it never rebinds current to next. Do not use independent
concurrent issuance calls on rapid navigation. Initial simultaneous tabs can
mint separate cookies; durable IP/global limits still apply. This lane contains
only the low-level helper/minimal existing transport call, not #25's lifecycle.

## Durable policy, admission and accounting

One SQLite Durable Object, `shared-generation-v1`, serializes transactions.
There is one globally active job and one dispatch lock; Workflows steps have
retry limit **0**, with no lease-based automatic replacement. The durable job
journal outlives orchestration history. A stopped/ambiguous active job prevents
new queued reservations; existing queued work cannot run around it.

Default policy (operator can lower or boundedly tune issuance/queue limits):

| Control                                                 |         Default |
| ------------------------------------------------------- | --------------: |
| TTS allowance per explicitly authorized UTC month       |      $1 maximum |
| Reserved provider calls / synthesized UTF-16 characters | 2,000 / 100,000 |
| Managed R2 audio quota                                  |   1 GiB maximum |
| Waiting jobs, separate from the one active job          |               4 |
| Newly admitted jobs per session / IP per UTC day        |           4 / 8 |
| New sessions per IP / globally per fixed hour           |          4 / 32 |
| Cursor changes per session and IP per fixed hour        |         12 each |
| Live session records                                    |             256 |

Expired session/rate records are pruned on issuance. Clearing cookies, changing
voices, duplicate tabs or rebinding a cursor cannot refund IP/global accounting.
Anonymous IP/session controls are **not person identification**: NAT can block
unrelated readers, rotating addresses/bots can evade per-IP identity, and fixed
windows permit boundary bursts. Production bot verification and external
platform/key limits are prerequisites, not implemented live protections.

Admission reserves the complete distinct-utterance plan's calls, characters
and conservative integer microdollars **transactionally before dispatch**.
Pricing must be explicitly operator-verified, unexpired, positive per call and
character, and bound to each complete approved rendering profile hash. At most
1,000,000 microdollars ($1) can be configured for a UTC month. Price or profile
changes fence old allowances. Reducing quotas below reservations stops sends.
Unsent, failed and ambiguous TTS allowances are conservatively retained; there
is no automatic refund/top-up. Status shows reserved allowances, not a claim
about actual provider charges. The provider's actual metering unit, minimums,
fees, latency and key enforcement must be verified before any paid enablement.

A new UTC month is **not** a new grant: price verification and that exact period
must be explicitly authorized. Old queued reservations remain stopped even
after a fresh month's policy is authorized. They cannot silently acquire the
new month's allowance. There is no automatic rollover/retry purchase.

Each attempt reserves **42,000,000 storage bytes**: up to 12 MB of distinct clip
WAVs, 12 MB of response staging, 16 MB of complete pack, and 2 MB provenance.
Clip sums, receipt size (2 KiB), pack and provenance bounds are checked before
persistent overrun. Existing bank objects, staging, incomplete/conflicting
objects and unrelated objects in this dedicated managed bucket count in the
inventory, not just ready packs. Whole-bucket inventory is required before
admission; failed/unknown inventory closes admission. Inventory is bounded at
10,000 objects and never silently accepts an incomplete scan. Publication
reconciles actual bytes and releases that job's storage reservation only after
all object writes; other queued/ambiguous reservations remain counted. No
approved audio is automatically deleted. This assumes all managed writes use
this coordinator; independent external bucket writers require stopping work
and reinventory before reauthorization.

The bounded queue is FIFO within priority, prioritizes current demand, and
allows at most three selected current jobs before a waiting lookahead gets a
turn, counting idle admissions too. Every new job joins that same transactional
selector; a new admission cannot claim the publication-to-scheduling gap ahead
of waiting work. Joining queued lookahead as current promotes it. Stopped/expired-period
work never starts merely because capacity became free. Operator `drain` is the
bounded explicit scheduling command after a deliberate pause/recovery.

## Recovery and authenticated operator commands

`worker/operator-auth.mjs` exports
`authorizeOperator(request,env):boolean`. It requires an exact Bearer credential
matching server-only `GENERATION_OPERATOR_TOKEN` (at least 24 characters).
Missing config, Basic/query credentials and wrong tokens fail closed. No token
is returned, stored in job data, placed in client/public config or logged by
application code. #26 shares this helper for its separate quality route.
The tracked fixture token is a **local test credential only**, never production.

Use POST `/api/generation/operator` with JSON and the Authorization header;
unauthenticated calls get JSON 401. Invalid/conflicting commands get JSON 409
with a generic error. Example command bodies:

```json
{"command":"status"}
{"command":"pause","paused":true}
{"command":"objects"}
{"command":"inventory"}
{"command":"configure","monthlyMicrodollars":1000000,"storageBytes":1073741824}
{"command":"stop","id":"<content ID>"}
{"command":"cancel","id":"<never-started queued content ID>"}
{"command":"reconcile","id":"<content ID>"}
{"command":"resume","id":"<content ID>"}
{"command":"retry","id":"<content ID>","providerStopped":true,"acceptPossibleDuplicateCharge":true,"maxAdditionalMicrodollars":55}
{"command":"abandon","id":"<content ID>","providerStopped":true,"acceptLostReservation":true}
{"command":"drain"}
{"command":"cleanup","keys":["responses/<exact object key>.wav"],"confirmDeletion":true}
```

Configure authorization separately with `period:"YYYY-MM"` for the current UTC
month and `price:{profiles:["<approved profile ID>"],perCallMicrodollars:N,
perCharacterMicrodollars:N,verifiedUntil:<epoch milliseconds>}`. These are
operator assertions requiring real verified upper allowances, not discovery
of market prices. `price:null` closes new sends. Unpause separately; never
commit real credentials. `objects` lists at most 100 key/size entries per page
and accepts its returned cursor. Inventory counts but does not delete objects.
Cleanup requires pause, no active job/inventory, explicit exact supported keys
(at most 100), and deletion confirmation. No wildcard cleanup or automatic
approved-recording eviction exists. Metadata/job tombstones remain durable;
deleting audio does not authorize automatic regeneration or erase spend.

Successful provider response WAVs and real generation receipts are persisted
privately before clip checkpoint, then assembly/object writes, then ready
pointer last. Unknown dispatches retain dispatch ownership and both allowances.
A browser Retry, duplicate Workflow, lost history or restart cannot clear them.
`reconcile` reads/revalidates durable responses/checkpoints and repeats only
conditional object writes. It **never sends TTS**; partial recovery can return
409 after safely checkpointing a recoverable response. Missing/invalid receipts
or conflicting bytes remain private and stopped.

`cancel` applies only to never-started queued jobs (including old accounting
periods), not launched, sent or uncertain work. One transaction removes queue
ownership, releases only the job's storage reservation, increments its fencing
epoch and retains a permanent failed/cancelled tombstone. TTS accounting is
retained in the original period. Repeated cancellation/recovery, public Retry
and stale Workflow delivery cannot resurrect the content identity. Cancellation
does not launch replacement work; use explicit `drain` after deliberate recovery.

`resume` is only for a stopped known-safe job with no uncertain dispatch lock;
it uses its original still-valid allowance. `retry` requires explicit provider
stop/possible duplicate-charge acknowledgement and a maximum additional
allowance; it reserves a **whole additional attempt**, retaining the previous
allowance. There is at most **one authorized uncertain-send retry** and at most
**two recovery launches** per content job. Known history must be stopped before
recovery. In-memory provider/operation guards block concurrent recovery; epochs
fence stale steps and failure callbacks after a recovery/restart. Unknown old
history is not proof of an unsent call. The operator must obtain external
provider evidence before asserting `providerStopped`; no elapsed lease proves
that an external request ended. `abandon` retains TTS allowance and the clip's
uncertain tombstone, inventories actual bytes, releases job storage ownership,
and marks the content failed. It does not silently buy a replacement.

## Observed validation

Primary seam: real local HTTP -> Cloudflare Workflow -> SQLite Durable Object ->
private R2 emulator, with deterministic non-speech provider fixtures. Assertions
cover HTTP status/delivery, durable reservations and observed synthetic send
counts, not mocked Workflow/DO classes. Fixture-only fault/clock/damage controls
are not production endpoints.

Observed red/green slices:

- Operator request **405 -> authenticated 401 / authorized status 200**;
  configure initially 409, then explicit authorization/session/reservation to
  validated R2 delivery passed.
- Rollover clock fixture initially absent (404); with a working controllable
  clock the old implementation incorrectly reached `ready` after rollover.
  Green stops the active attempt and old queued work without replenishment.
- Expired-history explicit retry initially failed on the runtime's
  `instance.not_found`; handling that exact absence enabled the authorized,
  bounded recovery, while ordinary retries still cannot purchase.
- Lost-object-response injection initially lacked evidence that a write response
  was actually lost. The real-R2 fault wrapper now records four lost write
  responses, reconciles exact bytes and observes only four provider sends.

Additional guards are coverage expansions, not all red-first discoveries.
The JSONC fixture autoformatter initially added trailing commas incompatible
with the existing strict-JSON history loader; a file-scoped Prettier parser
constraint preserves valid JSON. The first full workload run hit the new
four-jobs/session default on its fifth planned workload. The test launcher now
explicitly authorizes eight jobs/session for that synthetic workload (plus
bounded test IP/issuance limits); separate controls tests use conservative
production defaults. Neither correction introduces an anonymous bypass.

The crash matrix covers reservation, dispatch journal, post-send, charged lost
response, response persistence, clip object/checkpoint, candidate asset,
before/after ready pointer and lost successful R2 write response. Each case is
restarted with preserved DO/R2 state and deliberately unavailable old Workflow
history. Most boundaries inject an exception then restart. One additional
**hard-after-dispatch** gate keeps the running RPC suspended after an observed
synthetic paid send; the launcher stops the local runtime before persistence,
then restarts and proves public requests cannot repurchase. This is not a claim
about every physical provider or production crash mode.

The full local generation run passed **66 tests** (including nested identity
checks), including 24 crash/restart checks, three browser playback/silent/Retry
checks and the existing nine invalid-provider-output cases. The queue workload
observed five overlapping jobs, **210,000,000 reserved bytes**, **152 sends**,
maximum provider concurrency **1**, current-before-lookahead order and final
actual-byte reconciliation. Charged lost responses preserve the first 55
microdollar reservation; underfunded/unauthorized retries fail, explicit retry
reserves another 55, and a second authorized paid retry is rejected. Missing
receipts, conflicting immutable assets, stale Workflow delivery, issuance/IP/
voice switching, storage fullness, explicit staging cleanup, unknown pricing,
period changes, approval withdrawal, private delivery and cache reuse are
exercised through the running service.

Final command evidence is recorded below after final reruns. Local wall time is
not isolate CPU, peak memory or real paid latency. Production Workers/Workflow/
R2 service limits, real provider receipt/metadata availability, pricing/key
limits, bot verification and external reconciliation still require separately
authorized qualification. Provider limits/alerts/limited funding/no automatic
top-up are layered prerequisites, never an exact total-cloud-charge promise.

### Prior implementation commands (before review fixes)

`git merge --no-edit cloudflare` reported already up to date at the original
`71534978ff8d88a5bec2dbf777300a90477b7b3e`; no sibling branch was merged.
Expensive commands were run separately with adequate timeouts.

| Command                                                   | Result                                                                                                           |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `npm ci`                                                  | Passed; existing ESLint peer-range warnings and four moderate dependency audit findings, no dependency changes   |
| `npm test`                                                | 165 passed, zero failures/skips                                                                                  |
| `npm run lint`                                            | Passed                                                                                                           |
| `npm run typecheck`                                       | Passed                                                                                                           |
| `npm run build:worker`                                    | Passed; build privacy/release audits passed; existing generated Base UI suspicious `??` warning remains nonfatal |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:generation` | 66 passed, zero failures/skips                                                                                   |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:worker`     | 58 passed: practice7, legacy passage8, voice/cue21, edition22                                                    |
| `npm run check:private-audio`                             | Passed                                                                                                           |
| `git diff --check`                                        | Passed                                                                                                           |

For #26's authenticated preparation seam, `reserve(passageId,voice,
{operator:true})` bypasses only anonymous cursor issuance, **never** approval,
identity, budget, storage, queue or dispatch controls. That context is not an
accepted public request field. #26 owns any qualification-candidate eligibility
extension and private withheld publication; this lane does not invent those
approvals. Its quality route must authenticate with the shared helper before
using the seam. #25 owns serialized open/advance/lookahead lifecycle integration.
Independent supervisor review/integration remains the acceptance gate.

## Standalone #24 review fixes (base `15af8dac`)

These changes address the two P1 queue findings and two P2 duplication notes;
they do not merge #25, #26 or newer integration work. The low-level
`generation-session.ts` API and boolean `authorizeOperator` helper are unchanged.
Paid inference remains unconditionally code-locked. The prior command/results
above are historical evidence, not reruns of this fix set.

Observed focused evidence through real local HTTP, Workflow, SQLite DO and R2:

- `GENERATION_SAFETY_ONLY=1 GENERATION_SAFETY_SCENARIO=controls npm run test:generation`:
  red at authenticated queued cancellation **409 instead of 200**; green with
  rollover, explicit authorization, cancellation and restored capacity. The old
  queue's 42,000,000-byte reservation is released; its 55 microdollars and the
  original period's total 165 microdollars remain accounted. Cancellation of an
  uncertain active job is rejected. A stale epoch-1 Workflow and public Retry
  leave the epoch-2 failed tombstone private. Fresh work is admitted into the
  recovered capacity and stopped before dispatch; **no additional provider
  sends** occur during cancellation/stale-delivery/restored-admission checks.
- `GENERATION_SAFETY_ONLY=1 GENERATION_SAFETY_SCENARIO=queue-interleaving npm run test:generation`:
  a fixture-only release gate holds the completed publication before Workflow
  scheduling, after the coordinator is observably idle with current work still
  queued. Red selected the newly arriving lookahead instead of that current
  job. Green selects the waiting current job, preserves the one-slot queue
  bound, delivers all three jobs with **144 synthetic sends**, and observes
  maximum provider concurrency **1**. This gate does not manufacture admission.
- `GENERATION_SAFETY_ONLY=1 GENERATION_SAFETY_SCENARIO=queue npm run test:generation`:
  green; all original reservation, duplicate, delivery and concurrency checks
  retained. The expected order now includes the initial idle current selection
  in the three-current streak: initial current, two waiting currents, lookahead,
  final current (**152 sends**, **210,000,000 reserved bytes**, concurrency **1**).
- `GENERATION_SAFETY_ONLY=1 GENERATION_SAFETY_SCENARIO=basic npm run test:generation`:
  **5 passed** before and after helper extraction. New HTTP characterization
  preserves preparation 400/error bodies, session 429 and operator 409 for
  malformed/non-object/oversized streamed input, including UTF-8 byte bounds.
  The first characterization attempt incorrectly expected a bodyless network
  POST to expose a null stream; the runtime supplies an empty stream and the
  existing response is `Generation unavailable`. The expectation was corrected
  against the unchanged implementation, not treated as a production bug fix.
  Shared parsing retains reader cancellation and finally-released locks; shape
  validation and endpoint-specific error handling remain at the HTTP boundary.

`launch-generation.mjs` now owns Workflow creation/epoch propagation and
ambiguous-launch reconciliation for admission, scheduling and explicit recovery.
It introduces no retries and does not select jobs or clear ownership. Queue
selection remains in the ledger transaction; explicit recovery retains its
existing active-job authorization and fencing rules. The extraction is a
behavior-preserving refactor, not a new red-first ambiguity discovery.

### Review-fix full reruns

Commands below ran separately after the code/test changes and targeted Prettier
formatting; no dependencies were changed or reinstalled in this fix pass.

| Command                                                   | Result                                                                                                           |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `npm test`                                                | 165 passed; zero failures/skips                                                                                  |
| `npm run lint`                                            | Passed                                                                                                           |
| `npm run typecheck`                                       | Passed                                                                                                           |
| `npm run build:worker`                                    | Passed; privacy/release audits passed; existing generated Base UI suspicious `??` warning remains nonfatal       |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:generation` | 68 passed; zero failures/skips, including all crash/restart and browser checks plus the new HTTP/gap regressions |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:worker`     | 58 passed; practice 7, legacy passage 8, voice/cue 21, edition 22; zero failures/skips                           |
| `npm run check:private-audio`                             | Passed; private audio absent and production generation entry closed                                              |
| `git diff --check`                                        | Passed                                                                                                           |

Local run logs are `/tmp/issue24-{cancel-red,cancel-green,queue-red,queue-green,fairness,json-before,json-after,unit,lint,typecheck,build,generation-full,worker-full,privacy}.log`.
No paid/provider/cloud operations, credentials, private audio, deployments,
sibling edits, merges or remote writes were used. No production qualification
is implied. Independent re-review and combined safety/quality integration
acceptance remain supervisor-owned and are not satisfied by this standalone run.

## Combined #24/#25/#26 follow-up

The standalone/provisional integration limitations above are superseded only by
[hosted-generation-integration.md](hosted-generation-integration.md), which
records the real combined admission/quality/reader runs and remaining independent
review gate. Provisional #25 session/purpose adapters and the #26 test-only
qualification override are removed; synthetic transport-status injections remain
transport-only evidence. No real rights/listening/publication or paid enablement
is implied by combined local tests.
