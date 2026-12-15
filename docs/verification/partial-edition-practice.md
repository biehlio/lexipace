# Partial-edition practice — #25 (standalone evidence)

## Scope and acceptance boundary

Branch `hosted-generation/issue-25` began clean at
`71534978ff8d88a5bec2dbf777300a90477b7b3e`. GitHub #25 and parent #17 were
fetched in full. Repository instructions, UI ADR, issue-tracker/domain docs,
shared-generation/voice-cue records, TDD skill, installed Next **16.4.6**
client-boundary/Playwright guidance, and shadcn skill/discovery were consulted.
The unavailable shadcn MCP was replaced with official CLI registry search and
Button/NativeSelect docs/examples; existing components/default styling remain.
Integration's untracked design/publication/experiment documents were read only
as context, not copied as implementation or treated as approval.

**This is not full integrated #25 acceptance.** The supervisor authorized
finishing this standalone implementation without waiting for the parallel
#24/#26 branches. Integration `cloudflare` remained at `7153497`;
`git merge --no-edit cloudflare` reported already up to date before final
validation. No sibling branch was merged or modified.

The actual #23 HTTP → Workflow → SQLite Durable Object → private local-R2
preparation/delivery path and browser decoding/playback are exercised. However,
`tests/fixtures/generation-worker.mjs` temporarily emulates the agreed
`session`/`advance` response protocol and removes `purpose: "lookahead"` before
calling the existing #23 prepare handler. It **does not enforce #24 admission,
quotas, cursor progression, bot controls or issuance/rebind safety**. Synthetic
held/unqualified/queued/running statuses exercise the reader transport at the
HTTP boundary, not the future #26 operator/quality implementation. Those
provisional adapters must be removed after reviewed integration, and the same
browser scenarios rerun through the real #24/#26 endpoints before claiming
combined acceptance. The ticket remains open for supervisor review/integration.

No paid inference, provider credentials, `.env` files, private recordings,
cloud login/provisioning, remote bindings, uploads, deploys, DNS, push, PR or
issue edits occurred. Existing private Bella cues were neither opened nor
regenerated. Production's empty approved catalog and paid-send throwing lock
remain unchanged. Synthetic tones/fixture grants are not real rights,
listening approval, fidelity evidence, production capacity or launch approval.

## Text catalog independent of narration

`scripts/partial-edition-catalog.mjs` exports an existing validated private
DRAFT into edition v2 text-only `catalog.json`. It uses `readDraft`'s existing
normalization/checksum/exact coverage/identity checks without `checkDraft`'s
whole-audio-completion gate. It removes every legacy placeholder `audioUrl`;
there are **no audio or generation URLs by default**. Four explicitly supplied
profile descriptors are validated by the normal hosted-edition loader when
opening the local preview. Unqualified descriptors do not grant publication or
matching-bank readiness.

The preview binds only `127.0.0.1`, serves only `/catalog.json`, rejects audio
paths with JSON 404, uses no-store responses, and rechecks the plan on requests.
An invalid re-export removes the stale catalog rather than leaving it ready.
The old complete private prepared-preview path is unchanged.

Explicit local use, after the existing pinned-source import:

```sh
node scripts/prepare-edition.mjs import <draft-version> <pinned-source-path>
node scripts/partial-edition-catalog.mjs <draft-version> <four-profile-json-path>
# Prints a loopback-only ALICE_EDITION_URL; does not publish or generate audio.
```

Independent read-only re-fetch of Project Gutenberg #11 matched the recorded
raw SHA-256 exactly:
`01b38ea4c710a84bc18d0bd41271a5a1a92b94e97b2812f4dece97d4a694725e`.
Offline import under Node **24.10.0 / ICU 77.1** reproduced the previously
recorded normalized text hash
`5b5d7897739fe6183b3cde47c2d266a081a90e9a13f4770207d07fe69337cc8e`.
An explicit temporary export and actual local HTTP load preserved all **12
ordered chapters / 158 passages**, from `c01-p001` through `c12-p013`, with
exact plan text and no audio/preparation entries. Newly created text-only
DRAFT files were removed afterwards. No actual Alice was added to public,
production catalog, fixtures or default bindings. Technical provenance and
stable normalized text do not establish worldwide publication rights.

## Reader and scheduler behavior

- The existing book picker exposes text separately from narration. Current
  generation state/reason, validated asset fetching and browser decoding are
  separate observable states. Queued/running/preparing poll within existing
  bounds; held/unqualified/failed/paused/reconciliation stop with retained
  input, Retry and silent practice. Unknown states, wrong ready paths or absent
  ready checksums fail closed; they cannot advertise/fetch a ready asset.
- User configuration offers **one next passage in the selected voice** or **off
  (current only)**; default is one. The setting lasts for the mounted visit and
  does not add another persistent user schema. No whole-book/four-voice loop is
  introduced. Current preparation settles before lookahead begins, respecting
  the existing single-global-job service. A paused next request is not silently
  retried into an unbounded queue; Continue requests that passage as current.
- Lookahead validates encoded bytes without creating an AudioContext or
  decoding/playing its narration. Its ready player transfers only for matching
  passage/voice and completed generated preload. Transfer replaces the previous
  cursor authorization and clears lookahead purpose for subsequent recovery.
  Unready generated preload detaches and the next passage requests current
  preparation instead. Ordinary prepared legacy preload ownership is retained.
- Independent matching cues activate from the user's opening action and work
  while narration prepares, fails or is off. Narration mute/Continue silently
  does not cancel an independent cue. Cue mute stays independent. Existing
  random nonrepetition/interruption/resumption rules remain covered.
- Late decoded narration stays off after any character attempt. **Enable
  narration** explicitly arms the next sentence from the current cursor (or a
  later sentence if typing advances during decoding). It preserves typed input,
  attempts, mistakes and timer; skips previous/current sentence words, pairs
  and readbacks; and queues no speech just because Enable was clicked.
  Subsequent speech still requires fully typed valid words/sentences. The
  activation cutoff survives ordinary Backspace corrections. No untyped
  sentence or old backlog is scheduled.
- Final-sentence activation displays **“Final sentence · narration will start
  at the next passage.”** It leaves this passage silent and enables the ordinary
  typing-driven behavior at the next passage, not continuous playback.
- Modern Continue silently disposes fetch/decode/output ownership but retains
  restartable player configuration. A later explicit Enable creates a **fresh
  AudioContext**, rechecks shared readiness and applies the same sentence rules.
  Legacy private Continue silently still removes its chosen audio as before.
- Global voice changes remain pending until Continue/chapter/open boundaries;
  restart keeps the active passage voice. Matching cues and narration remain
  bound to that active identity. Saved place remains text/edition based,
  voice-independent and browser-local. Reopening restarts the remembered
  passage, not partial text/scores. No account or cross-device state was added.
- Session activation versions, player load/context ownership and preload
  ownership fence stale response/decode/completion callbacks. Exit/navigation
  abort only browser fetches/timers, never send job cancellation. Another reader
  can join the same durable completed identity without another provider send.

### Focus correction

A real Chrome pointer regression was discovered in silent → Enable: input blur
inserted Resume typing and moved the vertically centered article between
pointerdown and pointerup, so the click landed on no button. Modern practice
controls now suppress that reflow only for an internal pointer-focus transfer.
Keyboard blur still offers Resume, and private/legacy behavior is unchanged.
No component colors, dimensions or default focus/interaction styles changed.

## Session/prepare contract for integration

`GenerationCursor.bind(passageId, advance = false)` returns a
`GenerationAuthorization`: an awaitable callback with `invalidate()` and
explicit `retry()` hooks. Cookie-changing requests are serialized across
mounted owners; per-owner epochs prevent obsolete callbacks rebinding a newer
passage. They are intentionally **not aborted**, so a late cookie response
settles before the next navigation's mutation. Browser text and cues do not wait
for authorization to complete. Failed admission is shared by current/lookahead,
not retried automatically. HTTP 401/403 invalidates the grant, and only a later
explicit Retry/Enable can rebind. No automatic second prepare or paid retry is
created by this mechanism.

Actual request order in this standalone client:

1. Opening, reopening or a chapter jump starts
   `POST /api/generation/session { passageId }`; Continue starts
   `POST /api/generation/advance { passageId }` for the immediate successor.
   Response validation expects `{ version: 1, current: passageId,
next: string | null, revision: positive integer }`.
2. Current player awaits that binding before
   `POST /api/generation/prepare { passageId, voice }`.
3. One-next player awaits the **same current binding**, then sends
   `{ passageId: nextId, voice: selectedVoice, purpose: "lookahead" }`.
   It does not bind the next passage early. Generation follows the same-origin
   pinned content/status/asset identity with bounded polling.
4. Navigation establishes a new binding before new preparation. After an
   expired/rejected grant, explicit retry rebinds the current approved passage
   via `session`, not an automatic retry of a potentially stale advance.

Narration-off retains its existing activation preference: an off current player
waits for explicit Enable; configured lookahead may still prepare its one next
passage. Cached validated bytes can be decoded without requesting another job;
new generation always awaits the correct binding.

**Pending #24 consolidation:** the supervisor supplied the intended low-level
API signatures `beginGenerationSession(passageId)` and
`advanceGenerationSession(passageId)`, both returning the cursor envelope above
from `lib/practice/generation-session.ts`. That reviewed file is not in this
baseline, so this branch implements the exact request protocol inside the
serialized cursor rather than importing absent sibling code. After integration,
replace that low-level fetch with those helpers; retain this lane's serialization,
epoch and explicit retry semantics. The shared transport's optional `authorize`
callback must suppress any implicit current-session bootstrap. Standalone
current requests without a callback may use #24's default begin helper, but
lookahead must never implicitly rebind to next. No #24 backend controls were
copied into this branch; `worker/jobs.mjs` and `worker/http.mjs` are untouched.

The generation envelope remains version 1 with id/statusUrl/state/reason;
queued/running/preparing/ready/failed/paused/reconciliation/held/unqualified are
typed states. Held/unqualified carry no ready asset URL/hash. Only validated
`ready` yields `/api/generation/assets/<contentId>`. Independent cue-bank
contract and edition v2 / pack v3 / bank v1 schemas remain unchanged.

## Red/green and validation evidence

Observed focused production reds (not every coverage expansion is red-first):

| Slice                                       | Observed red                                        | Green                                                                           |
| ------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------- |
| Next-sentence and final-sentence scheduling | Missing activation state, 2 failures                | Public session tests pass; prior/current clips excluded even after Backspace    |
| Catalog without audio                       | Catalog exporter absent                             | Exact ordered text-only local HTTP load, invalid plan withholds stale output    |
| Actual generated late-ready UI              | New ready/Enable status timed out                   | Local Worker → R2 → decode → explicit Enable passes                             |
| Modern silent recovery                      | Session became permanently silent                   | Restartable muted configuration and fresh-context explicit recovery pass        |
| Pointer Enable recovery                     | Pointerdown on Enable, pointerup/click on no button | Native pointer click and fresh activation pass; legacy keyboard tests pass      |
| Transferred preload recovery                | Obsolete previous-cursor callback prevented recheck | Current-purpose/current-authorization transfer passes after device interruption |
| Expired admission/lookahead                 | 2 session grants instead of 1                       | Shared invalidation blocks automatic reissue; explicit Retry rebinds            |

One additional focused restart regression initially timed out awaiting the fresh
decoding status: internal context replacement cleared its new observer.
Preserving the active observer while fencing the old load made this case pass;
the final partial suite includes it. The detach/join scenario deliberately uses
an unused selected voice and verifies actual `preparing` work before leaving,
not merely a previously cached ready asset.

The initial expanded browser run awaited a two-word sentence at the default
10-word readback threshold; configuring minimum 1 corrected the test, not
production scheduling. Another run passed all assertions but reported an
in-flight `route.fetch` after context disposal; teardown now waits for route
handlers before closing contexts. Initial focus-group handling hid legacy
Tab/Resume; pointer-only modern handling restored the unchanged legacy suite.
The generation failure test initially matched both the new status and the
existing alert; scoping to the alert corrected its ambiguous locator.

The first agent run hit its orchestration runtime limit with uncommitted sources
preserved. The supervisor authorized one same-method continuation. No owned
orphan Worker processes were found on resumption; sibling servers were left
untouched. No setup/harness/runtime substitution or cloud fallback was used.

Final checks ran after the latest `cloudflare` merge check, with expensive
commands in separate tool calls. No final command timed out:

| Command                                                   | Result                                                                                                   |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `npm test`                                                | **169 passed**, zero failures/skips                                                                      |
| `npm run lint`                                            | Passed                                                                                                   |
| `npm run typecheck`                                       | Passed                                                                                                   |
| `npm run build:worker`                                    | Passed, including privacy/release audits; existing generated Base UI suspicious `??` warning is nonfatal |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:partial`    | **23 passed**, zero failures/skips                                                                       |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:generation` | **32 passed**, including HTTP/approval/history/identity, browser, failure and closed-entry checks        |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:worker`     | **58 passed**: 7 private/practice, 8 legacy hosted, 21 voice/cue, 22 edition                             |
| `npm run check:private-audio`                             | Passed; no private packs/rendered WAVs or fixture grants in production output                            |
| `git diff --check`                                        | Passed                                                                                                   |

`test:partial` uses its own modular local fixture runner and is included in the
existing verification workflow. No second deployment owner was added. Its 23
browser cases cover actual generated current/next readiness and playback,
no-spoiler hash assertions, independent cues, final deferral, pending voices,
unavailable next/Continue, chapter/reopen progress, obsolete cursor/decode/
preload responses, detached shared jobs, explicit failure/expiry recovery and
fail-closed readiness. Transport-only lifecycle fixtures are explicitly marked;
none qualify real voices or prove #24/#26 backend safety.

## Bounded standards cleanup (standalone, after `b75f039`)

The independent standards review's P2 duplication note is addressed only in
local test startup. `scripts/test-worker-launcher.mjs` now provides:

- `launchTestWorker({ config, persistence, args = [], env })`: returns the
  Wrangler child synchronously. It retains `dev --local`, loopback-only
  `127.0.0.1`, OS-assigned Worker and inspector ports (`0`), ignored stdin,
  piped stdout and inherited stderr. Extra CLI arguments are appended unchanged;
  the caller supplies the full environment without helper-added bindings.
- `waitForWorkerReady(worker)`: forwards stdout unchanged, retains at most 8192
  characters for split-chunk `Ready on http://127.0.0.1:<port>` parsing, and
  retains the 450 attempts × 200 ms startup bound and `Worker exited` /
  `Worker startup timed out` errors. Known exited/signaled children fail before
  any observed URL can be returned. Optional `attempts`/`interval` overrides
  exist only for focused tests; both runners use the unchanged defaults.

Both runners assign their owned child before waiting. Environment setup,
partial-edition overrides/test selection, generation config/persistence changes,
approval/history/identity/fault/closed-entry orchestration, signals, test-child
exit handling and cleanup remain in their respective suites. **Merge guidance:**
parallel changes to `scripts/test-shared-generation.mjs` must retain their own
quality/safety orchestration and bindings; reuse this launch/readiness API rather
than replacing the suite with this branch's older orchestration. No general
process framework, runtime application changes or sibling merges were made.

The supervisor approved normalizing the two old readiness edge differences:
check both exit code and signal, and reject a stale ready URL from a child known
to have terminated. Eight focused helper tests cover split chunks, exact stdout
forwarding, first URL retention, bounded logs, non-loopback rejection, startup
exit/signal, exit during polling and stale readiness after exit/signal. Fake
children exercise these cases without launching extra servers or adding test
sleeps. Earlier checks passed with six helper tests / 175 unit tests before the
stale-readiness refinement; the following results are the **final reruns after
that refinement and delayed formatting**, not those earlier runs:

| Command                                                                                                                                                                       | Cleanup result                                                        |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `node --test tests/test-worker-launcher.test.mjs`                                                                                                                             | **8 passed**, zero failures/skips                                     |
| `npm test`                                                                                                                                                                    | **177 passed**, zero failures/skips                                   |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:partial`                                                                                                                        | **23 passed**, zero failures/skips                                    |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:generation`                                                                                                                     | **32 passed** across 16 child runs, zero failures/skips               |
| `npm run lint`                                                                                                                                                                | Passed                                                                |
| `npm run typecheck`                                                                                                                                                           | Passed                                                                |
| `npm run check:private-audio`                                                                                                                                                 | Passed; production release remains closed and synthetic grants absent |
| `node_modules/.bin/prettier --check scripts/test-worker-launcher.mjs scripts/test-partial-edition.mjs scripts/test-shared-generation.mjs tests/test-worker-launcher.test.mjs` | Passed                                                                |
| `git diff --check`                                                                                                                                                            | Passed                                                                |

Both Chrome runners used the existing local adapter output; no application
source changed and no new build was needed. Generation failure cases emitted
expected synthetic Worker errors while their fail-closed assertions passed.
No paid/cloud/private-audio/credential work was performed. These results are
standalone behavior-equivalence evidence only: **real #24 admission and #26
quality/safety integration remains blocked/not exercised on this branch**.
Even though #26 has separately passed review and integration is underway, this
cleanup does not incorporate it or authorize closing #25 or parent #17. A
supervisor-owned merge after #24 acceptance must remove provisional adapters,
resolve the real contracts and rerun combined HTTP/browser tests.

## Remaining acceptance gates

- Reviewed integration with real #24 `session`/`advance` admission and #26
  quality/approval contracts, removal of provisional fixture protocol adapters,
  and rerun of all affected HTTP/browser suites are **not completed here**.
- Independent supervisor review and integration are required; this standalone
  commit does not authorize closing #25 or parent #17.
- Real Alice publication, selected Bella-byte promotion, all four voice/cue-bank
  qualifications, real-provider metadata/performance, production CPU/memory,
  paid-spend/resource approval and deployment/cutover remain separately gated.
  Local synthetic software evidence cannot satisfy any of those rights,
  listening, operational or production claims.

## Combined #24/#25/#26 follow-up

The standalone/provisional integration limitations above are superseded only by
[hosted-generation-integration.md](hosted-generation-integration.md), which
records the real combined admission/quality/reader runs and remaining independent
review gate. Provisional #25 session/purpose adapters and the #26 test-only
qualification override are removed; synthetic transport-status injections remain
transport-only evidence. No real rights/listening/publication or paid enablement
is implied by combined local tests.
