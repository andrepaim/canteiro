"""Recognize Portuguese speech locally. Only decode bounded, in-memory audio."""
import io
import json
import os
import sys
from pathlib import Path

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
import av
import numpy as np
from faster_whisper import WhisperModel


def transcribe(model, path):
    data = Path(path).read_bytes()
    if not 0 < len(data) <= 12 * 1024 * 1024:
        return None
    samples = bytearray()
    resampler = av.AudioResampler(format="s16", layout="mono", rate=16000)
    formats = "ogg,mp3,mov,wav,matroska,webm,flac"
    with av.open(io.BytesIO(data), options={"protocol_whitelist": "", "format_whitelist": formats}) as container:
        for frame in container.decode(audio=0):
            for mono in resampler.resample(frame):
                samples.extend(mono.to_ndarray().tobytes())
                if len(samples) > 2 * 16000 * 600:
                    return None
    if not samples:
        return None
    audio = np.frombuffer(samples, dtype=np.int16).astype(np.float32) / 32768.0
    segments, _ = model.transcribe(audio, language="pt", beam_size=5, vad_filter=True,
                                   condition_on_previous_text=False, hallucination_silence_threshold=2)
    text = " ".join(segment.text.strip() for segment in segments
                    if segment.no_speech_prob < 0.7 and segment.avg_logprob > -1.1).strip()
    return text if 0 < len(text) <= 4000 else None


if __name__ == "__main__":
    model = WhisperModel(os.environ.get("CANTEIRO_VOICE_MODEL", "small"), device="cpu",
                         cpu_threads=4, compute_type="int8", local_files_only=True)
    results = []
    for name in sys.argv[1:]:
        try:
            results.append(transcribe(model, name))
        except Exception:
            results.append(None)
    print(json.dumps(results, ensure_ascii=False))
