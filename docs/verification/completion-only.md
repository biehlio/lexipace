# Desktop listening check · completion-only practice (#7)

**Learner listening · `2e13d54`.** In [issue #7, comment 7598503780](https://github.com/biehlio/lexipace/issues/7#issuecomment-7598503780), the learner reported that narration stayed near the cursor at normal typing pace and Backspace cut off playback cleanly without another sound. Those are the only two listening findings. The comment does not assess silence during pauses, word or phrase intelligibility, transitions, cue onset, or audible overlap or stale speech during replacement or Exit. Audible latency was not measured.

The preference for A in the private trial is the reason for this change, not acceptance of the integrated audio. The earlier [issue #7](https://github.com/biehlio/lexipace/issues/7) report (`git show 6e65353:docs/verification/desktop-listening.md`) tested `a2d6ff7`, including prefixes and a deletion cue. Keep it as historical evidence only.

## Software checks · 2026-12-10

Application `afd4423`, macOS Tahoe 26.5.2 (25F84), Chrome 158.0.8127.108 (headed, fresh automation profile), Node 24.10.0, Samantha (`en_US`). This software pass did not evaluate acoustic output. The text editions and private voice-use terms are documented [separately](../../README.md#prepared-excerpts-and-text-permissions).

- 48 session, collection, pack and audit tests passed; typecheck, lint, production build and postbuild private-audio audit passed. The local server returned 404 for `/.private-audio/oz.lexipace-audio.json` and `/oz.lexipace-audio.json`.
- Fresh preparation and non-silent PCM verification passed for Oz (78 word positions / 120 clips), Alice (86 / 135) and Time Machine (95 / 154). Each new pack contained exactly the required keys. All three older #7 packs (276 / 282 / 410 entries) also validated; only the 120 / 135 / 154 required recordings were returned for decoding.
- In the production app, the older Oz pack opened with **120 decodes, not 276**. The visible target matched its full text. No source started on Start, `Dor` + 900 ms idle, either Backspace, or a further wait after editing. Two wrong keys started the “doh!” buffer twice. Correcting to `Dorothy` and deleting/retyping `y` started the full-word buffer twice without a separator. These are Web Audio requests, not observations of acoustic output.
- Chrome opened all three fresh packs with keyboard Start and typing focus. A mismatched pack showed an error with Retry. Suspending the running audio context at `Dor` showed the error at position 4 with one mistake; Retry restored typing focus and completing `othy` reached position 8 with the same count. Mute/unmute retained input; Restart cleared it. Completing Oz reached 100% results, then Mute/Retry/Exit worked. A separate silent finish returned to the chooser.

## Final review · software checks

On the same Mac and Chrome version, the integration build passed 49 unit/audit tests, lint, typecheck, production build and the private-audio audit. The three existing local packs passed the integration pack checks (120 / 135 / 154 playable clips); none were regenerated or served. Both Oz pack URL probes returned 404.

Before the fixes, desktop Chrome reproduced the unscored selected-text replacement and unfocused Results heading, and the audit accepted a staged WAV whose working copy was removed. After the fixes:

- The two opt-in Chrome regressions passed. With Oz audio enabled in a separate headed smoke run, `D`, ⌘A, `D` produced `DD`, position 3, one mistake and one Web Audio source start. A full narrated completion focused Results; silent completion focused Results with Retry next in tab order.
- The Oz source citation retained its link destination and keyboard focusability. With narration enabled the practice footer was last. Keyboard Start focused typing for all three books. Mismatched pack recovery, interrupted audio retry, mute/unmute, restart, results retry and silent finish/exit passed the smoke check.
- In a temporary Git repository, the audit rejected `sample.bin` by its indexed WAV bytes after its working copy had been removed. Public output checks still rejected copied and embedded recordings.

These are software checks, not new learner observations or measurements of acoustic output. The listening evidence above is unchanged.

## Controlled replacement and cancellation checks

Run `node --test tests/practice-session.test.mjs`. The recording fake player holds clip completion until the test releases it; no one has to type or press Exit before a short cue ends.

- Two wrong keys request `stop` and a new “doh!” for each interruption. Backspace then requests `stop` only. Releasing obsolete completions starts nothing; correcting the word requests the completed word. A separate case types through a held cue and allows only newly eligible narration when it ends.
- From results, Exit, mute, restart and starting another session request a stop whether final narration is playing or waiting behind a cue. Invoking callbacks from the old run requests no more clips.

These tests check session state and playback requests, not acoustic cutoff, overlap, or timing at the speaker.

## Repeat the desktop smoke check

Follow [Prepare and practice privately](../../README.md#prepare-and-practice-privately). The final review used the integration checkout for the build and `../completion-only/.private-audio/` for the private packs. The old server on port 3707 uses a different checkout. The integration URL is <http://127.0.0.1:3708>.

To reproduce from integration, **stop its server before rebuilding**; do not rebuild into a live server’s `.next/`. Leave the sibling checkout and server untouched.

```sh
npm test && npm run typecheck && npm run lint && npm run build
(cd ../completion-only && node --test ../integration/tests/prepared/collection.test.mjs)
npm start -- --hostname 127.0.0.1 --port 3708
```

With the server running, `PRACTICE_URL=http://127.0.0.1:3708 node --test tests/browser/narrated-practice.test.mjs` runs the silent browser regressions using installed Chrome. For the listening checklist, open the integration URL in normal desktop Chrome. For each book, use **⌘⇧G** in the file picker to enter its matching `.private-audio/<id>.lexipace-audio.json` path in the pack checkout. The app reads the file in the browser; do not put it on the web server.

| Trial                | What to check                                                                                                                                                                                                                                                                                                                                               |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Choose and start     | Open each book with its own pack. Navigate with Tab/Shift-Tab, activate Start with Enter. Check names, visible focus, focus on “Your typing,” the entire visible passage, and no speech before typing.                                                                                                                                                      |
| Pause and complete   | In Oz, type `D`, wait half a second, type `orot`, wait several seconds, then `hy` without a space. Neither pause should prompt any speech. Listen for **Dorothy** on the last letter. No preview of the next word. Continue into “lived in the midst of the great Kansas prairies,” checking word/phrase intelligibility and where narration catches up.    |
| Edit and re-complete | Restart Oz, type `Dorothy`, delete the final `y` and type it again. The re-completed word is eligible again without a separator.                                                                                                                                                                                                                            |
| Finish and leave     | Mute/unmute without losing your place or replaying missed text. Restart and finish one full excerpt; check that results appear promptly with time, accuracy and mistakes. Check Mute, Retry, and Choose another excerpt on results; the controlled tests above cover cancellation. Try a silent finish and check keyboard access and focus through results. |
| Recover              | Try a mismatched pack and then the matching one. Mid-session, with a mistake and some input, in DevTools Console run `queryObjects(AudioContext)`; store the running context as a global variable and `await temp1.suspend()` (use its assigned name). Close DevTools; check the alert, retained cursor/counts, Retry audio, resumed focus and no replay.   |

Keep evidence as text only, not private clips or recordings. The software setup above is not a record of the learner’s output device. Fast scripted bursts are stress cases. Do not infer acoustic intelligibility, cutoff, onset or overlap from browser callbacks. If measuring audible latency, privately capture actual output with a visible input marker; there is no accepted 100 ms threshold.
