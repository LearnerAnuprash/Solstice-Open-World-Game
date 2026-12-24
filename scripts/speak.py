"""Reads lines out with Kokoro, on this computer. Run by scripts/voices.mjs --record.

Setup, once (Python 3.10+, ffmpeg):
  python3 -m venv ~/.cache/kokoro/venv
  ~/.cache/kokoro/venv/bin/pip install kokoro-onnx
  then put kokoro-v1.0.onnx and voices-v1.0.bin, from the kokoro-onnx project's
  "model-files-v1.0" release on GitHub, into ~/.cache/kokoro/

Takes [{file, voice, speed, text}] on standard input and writes each file as an MP3.
"""

import json
import os
import subprocess
import sys

from kokoro_onnx import Kokoro

HOME = os.environ.get("KOKORO_HOME", os.path.expanduser("~/.cache/kokoro"))
# Silence off both ends, and everyone about as loud.
TRIM = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.04"
FILTER = f"{TRIM},areverse,{TRIM.replace('0.04', '0.12')},areverse,loudnorm=I=-17:TP=-1.5"

kokoro = Kokoro(f"{HOME}/kokoro-v1.0.onnx", f"{HOME}/voices-v1.0.bin")
for line in json.load(sys.stdin):
    # A voice's first letter is its accent: American or British English.
    accent = "en-gb" if line["voice"][0] == "b" else "en-us"
    sound, rate = kokoro.create(
        line["text"], voice=line["voice"], speed=line["speed"], lang=accent
    )
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ar", str(rate), "-ac", "1"]
        + ["-i", "-", "-af", FILTER, "-ar", "44100", "-b:a", "64k", line["file"]],
        input=sound.astype("float32").tobytes(),
        check=True,
    )
    print(f"{line['voice']}: {line['text']}", flush=True)
