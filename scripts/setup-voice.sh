#!/bin/sh
set -eu
umask 077
prefix="$HOME/.local/share/canteiro/whisper-env"
uv venv --allow-existing --python 3.11 "$prefix"
uv pip install --python "$prefix/bin/python" faster-whisper==1.2.1
"$prefix/bin/python" -I -c 'from faster_whisper import WhisperModel; WhisperModel("small", device="cpu", compute_type="int8")'
