"""Original score for Smash Tennis in two directions. Written for this repository.

Each direction is a function returning {cue_name: (Arrangement, render options)}.
Cues: setup (loop), rally (loop), matchpoint (loop), point, great, victory,
consolation (CPU beat the human), rematch.

Direction "beach" -- Beach Club: F major, 124 BPM, calypso/tropical pop.
  Hook "pok-pok-POONG": F5 F5 C6 | A5 C6 D6 C6, imitating a rally's two quick
  touches and a big hit. Steel drum lead doubled by marimba; ukulele off-beat
  skank, finger bass, congas, shaker; brass section only for payoffs.
Direction "broadcast" -- Center Court Live: Bb major, 116 BPM, TV-sports funk.
  Hook "rising fanfare": Bb4 F5 . D5-Eb5-F5 Bb5, a 5th leap plus a triplet
  run. Brass section and glockenspiel lead; slap bass, funk guitar, clavinet,
  strings, power kit, timpani for tension.
"""
from render import Arrangement

NOTE = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}


def n(s):
    """'F5' -> 77, 'Bb4' -> 70, 'C#6' -> 85 (C4 = 60)."""
    if s is None or s == '.':
        return None
    k = NOTE[s[0]]
    i = 1
    while s[i] in '#b':
        k += 1 if s[i] == '#' else -1
        i += 1
    return k + 12 * (int(s[i:]) + 1)


def ns(text):
    return [n(x) for x in text.split()]


def melody(a, track, bar, items, vel=100, transpose=0, accent=()):
    """items: list of (beat_in_bar, dur, 'F5') or text 'F5@0:.25 ...'."""
    if isinstance(items, str):
        parsed = []
        for tok in items.split():
            note, rest = tok.split('@')
            b, d = rest.split(':')
            parsed.append((float(b), float(d), note))
        items = parsed
    for i, (b, d, s) in enumerate(items):
        k = n(s)
        if k is not None:
            a.add(track, bar * 4 + b, d, k + transpose, vel + (12 if i in accent else 0))


def strum(a, track, beat, dur, keys, vel, up=False, gap=.011):
    keys = sorted(keys, reverse=up)
    step = gap / a.spb
    for i, k in enumerate(keys):
        a.add(track, beat + i * step, dur, k, vel - i * 3)


def drums(a, track, bar, pattern, key, base=96, dur=.25):
    """pattern: 16 chars per bar: X=accent, x=normal, o=soft, -=ghost, .=rest."""
    lv = {'X': base + 18, 'x': base, 'o': base - 25, '-': base - 45}
    for i, c in enumerate(pattern.replace(' ', '')):
        if c in lv:
            a.add(track, bar * 4 + i * .25, dur, key, lv[c])


# ----------------------------------------------------------------------------- Beach Club
BEACH_A = [  # (bass root, uke voicing, arp tones) per bar, bars 1-8
    ('F2', 'C4 F4 A4', 'F4 A4 C5 F5'), ('A2', 'C4 E4 G4 A4', 'A4 C5 E5 G5'),
    ('Bb2', 'D4 F4 A4 Bb4', 'Bb4 D5 F5 A5'), ('C3', 'C4 F4 G4 Bb4', 'G4 C5 F5 G5'),
    ('F2', 'C4 F4 A4', 'F4 A4 C5 F5'), ('D2', 'C4 D4 F#4 A4', 'F#4 A4 C5 D5'),
    ('G2', 'Bb3 D4 F4 G4', 'G4 Bb4 D5 F5'), ('C2', 'Bb3 C4 E4 G4', 'G4 Bb4 C5 E5')]
BEACH_B = [  # rally B section: a lift away from the hook
    ('Bb2', 'D4 F4 Bb4', 'Bb4 D5 F5 Bb5'), ('C3', 'C4 E4 G4', 'C5 E5 G5 C6'),
    ('A2', 'C4 E4 G4 A4', 'A4 C5 E5 G5'), ('D2', 'C4 D4 F4 A4', 'D5 F5 A5 C6'),
    ('G2', 'Bb3 D4 F4 G4', 'G4 Bb4 D5 F5'), ('A2', 'C4 E4 G4 A4', 'A4 C5 E5 G5'),
    ('Bb2', 'D4 F4 A4 Bb4', 'Bb4 D5 F5 A5'), ('C2', 'Bb3 C4 E4 G4', 'G4 Bb4 C5 E5')]
HOOK_BEACH = [  # 8 bars over BEACH_A
    'F5@0:.25 F5@.5:.25 C6@1:.75 A5@2:.5 C6@2.75:.25 D6@3:.5 C6@3.5:.5',
    'A5@0:.75 G5@.75:.25 E5@1:.5 G5@1.5:1.5',
    'F5@0:.25 F5@.5:.25 D6@1:.75 C6@2:.5 A5@2.75:.25 Bb5@3:.5 A5@3.5:.5',
    'G5@0:1 F5@1:.5 G5@1.5:.5 E5@2:1.5',
    'F5@0:.25 F5@.5:.25 C6@1:.75 A5@2:.5 C6@2.75:.25 D6@3:.5 C6@3.5:.5',
    'F#5@0:.75 A5@.75:.25 C6@1:.5 D6@1.5:1.5',
    'Bb5@0:.5 A5@.5:.25 G5@.75:.25 F5@1:.5 G5@1.5:.5 Bb5@2:.5 D6@2.5:.5 C6@3:1',
    'E6@0:.75 D6@.75:.25 C6@1:.5 Bb5@1.5:.5 G5@2:.5 E5@2.5:.5 C5@3.5:.25']


def beach_tracks(a, lead_gain=-3.0):
    a.track('drums', bank=128, prog=0, gain=-1.5, rev=.08, hum=.003, vel_hum=8)
    a.track('perc', bank=128, prog=0, gain=-3, rev=.12, pan=.0, hum=.006, vel_hum=10, width=1.4)
    a.track('bass', bank=0, prog=33, gain=-1, rev=.0, hum=.002, lp=2600)
    a.track('uke', bank=8, prog=24, gain=-5, rev=.18, pan=-.25, hp=180)
    a.track('marimba', bank=0, prog=12, gain=-7, rev=.22, pan=.3, hp=150)
    a.track('steel', bank=0, prog=114, gain=lead_gain, rev=.25, pan=.05, hp=200, release=.8)
    a.track('brass', bank=8, prog=61, gain=-5, rev=.22, hp=120)
    a.track('pad', bank=0, prog=89, gain=-14, rev=.35, lp=3200, hp=200, width=1.5)
    a.track('vibes', bank=0, prog=11, gain=-8, rev=.3, pan=-.2, hp=200)
    a.track('timp', bank=0, prog=47, gain=-4, rev=.25)
    a.track('glock', bank=0, prog=9, gain=-12, rev=.3, pan=.25)


def beach_bass(a, bar, root, nxt, style='rally'):
    r = n(root)
    nr = n(nxt)
    b = bar * 4
    if style == 'rally':
        for beat, dur, k, v in ((0, .7, r, 108), (.75, .2, r + 12, 82), (1.5, .45, r + 7, 92), (2, .45, r, 100),
                                (2.75, .2, r, 78), (3, .45, r + 7, 90), (3.5, .45, nr - 1 if nr - 1 != r else nr + 2, 84)):
            a.add('bass', b + beat, dur, k, v)
    elif style == 'setup':
        for beat, dur, k, v in ((0, 1.4, r, 100), (1.5, .45, r + 7, 84), (2, .9, r, 92), (3.5, .45, r + 12, 78)):
            a.add('bass', b + beat, dur, k, v)


def beach_groove(a, bar, kind='rally', fill=False, crash=False):
    if kind == 'rally':
        drums(a, 'drums', bar, 'X...x...X...x...', n('C2'), 100, .5)       # kick, four on the floor
        drums(a, 'drums', bar, '....x.......x...', n('D#2'), 92, .5)       # hand clap
        drums(a, 'drums', bar, '....o.......o...', n('D2'), 90, .5)        # snare under the clap
        drums(a, 'drums', bar, 'o-x-o-x-o-x-o-x-', n('F#2'), 72, .12)       # closed hat
        drums(a, 'drums', bar, '......o.......x.', n('A#2'), 70, .4)        # open hat lift
        drums(a, 'perc', bar, 'x-o-x-o-x-o-xoo-', n('A#4'), 70, .12)        # maracas
        drums(a, 'perc', bar, '....x.xo....o.xo', n('D#4'), 88, .2)         # open hi conga
        drums(a, 'perc', bar, '.......o..x.....', n('E4'), 88, .2)          # low conga
    elif kind == 'setup':
        drums(a, 'drums', bar, 'x.........o.....', n('C2'), 92, .5)
        drums(a, 'drums', bar, '....o.......o..-', n('C#2'), 86, .3)       # side stick
        drums(a, 'perc', bar, 'x-o-x-o-x-o-x-o-', n('A#4'), 66, .12)
        drums(a, 'perc', bar, '....x.xo....o.xo', n('D#4'), 82, .2)
        drums(a, 'perc', bar, '.......o..x.....', n('E4'), 82, .2)
    if fill:
        drums(a, 'drums', bar, '............oxxX', n('D2'), 86, .25)
        drums(a, 'drums', bar, '............x...', n('D3'), 90, .25)
        drums(a, 'drums', bar, '.............x..', n('B2'), 90, .25)
        drums(a, 'drums', bar, '..............x.', n('A2'), 92, .25)
    if crash:
        a.add('drums', bar * 4, 2, n('C#3'), 104)


def beach_uke(a, bar, voicing, kind='rally'):
    v = ns(voicing)
    b = bar * 4
    if kind == 'rally':
        for beat in (.5, 1.5, 2.5, 3.5):
            strum(a, 'uke', b + beat, .22, v, 84, up=True)
        strum(a, 'uke', b + 1.75, .12, v, 58)
    else:  # island strum: D . D U . U D U
        for beat, up, vel in ((0, 0, 82), (1, 0, 74), (1.5, 1, 66), (2.5, 1, 70), (3, 0, 76), (3.5, 1, 66)):
            strum(a, 'uke', b + beat, .45, v, vel, up=bool(up))


def beach_arp(a, bar, tones, step=.25, vel=60, octave=0):
    t = [k + 12 * octave for k in ns(tones)]
    order = [0, 1, 2, 3, 2, 1, 2, 3]
    i = 0
    beat = 0.0
    while beat < 4 - 1e-6:
        a.add('marimba', bar * 4 + beat, step * .9, t[order[i % len(order)]], vel + (10 if i % 4 == 0 else 0))
        beat += step
        i += 1


def beach():
    cues = {}
    # SETUP: lobby / between matches. Warm, sparse, hook as a gentle reminder.
    a = Arrangement(124, 8, swing=.10, seed=11)
    beach_tracks(a, lead_gain=-6)
    for i, (root, uke, arp) in enumerate(BEACH_A):
        nxt = BEACH_A[(i + 1) % 8][0]
        beach_bass(a, i, root, nxt, 'setup')
        beach_groove(a, i, 'setup', fill=(i == 7))
        beach_uke(a, i, uke, 'setup')
        beach_arp(a, i, arp, step=.5, vel=70)
        a.add('pad', i * 4, 3.9, ns(uke), 70)
        if i in (0, 1, 4, 5):
            melody(a, 'steel', i, HOOK_BEACH[i], vel=86)
        if i in (2, 3, 6, 7):
            melody(a, 'vibes', i, HOOK_BEACH[i], vel=70, transpose=-12)
    cues['setup'] = (a, dict(loop=True, target_lufs=-17))

    # RALLY: 16 bars, A = hook call and marimba answer, B = lift without hook so it does not nag.
    a = Arrangement(124, 16, swing=.08, seed=12)
    beach_tracks(a, lead_gain=-5)
    prog = BEACH_A + BEACH_B
    for i, (root, uke, arp) in enumerate(prog):
        nxt = prog[(i + 1) % 16][0]
        beach_bass(a, i, root, nxt, 'rally')
        beach_groove(a, i, 'rally', fill=(i in (7, 15)), crash=(i in (0, 8)))
        beach_uke(a, i, uke, 'rally')
        beach_arp(a, i, arp, vel=52 if i < 8 else 62)
        if i < 8:
            if i in (0, 1, 4, 5):
                melody(a, 'steel', i, HOOK_BEACH[i], vel=92)
                melody(a, 'marimba', i, HOOK_BEACH[i], vel=60, transpose=-12)
            else:
                melody(a, 'vibes', i, HOOK_BEACH[i], vel=66, transpose=-12)
        else:
            # Brass answers in the B section, like a band shout between rallies.
            if i % 2 == 1:
                tones = ns(uke)[-3:]
                for beat, d, v in ((2.5, .2, 88), (2.75, .2, 80), (3, .45, 100)):
                    a.add('brass', i * 4 + beat, d, tones, v)
            a.add('pad', i * 4, 3.9, ns(uke), 62)
        if i in (3, 7, 11, 15):
            a.add('brass', i * 4 + 3.5, .3, ns('A4 C5 F5'), 102)
    cues['rally'] = (a, dict(loop=True, target_lufs=-16, contact_dip=3.0))

    # MATCH POINT: 4 bars of held breath on the dominant; heartbeat, ticking clock, hook fragment.
    a = Arrangement(124, 4, seed=13)
    beach_tracks(a, lead_gain=-7)
    a.track('strings', bank=0, prog=44, gain=-9, rev=.3, hp=140, width=1.3)
    for i, ch in enumerate(('C4 G4 C5', 'Db4 Ab4 Db5', 'C4 G4 C5', 'B3 F#4 B4')):
        a.add('strings', i * 4, 3.95, ns(ch), 80 + i * 4)
        for j in range(8):
            a.add('bass', i * 4 + j * .5, .22, n('C2') + (12 if j == 7 else 0), 92 if j % 2 == 0 else 74)
        drums(a, 'drums', i, 'X..o....x..-....', n('C2'), 104, .4)      # heartbeat
        drums(a, 'drums', i, 'o-o-o-o-o-o-o-o-', n('F#2'), 56, .1)      # clock
        for j, k in enumerate(ns('C5 G4 C5 G5') * 4):
            a.add('marimba', i * 4 + j * .25, .2, k + (1 if i == 1 and j % 4 == 3 else 0), 46 + (8 if j % 4 == 0 else 0))
    melody(a, 'steel', 0, 'F5@0:.25 F5@.5:.25 C6@1:1.5', vel=84)
    melody(a, 'steel', 2, 'F5@0:.25 F5@.5:.25 Db6@1:1.5', vel=88)
    for j in range(16):
        a.add('timp', 12 + 2 + j * .125, .12, n('C3'), 36 + j * 4)
    cues['matchpoint'] = (a, dict(loop=True, target_lufs=-18, contact_dip=2.0))

    # POINT: one bar, the hook's opening "pok-pok-POONG".
    a = Arrangement(124, 1, seed=14)
    beach_tracks(a, lead_gain=-1)
    melody(a, 'steel', 0, 'F5@0:.25 F5@.5:.25 C6@1:1.5', vel=104)
    melody(a, 'marimba', 0, 'F4@0:.25 F4@.5:.25 C5@1:1.5', vel=80)
    strum(a, 'uke', 1, .9, ns('C4 F4 A4'), 86)
    drums(a, 'perc', 0, 'x.x.X...........', n('D#4'), 86, .2)
    a.add('drums', 1, .5, n('D#2'), 96)
    a.add('drums', 1, 1.5, n('A#2'), 70)
    cues['point'] = (a, dict(target_lufs=-15, tail_s=1.8))

    # GREAT: two bars, the full first phrase answered by the band with a cymbal and timpani.
    a = Arrangement(124, 2, seed=15)
    beach_tracks(a, lead_gain=-1)
    melody(a, 'steel', 0, HOOK_BEACH[0], vel=108)
    melody(a, 'brass', 0, HOOK_BEACH[0], vel=92, transpose=-12)
    melody(a, 'glock', 0, HOOK_BEACH[0], vel=80, transpose=12)
    beach_groove(a, 0, 'rally', fill=True)
    beach_bass(a, 0, 'F2', 'F2')
    beach_uke(a, 0, 'C4 F4 A4')
    a.add('brass', 4, 1.6, ns('F4 A4 C5 F5'), 112)
    a.add('steel', 4, 1.6, ns('A5 F6'), 104)
    a.add('drums', 4, 2, n('C#3'), 112)
    a.add('drums', 4, .5, n('C2'), 120)
    a.add('timp', 4, 1, n('F2'), 110)
    a.add('bass', 4, 1.5, n('F1'), 110)
    cues['great'] = (a, dict(target_lufs=-14, tail_s=2.4))

    # VICTORY: hook in full band, chromatic run, sustained F with timpani roll, final button.
    a = Arrangement(124, 4, seed=16)
    beach_tracks(a, lead_gain=-2)
    a.track('strings', bank=0, prog=48, gain=-6, rev=.3, hp=120, width=1.4)
    phrase = [HOOK_BEACH[0], 'D6@0:.75 C6@.75:.25 Bb5@1:.5 C6@1.5:.5 G5@2:.25 A5@2.25:.25 Bb5@2.5:.25 B5@2.75:.25 C6@3:.5 E6@3.5:.5']
    for bar, ph in enumerate(phrase):
        melody(a, 'steel', bar, ph, vel=110)
        melody(a, 'brass', bar, ph, vel=100, transpose=-12)
        melody(a, 'glock', bar, ph, vel=84, transpose=12)
        beach_groove(a, bar, 'rally', fill=(bar == 1), crash=(bar == 0))
        beach_uke(a, bar, 'C4 F4 A4' if bar == 0 else 'D4 F4 Bb4')
    beach_bass(a, 0, 'F2', 'Bb2')
    for beat, dur, k in ((0, .7, 'Bb2'), (1, .45, 'Bb2'), (1.5, .45, 'F2'), (2, .45, 'C3'), (2.5, .45, 'C3'), (3, .45, 'C2'), (3.5, .45, 'E2')):
        a.add('bass', 4 + beat, dur, n(k), 104)
    a.add('strings', 0, 3.9, ns('A4 C5 F5'), 92)
    a.add('strings', 4, 1.9, ns('Bb4 D5 F5'), 92)
    a.add('strings', 6, 1.9, ns('Bb4 C5 E5'), 96)
    # Bar 3: the arrival.
    a.add('steel', 8, 3.4, ns('F6'), 112)
    a.add('brass', 8, 3.4, ns('F4 A4 C5 F5'), 112)
    a.add('strings', 8, 3.4, ns('F4 A4 C5 F5 A5'), 104)
    a.add('drums', 8, 2, n('C#3'), 118)
    a.add('drums', 8, .5, n('C2'), 120)
    a.add('bass', 8, 3.4, n('F1'), 112)
    a.add('pad', 8, 3.4, ns('F4 A4 C5'), 90)
    for j in range(24):
        a.add('timp', 8 + .5 + j * .125, .12, n('F2'), 44 + j * 3)
    for j, k in enumerate(ns('F4 G4 A4 Bb4 C5 D5 E5 F5 G5 A5 Bb5 C6 D6 E6 F6')):
        a.add('marimba', 8 + 2.0 + j * .1, .2, k, 70 + j * 2)
    # Bar 4 beat 0: the button.
    a.add('brass', 12, .25, ns('F3 F4 A4 C5 F5'), 124)
    a.add('steel', 12, .5, ns('C6 F6'), 118)
    a.add('strings', 12, .25, ns('F4 C5 F5 A5'), 116)
    a.add('drums', 12, 2.5, n('C#3'), 124)
    a.add('drums', 12, .5, n('C2'), 124)
    a.add('drums', 12, .5, n('D2'), 120)
    a.add('timp', 12, 1.5, n('F2'), 124)
    a.add('bass', 12, .3, n('F1'), 120)
    cues['victory'] = (a, dict(target_lufs=-13.5, tail_s=3.2))

    # CONSOLATION: when the CPU beats a human. Kind, unhurried, ends on a plagal "you did great".
    a = Arrangement(124, 4, seed=17)
    beach_tracks(a, lead_gain=-4)
    melody(a, 'vibes', 0, 'F5@0:.5 F5@1:.5 C6@2:2', vel=88)
    melody(a, 'vibes', 1, 'Bb5@0:.75 A5@1:.5 G5@2:2', vel=82)
    melody(a, 'vibes', 2, 'A5@0:.5 G5@1:.5 F5@2:1 G5@3:1', vel=80)
    melody(a, 'vibes', 3, 'F5@0:3', vel=86)
    for bar, ch, root in ((0, 'C4 F4 A4', 'F2'), (1, 'D4 F4 Bb4', 'Bb2'), (2, 'Bb3 D4 F4 G4', 'G2'), (3, 'C4 F4 A4', 'F2')):
        for beat, up, vel in ((0, 0, 70), (1.5, 1, 56), (2, 0, 64), (3, 0, 58)) if bar < 3 else ((0, 0, 70),):
            strum(a, 'uke', bar * 4 + beat, .9, ns(ch), vel, up=bool(up))
        a.add('bass', bar * 4, 3.5 if bar < 3 else 3, n(root), 86)
        a.add('pad', bar * 4, 3.9, ns(ch), 76)
    a.add('pad', 8, 1.9, ns('Bb3 D4 F4 G4'), 76)
    a.add('pad', 10, 1.9, ns('Bb3 Db4 F4'), 72)  # borrowed iv for warmth before the final F
    a.add('drums', 0, 1, n('C2'), 70)
    cues['consolation'] = (a, dict(target_lufs=-17, tail_s=2.8))

    # REMATCH: band count-in. Hook head, tom fill, crash: "again!"
    a = Arrangement(124, 2, seed=18)
    beach_tracks(a, lead_gain=-1)
    melody(a, 'brass', 0, 'F4@0:.2 F4@.5:.2 C5@1:.6', vel=110)
    melody(a, 'steel', 0, 'F5@0:.2 F5@.5:.2 C6@1:.6', vel=108)
    drums(a, 'drums', 0, 'X.x.X...........', n('C2'), 104, .4)
    drums(a, 'drums', 0, '........o-x-xxXX', n('D2'), 88, .25)
    drums(a, 'drums', 0, '........x.x.....', n('D3'), 90, .25)
    drums(a, 'drums', 0, '............x.x.', n('A2'), 92, .25)
    a.add('drums', 4, 2, n('C#3'), 116)
    a.add('drums', 4, .5, n('C2'), 120)
    a.add('brass', 4, .4, ns('F4 A4 C5 F5'), 118)
    a.add('steel', 4, .6, ns('A5 F6'), 110)
    a.add('bass', 0, .2, n('F2'), 100)
    a.add('bass', .5, .2, n('F2'), 100)
    a.add('bass', 1, .6, n('C3'), 100)
    a.add('bass', 4, .4, n('F1'), 116)
    cues['rematch'] = (a, dict(target_lufs=-14, tail_s=1.6))

    # NICE: well-timed swing. Two bright notes from the hook, quiet enough to sit under play.
    a = Arrangement(124, 1, seed=19)
    beach_tracks(a, lead_gain=-2)
    melody(a, 'steel', 0, 'C6@0:.2 F6@.25:.6', vel=92)
    melody(a, 'glock', 0, 'C7@0:.2 F7@.25:.5', vel=60)
    cues['nice'] = (a, dict(target_lufs=-20, tail_s=1.0))

    # MISS: a soft, sympathetic two-note shrug, not a buzzer.
    a = Arrangement(124, 1, seed=20)
    beach_tracks(a, lead_gain=-2)
    melody(a, 'marimba', 0, 'A4@0:.2 F4@.3:.5', vel=86)
    melody(a, 'vibes', 0, 'A4@0:.2 E4@.3:.6', vel=60)
    cues['miss'] = (a, dict(target_lufs=-21, tail_s=1.0))
    return cues


# ----------------------------------------------------------------------------- Center Court Live
BC_A = [  # (bass root, comp voicing, string pad)
    ('Bb1', 'D4 F4 A4 C5', 'Bb3 D4 F4'), ('G1', 'D4 F4 Bb4', 'G3 Bb3 D4'),
    ('Eb2', 'D4 G4 Bb4', 'Eb4 G4 Bb4'), ('F1', 'Eb4 G4 A4 C5', 'F3 A3 C4'),
    ('Bb1', 'D4 F4 A4 C5', 'Bb3 D4 F4'), ('G1', 'D4 F4 Bb4', 'G3 Bb3 D4'),
    ('Ab1', 'Eb4 Ab4 C5', 'Ab3 C4 Eb4'), ('F1', 'Eb4 G4 A4 C5', 'F3 A3 C4')]
BC_B = [
    ('Eb2', 'D4 G4 Bb4', 'Eb4 G4 Bb4'), ('F1', 'Eb4 A4 C5', 'F3 A3 C4'),
    ('D2', 'C4 F#4 A4', 'D4 F#4 A4'), ('G1', 'D4 F4 Bb4', 'G3 Bb3 D4'),
    ('C2', 'E4 G4 Bb4', 'C4 E4 G4'), ('F1', 'Eb4 A4 C5', 'F3 A3 C4'),
    ('Gb1', 'Db4 F4 Bb4', 'Gb3 Bb3 Db4'), ('F1', 'Eb4 G4 A4 C5', 'F3 A3 C4')]
HOOK_BC = [
    'Bb4@0:.5 F5@.5:1.25 D5@2:.33 Eb5@2.33:.33 F5@2.67:.33 Bb5@3:1',
    'A5@0:.5 G5@.5:.25 F5@.75:.75 D5@1.5:.5 F5@2:1.5',
    'G5@0:.5 Eb5@.5:.5 G5@1:.5 Bb5@1.5:.75 A5@2.25:.25 G5@2.5:.5 F5@3:.75',
    'Eb5@0:.5 F5@.5:.5 G5@1:.5 A5@1.5:2',
    'Bb4@0:.5 F5@.5:1.25 D5@2:.33 Eb5@2.33:.33 F5@2.67:.33 Bb5@3:1',
    'C6@0:.5 Bb5@.5:.25 A5@.75:.75 G5@1.5:.5 D6@2:1.5',
    'C6@0:.75 Bb5@.75:.25 Ab5@1:.5 Eb5@1.5:.5 C6@2:.5 Bb5@2.5:.5 Ab5@3:.5 C6@3.5:.5',
    'A5@0:1.5 C6@1.5:.5 F5@2:1.5']


def bc_tracks(a, lead_gain=-3.0):
    a.track('drums', bank=128, prog=16, gain=-2, rev=.1, hum=.002, vel_hum=7)
    a.track('perc', bank=128, prog=0, gain=-5, rev=.15, width=1.3, hum=.005)
    a.track('bass', bank=0, prog=36, gain=-2, rev=0, lp=3500, hum=.002)
    a.track('gtr', bank=8, prog=28, gain=-9, rev=.12, pan=-.35, hp=250)
    a.track('clav', bank=0, prog=7, gain=-11, rev=.1, pan=.35, hp=200)
    a.track('brass', bank=0, prog=61, gain=lead_gain, rev=.22, hp=110)
    a.track('trumpet', bank=0, prog=56, gain=lead_gain - 2, rev=.25, pan=.1, hp=180)
    a.track('glock', bank=0, prog=9, gain=-10, rev=.3, pan=-.1)
    a.track('strings', bank=0, prog=48, gain=-9, rev=.3, hp=120, width=1.4)
    a.track('timp', bank=0, prog=47, gain=-3, rev=.28)
    a.track('horns', bank=0, prog=60, gain=-8, rev=.35, hp=90)


def bc_bass(a, bar, root, nxt, style='rally'):
    r, nr, b = n(root), n(nxt), bar * 4
    if style == 'rally':  # octave-popping funk line
        for beat, dur, k, v in ((0, .4, r, 110), (.75, .2, r + 12, 96), (1.25, .2, r + 12, 70), (1.5, .4, r, 98),
                                (2.25, .2, r + 10, 84), (2.5, .4, r + 12, 100), (3, .25, r + 7, 90), (3.5, .2, r, 88),
                                (3.75, .2, nr + 1 if nr + 1 != r else nr - 1, 80)):
            a.add('bass', b + beat, dur, k, v)
    else:
        for beat, dur, k, v in ((0, 1.3, r, 104), (1.5, .4, r + 12, 84), (2.5, .9, r + 7, 88), (3.5, .4, r, 80)):
            a.add('bass', b + beat, dur, k, v)


def bc_groove(a, bar, kind='rally', fill=False, crash=False):
    if kind == 'rally':
        drums(a, 'drums', bar, 'X.....x...x..o..', n('C2'), 104, .5)
        drums(a, 'drums', bar, '....X..-.-..X..-', n('D2'), 98, .5)
        drums(a, 'drums', bar, 'xoxoxoxoxoxoxoxo', n('F#2'), 74, .1)
        drums(a, 'drums', bar, '..............o.', n('A#2'), 74, .4)
        drums(a, 'perc', bar, '..x...x...x...x.', n('F#3'), 70, .15)       # tambourine on the off-beats
    elif kind == 'setup':
        drums(a, 'drums', bar, 'x.......x.o.....', n('C2'), 92, .5)
        drums(a, 'drums', bar, '....o.......o...', n('D2'), 84, .5)
        drums(a, 'drums', bar, 'x.o.x.o.x.o.x.o.', n('D#3'), 62, .4)  # ride
        drums(a, 'perc', bar, '..x...x...x...x.', n('A#4'), 60, .12)
    if fill:
        drums(a, 'drums', bar, '........x.xxXxXX', n('D2'), 86, .25)
        drums(a, 'drums', bar, '........o.o.....', n('D3'), 92, .25)
        drums(a, 'drums', bar, '............o.o.', n('G2'), 92, .25)
    if crash:
        a.add('drums', bar * 4, 2, n('C#3'), 108)


def bc_comp(a, bar, voicing, kind='rally'):
    v, b = ns(voicing), bar * 4
    if kind == 'rally':
        for beat, vel in ((.5, 86), (1.25, 64), (2.5, 82), (3.25, 62), (3.75, 70)):
            strum(a, 'gtr', b + beat, .15, v, vel, gap=.006)
        for beat in (0.75, 1.75, 2.75, 3.75):
            a.add('clav', b + beat, .12, v[-2:], 78)
    else:
        a.add('clav', b + .5, .2, v, 60)
        a.add('clav', b + 2.5, .2, v, 56)


def broadcast():
    cues = {}
    hit = lambda a, beat, keys, vel=112, d=.3: a.add('brass', beat, d, ns(keys), vel)

    a = Arrangement(116, 8, swing=.06, seed=21)
    bc_tracks(a, lead_gain=-7)
    for i, (root, comp, pad) in enumerate(BC_A):
        bc_bass(a, i, root, BC_A[(i + 1) % 8][0], 'setup')
        bc_groove(a, i, 'setup', fill=(i == 7))
        bc_comp(a, i, comp, 'setup')
        a.add('strings', i * 4, 3.9, ns(pad), 68)
        if i in (0, 1, 4, 5):
            melody(a, 'glock', i, HOOK_BC[i], vel=84)
            melody(a, 'horns', i, HOOK_BC[i], vel=74, transpose=-12)
    cues['setup'] = (a, dict(loop=True, target_lufs=-17))

    a = Arrangement(116, 16, swing=.06, seed=22)
    bc_tracks(a, lead_gain=-4)
    prog = BC_A + BC_B
    for i, (root, comp, pad) in enumerate(prog):
        bc_bass(a, i, root, prog[(i + 1) % 16][0])
        bc_groove(a, i, fill=(i in (7, 15)), crash=(i in (0, 8)))
        bc_comp(a, i, comp)
        if i < 8:
            if i in (0, 1, 4, 5):
                melody(a, 'trumpet', i, HOOK_BC[i], vel=96)
                melody(a, 'glock', i, HOOK_BC[i], vel=70)
            else:
                melody(a, 'horns', i, HOOK_BC[i], vel=74, transpose=-12)
            a.add('strings', i * 4, 3.9, ns(pad), 56)
        else:
            a.add('strings', i * 4, 3.9, ns(pad), 70)
            if i % 2 == 1:
                tones = ns(comp)
                for beat, d, v in ((2.5, .2, 92), (2.75, .2, 84), (3, .5, 104)):
                    a.add('brass', i * 4 + beat, d, tones, v)
        if i in (3, 7, 11, 15):
            hit(a, i * 4 + 3.5, 'D4 F4 Bb4', 104, .3)
    cues['rally'] = (a, dict(loop=True, target_lufs=-16, contact_dip=3.0))

    a = Arrangement(116, 4, seed=23)
    bc_tracks(a, lead_gain=-6)
    a.track('tstr', bank=0, prog=44, gain=-9, rev=.3, hp=120, width=1.3)
    for i, ch in enumerate(('D3 A3 D4', 'Eb3 Bb3 Eb4', 'D3 A3 D4', 'C#3 G#3 C#4')):
        a.add('tstr', i * 4, 3.95, ns(ch), 82 + 3 * i)
        drums(a, 'drums', i, 'x.......x.......', n('C2'), 96, .4)
        for j in range(4):
            a.add('timp', i * 4 + j, .4, n('D2') if j % 2 == 0 else n('A1'), 92 if j % 2 == 0 else 72)
        drums(a, 'drums', i, 'x.o.x.o.x.o.x.o.', n('F#2'), 54, .1)
        for j in range(8):
            a.add('bass', i * 4 + j * .5, .2, n('D1') if j % 2 == 0 else n('D2'), 86)
    melody(a, 'glock', 0, 'Bb5@0:.5 F6@.5:1.5', vel=80)
    melody(a, 'glock', 2, 'Bb5@0:.5 F#6@.5:1.5', vel=84)
    for j in range(8):
        a.add('drums', 12 + 2 + j * .25, .2, n('D2'), 50 + j * 7)
    cues['matchpoint'] = (a, dict(loop=True, target_lufs=-18, contact_dip=2.0))

    a = Arrangement(116, 1, seed=24)
    bc_tracks(a, lead_gain=-1)
    melody(a, 'trumpet', 0, 'Bb4@0:.4 F5@.5:1.5', vel=108)
    melody(a, 'brass', 0, 'Bb3@0:.4 F4@.5:1.5', vel=96)
    melody(a, 'glock', 0, 'Bb5@0:.4 F6@.5:1.5', vel=80)
    a.add('drums', 0, .5, n('C2'), 104)
    a.add('drums', .5, 1.5, n('C#3'), 80)
    a.add('bass', 0, .4, n('Bb1'), 100)
    a.add('bass', .5, 1, n('F1'), 96)
    cues['point'] = (a, dict(target_lufs=-15, tail_s=1.8))

    a = Arrangement(116, 2, seed=25)
    bc_tracks(a, lead_gain=-1)
    melody(a, 'trumpet', 0, HOOK_BC[0], vel=110)
    melody(a, 'brass', 0, HOOK_BC[0], vel=98, transpose=-12)
    melody(a, 'glock', 0, HOOK_BC[0], vel=84)
    bc_groove(a, 0, fill=True)
    bc_bass(a, 0, 'Bb1', 'Bb1')
    hit(a, 4, 'F4 Bb4 D5 F5', 118, 1.6)
    a.add('strings', 4, 1.6, ns('Bb3 D4 F4 Bb4'), 104)
    a.add('drums', 4, 2, n('C#3'), 116)
    a.add('drums', 4, .5, n('C2'), 120)
    a.add('timp', 4, 1, n('Bb1'), 112)
    a.add('bass', 4, 1.5, n('Bb1'), 112)
    cues['great'] = (a, dict(target_lufs=-14, tail_s=2.4))

    a = Arrangement(116, 4, seed=26)
    bc_tracks(a, lead_gain=-2)
    phrase = [HOOK_BC[0], 'C6@0:.5 Bb5@.5:.25 A5@.75:.75 G5@1.5:.5 A5@2:.33 Bb5@2.33:.33 C6@2.67:.33 D6@3:1']
    for bar, ph in enumerate(phrase):
        melody(a, 'trumpet', bar, ph, vel=112)
        melody(a, 'brass', bar, ph, vel=100, transpose=-12)
        melody(a, 'glock', bar, ph, vel=86)
        bc_groove(a, bar, fill=(bar == 1), crash=(bar == 0))
        bc_comp(a, bar, BC_A[0][1] if bar == 0 else 'Eb4 G4 A4 C5')
        bc_bass(a, bar, 'Bb1' if bar == 0 else 'F1', 'F1' if bar == 0 else 'Bb1')
        a.add('strings', bar * 4, 3.9, ns('Bb3 D4 F4' if bar == 0 else 'C4 Eb4 F4 A4'), 92)
    a.add('trumpet', 8, 3.4, ns('Bb5'), 114)
    a.add('brass', 8, 3.4, ns('D4 F4 Bb4 D5'), 114)
    a.add('horns', 8, 3.4, ns('Bb3 F4 Bb4'), 104)
    a.add('strings', 8, 3.4, ns('Bb3 D4 F4 Bb4 D5'), 108)
    a.add('drums', 8, 2, n('C#3'), 120)
    a.add('drums', 8, .5, n('C2'), 120)
    a.add('bass', 8, 3.4, n('Bb1'), 112)
    for j in range(24):
        a.add('timp', 8 + .5 + j * .125, .12, n('Bb1'), 44 + j * 3)
    for j, k in enumerate(ns('Bb4 C5 D5 Eb5 F5 G5 A5 Bb5 C6 D6 Eb6 F6')):
        a.add('glock', 8 + 2.2 + j * .1, .2, k, 70 + j * 3)
    a.add('brass', 12, .25, ns('Bb2 Bb3 D4 F4 Bb4'), 124)
    a.add('trumpet', 12, .4, ns('F5 Bb5'), 120)
    a.add('strings', 12, .25, ns('Bb3 F4 Bb4 D5'), 116)
    a.add('drums', 12, 2.5, n('C#3'), 124)
    a.add('drums', 12, .5, n('C2'), 124)
    a.add('drums', 12, .5, n('D2'), 120)
    a.add('timp', 12, 1.5, n('Bb1'), 124)
    a.add('bass', 12, .3, n('Bb1'), 120)
    cues['victory'] = (a, dict(target_lufs=-13.5, tail_s=3.2))

    a = Arrangement(116, 4, seed=27)
    bc_tracks(a, lead_gain=-6)
    melody(a, 'horns', 0, 'Bb4@0:1 F5@1:2', vel=92)
    melody(a, 'horns', 1, 'Eb5@0:1 D5@1:1 C5@2:2', vel=86)
    melody(a, 'horns', 2, 'D5@0:1 Eb5@1:1 C5@2:2', vel=84)
    melody(a, 'horns', 3, 'Bb4@0:3', vel=88)
    for bar, ch, root in ((0, 'Bb3 D4 F4', 'Bb1'), (1, 'Eb4 G4 Bb4', 'Eb2'), (2, 'Eb4 Gb4 Bb4', 'Eb2'), (3, 'Bb3 D4 F4', 'Bb1')):
        a.add('strings', bar * 4, 3.9, ns(ch), 78)
        a.add('bass', bar * 4, 3.4, n(root), 80)
    melody(a, 'glock', 3, 'F6@0:1 D6@.5:1 Bb5@1:2', vel=60)
    cues['consolation'] = (a, dict(target_lufs=-17, tail_s=2.8))

    a = Arrangement(116, 2, seed=28)
    bc_tracks(a, lead_gain=-1)
    melody(a, 'trumpet', 0, 'Bb4@0:.4 F5@.5:.9 D5@2:.33 Eb5@2.33:.33 F5@2.67:.33', vel=112)
    melody(a, 'brass', 0, 'Bb3@0:.4 F4@.5:.9 D4@2:.33 Eb4@2.33:.33 F4@2.67:.33', vel=100)
    drums(a, 'drums', 0, 'X.X.....o-x-xxXX', n('D2'), 96, .25)
    drums(a, 'drums', 0, 'X.X.............', n('C2'), 110, .4)
    a.add('drums', 4, 2, n('C#3'), 118)
    a.add('drums', 4, .5, n('C2'), 120)
    a.add('brass', 4, .5, ns('D4 F4 Bb4 D5'), 120)
    a.add('trumpet', 4, .6, ns('Bb5'), 116)
    a.add('timp', 4, 1, n('Bb1'), 112)
    a.add('bass', 4, .4, n('Bb1'), 116)
    cues['rematch'] = (a, dict(target_lufs=-14, tail_s=1.6))

    a = Arrangement(116, 1, seed=29)
    bc_tracks(a, lead_gain=-2)
    melody(a, 'glock', 0, 'F5@0:.2 Bb5@.25:.6', vel=96)
    melody(a, 'trumpet', 0, 'F5@0:.15 Bb5@.25:.4', vel=70)
    cues['nice'] = (a, dict(target_lufs=-20, tail_s=1.0))

    a = Arrangement(116, 1, seed=30)
    bc_tracks(a, lead_gain=-2)
    melody(a, 'clav', 0, 'D4@0:.15 Db4@.3:.4', vel=96)
    melody(a, 'horns', 0, 'F3@0:.2 E3@.3:.6', vel=70)
    cues['miss'] = (a, dict(target_lufs=-21, tail_s=1.0))
    return cues


DIRECTIONS = {'beach': beach, 'broadcast': broadcast}
