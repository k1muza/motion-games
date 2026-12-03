"""Offline mix measurements for the Sunset Strike (bowling) audio, using the shipped files and in-game gains.

Rebuilds representative moments by summing the committed OGG files with the gains in
assets/display/audio.js (bus levels) and bowling-audio.js (BOWLING trims, result logic), then reports
momentary loudness (400 ms, K-weighted, ungated). The payoff ladder should climb:
miss < open frame < spare < strike < double < turkey <= victory. It also reports how far the
pin crash stands above the ducked lounge loop. This measures level hierarchy, not quality.

  python mixcheck_bowling.py
If you change a gain in bowling-audio.js, update the constants below to match.
"""
import numpy as np
from mixcheck import load, place, momentary, SR

MUSIC, FX, CROWD, VOICE = .35, .95, .7, .8          # audio.js bus gains
BPM, LOOP = 112, .6
STING = dict(start=.85, turn=.55, count=.42, miss=.5, nice=.62, spare=.82, strike=.9, double=.95, turkey=1, victory=1)
FXG = dict(crash=1, knock=.55, topple=.5)
CR = dict(cheer=.62, bigCheer=.8, applause=.55, ooh=.4, victory=1.3)
DUCK_IMPACT = .3
STEPS = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16]
BEAT = 60 / BPM


def rate(x, r):
    """Playback-rate change, as AudioBufferSourceNode.playbackRate does it (pitch and speed together)."""
    if r == 1:
        return x
    idx = np.arange(0, len(x) - 1, r)
    return np.stack([np.interp(idx, np.arange(len(x)), x[:, c]) for c in range(2)], 1).astype(np.float32)


def scene(kind, v=1):
    buf = np.zeros((int(12 * SR), 2), np.float32)
    lounge = load('bowling/lounge/lounge.ogg')
    t = 1.0
    place(buf, lounge[:int(t * SR)], 0, MUSIC * LOOP)
    # Music sits ducked under the result (strike .08, spare .12, others .55).
    under = dict(strike=.08, double=.08, turkey=.08, spare=.12).get(kind, .55)
    place(buf, lounge[int(t * SR):], t, MUSIC * LOOP * under)
    if kind in ('strike', 'double', 'turkey'):
        place(buf, load(f'bowling/lounge/{kind}.ogg'), t + .08, MUSIC * STING[kind])
        place(buf, load(f'bowling/crowd/cheer-{v}.ogg'), t + .05, CROWD * (CR['bigCheer'] if kind != 'strike' else CR['cheer']))
        if kind == 'turkey':
            place(buf, load('bowling/crowd/applause-1.ogg'), t + 1.2, CROWD * CR['applause'])
        place(buf, load('bowling/host/strike.ogg'), t + .13 + 3 * BEAT, VOICE)
    elif kind == 'spare':
        place(buf, load('bowling/lounge/spare.ogg'), t + .06, MUSIC * STING['spare'])
        place(buf, load(f'bowling/crowd/applause-{(v - 1) % 3 + 1}.ogg'), t + .05, CROWD * CR['applause'])
        place(buf, load(f'bowling/crowd/cheer-{v}.ogg'), t + .25, CROWD * CR['cheer'] * .6)
        place(buf, load('bowling/host/spare.ogg'), t + .11 + 4 * BEAT, VOICE)
    elif kind == 'open':  # seven pins: counted up the scale, then "nice" and a little applause
        count = load('bowling/lounge/count.ogg')
        for k in range(7):
            place(buf, rate(count, 2 ** (STEPS[k] / 12)), t + .15 + k * .09, MUSIC * STING['count'] * (.75 + .025 * k))
        after = t + .2 + 7 * .09
        place(buf, load('bowling/lounge/nice.ogg'), after, MUSIC * STING['nice'])
        place(buf, load(f'bowling/crowd/applause-{(v - 1) % 3 + 1}.ogg'), after, CROWD * CR['applause'] * .8)
    elif kind == 'miss':
        place(buf, load('bowling/lounge/miss.ogg'), t + .1, MUSIC * STING['miss'])
    elif kind == 'victory':
        place(buf, load('bowling/lounge/victory.ogg'), t, MUSIC * STING['victory'])
        place(buf, load('bowling/crowd/victory.ogg'), t, CROWD * CR['victory'])
    return buf


def main():
    print('Momentary loudness, max over the moment (LUFS-style, ungated).')
    steady = np.median(momentary(load('bowling/lounge/lounge.ogg')[:int(10 * SR)] * MUSIC * LOOP))
    print(f'  {"lounge loop (steady)":22s} {steady:6.1f}')
    ladder = []
    for kind, n in (('miss', 1), ('open', 3), ('spare', 5), ('strike', 5), ('double', 5), ('turkey', 5), ('victory', 1)):
        v = [momentary(scene(kind, i)).max() for i in range(1, n + 1)]
        ladder.append((kind, np.mean(v)))
        print(f'  {kind:22s} {np.mean(v):6.1f}  (range {min(v):.1f} .. {max(v):.1f})')
    climbs = all(b[1] >= a[1] - .5 for a, b in zip(ladder, ladder[1:]))
    print('  ladder climbs' if climbs else '  LADDER INVERTED: ' + ' < '.join(k for k, _ in sorted(ladder, key=lambda x: x[1])))
    # Crash over the ducked loop: 50 ms around each crash's peak, at a typical hard hit (strength .8).
    lounge = load('bowling/lounge/lounge.ogg')
    for i in (1, 2, 3):
        x = load(f'bowling/sfx/crash-{i}.ogg') * FX * FXG['crash'] * (.55 + .45 * .8)
        k = int(np.abs(x).max(1).argmax())
        w = slice(max(0, k - 1100), k + 1100)
        ratios = []
        for s in range(0, len(lounge) - len(x), SR // 3):
            seg = lounge[s:s + len(x)] * MUSIC * LOOP * DUCK_IMPACT
            ratios.append(20 * np.log10(np.sqrt((x[w] ** 2).mean()) / max(np.sqrt((seg[w] ** 2).mean()), 1e-9)))
        print(f'  crash-{i} over ducked loop (50 ms): median {np.median(ratios):.1f} dB, worst {min(ratios):.1f} dB')


if __name__ == '__main__':
    main()
