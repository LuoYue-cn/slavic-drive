#!/usr/bin/env python3
"""Turns flat Piper TTS clips into a hoarse, hysterical, overdriven shout.

Usage: python3 voicefx.py <raw_wav_dir> <out_dir> [--level 1.0] [--only PREFIX]
       (raw wavs come from gen.py; <out_dir> receives one .mp3 per clip, same stem)

Chain per clip (everything is randomised a little, seeded by the file name so builds are reproducible):
  1. rubberband: raise pitch ~+3..5 semitones with formants preserved, speed up ~10 %  (a strained, urgent voice)
  2. upsample to 44.1 kHz so the distortion below doesn't alias
  3. vibrato + random pitch jitter                     (shaky, out-of-control delivery)
  4. growl: amplitude modulation at 45..85 Hz          (vocal-fry / "false cord" roughness: the rasp)
  5. aspiration noise gated by the voice envelope      (hoarse, breathy hiss)
  6. AGC so quiet syllables shout as loud as loud ones (shouting has almost no dynamics)
  7. two-stage asymmetric tanh clipping with a high-pass between the stages  (the tearing; even + odd harmonics)
  8. presence EQ, band limit, loudness normalise, mp3
"""
import argparse, hashlib, os, subprocess, sys, tempfile
import numpy as np
import scipy.io.wavfile as wf
import scipy.signal as sg

SR = 44100


def rng_for(name):
    return np.random.default_rng(int(hashlib.md5(name.encode()).hexdigest()[:8], 16))


def load(path):
    sr, x = wf.read(path)
    x = x.astype(np.float32) / 32768.0
    if x.ndim > 1:
        x = x.mean(axis=1)
    g = np.gcd(SR, sr)
    return sg.resample_poly(x, SR // g, sr // g).astype(np.float32)


def rubberband(x, pitch, tempo):
    with tempfile.TemporaryDirectory() as d:
        a, b = os.path.join(d, 'a.wav'), os.path.join(d, 'b.wav')
        wf.write(a, SR, (np.clip(x, -1, 1) * 32767).astype(np.int16))
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', a, '-af',
                        f'rubberband=pitch={pitch:.4f}:tempo={tempo:.4f}:formant=1:transients=crisp:detector=compound',
                        b], check=True)
        _, y = wf.read(b)
    return y.astype(np.float32) / 32768.0


def peq(x, f0, gain_db, q=1.0):  # RBJ peaking EQ
    A = 10 ** (gain_db / 40)
    w0 = 2 * np.pi * f0 / SR
    al = np.sin(w0) / (2 * q)
    b = [1 + al * A, -2 * np.cos(w0), 1 - al * A]
    a = [1 + al / A, -2 * np.cos(w0), 1 - al / A]
    return sg.lfilter(np.array(b) / a[0], np.array(a) / a[0], x).astype(np.float32)


def smooth_noise(n, rng, cutoff):
    z = rng.standard_normal(n).astype(np.float32)
    sos = sg.butter(2, cutoff, 'low', fs=SR, output='sos')
    z = sg.sosfilt(sos, z)
    return z / (np.std(z) + 1e-9)


def envelope(x, ms):
    sos = sg.butter(2, 1000.0 / ms, 'low', fs=SR, output='sos')
    return np.maximum(sg.sosfilt(sos, np.abs(x)), 0)


def process(x, rng, level):
    n = len(x)
    t = np.arange(n, dtype=np.float32)
    env0 = envelope(x, 12)
    voiced = np.clip(env0 / (env0.max() + 1e-9) * 4, 0, 1)  # 0 in silence, ~1 whenever speech is present

    # 3. vibrato + jitter as a time-varying delay. d(n) samples => pitch deviation = -dd/dt
    f_v = rng.uniform(5.2, 8.8)
    a_v = rng.uniform(10, 22) * level
    a_j = rng.uniform(6, 14) * level
    d = a_v * np.sin(2 * np.pi * f_v * t / SR + rng.uniform(0, 6.28)) + a_j * smooth_noise(n, rng, 22)
    y = np.interp(t - d - 40, t, x, left=0, right=0).astype(np.float32)

    # 4. growl (subharmonic amplitude modulation); the carrier wanders a little so it never sounds like a tremolo
    f_g = rng.uniform(46, 84)
    ph = 2 * np.pi * np.cumsum(f_g * (1 + 0.06 * smooth_noise(n, rng, 9))) / SR
    m = (0.5 + 0.22 * rng.uniform()) * level
    growl = (0.5 + 0.5 * np.sin(ph)) ** 1.6
    y = y * (1 - m + m * growl * 1.6)

    # 5. aspiration noise: 1.2..7 kHz hiss that follows the speech envelope
    noise = rng.standard_normal(n).astype(np.float32)
    noise = sg.sosfilt(sg.butter(2, [1200, 7000], 'band', fs=SR, output='sos'), noise)
    noise *= envelope(y, 9) * rng.uniform(0.12, 0.24) * level / (np.std(noise) + 1e-9) * 0.9
    y = y + noise.astype(np.float32)

    # 6. AGC: roughly constant level, so every syllable is shouted
    # (the gain follows a slow envelope, is capped, and is gated to speech, so pauses and breaths stay quiet)
    env = envelope(y, 60)
    peak = np.percentile(env, 98) + 1e-9
    g = np.clip(peak / np.maximum(env, 0.12 * peak), 1.0, 3.2) ** 0.8
    g = g * np.clip(voiced * 1.5, 0, 1)
    y = y * g
    y = y / (np.percentile(np.abs(y), 99) + 1e-9) * 0.55
    dry = y.copy()

    # F1 opens up when shouting, upper mids give the tearing "bite"
    y = peq(y, 850, 4.0, 0.9)
    y = peq(y, 3200, 6.5 * level + 1, 1.1)

    # 7. two-stage asymmetric clipping with a high-pass in between (keeps the second stage from just re-squashing bass)
    d1 = rng.uniform(2.6, 4.2) * (0.6 + 0.4 * level)
    b1 = rng.uniform(0.04, 0.12)
    y = np.tanh(d1 * (y + b1)) - np.tanh(d1 * b1)
    y = sg.sosfilt(sg.butter(2, 220, 'high', fs=SR, output='sos'), y)
    y = peq(y, 2400, 3.0, 1.2)
    d2 = rng.uniform(1.6, 2.6) * (0.6 + 0.4 * level)
    y = np.tanh(d2 * y)
    # parallel blend: the dry shouted voice keeps the words and harmonics readable, the distorted copy adds the tear
    wet = np.clip(0.30 + 0.34 * level, 0.0, 0.8)
    y = (1 - wet) * dry / (np.std(dry) + 1e-9) + wet * y / (np.std(y) + 1e-9)

    # final limiter-style clip on the blend: flattens the dry peaks that survived, like a mic/preamp driven into the red
    y = y / (np.percentile(np.abs(y), 98) + 1e-9)
    y = np.tanh((1.5 + 1.0 * level) * y) / np.tanh(1.5 + 1.0 * level)

    # 8. band limit (keeps mp3 size sane and tames fizz) + very light crackle on loud peaks
    y = sg.sosfilt(sg.butter(4, 9500, 'low', fs=SR, output='sos'), y)
    y = sg.sosfilt(sg.butter(2, 140, 'high', fs=SR, output='sos'), y)
    return y.astype(np.float32)


def trim(y, thr=0.02, pad=0.02):
    idx = np.where(np.abs(y) > thr)[0]
    if len(idx) == 0:
        return y
    a, b = max(0, idx[0] - int(pad * SR)), min(len(y), idx[-1] + int(pad * SR * 3))
    return y[a:b]


def encode(y, out_mp3):
    with tempfile.TemporaryDirectory() as d:
        w = os.path.join(d, 'x.wav')
        y = y / (np.max(np.abs(y)) + 1e-9) * 0.95
        wf.write(w, SR, (y * 32767).astype(np.int16))
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', w, '-af',
                        'afade=t=in:d=0.004,loudnorm=I=-12:TP=-1:LRA=5,aresample=32000',
                        '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '64k', out_mp3], check=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('raw'); ap.add_argument('out')
    ap.add_argument('--level', type=float, default=1.0)
    ap.add_argument('--only', default='')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    files = sorted(f for f in os.listdir(a.raw) if f.endswith('.wav') and f.startswith(a.only))
    for i, f in enumerate(files):
        stem = f[:-4]
        r = rng_for(stem)
        x = load(os.path.join(a.raw, f))
        pitch = r.uniform(1.17, 1.36)
        tempo = r.uniform(1.04, 1.16)
        x = rubberband(x, pitch, tempo)
        y = trim(process(x, r, a.level))
        encode(y, os.path.join(a.out, stem + '.mp3'))
        if i % 40 == 0:
            print(f'{i + 1}/{len(files)} {stem} pitch x{pitch:.2f} tempo x{tempo:.2f}', flush=True)
    print('done', len(files))


if __name__ == '__main__':
    main()
