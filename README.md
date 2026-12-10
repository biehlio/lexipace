# Lexipace

A typing-led practice session for desktop Chrome on macOS. A correctly completed word is spoken on its last letter. Wrong keys say “doh!” and Backspace says “oops” only when it deletes something. No account or session history is used.

## Prepare and practice privately

1. On macOS Tahoe (26.x), use Node.js 24 and run `npm ci` in this checkout. Check `say -v '?'` for **Samantha (en_US)**, the installed system voice used for this pack. Voice rights are separate from the excerpt rights below: [macOS Tahoe Software License Agreement §2F](https://www.apple.com/legal/sla/docs/macOSTahoe.pdf) permits the included System Voices for original projects for **personal, non-commercial use**, not public sharing, redistribution or commercial use. That is the use here. Do not distribute these recordings. For another OS, license, voice, or use, check its terms first.
2. Run `npm run prepare:audio`. This renders fresh mono PCM WAVs locally using `/usr/bin/say`, checks them with `afinfo`, verifies the excerpt and word index, and writes `.private-audio/oz.lexipace-audio.json`. Regenerate if the displayed text changes. Both cues and every distinct full word are included; no prototype media is used. The pack is ignored by Git, outside `public/`, and never imported by the application or required for a build. Do not copy it into `public/` or publish it.
3. Run `npm run dev -- --hostname 127.0.0.1` and open <http://127.0.0.1:3000> in Chrome. Select the private pack (in the Mac file picker press **⌘⇧G** and enter its full path). Click **Start** to activate audio, verify and decode every required clip in memory, and focus the typing field. Nothing is uploaded or previewed. All typing-time playback is local; it needs no synthesis, fetching, or credentials. Choose **Continue silently** to practice without the pack.

Run `npm test` for the page-facing session tests with a controlled clock and recording audio fake. `npm run lint`, `npm run typecheck`, and `npm run build` check the application.

## Prepared excerpt

*The Wonderful Wizard of Oz*, L. Frank Baum. The [Project Gutenberg catalog record for eBook #55](https://www.gutenberg.org/ebooks/55) identifies this English edition as **“Public domain in the USA.”** This supports private US practice; it is not a determination for other jurisdictions or a license for voice recordings.

The target is the first three sentences of Chapter I, “The Cyclone,” in the [plain-text edition](https://www.gutenberg.org/cache/epub/55/pg55.txt), from “Dorothy lived” through “and the beds.” Only line wrapping and the curly apostrophe have been normalized. The credited source is not part of the typing target.
