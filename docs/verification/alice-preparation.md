# Private Alice preparation — #14 under #10

**Software preparation checkpoint, not a completed rendition or publication.** The maintainer explicitly chose **finish tooling only** for this review fix: **no full-book or one-chapter synthesis**. The existing 20 calibration clips are sufficient for this checkpoint; no new speech was synthesized. The estimated **1.5–4 hours local CPU and 4–6 GB private storage** are not approved work. There is no complete real Alice audio manifest/preview or new human listening acceptance. The multi-chapter end-to-end preview evidence is synthetic. #14 remains open.

## Fixed edition and provenance

The approved private source is Project Gutenberg ebook #11, **THE MILLENNIUM FULCRUM EDITION 3.0**, not an original 1865 facsimile. Author: Lewis Carroll; language: English; credits: Arthur DiBianca and David Widger. Ebook release: 2008-06-27; recorded update: 2025-06-26. Retrieved directly from <https://www.gutenberg.org/ebooks/11.txt.utf-8> on **2026-12-11**. Original bytes (including source line endings) SHA-256:

`01b38ea4c710a84bc18d0bd41271a5a1a92b94e97b2812f4dece97d4a694725e`

Machine-readable metadata and source-specific extraction map: [`scripts/alice-source.json`](../../scripts/alice-source.json). A changed upstream checksum fails closed; do not silently change the pin. Keep the retrieved snapshot private. The record is provenance, **not launch-market or redistribution clearance**. Text, Project Gutenberg conditions/trademarks, model, voice and output terms need independent #16 review.

### Explicit extraction and normalization (`ascii-lf-v1`)

- Verify the original byte checksum **before** conversion. Read the 12 chapter heading locations from the pinned map; retain each chapter title as navigation metadata and all body text through line 3408 (`THE END`). Chapter headings themselves are not practice targets.
- Omit front matter/title duplication, contents, `[Illustration]`, ebook start/end markers and trailing license/boilerplate by the explicit chapter/body ranges. There are no additional in-story illustration markers in this pinned snapshot.
- The two bracketed `later editions continued as follows` blocks contain real verse. Remove **only** their framing line and closing `]`; retain every enclosed line, punctuation and original blank-line grouping. Do not merge the variant into its preceding stanza. Unknown square-bracket annotations fail for review rather than being silently deleted.
- Convert CRLF/CR to LF; apply NFKD, remove combining accents (`ù` → `u`), map curly single/double quotation marks to ASCII, em dash to `--`, and remove source underscore emphasis delimiters (440 underscores in the retained chapter region). Preserve wording, case, other punctuation, asterisms and `THE END`.
- Reflow wrapped prose lines to single spaces. The pinned `linePreservedParagraphStarts` map preserves verse/stanza lines, the Mouse's tale and the indented address. Trim decorative indentation and collapse runs of horizontal spaces, but retain LF between verse lines and LF/LF between paragraphs/stanzas. Reject any remaining non-printable/non-ASCII character. Never normalize a second time in rendering or the reader.
- **Known source anomaly, NOT silently corrected:** chapter X contains `two p` followed by LF and `ennyworth`. It remains exactly that way. Later-edition variants and the plain-text Mouse's tale layout also need maintainer text review; this is not a printed-page facsimile.

Canonical chapter text and offsets live in ignored `plan.json`. The observed import under Node v24.10.0 / ICU 77.1 contains 142,707 target characters. SHA-256 of compact `JSON.stringify(plan.texts)` is `5b5d7897739fe6183b3cde47c2d266a081a90e9a13f4770207d07fe69337cc8e`. The plan records its Node/ICU versions, normalization revision and this text checksum. Archive the frozen plan instead of recomputing passage boundaries under another ICU version.

### Sizing and identity

The importer groups whole paragraphs up to roughly 200 whitespace-delimited words. Only prose paragraphs exceeding 200 words are divided using English `Intl.Segmenter` sentence boundaries. A sentence or line-preserved stanza remains indivisible even if it exceeds the target. Short chapter tails are allowed. Coverage spans reference the canonical chapter text and check exact slices, order, no overlap and no skipped non-whitespace text.

The observed fixed import has **12 chapters, 158 passages, 26,361 whitespace-delimited words**, passage range **69–200**, six passages below 100. Counts include typographic whitespace-delimited tokens, not a linguistic word-count claim. Sentence/stanza preservation takes precedence over the 100–200 tuning target.

Identity is `alice-pg11-mf3` / `c01`…`c12` / `c01-p001`…: deterministic source order, **not text/audio hashes, URLs, voice or schema revision**. Keep the frozen segmentation and IDs for audio-only updates. For an ordinary recognized correction, explicitly correct the existing passage/canonical chapter spans and regenerate checksums/audio while preserving that passage ID; do not blindly re-import/re-number downstream passages. A substantial boundary rewrite needs explicit identity mapping or a deliberately new passage ID, never reuse an old ID for unrelated text. #13 owns reading-place matching/fallback; #16 owns publication approval. No shared manifest schema change was made.

## Private workflow

Run from an **idle issue/preview worktree**, never replace integration's running demos or their `.next` output. Node 24 is used by CI. The ignored `.private-audio/hosted/` directory is separate from existing private excerpt packs. The importer accepts only the pinned source, never copies an existing pack, refuses output outside a new `DRAFT/<version>` directory and refuses symlink draft paths.

```sh
mkdir -p .private-audio/source
curl --fail --location https://www.gutenberg.org/ebooks/11.txt.utf-8 \
  -o .private-audio/source/pg11.txt
node scripts/prepare-edition.mjs import alice-mf3-v1 .private-audio/source/pg11.txt
node scripts/prepare-edition.mjs estimate alice-mf3-v1
# Expected nonzero exit until every passage is valid; writes coverage.json.
node scripts/prepare-edition.mjs check alice-mf3-v1
```

Prepare the existing offline runtime per [docs/kokoro.md](../kokoro.md), **not existing packs**. The approved voice is `af_heart`, speed 1, `en-us`, Kokoro ONNX 0.6.1 / soundfile 0.14.0, mono PCM16 WAV 24 kHz. Settings and exact model/voice SHA-256 values are pinned in `renderSettings`; the renderer checks runtime files and package versions before inference. Baseline version-2 JSON/base64 WAV packaging from #11 is retained; **no AAC is shipped**.

```sh
export KOKORO_RUNTIME="$HOME/Library/Application Support/Lexipace Private/Oz Voice Trial/runtime"
# Historical calibration command; do NOT rerun under the tooling-only decision.
# 20 distinct utterances: 3 cues, 5 words, 5 pairs, 7 sentences.
# node scripts/prepare-edition.mjs calibrate alice-mf3-v1
# Do NOT run any new full-book or chapter synthesis without separate authorization.
# node scripts/prepare-edition.mjs render alice-mf3-v1
# Safe offline assembly/reuse only, without loading Kokoro:
node scripts/prepare-edition.mjs render alice-mf3-v1 --cache-only
```

The settings+exact-utterance SHA-256 WAV cache is **new hosted-only render output**, outside DRAFT versions. New renders deduplicate across passages/versions and persist each WAV atomically, so an interrupted run can resume. Already validated unchanged passage packs are reused. Failed/missing utterances cannot produce a complete manifest. Progress JSONL survives interrupted runs; completed runs also record timing/duration/bytes in private `cache/render-*.json`. Do not run concurrent writers to the same draft/cache. Corrupt cache WAVs fail validation and require explicit inspection/removal, not silent replacement with unrelated audio.

Preparation validates every exact target, word position and version-2 required word/pair/cue/sentence key, nonempty canonical base64, non-silent mono PCM16 WAV at exactly 24,000 Hz (48,000-byte/s rate, 2-byte block alignment, consistent RIFF/chunk bounds and padding, one format and one data chunk), and a render receipt binding catalog/settings/pack checksums. It also checks chapter/passage coverage. Missing/invalid/mismatched artifacts yield `coverage.json` with `complete: false`, nonzero CLI exit, and **no `edition.json`**, including removal of a stale previously ready manifest. Successful checks write the unchanged schema-1 reader manifest and coverage report, still within **DRAFT**, never to `public/`, the app build or a live catalog. There is no upload/publish/promote command here. Checksums establish artifact/catalog consistency, **not an independent speech transcription or acoustic-quality guarantee**.

Private path validation checks existing ancestors and leaves, including dangling symlinks. Rendering validates audio pack/receipt paths **outside** the reusable-pack catch, before cache/pack writes; atomic JSON writes check their destination again. Rendering and calibration share the cache ancestor guard, and selected cache clips reject links. Preview checks each allowed path again at read time, returning 404 for a replaced symlink. Stale manifests are safely unlinked, not followed. These are **snapshot checks in a trusted, idle worktree**, not race-proof filesystem isolation: concurrent mutation between validation and I/O, hostile filesystem actors and authenticated hosting are not covered. Keep draft/cache/preview inputs stable and use a single writer.

The strict WAV policy is opted into only by the hosted preparation pipeline (existing cache validation, assembled packs, and pack/receipt checks). The legacy private-pack verifier retains its previous 22,050/24,000-Hz acceptance. Neither header checks nor receipt checks prove speech content or listening quality.

The approved minimal shared `sentenceIndex` fix excludes zero-indexed-word segments (blank stanza separators and asterisms) from spoken recordings, while preserving exact target text and all remaining original source offsets. Kokoro cannot synthesize whitespace. Old packs with extra now-unused structural clips remain valid. Words, sentence eligibility, cues and normal readback behavior are unchanged.

### Private preview and coverage

Only after a complete successful check:

```sh
node scripts/prepare-edition.mjs preview alice-mf3-v1
# In a second terminal in the same idle worktree, run the printed command:
# ALICE_EDITION_URL=http://127.0.0.1:<assigned-port>/edition.json npm run listen -- "Private Alice DRAFT"
```

The asset server binds **127.0.0.1 on an OS-assigned port**, serves only the prepared manifest, coverage report and planned per-passage packs, sets no-store/CORS, and does not expose raw source, cache or plan files. It is a local maintainer preview, not authenticated hosting or public rights clearance. It uses the existing `ALICE_EDITION_URL` reader without UI, schema, browser fixture or public catalog changes. Unset the variable to remove the opt-in preview. Inspect `coverage.json`, source warnings and chapter/passage order; human text review and normal-pace listening are still required. Incomplete full-book output cannot use this complete-preview command.

## Calibration and render estimate

Bounded local calibration on Apple M3 / macOS 26.5.2 arm64; no API or network synthesis. Runtime snapshot additionally reported onnxruntime 1.32.0, numpy 2.5.5, espeakng-loader 0.2.4. Import/model-load overhead **0.583 s**, warm render **27.150 s**, **20 clips / 90.831 s audio / 4,360,752 WAV bytes**, representing 292 spoken whitespace-delimited words. The first attempted calibration rendered 14 clips then failed on an empty structural segment; those same 14 texts were repeated in the successful 20-utterance run after the shared fix, not counted as 34 distinct utterances.

| Category | Clips | Render seconds | Audio seconds | WAV bytes |
| -------- | ----: | -------------: | ------------: | --------: |
| Cue      |     3 |          1.624 |         2.091 |   100,484 |
| Word     |     5 |          1.342 |         3.627 |   174,300 |
| Pair     |     5 |          1.463 |         4.672 |   224,476 |
| Sentence |     7 |         22.714 |        80.441 | 3,861,492 |

After excluding structural-only recordings, full-edition catalogs require **39,072 clip entries**, **16,076 unique utterances / 52,007 unique utterance words** (83,718 words including duplicated packaged clips). Extrapolation from this small sample plus per-clip overhead suggests **1.5–4 hours local CPU**, approximately **0.7–1.2 GB reusable WAV cache + 1.6–2.5 GB JSON/WAV packs**. Budget **4–6 GB** including staging/repeats; 81 GiB was free before calibration. These are estimates, not actual full-render results or performance thresholds. API spend is zero; local machine time/power is not free. Raw calibration reports, source, plan and new WAVs remain ignored/private in the issue-14 worktree.

## Software evidence and remaining acceptance

Confirmed seam: fixture edition → offline prepare gate → local assets → existing reader. CI's existing `npm test` includes `tests/prepare-edition.test.mjs`; **no synthesis or network source retrieval in CI**. Synthetic text includes two chapters, verse and editorial-framed variant lines. Cases remove a word clip, change target/word offsets/version, corrupt WAV, mismatch catalog receipt, invalidate coverage, and verify a complete draft can be privately exposed but an incomplete one cannot. A subprocess-only synthetic cache proves unchanged reuse across DRAFT versions without poisoning real render caches.

Red → green evidence recorded during implementation:

1. Import fixture failed `ERR_MODULE_NOT_FOUND`; new pipeline then preserved ordered chapters/verse and removed only editorial framing.
2. Long prose/stanza sizing failed deep equality (one oversized passage); sentence-safe sizing then produced the expected independent passage literals with exact coverage.
3. Fixed-source rejection failed `importAlice is not a function`; checksum-bound import then rejected altered bytes.
4. Prepare gate failed `writeDraft is not a function`; exact coverage/receipt/WAV gate then withheld incomplete manifests and accepted the synthetic fixture.
5. Structural readback regression failed with extra `sentence:7`, `sentence:8`, `sentence:14` entries for blank/asterism segments; zero-word filtering then retained only spoken offsets 0 and 15. Extra structural clips in legacy packs remain accepted.
6. Damaged plan recheck threw `Invalid chapter coverage` instead of returning failure coverage; it now writes an explicit incomplete report and removes stale manifest.

Reproduce:

```sh
node --test tests/prepare-edition.test.mjs tests/readback-structural-segments.test.mjs
npm test
npm run lint
npm run typecheck
npm run build                     # includes private-asset guard
node --test tests/browser/prepared-edition.test.mjs
npm run test:edition
npm run test:hosted
npm run test:browser
npm run check:private-audio
git diff --check
```

### Review-fix red → green evidence

All new defect regressions drive the CLI/pipeline seam. Adversarial paths use an isolated temporary cwd and a **fake-public** directory, never the repository's `public/`. Fake renderer processes write fixtures or an invocation marker only; they never load Kokoro.

| Regression / focused test-name pattern | Actual red before fix | Green after fix |
| --- | --- | --- |
| `cache-only render rejects` | Populated cache wrote two packs and two receipts through `audio` into fake-public. | Nonzero symlink rejection; fake-public sentinel/directory unchanged. |
| `calibration rejects` | Fake renderer invocation marker existed despite cache symlink. | Rejected before invoking renderer; fake-public unchanged. |
| `private preview refuses` | Replaced audio ancestor was followed, returning HTTP 200. | HTTP 404, no symlink read. |
| `hosted preparation rejects legacy` | Valid 22,050-Hz cached clips assembled and matching-receipt packs checked complete (exit 0). | Cache assembly and pack gate reject (exit 1), no ready manifest. |
| `hosted preparation rejects inconsistent` | Both wrong block alignment and byte rate assembled/checked complete. | Both rejected at cache and pack/receipt gates. |
| `hosted preparation rejects ambiguous` | Duplicate fmt/data chunks and missing odd-chunk padding assembled/checked complete. | All rejected at both gates. |

Run each pattern with `node --test --test-name-pattern='<pattern>' tests/prepare-edition.test.mjs`. Reds were observed against the actual pre-fix code, without artificial production mutations. Supplemental regressions cover dangling links, cache/clip/pack/receipt/ancestor/report indirection, malformed PCM/RIFF fields, newly produced invalid WAVs rejected before receipts, and valid 24-kHz reuse. Exact target/word/key/coverage regressions remain intact. The three duplicated WAV header builders now use a small **test-only** helper; sample payloads remain specified independently at each caller.

### Combined software validation after #13 integration

Merged integration `da6deb6129c435c5323f87384760c99d00a19eed` into this branch without conflicts; no integration worktree or live demo was edited. Node v24.10.0, macOS 26.5.2 arm64:

- **60/60 focused tests**: prepare-edition, structural readback and legacy WAV verification.
- **146/146 full unit tests**, lint, TypeScript, production build/postbuild private guard, and `git diff --check` passed.
- Bundled Chromium **159.0.8154.6**: prepared fixture **1/1**, edition including resume **22/22**, hosted passage **8/8**, private practice **6/6**.
- Installed Chrome **158.0.8127.108**: prepared fixture **1/1**, edition including resume **22/22**.
- Tool-provided JS/TS diagnostics were clean; no standalone LSP interface was exposed.
- Optional `npm run verify:audio` was attempted and **0/3 passed (three missing-file failures)** with `ENOENT` for the absent Oz, Alice and Time Machine legacy private packs in this worktree. No packs were copied or synthesized to fill that gap; the existing literal 22,050-Hz legacy verifier test passed.

Browser tests use synthetic WAVs and OS-assigned loopback ports; none are listening evidence. No public assets/catalog writes, new real renders, uploads, deployments, pushes, PRs or issue closures were performed.

**Deferred actual #14 acceptance (not part of this tooling-only checkpoint):** separately authorize and execute the real full-book render, obtain a fully ready coverage report, open real complete Alice passages in order via the private preview, review source anomalies/representative text and listen on identified desktop output. Do not infer those results from the calibration or synthetic browser tests. #16 separately owns rights/markets/hosting/explicit publication; #15 owns the internal second-voice chapter trial. No public catalog, upload, deployment, push, PR or issue closure is included.
