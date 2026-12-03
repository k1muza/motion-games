"""Edit sourced recordings into the Sunset Strike (bowling) effects, crowd and host assets.

Usage (from this folder, with numpy, scipy, soundfile installed):
  python bowling_sfx.py --src <download dir>/freesound --voice <download dir>/announcer
      [--out ../../../assets/display/sounds/bowling]
The sources are fetched by tools/audio_lab/fetch_assets.py. Every source and its licence is
listed in docs/audio/ASSET_REGISTER.md. Edits: excerpt, onset alignment, fades, seamless loop
crossfades, high-pass/low-pass, layering and level; nothing is pitch-shifted or synthesised.
"""
import argparse
import json
import os
import numpy as np
from crowd import SR, load, cut, clean, level, layer, loop_bed, write
from render import loudness, limit


def peak(y, db=-3.0):
    """Impacts are levelled by peak: the director scales each one by the measured impact strength."""
    return limit(y * (10 ** (db / 20) / (np.abs(y).max() + 1e-9)), db + .5).astype(np.float32)


def fade_in(y, seconds):
    f = min(len(y), int(seconds * SR))
    y = y.copy()
    y[:f] *= (np.sin(np.linspace(0, np.pi / 2, f)) ** 2)[:, None]
    return y


def segments(x, gap=.12, floor_db=-30, pre=.01, post=.06, min_len=.08):
    """Split a recording of separate events (knocks, topples) at silences."""
    env = np.abs(x).max(1)
    hop = int(.005 * SR)
    frames = np.array([env[i:i + hop].max() for i in range(0, len(env), hop)])
    loud = frames > frames.max() * 10 ** (floor_db / 20)
    out, i, g = [], 0, int(gap / .005)
    while i < len(loud):
        if not loud[i]:
            i += 1
            continue
        j = i
        while j < len(loud) and loud[j:j + g].any():
            j += 1
        a, b = max(0, i * hop - int(pre * SR)), min(len(x), j * hop + int(post * SR))
        if (b - a) / SR >= min_len:
            out.append((a / SR, b / SR))
        i = j
    return out


def stitch(parts, xfade=.6):
    """Join excerpts with equal-power crossfades."""
    f = int(xfade * SR)
    t = np.linspace(0, np.pi / 2, f)[:, None]
    out = parts[0]
    for p in parts[1:]:
        out = np.concatenate([out[:-f], out[-f:] * np.cos(t) + p[:f] * np.sin(t), p[f:]])
    return out.astype(np.float32)


def build(src, out):
    cache = {}

    def get(i):
        if i not in cache:
            cache[i] = load(os.path.join(src, f'{i}.mp3'))
        return cache[i]

    made = {}

    def save(folder, name, y):
        write(os.path.join(out, folder, name + '.ogg'), y)
        made[f'{folder}/{name}'] = dict(duration=round(len(y) / SR, 3), lufs=round(float(loudness(y)), 1),
                                        peak_db=round(float(20 * np.log10(np.abs(y).max() + 1e-9)), 1))

    # --- The lane. Releases: the ball meeting the lane (CHallSmith 870830, driftworks 128969).
    save('sfx', 'release-1', peak(clean(cut(get('870830'), .05, .75, .3), hp=40), -4))
    save('sfx', 'release-2', peak(clean(cut(get('128969'), 0, .8, .35), hp=40), -4))
    # Roll loops: a real alley roll (128969, after its drop) and a purpose-made seamless roll loop
    # (SquirmTheVerm 260778). The director blends them by ball speed.
    save('sfx', 'roll-lane', level(loop_bed(clean(cut(get('128969'), .75, 4.35, .01, onset=False), hp=40, lp=6000), .6), -26))
    save('sfx', 'roll-body', level(loop_bed(clean(cut(get('260778'), .05, 5.4, .01, onset=False), hp=40, lp=4000), .4), -26))

    # --- The pins. Full-rack crashes: three real strikes (Yarmonics 441856, CHallSmith 870830,
    # ZusIsKing 766871), each starting on the ball's impact.
    save('sfx', 'crash-1', peak(clean(cut(get('441856'), 2.28, 3.59, .5), hp=45), -2))
    save('sfx', 'crash-2', peak(clean(cut(get('870830'), 2.50, 4.40, .9), hp=45), -2))
    save('sfx', 'crash-3', peak(clean(cut(get('766871'), 0, 1.45, .5), hp=45), -2))
    # Pin-on-pin knocks (Bruce Burbank 151204): six separate takes.
    knocks = segments(get('151204'), gap=.1, floor_db=-36, post=.05)[:6]
    for k, (a, b) in enumerate(knocks):
        save('sfx', f'knock-{k + 1}', peak(clean(cut(get('151204'), a, min(b, a + .5), .12), hp=120), -3))
    # A pin falling on the deck and bouncing (Rvgerxini 499788): six takes.
    topples = segments(get('499788'), gap=.25, floor_db=-30, post=.08, min_len=.3)[:6]
    for k, (a, b) in enumerate(topples):
        save('sfx', f'topple-{k + 1}', peak(clean(cut(get('499788'), a, min(b, a + 1.0), .3), hp=130), -4))
    # The machine (felix.blume 684422, behind the pinsetters): sweep into the pit, then the reset.
    save('sfx', 'sweep', peak(clean(cut(get('684422'), 3.55, 6.8, 1.0), hp=60), -6))
    save('sfx', 'reset', peak(clean(cut(get('684422'), 7.75, 10.8, 1.0), hp=60), -6))

    # --- The people: a small group of friends and family, not a stadium.
    crowd = lambda y, lufs: level(clean(y), lufs)
    save('crowd', 'cheer-1', crowd(cut(get('184416'), 1.0, 5.6, 1.8), -18))          # family and kids cheering
    save('crowd', 'cheer-2', crowd(cut(get('184416'), 9.6, 13.6, 1.6), -18))
    save('crowd', 'cheer-3', crowd(fade_in(cut(get('264377'), 0, 4.4, 1.6, onset=False), .2), -18))   # ~20 people
    save('crowd', 'cheer-4', crowd(fade_in(cut(get('264377'), 11.2, 15.6, 1.6, onset=False), .2), -18))
    save('crowd', 'cheer-5', crowd(cut(get('863035'), 0, 4.4, 1.5), -18))           # bar crowd, whistles
    save('crowd', 'applause-1', crowd(cut(get('462362'), 0, 4.4, 1.2), -21))
    save('crowd', 'applause-2', crowd(fade_in(cut(get('450392'), .4, 5.8, 1.8, onset=False), .15), -21))
    save('crowd', 'applause-3', crowd(fade_in(cut(get('450392'), 24.0, 29.5, 1.8, onset=False), .15), -21))
    # So close (nine pins): a tender "ohh" (IENBA 488472, reactions 1 and 2).
    save('crowd', 'ooh-1', crowd(cut(get('488472'), 0, 2.3, .7), -22))
    save('crowd', 'ooh-2', crowd(cut(get('488472'), 3.5, 5.6, .7), -22))
    # End of the game: family applause with cheering layered in.
    save('crowd', 'victory', crowd(layer([(fade_in(cut(get('450392'), 24.0, 38.0, 4.0, onset=False), .2), 0, 0),
                                         (cut(get('184416'), 1.0, 8.5, 2.5), .3, -3),
                                         (fade_in(cut(get('264377'), 4.0, 12.0, 3.0, onset=False), .3), .15, -6)]), -16))
    # Alley bed: the calm stretches of a real alley (alexanderdanner 389592), chatter and room tone.
    bed = stitch([cut(get('389592'), a, b, .01, onset=False) for a, b in ((.3, 5.2), (11.2, 16.4), (19.2, 25.0))])
    save('crowd', 'alley', level(loop_bed(clean(bed, hp=70), 1.2), -31))
    return made


VOICE = {  # line -> source in the WinterWalrus announcer packs (Aimee Smith, CC BY 4.0)
    'strike': 'Sports/bowling/strike.wav',
    'spare': 'Sports/bowling/spare.wav',
    'ready': 'General/ready.wav',
    'congratulations': 'General/congratulations.wav',
    'new-high-score': 'General/new_high_score.wav',
}


def build_voice(src, out):
    from scipy.signal import butter, sosfilt
    made = {}
    for name, rel in VOICE.items():
        y = load(os.path.join(src, rel))
        env = np.abs(y).max(1)
        idx = np.nonzero(env > env.max() * .03)[0]
        y = y[max(0, idx[0] - int(.01 * SR)): idx[-1] + int(.08 * SR)]
        y = sosfilt(butter(2, 95 / (SR / 2), 'high', output='sos'), y, axis=0).astype(np.float32)
        y = np.repeat(y.mean(1, keepdims=True), 2, 1)  # the host stays centred
        v = level(y, -16, -1.0)
        write(os.path.join(out, 'host', name + '.ogg'), v)
        made[f'host/{name}'] = dict(duration=round(len(v) / SR, 3))
    return made


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', required=True)
    ap.add_argument('--voice', required=True, help='folder holding General/ and Sports/ announcer packs')
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', '..', '..', 'assets', 'display', 'sounds', 'bowling'))
    a = ap.parse_args()
    info = {**build(a.src, a.out), **build_voice(a.voice, a.out)}
    json.dump(info, open(os.path.join(a.out, 'recordings.json'), 'w'), indent=1)
    for k, v in info.items():
        print(k, v)
