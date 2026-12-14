"""Zeri -> tekst, lokalisht me faster-whisper. Perdorimi: transcribe.py MODELI GJUHA
E ngarkon modelin menjehere (nderkohe qe perdoruesi flet), pastaj pret rrugen e audios ne stdin.
Shkruan nje rresht JSON: {"text": "..."}. Nuk shkarkon asgje nga interneti."""
import json
import os
import subprocess
import sys
from pathlib import Path

for bin_dir in (Path(sys.prefix) / "Lib" / "site-packages" / "nvidia").glob("*/bin"):
    os.add_dll_directory(str(bin_dir))
    os.environ["PATH"] = str(bin_dir) + os.pathsep + os.environ.get("PATH", "")

import numpy as np  # noqa: E402
from faster_whisper import WhisperModel  # noqa: E402


def decode(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", "16000", "-f", "s16le", "-"],
                         capture_output=True, check=True, stdin=subprocess.DEVNULL).stdout
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0


def load(device):
    return WhisperModel(name, device=device, compute_type="int8_float16" if device == "cuda" else "int8", local_files_only=True)


def run(model, audio):
    segments, _ = model.transcribe(audio, language=lang or None, vad_filter=True, beam_size=5, condition_on_previous_text=False)
    return " ".join(s.text.strip() for s in segments).strip()


name, lang = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else ""
try:
    model = load("cuda")
except Exception as e:  # GPU pa memorie: CPU, me ngadale
    print(f"GPU: {e}", file=sys.stderr)
    model = load("cpu")

path = sys.stdin.readline().strip()
if path:
    audio = decode(path)
    try:
        text = run(model, audio)
    except RuntimeError as e:
        print(f"GPU: {e}", file=sys.stderr)
        text = run(load("cpu"), audio)
    print(json.dumps({"text": text}))
