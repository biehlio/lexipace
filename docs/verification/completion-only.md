# Desktop listening check · completion-only practice (#7)

**Human listening: pending.** The preference for A in the private trial is the reason for this change, not acceptance of the integrated audio. The earlier [issue #7](https://github.com/biehlio/lexipace/issues/7) report (`git show 6e65353:docs/verification/desktop-listening.md`) tested `a2d6ff7`, including prefixes and a deletion cue. Keep it as historical evidence only.

## Software checks · 2026-12-10

Application `afd4423`, macOS Tahoe 26.5.2 (25F84), Chrome 158.0.8127.108 (headed, fresh automation profile), Node 24.10.0, Samantha (`en_US`). No listener or output device has been evaluated. The text editions and private voice-use terms are documented [separately](../../README.md#prepared-excerpts-and-text-permissions).

- 48 session, collection, pack and audit tests passed; typecheck, lint, production build and postbuild private-audio audit passed. The local server returned 404 for `/.private-audio/oz.lexipace-audio.json` and `/oz.lexipace-audio.json`.
- Fresh preparation and non-silent PCM verification passed for Oz (78 word positions / 120 clips), Alice (86 / 135) and Time Machine (95 / 154). Each new pack contained exactly the required keys. All three older #7 packs (276 / 282 / 410 entries) also validated; only the 120 / 135 / 154 required recordings were returned for decoding.
- In the production app, the older Oz pack opened with **120 decodes, not 276**. The visible target matched its full text. No source started on Start, `Dor` + 900 ms idle, either Backspace, or a further wait after editing. Two wrong keys started the “doh!” buffer twice. Correcting to `Dorothy` and deleting/retyping `y` started the full-word buffer twice without a separator. These are Web Audio requests, not observations of acoustic output.
- Chrome opened all three fresh packs with keyboard Start and typing focus. A mismatched pack showed an error with Retry. Suspending the running audio context at `Dor` showed the error at position 4 with one mistake; Retry restored typing focus and completing `othy` reached position 8 with the same count. Mute/unmute retained input; Restart cleared it. Completing Oz reached 100% results, then Mute/Retry/Exit worked. A separate silent finish returned to the chooser.

## Repeat the smoke and listening pass

Follow [Prepare and practice privately](../../README.md#prepare-and-practice-privately). The local worktree used for this pass is `../completion-only` relative to the integration checkout; its `.private-audio/` holds the three packs. To reproduce (start the server only if it is not already running):

```sh
npm test && npm run typecheck && npm run lint && npm run build
npm run verify:audio
npm start -- --hostname 127.0.0.1 --port 3707
```

In normal desktop Chrome on the target Mac, open <http://127.0.0.1:3707>. For each selected book, use **⌘⇧G** in the file picker to enter its matching `.private-audio/<id>.lexipace-audio.json` path. The app reads that file in the browser; do not put it on the web server.

| Trial | What to check at your normal pace |
| --- | --- |
| Choose and start | Open each book with its own pack. Navigate with Tab/Shift-Tab, activate Start with Enter. Check names, visible focus, focus on “Your typing,” the entire visible passage, and no speech before typing. |
| Pause and complete | In Oz, type `D`, wait half a second, type `orot`, wait several seconds, then `hy` without a space. Neither pause should prompt any speech. Listen for **Dorothy** on the last letter. No preview of the next word. Continue into “lived in the midst of the great Kansas prairies,” checking word/phrase intelligibility and where narration catches up. |
| Interrupt and edit | Restart; type `Dor`, then two wrong keys quickly. Listen for “doh!” replacing “doh!” without overlap. Backspace twice, wait; the cue should stop, with no deletion sound or delayed partial. Type `othy`, delete the final `y` and type it again. Listen for the corrected and re-completed word, not a stale replay. Also try letting a cue finish while continuing to type. Exit during speech. |
| Finish and leave | Mute/unmute without losing your place or replaying missed text. Restart and finish one full excerpt; check prompt time/accuracy/mistakes and that at most the eligible final word/phrase finishes after any cue. On separate runs, try Mute, Retry, and Choose another excerpt on results: final speech must not survive. Try a silent finish and check keyboard access and focus through results. |
| Recover | Try a mismatched pack and then the matching one. Mid-session, with a mistake and some input, in DevTools Console run `queryObjects(AudioContext)`; store the running context as a global variable and `await temp1.suspend()` (use its assigned name). Close DevTools; check the alert, retained cursor/counts, Retry audio, resumed focus and no replay. |

Record browser/OS/voice, output device, normal typing pace, unclear words or transitions, failures and untried steps. Report text observations only, not private clips or recordings. Fast scripted bursts are stress cases. Do not infer acoustic intelligibility, cutoff, onset or overlap from browser callbacks. If measuring audible latency, privately capture actual output with a visible input marker; there is no accepted 100 ms threshold.
