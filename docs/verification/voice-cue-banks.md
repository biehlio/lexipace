# Global voices and reusable matching cue banks (#22)

## Scope and baseline

Implementation branch: `hosted-generation/issue-22`, clean baseline `9371810`
(the completed local-Workers #18 integration). Read GitHub #22 and parent #17
with `gh issue view --repo biehlio/lexipace`, repository agent/domain/ADR
instructions, the installed Next **16.4.6** client-component and Playwright
Guides, TDD skill, and shadcn skill. shadcn MCP is unavailable in this session;
CLI registry search/view/docs/info and official Native Select docs/examples
were used instead. Existing Base UI NativeSelect/Label/Button compositions and
component defaults are retained; no components, dependencies or styles added.

This is synthetic software evidence, not real-voice listening qualification,
public asset promotion, rights clearance, provider-generation infrastructure,
resource provisioning or deployment. No paid calls, provider credentials,
`.env` reads, private audio reads/copies, network uploads, login, DNS changes, push, PR
or issue closure occurred. No default generation request path was added.

## Exact delivery seam for #23 and #25

`loadHostedEdition(url, signal)` accepts intentional legacy edition **v1** or
new edition **v2**. Existing text/edition/chapter/passage IDs, normalization and
reading-place keys are unchanged. Version numbers describe JSON schemas, not
text revisions, qualification or provider model revisions.

Edition v2 retains v1's metadata and ordered chapters/passages, replacing each
passage's `audioUrl` with optional `audio: Partial<Record<Voice, string>>`.
An absent map or missing voice entry means **text is available, narration is
not available**; it does not start generation. Add future job/status delivery
at this boundary rather than inventing placeholder ready URLs. Every edition
v2 has exactly one descriptor for each of the four global voices in `voices`:

```ts
{
  version: 1,
  voice: "af_bella", // or am_michael, bf_emma, bm_george
  profileId: "immutable-profile-revision-id",
  cueBankId: "immutable-bank-revision-id",
  provider: "provider-route-identity",
  model: "model-identity",
  settings: { speed: 1, format: "pcm_s16le", sampleRate: 24000, channels: 1 },
  cueBankUrl?: "banks/immutable-bank-revision-id.json"
}
```

Relative asset URLs resolve against the edition response URL. URLs must be
HTTP(S), without userinfo. IDs must be nonempty URL-safe identifiers. Provider
and model strings describe provenance, not authorization. Profile IDs must
identify immutable **complete** provider/model/voice/render settings; change
IDs and obtain new qualification when any compatible setting changes. They
are not evidence of an upstream model revision. Descriptor schema v1 does
not assert a local renderer receipt, a provider receipt or qualification.
An absent `cueBankUrl` means no ready matching bank; do not offer narration
without it. Future authorized server publication must supply only approved,
qualified, non-held assets. Browser validation cannot grant those approvals.

Hosted passage **v3** and cue bank **v1** have explicit exported TypeScript
contracts (`HostedPassagePack`, `HostedCueBank`, `HostedRecording`) in
`lib/practice/hosted-passage.ts`. Both carry the exact identity triple:

```ts
const identity = { voice, profileId, cueBankId }
```

`loadPassageAudio(url, exactTarget, signal, identity)` opts into hosted v3;
it rejects other versions, mismatched identity, target/word-offset mismatch,
missing or extra narration recordings, malformed encoding and SHA-256
mismatch. Its payload is:

```ts
{
  version: 3, voice, profileId, cueBankId,
  target: "Go!",
  words: [{ start: 0, end: 2, text: "Go" }],
  clips: {
    "word:Go": { audio: "base64-WAV-bytes", sha256: "lowercase-hex-SHA256" },
    "sentence:0": { audio: "base64-WAV-bytes", sha256: "lowercase-hex-SHA256" }
  }
}
```

The required narration keys are exactly the existing case-sensitive isolated
words, connected pairs and sentence readbacks for the target, with **no cue
keys**. Reuses `wordIndex`, `requiredRecordings(..., 3)` and the shared exact
text/offset/coverage validator. Hashes cover decoded audio-file bytes, not the
base64 representation or JSON. Playback still uses browser decoding and rejects
silent buffers. This is not the complete server-side bounded WAV/quality
validator required from #23; do not interpret client acceptance as publication
or speech-fidelity evidence.

`loadCueBank(url, identity, signal)` independently validates this bank payload:

```ts
{
  version: 1, voice, profileId, cueBankId,
  cues: [
    { text: "Uh!", audio: "base64-WAV-bytes", sha256: "lowercase-hex-SHA256" },
    // Exactly Ah!, Eh!, Oo!, Ik!, Ut!, Ep!, Op!, Oi! follow in that order.
  ]
}
```

The nine exact texts/order and every checksum are mandatory; legacy Doh!,
Oops!, Whoops! are neither required nor accepted as replacements. No fake
local-renderer metadata is required. `CueBankStore` shares the in-flight and
validated encoded bank by voice/profile/bank/URL, **not by passage, book or
reader ID**. New passage players decode the same cached bank bytes into their
own browser contexts; this is fetch/encoded-byte reuse, not a promise of one
AudioContext or decode across the entire visit. Failed bank loads are evicted;
ordinary reuse neither synthesizes cues nor calls a generation endpoint.
Narration preparation depends on matching bank validation, while cue playback
does not depend on passage narration preparation. Navigation disposes players,
not another owner's shared bank load. The cache lasts for the mounted app
visit; HTTP caching across reloads is the eventual delivery service's concern.

## Reader/session behavior

- User configuration, outside the book picker, offers af_bella (default),
  am_michael, bf_emma and bm_george. `lexipace:voice` stores
  `{ version: 1, voice }` on the device. Unknown/af_heart preferences fall back
  to Bella. Blocked/quota storage falls back to the selected voice for this
  visit. Only `lexipace:voice` notifications from localStorage synchronize the
  preference, not active audio. A localStorage clear resets to the stored/default
  preference; unrelated keys, sessionStorage and unidentified storage areas do
  not discard the visit fallback. If localStorage access itself throws during
  notification handling, the visit fallback is retained.
- Active hosted v2 passage voice is captured at passage opening. Later choices
  show `Pending voice: …` and apply on Continue/chapter navigation/new opening,
  not during the current passage or its restart. Prefetch ownership includes
  the selected voice; superseded transfers/decodes/callbacks cannot replace
  the active passage. Reading place remains edition/text based, not voice based.
- `PracticeSession.start(target, narration?, { cues? })` opts into independent
  matching cues and immediate silent typing while narration prepares. Separate
  cue status/mute and narration status are observable in the session snapshot.
  Mistakes randomly choose a cue excluding the previous key; Backspace never
  adds a cue. Both players retain the shared scheduler's one-at-a-time playback,
  normal rate 1, sentence interruption/offset resumption and stale-callback
  fencing. Cue failure does not start queued narration over active speech.
- Narration mute, failure and Continue silently discard queued narration and
  readback without stopping an active independent cue or invalidating its
  completion. Cue mute and whole-session navigation still stop active cues.
- Cue mute does not mute narration. Ready cues work with narration missing,
  off or preparing. Narration-off and cue mute remain independent at later
  passages. Both contexts are activated from the explicit user opening action,
  with no preview/spoken untyped text. Later manual activation requires a user
  action as before.
- **Deliberate temporary #25 seam, approved by the supervisor:** if initial
  narration becomes ready after an actual character attempt, it stays off and
  displays “Narration ready · available at the next passage or restart.” Typed
  input, scoring and enabled matching cues survive. An initial decode cannot
  override explicit narration-off, even with zero input. Modern mid-passage
  Enable is disabled after any attempt; activation is allowed before input,
  on a clean restart of deferred readiness, or at a fresh passage. Full safe
  next-sentence activation/final-sentence deferral is **not claimed here** and
  belongs to #25. This avoids introducing an unsafe partial mid-passage Enable.
- Legacy edition v1/one-passage previews deliberately retain hosted pack v2;
  private files still use their valid pack v1/v2 contracts and recorded voices,
  including af_heart assets. New global choices do not relabel those recordings.
  Legacy mute, scoring, scheduling, readback, Keep/Pause typing and keyboard
  focus behavior remain covered by the unchanged legacy browser suites.

## Selected real af_bella cues: preservation boundary

Read-only context:
`/Users/mattbiehl/Documents/Mappings/lexipace-worktrees/cloudflare/docs/verification/openrouter-passage-experiment.md`,
sections “Second cue audition: 20 total, three reused” and “Final cue selection”.
The existing record identifies private `cues-af-bella/` ledger evidence and
`cues-af-bella-round-two/` artifacts beneath
`.private-audio/openrouter-experiment/`; it records byte-for-byte reuse of the
first three selections and the final nine texts. Those existing private
recordings remain untouched: this change edits only source/tests/docs and
creates no real audio files. All new banks are generated deterministic test
tones, not regenerated Bella cues or qualified other-voice banks.

The supplied context does **not** provide the selected nine checksum values.
No private ledger/audio was opened to obtain them. Therefore this run does not
claim independently recomputed private checksum equality. The owner/supervisor
must provide the exact selected checksum manifest and authorize promotion;
#27/public promotion must verify equality to those originals, not synthesize
substitutes. The unrelated af_heart passage-pack hash in the experiment record
is **not** evidence of the selected af_bella cue hashes.

## Red/green evidence

Tests use the approved public/session and browser/HTTP seams. Each production
slice followed an observed failing behavior; later guard/coverage expansions
that already passed are not claimed as red-first discoveries.

| Slice                              | Observed red                                                                              | Green evidence                                                                                               |
| ---------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Independent session cues           | Narration-muted mistakes produced `[]`, expected `cue:uh`, `cue:ah`                       | Session cue test plus legacy session/readback suites passed                                                  |
| Hosted delivery                    | `loadCueBank` export absent                                                               | HTTP fixture validates hosted v3/bank v1 identity, exact cues and checksum rejection without legacy receipts |
| Global setting/browser             | Local Worker timed out locating “Voice for all books”                                     | Four options, default, persistence, excerpt switch and hosted voice passed                                   |
| Legacy keyboard regression         | New cue button displaced Tab-to-Mute/Skip                                                 | Moved cue control after legacy controls; unchanged legacy browser suites passed                              |
| Cue-device failure                 | Queued narration count became 3 instead of 2 over an active sentence                      | Interrupted-cue-only resumption; session regression passed                                                   |
| Storage unavailable                | Selected voice reverted to Bella                                                          | In-memory preference fallback passed blocked-storage browser case                                            |
| Off at next boundary / quota write | Enable missing after Continue; saved Bella overrode newly chosen Emma after write failure | Narration-off retained independently; visit override survives failed writes                                  |
| Late narration readiness           | Session became `ready`, expected `muted` after a character attempt                        | Safe deferred-readiness state; session and Worker browser regressions passed                                 |

An additional browser run initially timed out expecting immediate speech after
Enable while decode was still loading. The test was corrected to wait for the
observable preparation state to finish; this was a test synchronization issue,
not a claimed production defect. Supervisor then confirmed the stricter
ready-but-off lifecycle above; its regression supersedes unsafe mid-passage
activation expectations.

Browser tests inspect real AudioContext activation, decoding and source starts;
recorded synthetic file hashes prove all four voices use only their own bank.
They cover deferred changes, obsolete prefetch and decode, bank mismatch/missing
version/profile, cues while preparing/off, independent mute, reuse across
passages and an excerpt/book round trip, voice-independent reading place and
late-readiness progress preservation. The production catalog remains Alice
only; no second public book was added for testing. Session tests also cover
nonrepeating keys, silence on Backspace, readback resume at saved offset,
stale completions, cue-device failure and no-input/manual-off activation.

## Commands and final verification

- `npm ci` — passed; existing ESLint peer-range warnings and four moderate
  dependency audit findings reported. No dependency/lockfile changes or
  automatic audit upgrades made.
- `node --test tests/voice-cue-session.test.mjs` — observed red failures above,
  then 6 passed.
- `node --test tests/voice-cue-contract.test.mjs tests/hosted-edition.test.mjs`
  — 5 passed. Other focused legacy session/readback/pack/transport runs passed.
- `git merge --no-edit cloudflare` — latest integration tip was
  `93718107589b3f8419f26bcb57dcd4165cb1f724`; already up to date, no unrelated
  changes reset. All final commands below were rerun after this merge check.
- `npm test` — **154 passed**, zero failures/skips.
- `npm run lint`, `npm run typecheck` — passed.
- `npm run build:worker` — passed on locked Next/OpenNext/Workers versions;
  generated upstream Base UI bundle emitted a nonfatal suspicious `??`
  coalescing warning. Build privacy audits passed.
- `PRACTICE_BROWSER_CHANNEL=chrome npm run test:worker` — local workerd app,
  54 passed: 7 legacy practice + 8 legacy hosted passage + 17 new voice/cue
  scenarios + 22 legacy hosted edition. Synthetic loopback HTTP fixtures only.
- `npm run check:private-audio` — passed: no private packs/rendered WAVs in
  tracked files, public output or adapter bundles.
- `git diff --check` — passed.

No production-runtime CPU/memory claim, generation-once infrastructure proof,
real-voice intelligibility, rights/quality qualification, exact private hash
verification, publication authorization or cloud deployment follows from these
checks. #23 owns generation/strict server validation and immutable publication;
#25 owns full mid-passage activation; real bank promotion remains gated.

## Accepted review follow-up on c383c3a

Scope: the two accepted behavioral findings and the local hosted-player
construction duplication only. The approved seams remain the public
`PracticeSession`/injected audio boundary and the browser UI/HTTP/storage
boundary. No UI markup, component styling, dependencies, delivery schemas,
eligibility rules, prefetch ownership or architecture changed.

### Observed red → green

- `node --test tests/voice-cue-session.test.mjs` initially reported **3 failed,
  6 passed**. Each new regression (narration mute, device failure, Continue
  silently) interrupted sentence readback with an independent cue, then
  observed cue `stop()` called **1** time instead of **0**. Narration-only
  cancellation now discards readback/words without cancelling that cue or its
  live completion. Whole-session exit still stops it. The regressions also
  assert retained input, cleared reading state, no cancelled sentence resume,
  nonrepeating later cues and obsolete-callback fencing.
- `node --test tests/voice-cue-session.test.mjs tests/practice-session.test.mjs tests/readback.test.mjs`
  then passed **77/77**, including unchanged legacy
  mute, readback, retry and stale-callback behavior.
- With a freshly built local Worker, the browser regression
  `unrelated reading-place storage events preserve the failed-write voice for the next passage`
  failed: selected `bf_emma` became `af_bella` after an
  unrelated localStorage reading-place event. The stored Bella value was
  deliberately retained while subsequent writes threw. After filtering the
  event key and storage area, the same test passed and Continue opened Emma,
  leaving the current Bella passage unchanged before Continue.
- Focused Worker/Chrome storage coverage then passed **5/5**: unrelated keys,
  sessionStorage voice/clear and unidentified-area events; actual second-tab
  localStorage voice updates and clear events; and a localStorage getter that
  throws on voice/clear notifications. Real updates/clear replace the visit
  preference without replacing current audio. Getter failure preserves it
  without an uncaught browser error. The cross-tab test initially hit a test
  harness error (`Please use browser.newContext()`); explicit per-test contexts
  fixed that setup issue. It was not a production red.
- Additional browser cue-continuity coverage passed **1/1**: an in-memory
  synthetic 2.5-second bank cue remains playing after Turn narration off,
  finishes naturally without `AudioBufferSourceNode.stop()`, and a later cue
  is stopped by Mute cues. This guard expansion is not claimed as red-first;
  the session regressions above supplied the narration defect's observed red.

Focused browser commands used
`PRACTICE_BROWSER_CHANNEL=chrome TEST_PATTERN='<pattern>' node
/tmp/issue-22-focused-worker.mjs`, with patterns `unrelated reading-place`,
`[sS]torage|another tab`, and `turning narration off`. That temporary launcher
only starts `wrangler dev --local` on a fresh loopback port with
`serveHostedFixture().voiceEditionUrl`, invokes
`node --test --test-name-pattern='<pattern>'
tests/browser/voice-cue-banks.test.mjs` with `PRACTICE_URL`, and stops its own
Worker/fixture. The permanent full-suite command below reproduces the green
coverage without this temporary launcher.

### Final verification of the follow-up

- `npm test` — **157 passed**, zero failures/skips (three new session cases).
- `npm run lint` — passed.
- `npm run typecheck` — passed.
- `npm run build:worker` — passed after the local helper extraction, including
  build privacy audits. The existing generated Base UI suspicious `??` warning
  remains nonfatal; no dependency upgrade was attempted.
- `PRACTICE_BROWSER_CHANNEL=chrome npm run test:worker` — **58 passed**, zero
  failures/skips: 7 legacy practice, 8 legacy hosted passage, 21 voice/cue
  scenarios (four net additions, one existing storage case strengthened),
  22 legacy hosted edition. Local workerd and synthetic loopback HTTP only.
- `npm run check:private-audio` — passed: no private packs/rendered WAVs in
  tracked files, public output or adapter bundles.
- `git diff --check` — passed.

The earlier real-voice/private-checksum, rights/quality qualification,
publication, generation infrastructure, full #25 activation and production
resource limitations still apply. No private audio or credentials were read,
no paid/provider calls or cloud resource actions were made, and nothing was
pushed or written to issues. Supervisor review/integration remains separate
from these local checks.

## #26 qualification follow-up

[generation-quality.md](generation-quality.md) documents the authenticated
versioned bank/publication approval and exact nine-cue listening-record contract,
independent of structural validation/browser decoding. Fixture assertions test
all four voices but grant no real acceptance. The original selected Bella bytes
and unavailable checksum/promotion manifest remain untouched and separately gated.

## Combined #24/#25/#26 follow-up

The standalone/provisional integration limitations above are superseded only by
[hosted-generation-integration.md](hosted-generation-integration.md), which
records the real combined admission/quality/reader runs and remaining independent
review gate. Provisional #25 session/purpose adapters and the #26 test-only
qualification override are removed; synthetic transport-status injections remain
transport-only evidence. No real rights/listening/publication or paid enablement
is implied by combined local tests.
