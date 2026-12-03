"""Render an original game score (tennis or bowling) to OGG Vorbis plus a manifest.

Usage (from this folder, with numpy, scipy, soundfile installed):
  python build.py --sf2 path/to/GeneralUser-GS.sf2 [--game tennis|bowling] [--out <dir>] [--only beach]

The SoundFont is not stored in the repository (32 MB). GeneralUser GS v2.0.3 by
S. Christian Collins: https://github.com/mrbumpy409/GeneralUser-GS (licence
permits commercial music made with it). The output is deterministic for a given
SoundFont and code version.
"""
import argparse
import json
import os
import time
import numpy as np
import render
from render import SR, loudness
import scores
import bowling_score
from sf2 import SoundFont


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--sf2', required=True)
    ap.add_argument('--game', default='tennis', choices=['tennis', 'bowling'])
    ap.add_argument('--out', help='default: assets/display/sounds/<game>')
    ap.add_argument('--only', nargs='*')
    ap.add_argument('--wav', help='also write WAV copies here for inspection')
    args = ap.parse_args()
    DIRECTIONS = (bowling_score if args.game == 'bowling' else scores).DIRECTIONS
    args.out = args.out or os.path.join(os.path.dirname(__file__), '..', '..', '..', 'assets', 'display', 'sounds', args.game)
    sf = SoundFont(args.sf2)
    manifest_path = os.path.join(args.out, 'manifest.json')
    manifest = json.load(open(manifest_path)) if os.path.exists(manifest_path) else {}
    for name, fn in DIRECTIONS.items():
        if args.only and name not in args.only:
            continue
        os.makedirs(os.path.join(args.out, name), exist_ok=True)
        entry = {}
        for cue, (arr, opts) in fn().items():
            t = time.time()
            x = render.render(arr, sf, **opts)
            path = os.path.join(args.out, name, cue + '.ogg')
            render.write(path, x)
            if args.wav:
                import soundfile
                os.makedirs(args.wav, exist_ok=True)
                soundfile.write(os.path.join(args.wav, f'{name}-{cue}.wav'), x, SR)
            bar = 4 * 60 / arr.bpm
            entry[cue] = dict(file=f'{name}/{cue}.ogg', loop=bool(opts.get('loop')), bpm=arr.bpm, bars=arr.bars,
                              bar=round(bar, 6), length=round(arr.bars * bar, 6), duration=round(len(x) / SR, 4),
                              lufs=round(float(loudness(x)), 2), peak_db=round(float(20 * np.log10(np.abs(x).max() + 1e-9)), 2))
            print(f'{name:9s} {cue:12s} {len(x)/SR:6.2f}s lufs={entry[cue]["lufs"]:6.2f} peak={entry[cue]["peak_db"]:6.2f} '
                  f'({os.path.getsize(path)//1024} KB, {time.time()-t:.1f}s)')
        manifest[name] = entry
    json.dump(manifest, open(manifest_path, 'w'), indent=1)


if __name__ == '__main__':
    main()
