#!/usr/bin/env python3
"""Objective voice metrics (I can't listen, so this is how the 'hoarse / torn / shouted' goal is checked).

Usage: python3 voicemetrics.py <label>=<dir_of_mp3> [<label>=<dir>...] [--spec OUT.png --clip NAME]

  f0        median pitch of voiced frames (Hz)        shouting => higher
  centroid  spectral centroid (Hz)                    harsher/brighter => higher
  hf2-8k    energy share between 2 and 8 kHz (%)      the 'tearing' band
  crest     peak-to-RMS (dB)                          clipped / compressed => lower
  dyn       p95-p20 of frame loudness (dB)            shouting has little level variation => lower
  rough     share of envelope modulation at 45-90 Hz  growl / rasp => higher
  thd*      share of energy NOT explained by the top-10 harmonics of the local F0 (%)  noise + distortion => higher
"""
import os, subprocess, sys, tempfile, argparse
import numpy as np
import scipy.io.wavfile as wf
import scipy.signal as sg

SR = 32000


def decode(p):
    with tempfile.TemporaryDirectory() as d:
        w = os.path.join(d, 'x.wav')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', p, '-ac', '1', '-ar', str(SR), w], check=True)
        _, x = wf.read(w)
    return x.astype(np.float32) / 32768


def f0_track(x):
    fl, hop = int(0.04 * SR), int(0.01 * SR)
    lo, hi = SR // 420, SR // 75
    out = []
    thr = 0.12 * np.sqrt(np.mean(x ** 2))
    for i in range(0, len(x) - fl, hop):
        fr = x[i:i + fl] * np.hanning(fl)
        if np.sqrt(np.mean(fr ** 2)) < thr:
            continue
        ac = np.correlate(fr, fr, 'full')[fl - 1:]
        ac /= ac[0] + 1e-12
        k = lo + np.argmax(ac[lo:hi])
        if ac[k] > 0.3:
            out.append(SR / k)
    return np.array(out)


def metrics(x):
    rms = np.sqrt(np.mean(x ** 2)) + 1e-9
    f = np.fft.rfftfreq(len(x), 1 / SR)
    P = np.abs(np.fft.rfft(x * np.hanning(len(x)))) ** 2
    cen = float((f * P).sum() / P.sum())
    hf = float(P[(f > 2000) & (f < 8000)].sum() / P.sum() * 100)
    crest = 20 * np.log10(np.max(np.abs(x)) / rms)
    fl = int(0.03 * SR)
    fr = np.array([np.sqrt(np.mean(x[i:i + fl] ** 2)) for i in range(0, len(x) - fl, fl // 2)])
    fr = fr[fr > 0.05 * fr.max()]
    dyn = 20 * np.log10(np.percentile(fr, 95) / (np.percentile(fr, 20) + 1e-9))
    env = sg.sosfilt(sg.butter(2, 400, 'low', fs=SR, output='sos'), np.abs(x))
    E = np.abs(np.fft.rfft(env - env.mean())) ** 2
    ef = np.fft.rfftfreq(len(env), 1 / SR)
    rough = float(E[(ef > 45) & (ef < 90)].sum() / (E[(ef > 2) & (ef < 400)].sum() + 1e-12) * 100)
    f0 = f0_track(x)
    # harmonicity: mean normalised-autocorrelation peak over voiced frames (1 = pure tone, ~0.3 = noise-like)
    fl2, hop2 = int(0.04 * SR), int(0.02 * SR)
    peaks = []
    for i in range(0, len(x) - fl2, hop2):
        fr = x[i:i + fl2] * np.hanning(fl2)
        if np.sqrt(np.mean(fr ** 2)) < 0.25 * rms:
            continue
        ac = np.correlate(fr, fr, 'full')[fl2 - 1:]
        ac /= ac[0] + 1e-12
        peaks.append(ac[SR // 420:SR // 75].max())
    hnr = float(np.mean(peaks)) if peaks else float('nan')
    return dict(hnr=hnr, f0=float(np.median(f0)) if len(f0) else float('nan'), centroid=cen, hf=hf, crest=crest, dyn=dyn, rough=rough, rms_db=20 * np.log10(rms))


def spectrogram_png(x, path):
    from PIL import Image
    nfft, hop = 1024, 256
    f, t, S = sg.stft(x, SR, nperseg=nfft, noverlap=nfft - hop)
    M = 20 * np.log10(np.abs(S) + 1e-7)
    M = np.clip((M + 90) / 70, 0, 1)[:int(9000 / (SR / nfft))][::-1]
    img = (np.stack([M ** 1.2 * 255, M ** 2 * 200, (1 - M) * 90 * (M > 0.05)], -1)).astype(np.uint8)
    Image.fromarray(img).resize((min(1400, img.shape[1] * 2), 420), Image.NEAREST).save(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('sets', nargs='+')
    ap.add_argument('--spec'); ap.add_argument('--clip', default='accel_00_dmitri')
    ap.add_argument('--limit', type=int, default=60)
    a = ap.parse_args()
    print(f"{'set':10} {'n':>3} {'harm':>5} {'f0':>6} {'centroid':>9} {'hf2-8k%':>8} {'crest':>6} {'dyn':>5} {'rough%':>7} {'rms':>6}")
    for s in a.sets:
        label, d = s.split('=')
        files = sorted(f for f in os.listdir(d) if f.endswith('.mp3'))[::max(1, len(os.listdir(d)) // a.limit)]
        rows = [metrics(decode(os.path.join(d, f))) for f in files]
        m = {k: np.nanmean([r[k] for r in rows]) for k in rows[0]}
        print(f"{label:10} {len(rows):>3} {m['hnr']:5.2f} {m['f0']:6.0f} {m['centroid']:9.0f} {m['hf']:8.1f} {m['crest']:6.1f} {m['dyn']:5.1f} {m['rough']:7.1f} {m['rms_db']:6.1f}")
        if a.spec:
            p = os.path.join(d, a.clip + '.mp3')
            if os.path.exists(p):
                spectrogram_png(decode(p), a.spec.replace('.png', f'_{label}.png'))


if __name__ == '__main__':
    main()
