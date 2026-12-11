# Hosted one-passage preview — #11 under #10

**Software checkpoint, not publication or complete issue acceptance.** No completed human listening acceptance has been supplied for this hosted preview. The separate prototype verdict and Backspace report below do not pass other listening checks. No full edition was rendered. The default app still uses private excerpt packs; the hosted preview is opt-in.

## Superseding Backspace rule and separate prototype verdict

The user chose **“Keep the sentence playing”**: while typing after an active, completed sentence, Backspace must not stop or restart that sentence if all its covered text remains intact. Deleting into its own text, including terminal punctuation, stops and invalidates it. Deleting only the following separator down to the sentence's exact end keeps it playing. Eligible queued words and unaffected pending sentences survive; words made unfinished by the edit do not play. Backspace never starts fresh narration. This supersedes the original private spec's cancellation-on-every-deletion rule only at that boundary; see the [committed spec](../narrated-practice/spec.md).

Wrong keys still interrupt the sentence for a mistake cue, and pre-existing saved-offset resume/cue handling is unchanged. No new restart/resume policy was added. If the reported scenario has already triggered a wrong-key cue, this Backspace-only change does not prevent that earlier interruption. Mute, Exit, Restart and Escape/Skip remain cancellation actions. Word-only behavior, eligibility, timing, failure recovery, batching and recorded playback rates are unchanged.

The earlier learner verdict **“keep it as is”** rejected the sentence-only catch-up prototype: `prototype/sentence-catchup` at `6e60a4`. That prototype is not adopted. This is a separate decision, not approval of cue onset, cutoffs, overlap, connected boundaries, leakage, silence or readback quality. Those listening gates remain unobserved/pending except for the exact reported behavior; no acoustic measurements or new voice rendering were performed.

Controlled public-session regression: hold `sentence:0` open after typing `Hi.`, type ` Keep`, then Backspace. Before the fix, `node --test --test-name-pattern='Backspace after the active sentence keeps it playing' tests/readback.test.mjs` failed twice with **stop count 1, expected 0** (about 75–82 ms per run). After the fix it passes with no stop/restart; the original sentence completion drains the corrected eligible word once. Additional regressions cover the exact sentence-end boundary, deletion into punctuation, queued-word retention, wrong-key/saved-offset handling and cancellation controls. This verifies requested playback, not audible continuity.

Backspace-change software checks: 68/68 focused session/readback tests, 78/78 complete Node tests, lint, TypeScript, production build and private-asset guard passed. Existing browser regressions passed: 6/6 private journeys and 8/8 hosted journeys in bundled Chromium, plus 8/8 hosted journeys in installed Chrome. These checks used isolated loopback servers and synthetic browser audio; they are not new listening evidence. No Next page, route, component or configuration code changed.

## Scope and operation

Per the user's scope decision, the hosted Alice webapp is **desktop only**. Phone/mobile support and validation are out of scope, not pending acceptance. Desktop cold first-passage readiness, transferred bytes, decoded footprint and normal-pace human listening remain required by [#10](https://github.com/biehlio/lexipace/issues/10) and [#11](https://github.com/biehlio/lexipace/issues/11). Existing desktop measurements below remain diagnostic evidence, not listening approval.

Set the runtime server variable `ALICE_PASSAGE_AUDIO_URL` to a versioned, externally served **single-passage version-2 JSON pack**, then `npm run build && npm start` (or `npm run dev`). The URL is intentionally sent to the browser; it must not contain credentials. Serve the asset with browser-readable CORS and HTTPS outside loopback development. Unset the variable to remove the hosted preview without changing the private chooser. Assets are fetched directly by the browser, never synthesized or bundled by Next.

The preview uses the existing 86-word Alice excerpt in `lib/practice/excerpt.ts`, not a claim about the final edition, the beginning of the book, or full-book coverage. Publication provenance and passage selection are #14/#16 work. This slice does not implement #12 continuation/navigation or #13 reading place.

Clicking Alice activates Web Audio in the click handler, fetches/validates the exact normalized target, ordered word positions and all required word/pair/cue/sentence clips, and decodes only those clips. No preview is played. HTTP, validation, decoding and output failures offer retry/silent continuation. The same session owns input, timing and scoring throughout recovery. Exit disposes audio and aborts pending fetches; session activation tokens and context identity reject stale completions. Only one passage's buffers are retained. The existing private legacy and v2 packs, mute, sentence readback and recorded-rate scheduler remain supported.

## Reproducible software checks

```sh
npm ci --ignore-scripts
npm test
npm run lint
npm run typecheck
npm run build                 # includes private-asset guard
npm run test:browser          # existing private journey regression tests
npm run test:hosted           # production Next server + separate loopback fixture server
PRACTICE_BROWSER_CHANNEL=chrome npm run test:hosted
npm run measure:hosted        # synthetic-only packaging diagnostic; requires ffmpeg/ffprobe
```

`test:hosted` starts its own synthetic asset origin and Next server on OS-assigned loopback ports and tears both down. Do not use `PRACTICE_URL` unless that external app is already configured with a matching Alice asset URL. Synthetic tones exercise transport, real decoding/playback and user-visible recovery, **not** speech quality.

Final software checks passed: 71 Node tests, 6 existing private browser journeys, 8 hosted browser journeys in bundled Chromium and all 8 in installed Chrome, lint, TypeScript, production build and private-asset audit. The default synthetic benchmark and the five-run real-speech benchmark both completed. These are software diagnostics, not human acceptance.

Confirmed TDD seams: browser journeys with synthetic external assets; the exported passage loader for exact-text/coverage validation; existing session interface only if behavior changes (none changed). The loader test failed first for the missing module, then passed. The book-click browser test failed first because there was no Alice book button, then passed after implementing the hosted path. Subsequent regression coverage verifies HTTP/mismatched text/missing clip/decode errors, retry and silent continuation, navigation during loading, old playback disposal, active-attempt timing/scores after output failure, last-letter eligibility, silent deletion, mistake interruption and Keep typing readback. Existing session tests continue to cover the detailed scheduler contract.

shadcn MCP and frontend/shadcn skills were not available to this worker; official `shadcn search/view` registry and Base UI button/alert examples were inspected. Existing components/defaults were reused without theme changes. Installed Next guides read: client directive, server/client components, environment variables, and `connection()` for runtime configuration.

## Local speech preparation used for measurement

Only one new private Alice passage was rendered, in this worktree's ignored `.private-audio/`; no existing root pack or user test was copied or changed. Reproduce with the existing private offline runtime (see `docs/kokoro.md`):

```sh
export KOKORO_RUNTIME="$HOME/Library/Application Support/Lexipace Private/Oz Voice Trial/runtime"
mkdir -p .private-audio
node --input-type=module > .private-audio/alice-preview-catalog.json <<'NODE'
import { excerpts } from './lib/practice/excerpt.ts'
import { requiredRecordings } from './lib/practice/prepared-audio-pack.ts'
import { wordIndex } from './lib/practice/word-index.ts'
const { text: target } = excerpts.find(b => b.id === 'alice')
const words = wordIndex(target)
console.log(JSON.stringify({version: 2, target, words,
  recordings: Object.fromEntries(requiredRecordings(target, words, 2))}))
NODE
# Renderer refuses to overwrite an existing output; choose a new path on rerun.
"$KOKORO_RUNTIME/.venv/bin/python" scripts/render-kokoro.py "$KOKORO_RUNTIME" \
  .private-audio/alice-preview.lexipace-audio.json < .private-audio/alice-preview-catalog.json
PRACTICE_BROWSER_CHANNEL=chrome node scripts/measure-hosted-passage.mjs \
  --pack .private-audio/alice-preview.lexipace-audio.json
```

Settings: `kokoro-onnx 0.6.1`, `soundfile 0.14.0`, `af_heart`, speed 1, `en-us`, mono PCM16 24 kHz, unchanged word/pair/sentence/cue utterances from `requiredRecordings`. Model SHA-256 `7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5`; voices SHA-256 `bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d`. This records reproducibility, **not** public distribution clearance.

## Desktop diagnostic evidence

Raw five-run results: [hosted-passage-desktop.json](hosted-passage-desktop.json). Apple M3 / macOS 26.5.2 arm64; headless installed Chrome 158.0.8127.108; production `next start`; separate loopback HTTP asset server; fresh browser context per run; `Cache-Control: no-store`, no HTTP compression/throttling. “Cold” here means an empty browser asset cache, **not** cold OS disk caches, a cold machine or WAN delivery. Asset preparation/encoding time is excluded. The first run includes additional activation overhead.

| Run | Baseline book click → ready UI (ms) | Baseline fetch → ready UI (ms) | Indexed AAC activation + fetch/decode/slice (ms) |
| --- | ---: | ---: | ---: |
| 1 | 953.2 | 831.5 | 88.7 |
| 2 | 814.3 | 811.1 | 91.8 |
| 3 | 821.0 | 817.7 | 92.5 |
| 4 | 817.2 | 813.8 | 84.4 |
| 5 | 816.0 | 812.8 | 90.6 |

- Baseline: 139 required clips, 131.861335 seconds total duplicated word/pair/sentence/cue audio, 8,453,631 body bytes; browser Resource Timing reports 8,453,931 transferred bytes in each run. Retained decoded PCM: **25,317,376 bytes** at the browser's output sample rate (48 kHz), not the WAV file sample rate. This is an AudioBuffer allocation sum, **not** total browser RAM or peak JSON/base64 memory.
- Candidate: unchanged clips concatenated in catalog order, indexed by measured WAV durations, encoded using ffmpeg 9.0.2 AAC 64 kbit/s in M4A (`+faststart`). Index: 12,220 bytes; audio: 1,149,663 bytes; combined body: **1,161,883 bytes** (86.3% below this uncompressed JSON/WAV baseline). Resource Timing reports **1,162,483 transferred bytes**. This is not a comparison against Brotli/gzip delivery or separately compressed clips.
- Candidate decoded indexed PCM: 25,317,376 bytes. Copying indexed ranges into isolated buffers compatible with the current playback interface retains the same 25,317,376 bytes, with **50,634,752 bytes temporary PCM** while both sets exist. This excludes browser/codec overhead. Direct shared-buffer range playback could avoid copies but is not implemented or certified here.
- Decoded candidate duration: 131.861333 seconds; maximum index rounding to output samples: 0.003 ms. These are numerical coverage diagnostics, **not** alignment/listening proof. Each run scheduled real 50 ms excerpts from a word, cue and sentence slice and observed `ended`; no physical speaker-onset timing was measured.
- The baseline is the actual production-like reader path. The candidate is a diagnostic fetch/decode/slice experiment, **not a second shipped player or click-to-ready UI**. Its startup measurements therefore do not include React readiness observation. It runs after the baseline within each fresh context; CPU/codec warming may favor it. Timing cannot be treated as a controlled device-performance release threshold.

**Evidence-guided next step:** indexed compression is worth a desktop-target and acoustic trial because it substantially reduces this passage's transfer and decoder calls. It does not reduce retained PCM when sliced and can temporarily double PCM. Keep the one-passage clip baseline for this checkpoint; do not choose full-edition codec/packaging or generate the book from this desktop diagnostic alone. Compare HTTP-compressed clip delivery as well before a final format decision. There is no agreed numeric release threshold.

## Exact pending human acceptance — issue remains open

1. **Desktop-target validation:** identify the desktop, OS, browser and realistic network/cache conditions; record cold book-click readiness, transferred bytes and decoded footprint, plus activation/retry/navigation behavior. The existing headless loopback measurements above are preserved unchanged; they do not establish readiness under realistic delivery conditions or acoustic quality. No phone measurements are required.
2. **Normal-pace human listening on real desktop output:** assess cue onset, clipping/cutoffs, overlap, connected boundaries, next-word leakage, silent pauses/deletion and sentence readback. Repeat on the compressed candidate before format selection. No maintainer/listener observations were made in this run; numeric sample indices and `onended` do not satisfy this.
3. **Rights/config/publication:** maintainer must approve specific edition provenance, intended launch markets and independent model/voice/output distribution terms; choose an asset host, CORS/cache/version policy and explicit publication workflow before any non-local distribution. No public URL, rights approval, deployed app, upload, push, PR or issue closure was produced.
4. **Scope boundary:** #11 remains open and incomplete; #12 remains blocked pending outstanding #11 human acceptance. #12–#16 remain separate work. Do not call this preview full-book playback, resume support or publication-ready. The real measurement pack remains private and ignored; only metric text/JSON is committed.
