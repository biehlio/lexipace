# Combined hosted generation #24 / #25 / #26

## Checkpoint (combined gate still open)

Started clean on `hosted-generation/combined-24-25-26` at accepted #26
`d52be58ee0105472187672c287abba1f072695fe`. Confirmed exact local refs and
merged, without reset/cherry-pick, accepted #24
`f6bc120129bd086f99b5c4b76305b876f7fa0cf9` (merge `a64962c`), then #25
`0a43e04be638208e1045ffd53c45e5fac020f43a` (merge `6e0dace`).
`cloudflare` is not moved. No remote, paid provider, private audio, credentials,
.env, uploads, provisioning, deployment, DNS, push or issue changes occurred.
Only deterministic non-speech tones and local temporary emulator state are used.
No real rights, Matt listening, publication or capacity acceptance is asserted.

Read repository AGENTS/CLAUDE, TDD and merge-conflict skills; exact #24/#25/#26
and #17 JSON under `/tmp/lexipace-review-{24,25,26}`; prior generation safety,
quality, shared-generation, partial-edition and voice/cue records; installed
Next 16.4.6 client/server, route-handler, deployment/platform guidance and UI
ADR. No UI component/style change was required.

## Deliberate conflict resolutions

- #24 owns session/advance, durable admission, reservations, issuance, scheduler,
  recovery and epoch fences. #26 effective durable approvals/qualification,
  immutable profile/bank pins, holds, integrity flags, sampling and terminal
  withdrawals wrap reservation, execution, status and delivery. Workflows obtain
  bounded utterance count from the authoritative DO (the empty-configured-
  approval Workflow regression remains), not a separate static catalog.
- Quality operator prepare derives `qualification:true` only after real Bearer
  authentication. Supervisor explicitly approved requiring the same real
  current/next cookie/IP admission, issuance and quotas as anonymous readers.
  It skips prior listening qualification only, not rights/structural gates,
  bot issuance, reservations or fencing. Anonymous extra qualification fields
  are rejected. Operators currently need real session/bot issuance too;
  production bot verification remains closed, including for operators.
- One boolean `authorizeOperator` requires server-only
  `GENERATION_OPERATOR_TOKEN` (minimum 24 characters), exact Bearer matching;
  the #24 length/constant-work comparison is retained. No query auth.
- #25 cursor serializes cookie mutations using the shared #24 session protocol
  helper. `GenerationSessionCursor` names the wire response; `GenerationCursor`
  is the ownership/serialization class. Optional authorization callbacks replace
  fallback issuance; lookahead never binds current to next.
- Removed #25's provisional session/advance response endpoints and lookahead
  purpose stripping. Reader tests now reach real HTTP/DO admission and real
  quality/status/delivery gates. Existing deliberately injected transport-status
  browser cases remain transport tests, not evidence of server gates.
- Shared bounded JSON reader, Workflow launcher, test Worker launcher and JSONC
  parser are retained. All generation, quality, safety/crash/queue and legacy
  browser orchestration categories are preserved. Suite fixture authorization
  is explicit and shared, not production configuration.

No durable schema version or catalog identity was reset. Immutable profile/bank
conflicts fail closed. Historical #26 ready jobs remain usable only through
current quality checks; pre-#24 unfinished jobs lack reservations and cannot
silently acquire authorization/resume. They require operator inspection/new
explicit migration planning, not deletion or a fabricated reservation.

## Explicit synthetic qualification fixture boundary

Supervisor approved replacing the old fixture `qualified() => true` override
with explicit _preexisting_ synthetic opening packs/bank evidence. Production
`qualified()` now runs unchanged in all suites. Test-only bootstrap seeds
strictly validated exact-identity complete packs in private local R2, records
explicit synthetic operator/listening assertions and no-dispatch historical
pack records (not new generation or new sampling ordinals). All object bytes
are inventoried before authorizing new work. Actual new reader jobs still use
real quotas and dispatch journals. The bootstrap is not in the production
entry and release auditing rejects its markers in production trees/output.

Dedicated quality mode removes only the preexisting fixture qualification
records, never actual debt/reservations/holds. Dedicated empty-approval tests
then exercise grants, real session -> operator prepare -> Workflow -> SQLite
DO -> R2 -> exact synthetic reviews -> independent qualification, all four
voices. These synthetic `reviewer: Matt` protocol assertions explicitly say
NOT human listening and confer no real approval.

## Observed checks and failures so far

Logs are local `/tmp/combined-*.log`; no timeout/partial run is called a pass.

- `npm ci`: passed, no dependency/lockfile edits.
- Early #24 `npm test`: 167 passed; early combined #25: 179 passed.
- Early combined lint/typecheck passed. One intermediate typecheck found the
  renamed cursor annotation; corrected. Both complete local worker builds
  passed privacy/release audits. An earlier merge-in-progress build failed
  because the audit reads stage-0 Git blobs; resolving the index fixed that,
  not disabling the audit. Existing generated Base UI `??` warning is nonfatal.
- Real safety basic: initial missing-session/error-envelope/historical-fixture
  indexing mismatches -> **5 passed**. Assertions now select the actual job by
  identity, not first seeded row; accounting remains exact and unchanged.
- Combined quality: initial held-before-pointer publication stranded a #24
  reconciliation job. Corrected publication to recheck effective current
  approvals after I/O while allowing held validated private candidates to retain
  immutable bytes/pointer; status/delivery still withhold them. Revoked grants
  still fence publication. All **14 quality tests passed**, including restart,
  corruption and terminal withdrawal (`combined-quality-green3.log`).
- Full `PRACTICE_BROWSER_CHANNEL=chrome npm run test:generation` completed
  successfully (`combined-generation-early4.log`): every original category,
  including 12 crash scenarios before/after restart, lost charged response,
  queued cancellation, publication/scheduler interleaving and bounded priority.
  Earlier runs exposed a test client trying to bind invalid arbitrary targets,
  and legacy assertions expecting paused rather than the now-real unqualified
  bank status; targets and exact status expectations were corrected, without
  weakening no-delivery/no-resend assertions.
- Real-admission `npm run test:partial`: **22/23 passed** initially; one assertion
  used the superseded cursor helper's error text. Corrected to the consolidated
  helper's exact error meaning; final rerun pending.
- New real combined browser suite initially **2/4 passed**. Diagnostic run
  establishes BOTH failures are test expectations, not substituted identities:
  (1) real held lookahead is correctly the exact held ID; after narration-off
  and Continue the current narration intentionally stays off and is NOT fetched
  until explicit Enable, so waiting for current held status too early is wrong;
  (2) an unqualified matching bank correctly returns HTTP404 BEFORE narration
  preparation, so initial browser failure is `Narration unavailable (HTTP 404)`
  rather than a prepare HTTP400. Next focused change is to assert explicit
  Enable for (1), exact bank-withholding error for (2), then finish actual
  candidate -> synthetic review -> ready/no-spoiler playback assertions.

## Remaining combined gate

Finish focused combined browser red/green and add it to permanent suite
orchestration. Rerun full unit/lint/typecheck/build:worker, full generation
(including safety and quality), real-admission partial reader, legacy Worker
Chrome, independent privacy/release audit and diff checks after formatting.
Record exact totals and final commit SHA. Supervisor independently reviews the
combined diff before any integration to cloudflare or issue acceptance. Real
provider/rights/listening/production-resource/public-promotion gates remain
separate and closed regardless of local green tests.

## Final checkpoint: environment-blocked validation, NOT combined acceptance

Final checkpoint supersedes the pending focused expectations above. Supervisor
explicitly directed stopping expensive validation after the reproducible Chrome
clock observation, not weakening assertions or trying unapproved flags/host audio
restarts. The combined review/integration gate remains **open**.

The new real combined browser suite now passes **4/4**
(`/tmp/combined-browser-green3.log`):

1. Real current/next/rebind rejection and missing-session/unauthorized operator /
   anonymous `qualification:true` rejection, with unchanged exact accounting,
   storage and provider sends; real current plus lookahead delivery.
2. Real exhausted call quota preserves cached current audio, independent cues
   and silent next progress without buying the newly selected voice.
3. Exact held lookahead survives Continue, explicit Enable observes held current;
   terminal withdrawal while a real asset request is awaiting network arrival
   yields actual HTTP404, retained input, and no new send on Retry.
4. A genuinely newly generated George opening/current candidate is public
   `unqualified`/HTTP404 until real operator review commands accept the exact two
   synthetic opening pack hashes and nine cue records. It then becomes ready,
   browser Retry preserves input, and explicit Enable skips old text and plays
   only the fully typed next word. No send occurs during approval/reuse.

The focused test fixes preserve off-until-explicit-Enable and assert the exact
bank HTTP404 failure, rather than fabricating status. The suite disables further
lookahead before unrelated control changes: a durable quality audit epoch change
can conservatively fence an in-flight operation into reconciliation. Detaching a
browser never cancels durable work, and tests do not erase its debt/recover around
it. No production bypass was introduced. `test:partial` permanently runs BOTH
original partial-reader and new combined-browser suites with separately isolated
local persistence; it still stops on a failed first suite rather than hiding it.
Release-audit unit coverage also rejects bootstrap/evidence markers.

### Final command results (separate invocations)

| Command                                                                                                                                                                         | Observed result / log                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                                                                                                                                                                      | **180/180**, no skips; `/tmp/combined-final-unit.log`                                                                                                                         |
| `npm run lint`                                                                                                                                                                  | Passed; `/tmp/combined-final-lint.log`                                                                                                                                        |
| `npm run typecheck`                                                                                                                                                             | Passed; `/tmp/combined-final-typecheck.log`                                                                                                                                   |
| `npm run build:worker`                                                                                                                                                          | Passed, including privacy/release audits; `/tmp/combined-final-build.log`; existing generated Base UI warning only                                                            |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:generation` (earlier complete combined run)                                                                                       | **83/83**, no skips, all 48 subprocess test groups/categories retained; `/tmp/combined-generation-early4.log`; not rerun after the final test/orchestration/docs-only changes |
| `READER_TEST_FILE=tests/browser/hosted-generation-integration.test.mjs READER_EDITION_URL=/__fixture/partial-edition.json PRACTICE_BROWSER_CHANNEL=chrome npm run test:partial` | **4/4**; `/tmp/combined-browser-green3.log`; focused genuine combined browser evidence                                                                                        |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:partial` (final default orchestration)                                                                                            | **FAILED**, original reader **22/23**; `/tmp/combined-final-partial.log`; subsequent combined browser group correctly not run after failure                                   |
| `PRACTICE_BROWSER_CHANNEL=chrome TEST_PATTERN='late generated audio' npm run test:partial`                                                                                      | Reproduced failure three times; `/tmp/combined-partial-focused-{rerun,diag,diag2}.log`                                                                                        |
| `PRACTICE_BROWSER_CHANNEL=chrome npm run test:worker`                                                                                                                           | **NOT RUN in combined worktree**; do not infer acceptance from standalone branch records                                                                                      |

### Exact blocker and minimal reproduction

The original reader test
`late generated audio requires Enable, skips backlog, and speaks only fully typed next-sentence clips while cues work independently`
passes preparation, decoding, retained input, explicit next-sentence activation,
no prior/backlog speech, unfinished-word silence and the exact `word:New` hash.
It times out waiting for the queued `sentence:11` source to start. Input is
exactly `Old words. New words.`; UI is `Narration decoded and ready` and
`Reading aloud`. After more than ten seconds both real AudioContexts report
`state: running`, but their `currentTime` remains **0.005333333333333333**.
The source cannot naturally complete if that clock does not advance. The test
now prints only synthetic input/plays and context state/time on this existing
failure, then rethrows unchanged. It does not stub callbacks, wait longer, mute
output or weaken any playback assertion.

This is evidence of a frozen observed audio clock; host/CoreAudio output failure
is an **environmental hypothesis, not a proven root cause**. An earlier same
combined reader run passed this exact case (7.095 s,
`/tmp/combined-partial-early.log`) but failed only the subsequently corrected
cursor error-message expectation. That earlier result is not final acceptance.

Non-secret runtime metadata: Node **24.10.0**, npm **11.6.1**, Chrome
**159.0.8154.59**, macOS **26.5.2 / 25F84**. After each failure the runner closed
its own browser/Worker and removed its temporary persistence. Process inspection
found no remaining Chrome/workerd from these commands. No host audio service or
unrelated process was stopped. Minimal next reproduction is the focused command
above against the already successful adapter build; investigate real browser
clock advancement noninvasively before rerunning the expensive complete gates.

Final post-format independent audit/diff/clean-tree results are recorded below
when committing this checkpoint. Remaining work is diagnostic validation plus
independent combined-diff review, NOT claimed software/rights/launch acceptance.

Post-format checkpoint checks: independent `npm run check:private-audio` passed
(`/tmp/combined-final-audit.log`), `git diff --check` passed, and both changed
browser/runner modules passed `node --check`. Formatter completed. All work is
committed on the combined branch; no staged files remain. `cloudflare` still
resolves to `d52be58ee0105472187672c287abba1f072695fe`.

## Fresh-context diagnostics checkpoint (still blocked, no app fix)

At clean `2f7ce57cf81e5f7316f45ae18cc749eb4a254a80`, the exact original
reader failure was reproduced before any edits:

```sh
PRACTICE_BROWSER_CHANNEL=chrome TEST_PATTERN='late generated audio' npm run test:partial
```

Result: **0 passed / 1 failed**, 12.399 s test duration,
`/tmp/combined-diagnostics-initial.log`. The expected queued `sentence:11`
never started within the unchanged 10 s assertion. Both real contexts were
`running` at `currentTime: 0.005333333333333333`; retained input was exactly
`Old words. New words.` and the only narration source was the expected
`word:New` hash. This is the actual app path, not a substituted scheduler.

### Ranked hypotheses and one-variable probes

Before probing, the supervisor received these ranked, falsifiable hypotheses:

1. Browser-external output/render blockage: a minimal real context and short
   buffer should also freeze in fresh Chrome and installed Chromium.
2. Chrome-specific backend regression: fresh Chrome should fail while installed
   Chromium advances and fires `onended`.
3. App/test instrumentation or scheduler regression: minimal Chrome should
   advance and end naturally while the actual app stalls.
4. Profile/session-specific fault: independent fresh Chrome launches should
   differ.

Added `scripts/diagnose-audio-clock.mjs`, a user-invoked diagnostic, **not an
ordinary CI gate**. It creates a fresh owned Playwright browser/profile and a
blank page, clicks a real button, resumes an unmodified AudioContext, connects
one 100 ms low-amplitude synthetic 440 Hz buffer to the real destination, and
observes it after 1 s. It asserts at least 100 ms of real clock progress and a
natural `onended`. It has no app, scheduler, prototype hooks, network, custom
browser flags, fake audio device, stubbed callback or host service changes.
Only browser version/channel, clock/state, elapsed time and completion are
reported; no audio hardware fingerprint or private input is collected. Each
launch closes its own browser in `finally`.

Sequential probes changed only browser selection, then repeated Chrome with a
fresh profile:

| Command                                                                 | Result            | Browser                                                | Wall observation / clock / ended         | Log                                 |
| ----------------------------------------------------------------------- | ----------------- | ------------------------------------------------------ | ---------------------------------------- | ----------------------------------- |
| `PRACTICE_BROWSER_CHANNEL=chrome node scripts/diagnose-audio-clock.mjs` | **FAIL**, 2.319 s | Chrome 159.0.8154.59                                   | 1008.2 ms / 0.005333333333333333 / false | `/tmp/combined-clock-chrome-1.log`  |
| `node scripts/diagnose-audio-clock.mjs`                                 | **FAIL**, 1.600 s | Installed bundled Chromium headless shell 159.0.8154.6 | 1008.6 ms / 0.005333333333333333 / false | `/tmp/combined-clock-bundled-1.log` |
| `PRACTICE_BROWSER_CHANNEL=chrome node scripts/diagnose-audio-clock.mjs` | **FAIL**, 1.652 s | Chrome 159.0.8154.59                                   | 1007.1 ms / 0.005333333333333333 / false | `/tmp/combined-clock-chrome-2.log`  |

All started at audio time 0 and reported `state: running`. The exact app-free
symptom reproduces in seconds, three out of three fresh launches. This excludes
the app scheduler and its test hooks as a **necessary cause** and does not
support a stale-profile explanation. It does **not** establish whether the
common Chromium backend, OS/output path or some other environment condition is
the root cause. Both browser builds share a major version; no broader browser
regression claim is made. No production change or speculative app fix was made.

### Human/environment action and unchanged acceptance limits

Supervisor authorized an explicit blocked checkpoint after these probes, not
host service changes, arbitrary flags or further playback suites known to lack
a functioning clock. A human should verify/select a working macOS audio output,
then rerun:

```sh
PRACTICE_BROWSER_CHANNEL=chrome node scripts/diagnose-audio-clock.mjs
```

Only after this passes should the exact focused app command above and the final
`test:partial`, Chrome `test:worker`, focused combined and affected generation
gates be rerun with adequate separate timeouts. A green probe alone is not app
acceptance. No CoreAudio restart, unrelated process termination, fake output,
callback substitution, timeout increase, weakened assertion, new download or
network installation occurred.

Prior evidence remains exactly that in the earlier table: **180/180 unit**,
**83/83 generation**, **4/4 focused combined browser**; final default partial
**22/23 failed**, legacy Worker Chrome **NOT RUN**. This diagnostic session adds
one exact focused app failure and three app-free failures, not any new full-suite
passes. The adapter build was reused unchanged for the original app repro;
diagnostic/docs edits do not alter its inputs. No final playback suites or
rebuild were run at this blocked checkpoint. Real admission, paid/auth/quota,
quality and all nonlocal acceptance gates remain untouched. `cloudflare` remains
`d52be58ee0105472187672c287abba1f072695fe`; independent production-code review
continues against `2f7ce57`, with this followup limited to diagnostic/docs evidence.

Checkpoint-only validation: `npm run lint` passed
(`/tmp/combined-diagnostics-lint.log`); `npm run check:private-audio` passed both
private-audio and generation-release audits
(`/tmp/combined-diagnostics-audit.log`); `node --check
scripts/diagnose-audio-clock.mjs` and `git diff --check` passed. No remaining
Chrome/Playwright/workerd/Wrangler processes appeared in the read-only process
inspection after the owned launches; no process was killed. No temporary app
instrumentation was added. The reusable diagnostic remains intentionally
separate from ordinary test orchestration. The combined acceptance gate is open.
