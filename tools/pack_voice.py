#!/usr/bin/env python3
"""Packs the processed mp3 clips into assets/voice.pack + assets/voice.json (the game's single-file voice bundle).
Usage: python3 pack_voice.py <dir_with_mp3s> [<out_dir=assets>]
File names are <category>_<index>_<voice>.mp3; the subtitle text comes from lines.py (LINES[category][index])."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lines import LINES
src = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets')
blob, idx = bytearray(), []
for f in sorted(os.listdir(src)):
    if not f.endswith('.mp3'):
        continue
    parts = f[:-4].split('_')
    cat, i = '_'.join(parts[:-2]), int(parts[-2])
    b = open(os.path.join(src, f), 'rb').read()
    idx.append({'c': cat, 't': LINES[cat][i], 'o': len(blob), 'l': len(b)})
    blob += b
open(os.path.join(out, 'voice.pack'), 'wb').write(blob)
json.dump(idx, open(os.path.join(out, 'voice.json'), 'w'), ensure_ascii=False)
print(f'{len(idx)} clips, {len(blob) / 1048576:.2f} MB')
