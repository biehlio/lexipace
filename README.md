# Lexipace

Choose a credited book excerpt for typing-led practice in desktop Chrome on macOS. The full passage is visible. Finish a word correctly and it becomes eligible to play on its last letter, before the space. Pausing midway never starts speech. Each wrong key says “doh!” and replaces any current audio. Backspace stops audio and edits silently; finish the word correctly again to hear it again. No account or session history is used.

See the [narrated-practice spec and decision](docs/narrated-practice/spec.md) and [desktop checks and learner listening checklist](docs/verification/completion-only.md).

## Prepare and practice privately

1. On macOS Tahoe (26.x), use Node.js 24 and run `npm ci` in this checkout. Check `say -v '?'` for **Samantha (en_US)**, the installed system voice used for this pack. Voice rights are separate from the excerpt rights below: [macOS Tahoe Software License Agreement §2F](https://www.apple.com/legal/sla/docs/macOSTahoe.pdf) permits the included System Voices for original projects for **personal, non-commercial use**, not public sharing, redistribution or commercial use. That is the use here. Do not distribute these recordings. For another OS, license, voice, or use, check its terms first.
2. Run `npm run prepare:audio`. This renders fresh mono PCM WAVs locally using `/usr/bin/say`, checks them with `afinfo`, writes one `.private-audio/<id>.lexipace-audio.json` pack per excerpt, then runs `npm run verify:audio`. Validation checks each file against the exact normalized target, ordered word positions, required clip keys and non-silent PCM data. Run it again at any time without rendering. Regenerate if the excerpt or required recordings no longer match. The pack includes “doh!”, each distinct full word, and connected two-word clips for neighbors separated by a single space. Keys retain displayed case and internal apostrophes/hyphens. Older matching packs with all required clips still work: extra prefix and deletion recordings are not validated, decoded or played. No prototype media is used. Regenerate older packs that lack connected clips. The pack is ignored by Git, outside `public/`, and never imported by the application or required for a build. Do not copy it into `public/` or publish it.
3. Run `npm run dev -- --hostname 127.0.0.1` and open <http://127.0.0.1:3000> in Chrome. Choose a book, then select its matching private pack (in the Mac file picker press **⌘⇧G** and enter its full path). Click **Start** to activate audio, verify and decode every required clip in memory, and focus the typing field. Nothing is uploaded or previewed. All typing-time playback is local; it needs no synthesis, fetching, or credentials. Choose **Continue silently** to practice without the pack.

Run `npm test` for the page-facing session tests with a controlled clock and recording audio fake. `npm run lint`, `npm run typecheck`, and `npm run build` check the application. `npm run build` also runs `npm run check:private-audio` to check Git ignore rules and reject private packs or raw/embedded WAVs in tracked files, `public/`, and browser-delivered build output.

## How narration catches up

A completed word plays immediately if the player is idle. At each clip boundary, if two adjacent words are waiting and both still match the typed passage, they can play as one recording. Pairs never cross punctuation. With three words waiting, the next narration clip plays at 1.1× rather than 1×. If a fourth arrives first, discard older words: start after the latest punctuation break among the last two words, or at the newest completed word if neither starts at a break. The mistake cue always uses normal speed. A mistake or deletion discards old work immediately; typing during a cue builds only new eligible narration under the same bound.

Results never wait for the player. Keep the final eligible word if it hasn't played yet, or let an already audible final word or pair finish. An active cue gets to finish first. Muting, restarting, exiting or choosing another excerpt cancels this allowance. Clip scheduling is tested automatically; the intelligibility of 1.1× and the transitions needs listening on the target Mac.

## Prepared excerpts and text permissions

The linked Project Gutenberg **edition records** each identify the book as English and “Public domain in the USA.” This supports private US practice, not a determination for other jurisdictions or a license for voice output. Verify both the edition record and the independent voice terms above before preparing audio for a different use.

| Pack ID | Book, author and edition record | Passage in the source edition |
| --- | --- | --- |
| `oz` | [*The Wonderful Wizard of Oz*, L. Frank Baum (#55)](https://www.gutenberg.org/ebooks/55) | [Chapter I, “The Cyclone”](https://www.gutenberg.org/cache/epub/55/pg55.txt), “Dorothy lived” through “and the beds.” (78 words) |
| `alice` | [*Alice's Adventures in Wonderland*, Lewis Carroll (#11)](https://www.gutenberg.org/ebooks/11) | [Chapter I, “Down the Rabbit-Hole”](https://www.gutenberg.org/cache/epub/11/pg11.txt), “Either the well” through “hung upon pegs.” (86 words) |
| `time-machine` | [*The Time Machine*, H. G. Wells (#35)](https://www.gutenberg.org/ebooks/35) | [Chapter I, “Introduction”](https://www.gutenberg.org/cache/epub/35/pg35.txt), “The Time Traveller (for” through “trammels of precision.” (95 words) |

Only line wrapping and the curly apostrophe in “farmer’s” have been normalized. Case and internal hyphens (such as “book-shelves” and “after-dinner”) are preserved. The chooser credits are not typing targets. The collection tests pin the SHA-256 digest of each independently normalized passage; when deliberately changing a selection, recheck its source and update the test before regenerating the packs.
