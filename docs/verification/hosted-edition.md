# Hosted passage progression — #12 under #10

Implementation checkpoint, **not publication or a complete Alice edition**. The default private excerpt workflow and accepted #11 clip packaging remain unchanged. No real speech or full book was rendered for this issue. The tests use a clearly labelled, four-passage synthetic preview across three chapters, including a stanza break.

## Runtime seam for #13 / #14

Set `ALICE_EDITION_URL` to an externally served versioned JSON manifest. It takes precedence over `ALICE_PASSAGE_AUDIO_URL`; an invalid edition does not silently fall back to the one-passage preview. Unset both to retain private practice only. `app/page.tsx` passes the URL at request time, but **only the browser fetches it**, directly and without credentials. The URL is public configuration, never a secret. Use HTTPS and browser-readable CORS for hosted assets (loopback HTTP for development). Hosting, rights, cache/version policy and publication remain separate gates.

The exported `HostedEdition`, `HostedChapter` and `HostedPassage` types and `loadHostedEdition` in `lib/practice/hosted-edition.ts` define the public seam. See the complete [synthetic manifest](../../tests/fixtures/hosted-edition.json), not an Alice source/provenance assertion.

- `version: 1` is the **manifest schema version**, not an edition/text/audio revision.
- `id` identifies the edition. Chapter IDs are unique within it; passage IDs are unique across all its chapters. IDs are nonempty ASCII letters/digits plus `.`, `_`, `-`, starting with a letter/digit.
- Edition `title`, `author`, `source`, `sourceLabel` provide displayed credits; they are not rights clearance. `source` is an HTTP(S) reference.
- `chapters` and each chapter's `passages` are nonempty ordered arrays. Each chapter has `id`, `title`; each passage has `id`, exact `text`, `audioUrl`.
- Keep edition/chapter/passage IDs stable independently of audio asset URLs. Audio-only updates must not change text identity. Preserve passage identity for recognizable text corrections where appropriate; reading-place storage, correction matching/fallback and migrations belong to #13, not schema `version`.
- Targets are already keyboard-ready printable ASCII, with LF line/stanza breaks permitted and no outer whitespace. The browser rejects unsupported target characters rather than silently normalizing against different audio. Preparation owns normalization. Enter enters one expected LF; blank lines require another Enter. Prose Enter remains ignored, as before; composing Enter is not consumed.
- Resolve relative `audioUrl` and `source` references against the final manifest response URL. Only HTTP(S) URLs without embedded credentials are accepted. Audio stays in the existing exact-target **version-2 per-passage pack** with complete word/pair/cue/sentence coverage. No chapter/book audio pack or new codec is introduced.

The manifest carries navigation metadata/text, not eager audio. The first book click activates audio without preview, picker or another Start. Only the active passage is decoded. Once it is ready, at most **one next passage** is fetched/validated as encoded clips, without another AudioContext or speculative decoding. Continue transfers that prepared player to the session. Old active audio is stopped, its context closed and buffer map cleared. Other jumps/Exit abort and drop the speculative load; context identity and existing session activation tokens reject obsolete fetch/decode/playback completions. A failed preload is nonfatal and the active passage still offers ordinary audio retry/silent recovery.

Completion exposes Continue immediately, including during final readback, but never advances automatically. Staying allows readback to finish. Continue or chapter navigation stops it. The picker always offers each chapter's **first passage**, including revisiting the current chapter. After the final passage the message is “You’ve reached the end of this edition. You can revisit any chapter.” It does not claim all earlier content was practiced. Chapter navigation remains available, even during initial audio loading/failure and at the end. No local reading place is saved yet.

## Software evidence

Confirmed seams: existing browser harness with external synthetic assets; public manifest/passage loaders; unchanged session interface regressions (no scheduler change). New browser suite: `tests/browser/hosted-edition.test.mjs`; new loader suite: `tests/hosted-edition.test.mjs`.

Red → green slices:

1. Manifest load failed with `ERR_MODULE_NOT_FOUND`; ordered loading/relative URLs then passed. Invalid schema/identity/URLs/targets failed first with “Missing expected rejection” for schema version 2; validation then passed.
2. Book-click/progression failed waiting for the absent “Synthetic book preview” button; runtime manifest + explicit Continue then passed, including staying on completion until readback ends.
3. Bounded next preload failed waiting for `rest.json`; active-plus-one encoded preload then passed. The same browser check verifies a single fetch on Continue, no final-passage eager request, stop/context disposal, and previous AudioBuffer wrappers becoming unreachable after browser-requested GC. This is not a total-process memory measurement.
4. Current-chapter revisit failed with picker value `opening` instead of the neutral jump action; neutral picker then passed. Regression journeys cover all passages/chapter boundaries and accurate end messaging after a jump past skipped content.
5. Real-key verse progression failed to finish with 100% accuracy because the single-line input ignored Enter; expected-LF handling then passed. A follow-up non-BMP-mistake regression failed to finish at 96%/one mistake when the adapter indexed UTF-16 units; using the existing character-position count then passed. Exact text, mistakes, timer, readback batching and ordinary prose behavior are unchanged.

Additional regressions cover jumps during active fetch, next preload and an in-flight decode; late responses cannot reopen a stale passage or start preview speech. Failed preloads and manifest retry are covered. Original private and one-passage hosted browser suites remain separate to prove backward compatibility.

Reproduce from this worktree (all browser launchers use isolated OS-assigned loopback ports and stop only their own servers):

```sh
npm ci --ignore-scripts
node --test tests/hosted-edition.test.mjs tests/hosted-passage.test.mjs
npm test
npm run lint
npm run typecheck
npm run build                  # includes private-asset guard
npm run test:browser           # private journeys
npm run test:hosted            # #11 one-passage journeys
npm run test:edition           # #12 multi-chapter journeys
PRACTICE_BROWSER_CHANNEL=chrome npm run test:edition
npm run check:private-audio
```

Final software checks passed: 4/4 focused loader tests, 81/81 full Node tests, 6/6 private browser journeys, 8/8 original hosted browser journeys, and 10/10 edition journeys in both bundled Chromium and installed Chrome. Lint, TypeScript, production build, private-asset guard and `git diff --check` passed. Isolated desktop screenshots at 1440×900 (practice) and 1024×768 (final message/navigation) were inspected with no clipping/overlap observed; this is UI inspection, not listening evidence.

shadcn MCP is unavailable in the worker tool allowlist. Official shadcn CLI registry search, Base UI native-select/button docs and usage examples were inspected; existing components/defaults were reused without styling/theme changes or new packages. Installed Next client/server, `use client`, environment-variable and `connection()` guides were read before source edits. Automatic write/edit LSP diagnostics reported changed TypeScript/TSX clean; a separate callable LSP tool is not exposed in this worker. Full TypeScript/lint/build validation complements those diagnostics.

## Acceptance reconciliation

#12's four software criteria are satisfied by implementation `4d372be` and review cleanup `4de6e296ecfa9aee7b26c149eacf83ac4fdcefd0`, fast-forwarded into `integration/hosted-alice-pilot` from `51095894398c7cf42aa3d4f99797058b3c5ea3f5`:

1. Active-only decoding, one encoded next-passage preload, ownership transfer and old-buffer release: `PreparedAudioPlayer.preload/activate/dispose`, the component preload effect, and the browser test “only active and next audio load; Continue cancels readback and releases old decoded buffers”.
2. Explicit Continue, uninterrupted final readback while staying, cancellation on navigation and stale-load rejection: the first two edition browser journeys plus jumps during active fetch, speculative preload and decode.
3. Chapter-first navigation, revisiting the current chapter, traversal through verse and accurate final messaging without skipped-passage credit: the chapter-boundary and chapter-picker browser journeys. Navigation remains available at the end.
4. `tests/browser/hosted-edition.test.mjs` covers the synthetic multi-chapter journey and loading jumps. No durable reading place was added.

Independent spec review found no issues; standards review had no hard violations and one P2 duplication note. The cleanup shares only hosted-session setup in synchronous `startHosted`; both click paths still reach `session.start` and audio activation before any awaited boundary. Passage selection/preload ownership stays in `openPassage`. The note is addressed with no new behavior or styling change.

Independent post-merge checks passed in integration: 81/81 Node tests (zero skipped), lint, TypeScript, private-asset guard and `git diff --check`. The successful production build, 6/6 private, 8/8 hosted and 10/10 edition browser journeys, plus 10/10 installed-Chrome edition journeys, were already rerun after the cleanup in the issue worktree; those logs were inspected, not rerun in integration. Integration's running Next dev demo and its `.next` were not rebuilt or restarted. Existing user table alignment in `hosted-passage.md` was restored byte-for-byte as the sole unstaged change, not committed.

## Launch a multi-chapter preview

Use an **idle dedicated preview worktree**, not the integration checkout while its demo is running. For the synthetic fixture (tones, not narration), keep this asset-server command running in one terminal:

```sh
node --input-type=module -e 'import { serveHostedFixture } from "./tests/browser/hosted-fixture.mjs"; const fixture = await serveHostedFixture(); console.log(`ALICE_EDITION_URL=${fixture.editionUrl} npm run listen -- "Synthetic multi-chapter preview"`);'
```

In a second terminal in the same idle worktree, run the printed `ALICE_EDITION_URL=... npm run listen -- "Synthetic multi-chapter preview"` command, then open its printed app URL and click **Synthetic book preview**. Both ports are OS-assigned. Stop only these preview processes when done; do not replace the existing user demos on ports 49682/49683. For privately prepared real narration, use the same launch command with its externally served manifest URL instead. This is opt-in preview configuration, not publication.

## Human validation and separate scope

Synthetic tones prove transport, decoding, cancellation and UI behavior, **not acoustic quality**. Browser chapter selection uses Playwright’s native-select API (programmatic selection), not the actual OS popup. Manual desktop keyboard operation of that popup and real full-edition passage-transition listening were not observed. These are not additional acceptance gates in #12's four software criteria; full-edition transition/coverage listening remains required before publication under #10. No custom keyboard replacement was introduced. The accepted #11 listening observations remain exactly as recorded in [hosted-passage.md](hosted-passage.md); this issue claims no new listening result. The Backspace guard, existing saved-offset mistake behavior and rejected sentence-only catch-up verdict remain unchanged.

#12 is accepted for the synthetic multi-chapter software preview. No durable reading place (#13), preparation workflow (#14), final provenance, full-book render, format change, public voice choice, deployment, push or publication is included. Closing #12 unblocks #13/#14 for parallel work using this seam; later rights, listening and explicit publication checks remain unchanged.
