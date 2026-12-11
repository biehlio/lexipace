# Standalone narrated practice

## Accepted update: Kokoro sentence readback

**Keep typing** is the default for Kokoro readback packs. Input, scoring, and the typing timer continue while the current sentence plays. At sentence boundaries, accumulate correctly typed sentences until at least 10 words (configurable), then read the batch in order. Finish the current clip before catching up to later eligible sentences; do not repeat queued words covered by those sentences. Flush any remainder at passage end. Escape skips readback. **Pause typing** remains available and excludes listening time from the timer.

Render words, sentences, and varied mistake cues with the same local Kokoro voice. Backspace stays silent. These decisions supersede the single-cue and word-only playback requirements below for new packs; legacy packs retain word-only playback. See [private pack preparation](../kokoro.md).

### Accepted update: keep the sentence playing on later Backspace

When **Keep typing** allows editing after an active, previously completed sentence, Backspace must leave that sentence playing without a stop, restart, or new narration request while all its covered text remains intact. Deleting the following separator down to the sentence's end is still safe. Deleting into the sentence's own covered text (including its terminal punctuation) must stop and invalidate it to prevent read-ahead. Preserve unaffected pending sentences and eligible queued words; remove words made ineligible by the edit. Backspace itself never nominates speech. Word-only playback, empty Backspace and Pause typing behavior are unchanged.

This explicitly supersedes the original private spec's requirement that **every actual deletion** stop active playback, only for an active sentence whose entire covered input remains valid. Mute, Exit, Restart and Escape/Skip still cancel it. Wrong-key interruption and the existing saved-offset sentence/cue handling remain unchanged; this change introduces no resume or restart for speech interrupted by a wrong key. It does not fix that separate interruption case.

The learner's earlier **“keep it as is”** verdict rejects the sentence-only catch-up prototype at `prototype/sentence-catchup`, `6e60a4`. Do not adopt that prototype, drop eligible queued words, or change recorded rates, batching, timing, failure recovery or eligibility rules. This verdict is not a pass for any other listening check.

## Problem Statement

I want to practice typing natural sentences from books and hear a voice follow my typing. It should help me notice a mistake immediately without making me keep up with a narrator or forcing me to correct every mistake before continuing. I don’t need a typing course, scores saved across sessions, or a KeyFlow account.

## Solution

Build a standalone page for personal use in desktop Chrome on macOS. Choose one of three short **prepared excerpts** from public-domain books. In **narrated practice**, the learner sees the full target and leads the voice. A correctly typed word becomes eligible on its last letter. Pausing inside a word is silent. A wrong character says “doh!” immediately, replacing any previous speech. Backspace edits silently; typing continues. Audio is generated locally before practice. KeyFlow remains unchanged.

## User Stories

1. As a learner, I want to choose from three short book excerpts, so that I can practice real sentences in a brief session.
2. As a learner, I want to see each excerpt’s book title, author, and source, so that I know what I’m reading.
3. As a learner, I want keyboard-friendly punctuation and a visible typing target, so that I can type exactly what’s displayed.
4. As a learner, I want to start with an explicit action that focuses the typing area, so that sound never surprises me before practice.
5. As a learner, I want the voice to read words I’ve typed correctly without speaking ahead, so that I set the pace.
6. As a learner, I want to pause anywhere inside a word without hearing partial speech, so that I can think without interruption.
7. As a learner, I want the full target visible from the start of practice, so that I can read ahead without being prompted one word at a time.
8. As a learner, I want to hear a correctly typed word on completion without waiting for a space, so that speech follows my input.
9. As a learner, I want the voice to stay close to my typing rather than read a long backlog, so that the sound still matches what I’m doing.
10. As a learner, I want a wrong character to be marked and trigger “doh!” without blocking the next character, so that I can continue or choose to correct it.
11. As a learner, I want to delete silently without triggering fresh narration, so that editing is distinct from a wrong-key cue.
12. As a learner, I want the latest cue to replace older audio without overlapping or queuing, so that feedback reflects my most recent action.
13. As a learner, I want narration to skip a word while it contains an uncorrected error and allow a corrected word to be spoken, so that the voice never reads my typo as if it were the passage.
14. As a learner, I want one mute control for all speech, so that I can switch to and from quiet practice without losing my place.
15. As a learner, I want to retry audio or explicitly continue silently if it won’t start, so that an audio problem doesn’t prevent practice.
16. As a learner, I want to keep my cursor and scores if audio fails mid-session, so that retrying doesn’t cost me progress.
17. As a learner, I want Restart and Exit to stop old audio, so that a previous session can’t speak over a new one.
18. As a learner, I want prompt results showing time, accuracy, and mistakes, so that I can see how the session went even if the voice was behind.
19. As a learner, I want to retry the excerpt or choose another without saving history, so that I can practice without an account or persistent profile.
20. As the person preparing the excerpts, I want to verify the text and voice permissions independently and generate audio locally, so that private practice needs no upload, provider account, or payment.

## Implementation Decisions

### Excerpts and audio preparation

- Include three roughly 60–100-word English excerpts. Verify that each source edition is public domain for the intended use; retain a source reference and book title and author. Keep credits outside the typing target. Preserve the author’s words and case; normalize quotes, apostrophes, dashes and whitespace for keyboard entry. The resulting displayed text is the source of truth for input matching and audio alignment.
- Use a locally available voice permitted for private rendering. Prepare and verify full-word clips, any connected chunks used by the player, and the “doh!” cue before practice. A clip index must match the exact normalized excerpt and its word positions. Check asset coverage after any text or clip-index change. A connected chunk may play only when all words in it are currently eligible. Use one controllable playback timeline for narration and cues. Do not depend on live synthesis, a network request, or cloud credentials while typing.
- Keep generated audio out of Git and public builds. Preserve reproducible preparation instructions; do not reuse the prototype’s rendered system-voice clips as product assets. Exact excerpts and voice are implementation choices within these constraints.

### Typing and narration

- Track the current attempt at each occupied position separately from mistake totals. Match against the displayed excerpt, including its case, spacing, and punctuation. A wrong attempt advances the cursor and records a mistake. A deletion removes one typed character and moves the cursor back; Backspace at the beginning does nothing. Deletions are not character attempts.
- A correctly typed full word is eligible on its last letter; it need not wait for the following separator. Do not speak a word that still contains a wrong character. Punctuation belongs to the typing target; do not turn punctuation and other separators into word narration. Tokenization and clip coverage must agree for contractions, hyphenated words, and case in the selected excerpts.
- Do not schedule speech for unfinished words. A pause never makes a prefix or word eligible, however long the wait. A corrected word becomes eligible again; a previously spoken word can be spoken again after deletion and correct re-completion.
- Never narrate beyond the learner’s valid input. At a steady pace, connect completed words where the audio allows. Play every clip at its recorded pace, regardless of typing speed. Preserve words queued during sentence readback; ordinary word-only playback may drop stale words at a natural break. Don’t delay results to empty the backlog; allow only the final eligible word or short phrase after completion, after any active cue. Do not substitute a word that still contains a mistake.
- Each wrong attempt stops current audio, invalidates stale pending playback, and starts “doh!” without waiting. Repeated wrong keys replace the cue; do not layer or queue cues. Typing and timing continue during the cue. When it ends, play only newly eligible narration, without replaying interrupted audio. An actual deletion normally stops active audio and drops pending playback, but never starts a cue or nominates speech (even if the edit leaves a complete word). The accepted Backspace update above supersedes this for active sentence readback whose covered input remains intact; existing saved-offset sentence/cue handling is also unchanged. Empty Backspace does nothing.

### Session and results

- The chooser shows the three prepared excerpts. Start activates audio and focuses typing; it never reads a preview. Start elapsed time on the first character attempt. Show the entire target from the start of practice, position, and visible mistake feedback so the session remains usable without sound.
- Mute cuts all audio but preserves the session and counters. Unmute from the current position rather than replaying missed audio. Restart clears input, timer and counts for the chosen excerpt; Exit returns to the chooser. Cancel or invalidate outstanding work on mute, restart, exit, leaving results, and starting a new session. The optional final spoken phrase must not survive those actions.
- If audio won’t load or start, show that explicitly and offer **Retry audio** or **Continue silently**. If it fails during typing, keep the cursor, timer and counters, identify the failure, and allow retry without replaying missed text. Never silently substitute live or cloud speech.
- Finish when the cursor reaches the end. Show elapsed time from the first character attempt to completion, accuracy as correct character attempts divided by all character attempts, and total mistakes including corrected ones. Don’t count deletions as attempts. Offer retry or another excerpt. No session history or account is required.

## Testing Decisions

- Use one primary automated seam: the same session interface the page uses for start, input, deletion, mute, retry, restart, and exit. Drive it with a controlled clock and a recording fake audio player. Assert visible session state, results, and requested playback rather than internal timers, queues, or DOM structure. The standalone listening prototype is behavioral prior art, not production code or a test suite.
- Cover no preview or read-ahead; short, long and repeated pauses within unfinished words with no partial or delayed speech; last-letter eligibility; fast typing and stale backlog; skipped erroneous words; silent deletion and re-completion; and wrong key → another wrong key → Backspace → corrected word. Check empty Backspace, stats after corrections, mute and resume without replay, and results while final eligible speech is still allowed.
- Hold sentence readback open, type subsequent text, and delete it through the public session interface: assert no stop or restart while the active sentence remains valid, including deletion down to its exact end. Delete into its punctuation and assert cancellation with stale callbacks invalidated. Preserve eligible queued words without repeating re-completed words. Recheck wrong-key interruption/saved-offset handling and mute, Exit, Restart and Escape/Skip after a preserved sentence.
- Inject audio preparation and playback failures before start and during a session. Verify retry and silent continuation preserve the appropriate state. Hold the fake player's cue open while typing correctly or issuing another wrong key. Check that a replacement requests a stop before the new cue. Release obsolete clip completions after replacement, deletion, mute, restart, exit and leaving results; they must not request stale speech. These are controlled checks of playback requests, not acoustic measurements.
- Check the prepared collection for source credits, display-to-target alignment, valid clip references, and coverage of every reachable word, connected chunk used by the player, and the mistake cue. Verify generated private audio is not tracked or published. In normal desktop Chrome on macOS, smoke-test choosing and opening each excerpt and completing one real session with mute, restart and results.
- Use normal-pace listening evidence on the target Mac for acoustic qualities: silence on pause/edit, intelligible words and phrase transitions, audible overlap, cutoff and cue onset, and narration near the cursor. Mark qualities not reported as unobserved. Use the controlled session checks above for replacement and Exit rather than asking a learner to time input against a cue. If measuring latency, capture a visible input marker and actual speaker output together; browser callbacks are diagnostic only. The research note’s roughly 100 ms warm-interruption target is exploratory, not a proven threshold. Keep the scripted high-speed burst as a stress case, not the usability baseline.

## Out of Scope

- Forking or modifying KeyFlow; copying its curriculum, hand overlay, or progress tracking.
- Arbitrary pasted text, book imports, entire books, additional languages, and voice-led pacing.
- Voice-led prompts, first-character/next-word read-ahead, and a mode selector.
- Live/cloud speech generation, paid services, public audio distribution, and public-release browser coverage.
- Accounts, classroom features, persistent progress, and launch or deployment work.

## Decision and earlier evidence

The learner selected **A · visible passage, speak on completion** from the local listening trial. `prototype/first-character-trial` at `fa71614` preserves the comparison; its one-word prompt and earlier first-character alternatives are not product modes. This decision supersedes the 350 ms proper-prefix model and the spoken deletion cue, not the prepared-audio, catch-up, session, or privacy requirements.

This spec lives at `.scratch/narrated-practice/spec.md` in the original checkout. The integration branch records the revised spec at `docs/narrated-practice/spec.md`. Earlier wayfinding and research in the original checkout (`.scratch/narrated-practice/map.md`, `.scratch/narrated-practice/issues/06-listening-prototype.md`, and `docs/research/speech-feasibility.md`) are historical, not current behavior. The original #7 desktop checks at `6e65353` apply to `a2d6ff7`, not this decision. The [completion-only record](../verification/completion-only.md) distinguishes the learner’s findings on the integrated app from software checks.
