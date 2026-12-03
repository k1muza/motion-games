"""Edit sourced human recordings into the tennis crowd and host assets.

Usage: python crowd.py --src <download dir> [--out ../../../assets/display/sounds/tennis]
<download dir> must contain the Freesound previews named <id>.mp3 and the
WinterWalrus/Aimee Smith announcer packs (General/, Sports/) as fetched by
tools/audio_lab/fetch_assets.py. Every source and its licence is listed in
docs/audio/ASSET_REGISTER.md. Edits: excerpt, onset alignment, fades,
de-correlation of mono sources to stereo, high-pass, layering, loudness
normalisation; nothing is pitch-shifted or synthesised.
"""
import argparse
import json
import os
import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt, resample_poly, lfilter, fftconvolve
import render
from render import loudness, limit

SR = 44100


def load(path):
    x, sr = sf.read(path, always_2d=True, dtype='float32')
    if sr != SR:
        g = np.gcd(sr, SR)
        x = resample_poly(x, SR // g, sr // g, axis=0).astype(np.float32)
    if x.shape[1] == 1:
        # Two different first-order all-pass chains give a natural, mono-compatible width.
        m = x[:, 0]
        def ap(y, cs):
            for c in cs:
                y = lfilter([c, 1], [1, c], y)
            return y
        x = np.stack([ap(m, (.62, -.31, .47)), ap(m, (-.55, .38, -.2))], 1).astype(np.float32)
    return x


def cut(x, start, end, fade_out=.8, onset=True, pre=.015):
    a, b = int(start * SR), min(len(x), int(end * SR))
    y = x[a:b].copy()
    if onset:
        env = np.abs(y).max(1)
        k = np.argmax(env > env.max() * 10 ** (-24 / 20))
        y = y[max(0, k - int(pre * SR)):]
    f = int(.006 * SR)
    y[:f] *= np.linspace(0, 1, f)[:, None]
    fo = min(len(y), int(fade_out * SR))
    y[-fo:] *= (np.cos(np.linspace(0, np.pi / 2, fo)) ** 2)[:, None]
    return y


def clean(y, hp=90, lp=14000):
    y = sosfilt(butter(2, hp / (SR / 2), 'high', output='sos'), y, axis=0)
    return sosfilt(butter(2, lp / (SR / 2), output='sos'), y, axis=0).astype(np.float32)


def level(y, lufs, ceiling=-1.5):
    y = y * 10 ** ((lufs - loudness(y)) / 20)
    return limit(y, ceiling).astype(np.float32)


def layer(parts):
    n = max(int(off * SR) + len(p) for p, off, g in parts)
    out = np.zeros((n, 2), np.float32)
    for p, off, g in parts:
        i = int(off * SR)
        out[i:i + len(p)] += p * 10 ** (g / 20)
    return out


def loop_bed(y, xfade=2.5):
    f = int(xfade * SR)
    head, body, tail = y[:f], y[f:-f], y[-f:]
    t = np.linspace(0, np.pi / 2, f)[:, None]
    # Equal-power crossfade of the tail into the head; the result loops seamlessly.
    return np.concatenate([tail * np.cos(t) + head * np.sin(t), body]).astype(np.float32)


def room(y, seconds=.9, wet=.22, predelay=.03):
    """Small PA/arena reflection for the 'Center Court Live' host treatment."""
    rng = np.random.default_rng(5)
    n = int(seconds * SR)
    ir = rng.standard_normal((n, 2)) * np.exp(-6.9 * np.arange(n) / n)[:, None]
    ir = sosfilt(butter(2, [300 / (SR / 2), 5000 / (SR / 2)], 'band', output='sos'), ir, axis=0)
    ir = np.pad(ir, ((int(predelay * SR), 0), (0, 0)))
    ir /= np.sqrt((ir ** 2).sum(0).mean())
    tail = fftconvolve(y, ir, axes=0)
    out = np.pad(y, ((0, len(tail) - len(y)), (0, 0))) + tail * wet
    return out.astype(np.float32)


def write(path, y):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    render.write(path, y, quality=.58)


ATP = '114052'  # huubjeroen, "tennis match.wav", ATP Rotterdam broadcast mics, CC0
# (file, start, end, fade) -- ATP excerpts end before the umpire's next score call.
POINT = [
    (ATP, 22.5, 26.6, 1.4), (ATP, 158.2, 161.9, 1.2), (ATP, 193.5, 198.3, 1.6), (ATP, 287.2, 292.4, 1.8),
    ('479967', 0.0, 8.5, 2.5), ('479967', 10.0, 16.7, 2.5), ('241985', 0.0, 6.4, 2.0), ('764255', 0.8, 7.5, 2.0),
]


def build(src, out):
    p = lambda i: os.path.join(src, f'{i}.mp3')
    cache = {}
    def get(i):
        if i not in cache:
            cache[i] = load(p(i))
        return cache[i]
    made = {}
    def save(name, y, lufs):
        y = level(clean(y), lufs)
        write(os.path.join(out, 'crowd', name + '.ogg'), y)
        made[name] = dict(duration=round(len(y) / SR, 3), lufs=round(float(loudness(y)), 1))

    for k, (i, a, b, f) in enumerate(POINT):
        save(f'point-{k + 1}', cut(get(i), a, b, f), -21)
    # Exceptional rally: whoops and cheering on top of applause.
    save('great-1', cut(get('445284'), 0, 6.8, 2.0), -17)
    save('great-2', cut(get('365132'), .3, 8.0, 2.5), -17)
    save('great-3', layer([(cut(get('764274'), 0, 2.9, .8), 0, 0), (cut(get(ATP), 121.6, 127.4, 2.0), .35, -2)]), -17)
    save('great-4', cut(get('764259'), .6, 6.5, 2.2), -17)
    # Match victory: a sustained ovation built from four real audiences.
    save('victory', layer([(cut(get('764259'), .6, 12.2, 3.0), 0, 0), (cut(get('365132'), .3, 9.0, 3.0), .05, -3),
                           (cut(get('135191'), .3, 12.0, 3.5), .5, -4), (cut(get('735578'), 1.0, 10.3, 3.0), 1.1, -6)]), -15)
    # Near misses and tension.
    ooh = get('264499')
    env = np.abs(ooh).max(1)
    hop = int(.05 * SR)
    loud = np.array([env[j:j + hop].max() for j in range(0, len(env), hop)]) > env.max() * 10 ** (-30 / 20)
    segs, j = [], 0
    while j < len(loud):
        if loud[j]:
            k = j
            while k < len(loud) and (loud[k] or (k + 4 < len(loud) and loud[k:k + 5].any())):
                k += 1
            segs.append((j * .05, k * .05))
            j = k
        else:
            j += 1
    segs = sorted(segs, key=lambda s: s[1] - s[0], reverse=True)[:4]
    for k, (a, b) in enumerate(sorted(segs)):
        save(f'ooh-{k + 1}', cut(ooh, max(0, a - .05), min(b + .25, len(ooh) / SR), .5), -21)
    save('gasp', cut(get('764320'), .8, 4.46, 1.2), -21)
    save('aww', cut(get('124996'), 0, 2.0, .7), -23)
    bed = cut(get('452483'), 60, 106, .01, onset=False)
    save('murmur', loop_bed(bed), -31)
    return made


VOICE = {  # line -> source within the announcer packs (Aimee Smith, CC BY 4.0)
    'match-point': 'Sports/tennis/match_point.wav',
    'congratulations': 'Sports/tennis/congratulations.wav',
    'you-win': 'General/you_win.wav',
    'try-again': 'General/try_again.wav',
}


def build_voice(src, out):
    made = {}
    for name, rel in VOICE.items():
        y = load(os.path.join(src, rel))
        env = np.abs(y).max(1)
        idx = np.nonzero(env > env.max() * .03)[0]
        y = y[max(0, idx[0] - int(.01 * SR)): idx[-1] + int(.08 * SR)]
        y = sosfilt(butter(2, 95 / (SR / 2), 'high', output='sos'), y, axis=0).astype(np.float32)
        # The host stays centred: collapse the decorrelated stereo back to mono.
        mono = y.mean(1, keepdims=True)
        y = np.repeat(mono, 2, 1)
        for style, fx in (('club', lambda v: v), ('arena', room)):
            v = level(fx(y), -16, -1.0)
            write(os.path.join(out, 'host', style, name + '.ogg'), v)
            made[f'{style}/{name}'] = dict(duration=round(len(v) / SR, 3))
    return made


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', required=True)
    ap.add_argument('--voice', required=True, help='folder holding General/ and Sports/ announcer packs')
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', '..', '..', 'assets', 'display', 'sounds', 'tennis'))
    a = ap.parse_args()
    info = {'crowd': build(a.src, a.out), 'host': build_voice(a.voice, a.out)}
    json.dump(info, open(os.path.join(a.out, 'crowd-host.json'), 'w'), indent=1)
    for k, v in info.items():
        for n, d in v.items():
            print(k, n, d)
