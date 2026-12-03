"""Offline mix measurements for the tennis audio, using the shipped files and the in-game gains.

Reconstructs representative moments (rally with contacts, ordinary point, exceptional rally,
match victory, host over crowd) by summing the committed OGG files with the gains used by
assets/display/audio.js and tennis-audio.js, then reports momentary loudness (400 ms, K-weighted,
ungated) and contact-to-music ratios. A measurement of level hierarchy, not of quality.

  python mixcheck.py
"""
import glob
import os
import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt
from render import shelf

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', '..', 'assets', 'display', 'sounds')
SR = 44100
# Bus gains (audio.js refresh) and director constants (tennis-audio.js).
MUSIC, FX, CROWD, VOICE, TRIM = .35, .95, .7, .8, .6
DIRS = {'beach': dict(point=.5, great=.6, victory=1.05, stinger=.9, bpm=124),
        'broadcast': dict(point=.62, great=.74, victory=1.2, stinger=.95, bpm=116)}


def load(rel):
    x, sr = sf.read(os.path.join(ROOT, rel), always_2d=True, dtype='float32')
    if x.shape[1] == 1:
        x = np.repeat(x, 2, 1)
    assert sr in (44100, 48000)
    if sr != SR:
        from scipy.signal import resample_poly
        x = resample_poly(x, 147, 160, axis=0).astype(np.float32)
    return x


def place(buf, x, at, gain):
    i = int(at * SR)
    n = min(len(x), len(buf) - i)
    if n > 0:
        buf[i:i + n] += x[:n] * gain


def momentary(x):
    y = sosfilt(butter(2, 38 / (SR / 2), 'high', output='sos'), x, axis=0)
    y = shelf(y, 1500, 4.0)
    w, h = int(.4 * SR), int(.1 * SR)
    ms = [(y[i:i + w] ** 2).mean() for i in range(0, max(1, len(y) - w), h)]
    return -0.691 + 10 * np.log10(np.maximum(ms, 1e-12))


def hit_gain(p=.65):
    x = load('tennis-hit.wav')
    return x, (.72 + p * .3) * min(4, max(.25, .9 / np.abs(x).max())) * .9 * FX


def scene(d, kind, variant=1):
    c = DIRS[d]
    buf = np.zeros((int(14 * SR), 2), np.float32)
    loop = load(f'tennis/{d}/rally.ogg')
    if kind == 'rally':
        place(buf, loop[:len(buf)], 0, MUSIC * TRIM)
        return buf
    t = 1.0
    place(buf, loop[:int(t * SR)], 0, MUSIC * TRIM)  # music up to the point, then ducked
    if kind == 'point':
        place(buf, loop[int(t * SR):], t, MUSIC * TRIM * .12)
        place(buf, load(f'tennis/crowd/point-{variant}.ogg'), t + .08, CROWD * c['point'])
        place(buf, load(f'tennis/{d}/point.ogg'), t + .14, MUSIC * TRIM * c['stinger'])
    elif kind == 'great':
        place(buf, load(f'tennis/crowd/great-{variant}.ogg'), t + .38, CROWD * c['great'])
        place(buf, load(f'tennis/{d}/great.ogg'), t + .43, MUSIC * TRIM * c['stinger'])
    elif kind == 'victory':
        place(buf, load('tennis/crowd/victory.ogg'), t + .45, CROWD * c['victory'])
        place(buf, load(f'tennis/{d}/victory.ogg'), t + .5, MUSIC * TRIM * c['stinger'])
    return buf


def main():
    print('Momentary loudness, max over the moment (LUFS-style, ungated). Rows use crowd variant 1..n.')
    for d in DIRS:
        rally = momentary(scene(d, 'rally'))
        rows = {'rally music (steady)': [np.median(rally)]}
        for kind, n in (('point', 8), ('great', 4), ('victory', 1)):
            rows[kind] = [momentary(scene(d, kind, v)).max() for v in range(1, n + 1)]
        print(f'\n{d}')
        for k, v in rows.items():
            print(f'  {k:22s} {np.mean(v):6.1f}  (range {min(v):.1f} .. {max(v):.1f})')
        # Contact vs music: 30 ms window around the hit peak, music ducked as in the director.
        x, g = hit_gain()
        k = int(np.abs(x).max(1).argmax())
        w = slice(max(0, k - 660), k + 660)
        loop = load(f'tennis/{d}/rally.ogg')
        ratios = []
        for s in range(0, len(loop) - SR, SR // 3):
            seg = loop[s:s + len(x)] * MUSIC * TRIM * (.62 - .18 * .65)
            ratios.append(20 * np.log10(np.sqrt(((x[w] * g) ** 2).mean()) / max(np.sqrt((seg[w] ** 2).mean()), 1e-9)))
        print(f'  contact over music (30 ms, ducked): median {np.median(ratios):.1f} dB, worst {min(ratios):.1f} dB')
        host = load(f'tennis/host/{"club" if d == "beach" else "arena"}/congratulations.ogg')
        crowd = load('tennis/crowd/victory.ogg')[int(3 * SR):int(3 * SR) + len(host)]
        hv = momentary(host * VOICE).max()
        cv = momentary(crowd * CROWD * DIRS[d]['victory'] * .4).max()
        print(f'  host over ducked ovation: {hv - cv:.1f} dB')


if __name__ == '__main__':
    main()
