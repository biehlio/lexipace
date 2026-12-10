"""Render the supplied private recording catalog offline with one Kokoro voice."""
import base64
import io
import json
import os
import sys
from importlib import import_module
from pathlib import Path

try:
    sf = import_module('soundfile')
    Kokoro = import_module('kokoro_onnx').Kokoro
except ImportError as error:
    raise SystemExit('Install the local Kokoro runtime per docs/kokoro.md.') from error

os.umask(0o077)
runtime = Path(sys.argv[1])
model = Kokoro(str(runtime / 'kokoro-v1.0.onnx'), str(runtime / 'voices-v1.0.bin'))
try:
    pack = json.load(sys.stdin)
except ValueError as error:
    raise SystemExit('Invalid private recording catalog.') from error
clips = {}
for key, text in pack.pop('recordings').items():
    samples, rate = model.create(text, voice='af_heart', speed=1, lang='en-us')
    buf = io.BytesIO()
    sf.write(buf, samples, rate, format='WAV', subtype='PCM_16')
    clips[key] = base64.b64encode(buf.getvalue()).decode('ascii')
pack['clips'] = clips
with Path(sys.argv[2]).open('x') as output:
    json.dump(pack, output)
