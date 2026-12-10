# Private Kokoro packs

New packs use one local voice, Kokoro `af_heart`, for full words, connected pairs, whole sentences and **every mistake cue**. No recordings are copied from a Samantha pack. Generating audio requires Python 3.12 plus the [Kokoro model](https://huggingface.co/hexgrad/Kokoro-82M) and [ONNX runtime assets](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0); neither Python nor the model runs in the browser. Keep all packs and model files outside public builds. Check the model/voice terms for your intended use.

If you already ran the Oz voice trial on this Mac, reuse its offline runtime:

```sh
export KOKORO_RUNTIME="$HOME/Library/Application Support/Lexipace Private/Oz Voice Trial/runtime"
npm run prepare:audio
```

On a fresh machine set `KOKORO_RUNTIME` to a private directory and install the dependencies first (requires `uv`, `gh`, and network for setup only):

```sh
mkdir -p "$KOKORO_RUNTIME"
uv venv --python 3.12 "$KOKORO_RUNTIME/.venv"
uv pip install --python "$KOKORO_RUNTIME/.venv/bin/python" kokoro-onnx==0.6.1 soundfile
gh release download model-files-v1.0 -R thewh1teagle/kokoro-onnx -p kokoro-v1.0.onnx -p voices-v1.0.bin -D "$KOKORO_RUNTIME"
npm run prepare:audio
```

Select the matching `.private-audio/<id>.lexipace-audio.json` at Start. Legacy packs retain their recorded voice, single cue and word-only playback. Regenerate and reselect to use the new behavior. The selectable minimum defaults to **10 words**. At a sentence boundary the app counts correctly typed sentences since the last readback. When the minimum is reached (or the passage ends), it plays their full recordings in order. With **Keep typing**, input and timing continue during readback. The current clip finishes first, then Kokoro reads newly eligible sentences in order and resumes word narration near the cursor. Choose **Pause typing** to lock input and exclude listening time instead. Escape skips queued readback; mute and silent practice never wait for it.
