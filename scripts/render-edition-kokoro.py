"""Offline DRAFT renderer: only new utterances, persistent settings-keyed WAV cache."""
import hashlib
import importlib.metadata
import json
import os
import sys
import time
import wave
from importlib import import_module
from pathlib import Path

os.umask(0o077)
runtime, cache = map(Path, sys.argv[1:3])
job = json.load(sys.stdin)
settings = job['settings']
for filename, key in [('kokoro-v1.0.onnx', 'modelSha256'), ('voices-v1.0.bin', 'voicesSha256')]:
    if hashlib.sha256((runtime / filename).read_bytes()).hexdigest() != settings[key]:
        raise SystemExit(f'Runtime checksum mismatch: {filename}')
for package, key in [('kokoro-onnx', 'engineVersion'), ('soundfile', 'soundfileVersion')]:
    if importlib.metadata.version(package) != settings[key]:
        raise SystemExit(f'Runtime version mismatch: {package}')

started = time.monotonic()
sf = import_module('soundfile')
kokoro_type = import_module('kokoro_onnx').Kokoro
model = kokoro_type(str(runtime / 'kokoro-v1.0.onnx'), str(runtime / 'voices-v1.0.bin'))
loaded = time.monotonic()
measurements = []
run_id = time.time_ns()
progress_path = cache / f'render-{run_id}.jsonl'
progress_path.write_text(json.dumps({'modelLoadSeconds': loaded - started}) + '\n')
for item in job['jobs']:
    payload = json.dumps({'settings': settings, 'text': item['text']}, separators=(',', ':'), ensure_ascii=False)
    key = hashlib.sha256(payload.encode()).hexdigest()
    if key != item['key']:
        raise SystemExit('Catalog cache key mismatch')
    out = cache / f'{key}.wav'
    if out.exists():
        continue
    before = time.monotonic()
    samples, rate = model.create(item['text'], voice=settings['voice'], speed=settings['speed'], lang=settings['language'])
    if rate != 24000:
        raise SystemExit('Unexpected render sample rate')
    temporary = cache / f'{key}.{os.getpid()}.tmp'
    try:
        sf.write(str(temporary), samples, rate, format='WAV', subtype='PCM_16')
        with wave.open(str(temporary)) as clip:
            if clip.getnchannels() != 1 or clip.getsampwidth() != 2:
                raise SystemExit('Unexpected render format')
        os.replace(temporary, out)
    finally:
        temporary.unlink(missing_ok=True)
    measurements.append({'key': key, 'text': item['text'], 'elapsedSeconds': time.monotonic() - before,
                         'audioSeconds': len(samples) / rate, 'bytes': out.stat().st_size})
    with progress_path.open('a') as progress:
        progress.write(json.dumps(measurements[-1]) + '\n')
    print(json.dumps({'rendered': len(measurements), 'key': key}), flush=True)
report = {'modelLoadSeconds': loaded - started, 'warmRenderSeconds': time.monotonic() - loaded,
          'clips': measurements}
report_path = cache / f'render-{run_id}.json'
report_path.write_text(json.dumps(report, indent=2))
print(f'Render measurements: {report_path}', flush=True)
