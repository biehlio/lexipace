# Lexipace

Choose a credited book excerpt for typing-led practice in desktop Chrome on macOS. The full passage is visible. Finish a word correctly and it becomes eligible to play on its last letter, before the space. Pausing midway never starts speech. Each wrong key interrupts playback with a randomly selected Kokoro cue. Sentence readback defaults to 10 accumulated words; shorter sentences carry forward. Backspace stops audio and edits silently; finish the word correctly again to hear it again. No account or session history is used.

See the [narrated-practice spec and decision](docs/narrated-practice/spec.md) and [desktop checks and learner listening checklist](docs/verification/completion-only.md).

## Prepare and practice privately

1. Use Node.js 24 and run `npm ci` in this checkout. Follow [Private Kokoro packs](docs/kokoro.md) to set up the local voice or reuse the Oz trial runtime.
2. Run `npm run prepare:audio`. It renders and verifies one `.private-audio/<id>.lexipace-audio.json` pack per excerpt. Regenerate when the text or recordings change. Older packs retain their original word-only behavior. Never publish the private packs.
3. Run `npm run listen` and open the verified loopback URL it prints in Chrome. The handoff includes this checkout's revision and absolute pack directory. For an uncommitted experiment, give it a descriptive label, e.g. `npm run listen -- "Compare readback thresholds"`. Choose a book, then select its matching private pack (in the Mac file picker press **⌘⇧G** and enter its full path). Click **Start** to activate audio, verify and decode every required clip in memory, and focus the typing field. Nothing is uploaded or previewed. All typing-time playback is local; it needs no synthesis, fetching, or credentials. Choose **Continue silently** to practice without the pack.

Run `npm test` for the page-facing session tests with a controlled clock and recording audio fake. `npm run lint`, `npm run typecheck`, and `npm run build` check the application. `npm run build` also runs `npm run check:private-audio` to check Git ignore rules and reject private packs or raw/embedded WAVs in tracked files, `public/`, and browser-delivered build output.

### Browser checks and demo handoffs

CI runs on pushes and pull requests. Reproduce the browser check locally after `npm ci`: run `npx --no-install playwright-core install chromium`, `npm run build`, then `npm run test:browser`. The runner starts the production build on a free loopback port, uploads generated non-speech tones from memory, and stops the server on exit. No model, `.private-audio/` folder, or real recordings are required. These tests check browser behavior, not voice quality. To exercise an already running build, set `PRACTICE_URL`; for a private local smoke test, optionally set `PRACTICE_AUDIO_PACK` to the absolute Oz pack path and `PRACTICE_BROWSER_CHANNEL=chrome`.

For an existing standalone listening prototype on your Mac, run `npm run listen -- --file "/absolute/path/to/trial.html" "What to listen for"`. It verifies the file opens in Chrome and prints the exact local URL. Pass `--packs "/absolute/pack/directory"` for a file-picker demo; otherwise the handoff identifies embedded audio. Keep private launchers and audio out of Git.

## How narration catches up

A completed word plays immediately if the player is idle. At each clip boundary, if two adjacent words are waiting and both still match the typed passage, they can play as one recording. Pairs never cross punctuation. With three words waiting, the next narration clip plays at 1.1× rather than 1×. If a fourth arrives first, discard older words: start after the latest punctuation break among the last two words, or at the newest completed word if neither starts at a break. The mistake cue always uses normal speed. A mistake or deletion stops the active clip and discards waiting words immediately; typing during a cue builds only new eligible narration under the same bound.

With sentence readback, results appear after the final readback ends or is skipped. Elapsed time stops at the last character attempt. Before then, **Keep typing** counts time during readback; **Pause typing** excludes time while input is paused. For legacy packs, results never wait for the player. Keep the final eligible word if it hasn't played yet, or let an already audible final word or pair finish. An active cue gets to finish first. Muting, restarting, exiting or choosing another excerpt cancels this allowance. Clip scheduling is tested automatically; the intelligibility of 1.1× and the transitions needs listening on the target Mac.

## Prepared excerpts and text permissions

The linked Project Gutenberg **edition records** each identify the book as English and “Public domain in the USA.” This supports private US practice, not a determination for other jurisdictions or a license for voice output. Verify both the edition record and the independent voice terms above before preparing audio for a different use.

| Pack ID | Book, author and edition record | Passage in the source edition |
| --- | --- | --- |
| `oz` | [*The Wonderful Wizard of Oz*, L. Frank Baum (#55)](https://www.gutenberg.org/ebooks/55) | [Chapter I, “The Cyclone”](https://www.gutenberg.org/cache/epub/55/pg55.txt), “Dorothy lived” through “and the beds.” (78 words) |
| `alice` | [*Alice's Adventures in Wonderland*, Lewis Carroll (#11)](https://www.gutenberg.org/ebooks/11) | [Chapter I, “Down the Rabbit-Hole”](https://www.gutenberg.org/cache/epub/11/pg11.txt), “Either the well” through “hung upon pegs.” (86 words) |
| `time-machine` | [*The Time Machine*, H. G. Wells (#35)](https://www.gutenberg.org/ebooks/35) | [Chapter I, “Introduction”](https://www.gutenberg.org/cache/epub/35/pg35.txt), “The Time Traveller (for” through “trammels of precision.” (95 words) |

Only line wrapping and the curly apostrophe in “farmer’s” have been normalized. Case and internal hyphens (such as “book-shelves” and “after-dinner”) are preserved. The chooser credits are not typing targets. The collection tests pin the SHA-256 digest of each independently normalized passage; when deliberately changing a selection, recheck its source and update the test before regenerating the packs.
