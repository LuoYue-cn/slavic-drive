# Generates raw voice wavs with Piper. Usage: PIPER_DIR=<dir with ru_RU-{dmitri,denis}-medium.onnx> VOICE_RAW_DIR=raw python3 gen.py
# (pip install piper-tts; models: huggingface.co/rhasspy/piper-voices/ru/ru_RU)
# Post-processing used: ffmpeg silenceremove, highpass 160, lowpass 5200, acrusher 11-bit, acompressor, loudnorm -14 LUFS, 32 kHz mono mp3 40 kbps.
import sys, os, wave, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lines import LINES
from piper import PiperVoice, SynthesisConfig
out = os.environ.get("VOICE_RAW_DIR", "raw"); os.makedirs(out, exist_ok=True)
random.seed(7)
piper_dir = os.environ.get("PIPER_DIR", ".")
voices = {v: PiperVoice.load(f"{piper_dir}/ru_RU-{v}-medium.onnx") for v in ("dmitri", "denis")}
n = 0
for cat, lines in LINES.items():
    for i, t in enumerate(lines):
        for v, voice in voices.items():
            # shouting-ish: faster, more noise/variation
            cfg = SynthesisConfig(length_scale=random.uniform(0.78, 0.95), noise_scale=random.uniform(0.75, 1.0), noise_w_scale=random.uniform(0.7, 1.0))
            fn = f"{out}/{cat}_{i:02d}_{v}.wav"
            with wave.open(fn, "wb") as w:
                voice.synthesize_wav(t, w, syn_config=cfg)
            n += 1
print("generated", n)
