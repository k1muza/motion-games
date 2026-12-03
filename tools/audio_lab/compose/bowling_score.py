"""Original score for Sunset Strike (family bowling). Written for this repository.

Direction "lounge" -- Sunset Lounge: G major, 112 BPM, light swing; a warm
retro disco-funk lounge, the evening light through the alley windows.
  Hook "roll and strike": G4 B4 D5 . G5 -- a rising arpeggio (the ball rolling
  up the lane) landing on a held high note (the hit), answered by F#5 D5.
  Vibraphone and electric piano carry the hook; finger bass, funk guitar,
  shaker and congas groove underneath; brass, strings and timpani only for
  payoffs.

Cues (see assets/display/bowling-audio.js for when each plays):
  loops:    lounge (aiming, 8 bars), final (last frame tension, 4 bars)
  stingers: start, turn, count, miss, nice, spare, strike, double, turkey, victory
"""
from render import Arrangement
from scores import n, ns, melody, strum, drums

BPM = 112

CHORDS = [  # (bass root(s), electric piano voicing, pad) per bar
    ('G2', 'B3 D4 F#4 A4', 'G3 B3 D4'), ('E2', 'G3 B3 D4 F#4', 'E3 G3 B3'),
    ('C3', 'E4 G4 B4 D5', 'C4 E4 G4'), ('D2', 'C4 E4 G4 A4', 'D3 G3 A3'),
    ('G2', 'B3 D4 F#4 A4', 'G3 B3 D4'), ('B2', 'A3 D4 F#4', 'B3 D4 F#4'),
    ('C3', 'E4 G4 B4', 'C4 E4 G4'), ('A2 D2', 'G3 C4 E4|F#3 C4 E4', 'A3 C4 E4')]
HOOK = [
    'G4@0:.25 B4@.25:.25 D5@.5:.5 G5@1:1.25 F#5@2.5:.5 D5@3:1',
    'E5@0:.5 F#5@.5:.5 G5@1:.75 E5@1.75:.25 D5@2:2',
    'C5@0:.25 E5@.25:.25 G5@.5:.5 C6@1:1.25 B5@2.5:.5 G5@3:1',
    'A5@0:.75 G5@.75:.25 E5@1:.5 F#5@1.5:.5 A5@2:2',
    'G4@0:.25 B4@.25:.25 D5@.5:.5 G5@1:1.25 F#5@2.5:.5 D5@3:1',
    'D5@0:.5 F#5@.5:.5 A5@1:.75 B5@1.75:.25 A5@2:1 F#5@3:1',
    'E5@0:.5 G5@.5:.5 B5@1:.5 D6@1.5:1 C6@2.5:.5 B5@3:1',
    'A5@0:.5 G5@.5:.5 E5@1:.5 C5@1.5:.5 D5@2:.5 F#5@2.5:.5 A5@3:.5 C6@3.5:.5']
HEAD = 'G4@0:.25 B4@.25:.25 D5@.5:.5 G5@1:1.5'


def tracks(a, lead=-4.0):
    a.track('drums', bank=128, prog=0, gain=-3, rev=.1, hum=.003, vel_hum=8)
    a.track('perc', bank=128, prog=0, gain=-6, rev=.14, width=1.4, hum=.006, vel_hum=10)
    a.track('bass', bank=0, prog=33, gain=-1.5, rev=0, lp=2400, hum=.002)
    a.track('ep', bank=0, prog=4, gain=-6, rev=.22, pan=-.2, hp=120)
    a.track('gtr', bank=8, prog=28, gain=-12, rev=.12, pan=.35, hp=260)
    a.track('vibes', bank=0, prog=11, gain=lead, rev=.28, pan=.1, hp=180, release=.9)
    a.track('glock', bank=0, prog=9, gain=-12, rev=.3, pan=-.15)
    a.track('strings', bank=0, prog=48, gain=-11, rev=.32, hp=140, width=1.4)
    a.track('pad', bank=0, prog=89, gain=-16, rev=.35, lp=3000, hp=180, width=1.5)
    a.track('brass', bank=0, prog=61, gain=-5, rev=.22, hp=120)
    a.track('timp', bank=0, prog=47, gain=-4, rev=.25)


def roots(spec):
    return spec.split()


def bass(a, bar, root_spec, nxt_spec, style='groove'):
    rs = [n(r) for r in roots(root_spec)]
    nr = n(roots(nxt_spec)[0])
    b = bar * 4
    if len(rs) == 2:  # two chords in the bar
        for beat, dur, k, v in ((0, .7, rs[0], 104), (.75, .2, rs[0] + 12, 80), (1.5, .4, rs[0] + 7, 88),
                                (2, .7, rs[1], 104), (2.75, .2, rs[1] + 12, 80), (3.5, .4, rs[1] + 7, 86)):
            a.add('bass', b + beat, dur, k, v)
        return
    r = rs[0]
    if style == 'groove':
        approach = nr - 1 if nr - 1 != r else nr + 2
        for beat, dur, k, v in ((0, .7, r, 106), (.75, .2, r + 12, 82), (1.5, .4, r + 7, 90), (2.5, .45, r, 96),
                                (3, .2, r + 12, 74), (3.5, .4, approach, 86)):
            a.add('bass', b + beat, dur, k, v)
    else:  # held
        a.add('bass', b, 3.6, r, 94)


def groove(a, bar, kind='lounge', fill=False, crash=False):
    if kind == 'lounge':
        drums(a, 'drums', bar, 'x.....x...x.....', n('C2'), 96, .5)     # kick
        drums(a, 'drums', bar, '....o.......o...', n('D#2'), 80, .4)    # soft clap on 2 and 4
        drums(a, 'drums', bar, '....-.......-..-', n('D2'), 80, .3)     # snare ghosts
        drums(a, 'drums', bar, 'x.o.x.o.x.o.x.o.', n('F#2'), 66, .1)    # closed hat
        drums(a, 'drums', bar, '..o.......o.....', n('A#2'), 62, .35)   # open hat breath
        drums(a, 'perc', bar, 'x-o-x-o-x-o-x-o-', n('A#4'), 60, .1)     # shaker / maracas
        drums(a, 'perc', bar, '......xo......x.', n('D#4'), 74, .2)     # open conga
        drums(a, 'perc', bar, '.......o..x.....', n('E4'), 76, .2)      # low conga
    if fill:
        drums(a, 'drums', bar, '............o-xX', n('D2'), 84, .25)
        drums(a, 'drums', bar, '............x...', n('D3'), 86, .25)
        drums(a, 'drums', bar, '..............x.', n('A2'), 88, .25)
    if crash:
        a.add('drums', bar * 4, 2, n('C#3'), 98)


def ep(a, bar, voicing, kind='comp'):
    halves = voicing.split('|')
    b = bar * 4
    if kind == 'comp':
        for beat, vel, d in ((0, 70, 1.2), (1.75, 64, .4), (2.5, 72, .9), (3.75, 58, .2)):
            v = ns(halves[0] if beat < 2 or len(halves) == 1 else halves[1])
            strum(a, 'ep', b + beat, d, v, vel, gap=.008)
    else:  # sustained
        for i, h in enumerate(halves):
            a.add('ep', b + i * 2, 4 / len(halves) - .1, ns(h), 72)


def gtr(a, bar, voicing):
    halves = voicing.split('|')
    b = bar * 4
    for beat, vel in ((.5, 70), (1.25, 52), (2.5, 68), (3.25, 50)):
        v = ns(halves[0] if beat < 2 or len(halves) == 1 else halves[1])[-2:]
        strum(a, 'gtr', b + beat, .14, [k + 12 for k in v], vel, gap=.005)


def lounge():
    cues = {}

    # LOUNGE: aiming and between turns. Relaxed groove, hook on vibes in bars 1-2 and 5-6,
    # electric piano answers in 3-4; bars 7-8 lift away so the loop does not nag.
    a = Arrangement(BPM, 8, swing=.09, seed=41)
    tracks(a, lead=-5)
    for i, (root, voicing, pad) in enumerate(CHORDS):
        bass(a, i, root, CHORDS[(i + 1) % 8][0])
        groove(a, i, fill=(i == 7), crash=(i == 0))
        ep(a, i, voicing)
        gtr(a, i, voicing)
        a.add('pad', i * 4, 3.9, ns(pad), 64)
        if i in (0, 1, 4, 5):
            melody(a, 'vibes', i, HOOK[i], vel=84)
        elif i in (2, 3):
            melody(a, 'ep', i, HOOK[i], vel=60, transpose=-12)
        else:
            a.add('strings', i * 4, 3.9, ns(pad), 62)
            melody(a, 'glock', i, HOOK[i], vel=46)
    cues['lounge'] = (a, dict(loop=True, target_lufs=-17, contact_dip=2.0))

    # FINAL: the last frame. Four bars on a D pedal: soft heartbeat kick, ticking hat,
    # tremolo strings and the hook head left hanging.
    a = Arrangement(BPM, 4, seed=42)
    tracks(a, lead=-6)
    a.track('trem', bank=0, prog=44, gain=-9, rev=.3, hp=140, width=1.3)
    for i, ch in enumerate(('D3 A3 D4', 'D3 Bb3 D4', 'D3 A3 D4', 'D3 C4 F#4')):
        a.add('trem', i * 4, 3.95, ns(ch), 78 + 3 * i)
        drums(a, 'drums', i, 'X..o....x..-....', n('C2'), 98, .4)
        drums(a, 'drums', i, 'o-o-o-o-o-o-o-o-', n('F#2'), 52, .1)
        for j in range(8):
            a.add('bass', i * 4 + j * .5, .22, n('D2') + (12 if j == 7 else 0), 88 if j % 2 == 0 else 70)
    melody(a, 'vibes', 0, 'G4@0:.25 B4@.25:.25 D5@.5:.5 A5@1:2.5', vel=80)
    melody(a, 'vibes', 2, 'G4@0:.25 B4@.25:.25 D5@.5:.5 C6@1:2.5', vel=84)
    for j in range(16):
        a.add('timp', 12 + 2 + j * .125, .12, n('D2'), 34 + j * 4)
    cues['final'] = (a, dict(loop=True, target_lufs=-18, contact_dip=2.0))

    # START: new game count-in. Two pickup hits, the hook head, a cymbal: "let's bowl!"
    a = Arrangement(BPM, 2, seed=43)
    tracks(a, lead=-2)
    drums(a, 'drums', 0, 'X...X...o-x-xxXX', n('D2'), 90, .25)
    drums(a, 'drums', 0, 'X...X...........', n('C2'), 104, .4)
    a.add('brass', 0, .3, ns('D4 G4 B4'), 104)
    a.add('brass', 1, .3, ns('D4 G4 B4'), 108)
    melody(a, 'vibes', 0, 'G4@2:.25 B4@2.25:.25 D5@2.5:.5 F#5@3:.5 A5@3.5:.5', vel=96)
    a.add('drums', 4, 2, n('C#3'), 112)
    a.add('drums', 4, .5, n('C2'), 116)
    a.add('brass', 4, .6, ns('D4 G4 B4 D5'), 116)
    a.add('vibes', 4, 1.2, ns('G5 B5'), 104)
    a.add('glock', 4, 1.2, ns('G6'), 80)
    a.add('bass', 4, .5, n('G1'), 112)
    cues['start'] = (a, dict(target_lufs=-14, tail_s=1.6))

    # TURN: "you're up". Two bright notes and a soft brush, quiet under the lounge loop.
    a = Arrangement(BPM, 1, seed=44)
    tracks(a, lead=-2)
    melody(a, 'vibes', 0, 'D5@0:.25 G5@.25:.75', vel=90)
    melody(a, 'glock', 0, 'D6@0:.25 G6@.25:.6', vel=62)
    a.add('perc', .25, .3, n('A#4'), 70)
    cues['turn'] = (a, dict(target_lufs=-20, tail_s=1.0))

    # COUNT: one bright note; the director pitches it up the scale for each pin counted.
    a = Arrangement(BPM, 1, seed=45)
    tracks(a, lead=-2)
    a.add('glock', 0, .3, n('G5'), 92)
    a.add('vibes', 0, .3, n('G5'), 70)
    cues['count'] = (a, dict(target_lufs=-19, tail_s=.7))

    # MISS: zero or very few pins. A soft, sympathetic two-note shrug; never a buzzer.
    a = Arrangement(BPM, 1, seed=46)
    tracks(a, lead=-2)
    melody(a, 'vibes', 0, 'B4@0:.25 G4@.35:.7', vel=80)
    melody(a, 'ep', 0, 'D4@0:.25 B3@.35:.7', vel=58)
    cues['miss'] = (a, dict(target_lufs=-21, tail_s=1.0))

    # NICE: a good count without a mark. The hook head, light and quick.
    a = Arrangement(BPM, 1, seed=47)
    tracks(a, lead=-2)
    melody(a, 'vibes', 0, HEAD, vel=96)
    melody(a, 'glock', 0, HEAD, vel=60, transpose=12)
    strum(a, 'ep', 1, .9, ns('B3 D4 G4'), 70)
    drums(a, 'perc', 0, 'x.x.X...........', n('D#4'), 80, .2)
    cues['nice'] = (a, dict(target_lufs=-18, tail_s=1.4))

    # SPARE: the full first phrase of the hook with the band, closing on G.
    a = Arrangement(BPM, 2, seed=48)
    tracks(a, lead=-1)
    melody(a, 'vibes', 0, HOOK[0], vel=104)
    melody(a, 'brass', 0, HOOK[0], vel=86, transpose=-12)
    groove(a, 0, fill=True)
    bass(a, 0, 'G2', 'G2')
    ep(a, 0, CHORDS[0][1])
    a.add('brass', 4, 1.4, ns('D4 G4 B4 D5'), 108)
    a.add('vibes', 4, 1.4, ns('B5 G6'), 100)
    a.add('drums', 4, 2, n('C#3'), 104)
    a.add('drums', 4, .5, n('C2'), 114)
    a.add('bass', 4, 1.4, n('G1'), 108)
    cues['spare'] = (a, dict(target_lufs=-15, tail_s=2.2))

    def strike(seed, up=0, bars=2, big=False):
        a = Arrangement(BPM, bars, seed=seed)
        tracks(a, lead=-1)
        t = up
        # The roll: the arpeggio climbs over a snare roll into the hit.
        melody(a, 'vibes', 0, 'G4@0:.25 B4@.25:.25 D5@.5:.25 G5@.75:.25 B5@1:.25 D6@1.25:.25', vel=100, transpose=t)
        melody(a, 'glock', 0, 'G5@0:.25 B5@.25:.25 D6@.5:.25 G6@.75:.25 B6@1:.25 D7@1.25:.25', vel=64, transpose=t)
        for j in range(12):
            a.add('drums', 1.5 + j * .125 * (2 / 3) * 1.5, .1, n('D2'), 60 + j * 4)
        # The hit (beat 3): full band, cymbal, brass stab, bass drop.
        a.add('drums', 3, 2.5, n('C#3'), 120)
        a.add('drums', 3, .5, n('C2'), 124)
        a.add('brass', 3, 1.0, [k + t for k in ns('D4 G4 B4 D5 G5')], 120)
        a.add('vibes', 3, 1.5, [k + t for k in ns('G5 B5 D6')], 110)
        a.add('strings', 3, 2.5, [k + t for k in ns('G3 D4 G4 B4 D5')], 100)
        a.add('timp', 3, 1, n('G2') + t, 116)
        a.add('bass', 3, 1.2, n('G1') + t, 118)
        if bars >= 2:
            # Bar 2: the band answers with the hook's tail and a button.
            groove(a, 1)
            melody(a, 'brass', 1, 'F#5@0:.5 D5@.5:.5 E5@1:.25 F#5@1.25:.25 G5@1.5:1', vel=104, transpose=t - 12)
            melody(a, 'vibes', 1, 'F#5@0:.5 D5@.5:.5 E5@1:.25 F#5@1.25:.25 G5@1.5:1', vel=98, transpose=t)
            a.add('brass', 4 + 2.75, .3, [k + t for k in ns('D4 G4 B4 D5')], 122)
            a.add('drums', 4 + 2.75, 2, n('C#3'), 116)
            a.add('drums', 4 + 2.75, .5, n('C2'), 120)
            a.add('bass', 4 + 2.75, .4, n('G1') + t, 118)
        if big:
            # Turkey: a held arrival with a timpani roll and a glock run before the final button.
            a.add('strings', 8, 3.4, [k + t for k in ns('G3 B3 D4 G4 B4 D5')], 106)
            a.add('brass', 8, 3.4, [k + t for k in ns('G3 D4 G4 B4 D5')], 112)
            a.add('ep', 8, 3.4, [k + t for k in ns('B3 D4 F#4 A4')], 80)
            a.add('drums', 8, 2, n('C#3'), 118)
            a.add('bass', 8, 3.4, n('G1') + t, 110)
            for j in range(24):
                a.add('timp', 8 + .5 + j * .125, .12, n('G2') + t, 44 + j * 3)
            for j, k in enumerate(ns('G5 A5 B5 C6 D6 E6 F#6 G6 A6 B6 D7')):
                a.add('glock', 8 + 2.2 + j * .1, .2, k + t, 70 + j * 3)
            a.add('brass', 12, .3, [k + t for k in ns('G2 G3 B3 D4 G4')], 124)
            a.add('vibes', 12, .8, [k + t for k in ns('D6 G6')], 116)
            a.add('drums', 12, 2.5, n('C#3'), 124)
            a.add('drums', 12, .5, n('C2'), 124)
            a.add('timp', 12, 1.5, n('G2') + t, 124)
            a.add('bass', 12, .3, n('G1') + t, 120)
        return a

    cues['strike'] = (strike(49), dict(target_lufs=-14, tail_s=2.6))
    # DOUBLE: the same figure a whole step higher, so a streak feels like it is climbing.
    cues['double'] = (strike(50, up=2), dict(target_lufs=-13.5, tail_s=2.6))
    # TURKEY: a step higher again, with the held arrival.
    cues['turkey'] = (strike(51, up=4, bars=4, big=True), dict(target_lufs=-13.5, tail_s=3.2))

    # VICTORY: end of the game. Hook in full band, a climb, a held G with timpani, the button.
    a = Arrangement(BPM, 4, seed=52)
    tracks(a, lead=-2)
    phrase = [HOOK[0], 'E5@0:.5 F#5@.5:.5 G5@1:.5 A5@1.5:.5 B5@2:.25 C6@2.25:.25 C#6@2.5:.25 D6@2.75:.25 E6@3:.5 F#6@3.5:.5']
    for bar, ph in enumerate(phrase):
        melody(a, 'vibes', bar, ph, vel=108)
        melody(a, 'brass', bar, ph, vel=96, transpose=-12)
        melody(a, 'glock', bar, ph, vel=70, transpose=12)
        groove(a, bar, fill=(bar == 1), crash=(bar == 0))
        ep(a, bar, CHORDS[0][1] if bar == 0 else 'C4 E4 G4 A4')
    bass(a, 0, 'G2', 'D2')
    bass(a, 1, 'C3 D2', 'G2')
    a.add('strings', 0, 3.9, ns('G3 B3 D4 G4'), 90)
    a.add('strings', 4, 1.9, ns('C4 E4 G4'), 90)
    a.add('strings', 6, 1.9, ns('D4 F#4 A4 C5'), 96)
    a.add('vibes', 8, 3.4, ns('G6'), 110)
    a.add('brass', 8, 3.4, ns('G3 B3 D4 G4'), 112)
    a.add('strings', 8, 3.4, ns('G3 B3 D4 G4 B4'), 104)
    a.add('ep', 8, 3.4, ns('B3 D4 F#4 A4'), 82)
    a.add('drums', 8, 2, n('C#3'), 118)
    a.add('drums', 8, .5, n('C2'), 120)
    a.add('bass', 8, 3.4, n('G1'), 112)
    a.add('pad', 8, 3.4, ns('G3 B3 D4'), 88)
    for j in range(24):
        a.add('timp', 8 + .5 + j * .125, .12, n('G2'), 44 + j * 3)
    for j, k in enumerate(ns('G4 A4 B4 C5 D5 E5 F#5 G5 A5 B5 C6 D6 E6 F#6 G6')):
        a.add('glock', 8 + 2.0 + j * .1, .2, k, 70 + j * 2)
    a.add('brass', 12, .25, ns('G2 G3 B3 D4 G4'), 124)
    a.add('vibes', 12, .6, ns('D6 G6'), 118)
    a.add('strings', 12, .25, ns('G3 D4 G4 B4'), 116)
    a.add('drums', 12, 2.5, n('C#3'), 124)
    a.add('drums', 12, .5, n('C2'), 124)
    a.add('drums', 12, .5, n('D2'), 120)
    a.add('timp', 12, 1.5, n('G2'), 124)
    a.add('bass', 12, .3, n('G1'), 120)
    cues['victory'] = (a, dict(target_lufs=-13.5, tail_s=3.2))
    return cues


DIRECTIONS = {'lounge': lounge}
