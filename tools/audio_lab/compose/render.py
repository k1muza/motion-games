"""Arrangement, mixing and mastering for the offline-rendered tennis score.

An arrangement is a set of named tracks holding notes on a beat grid. Each track
is rendered through the SF2 sampler, then mixed with gain, pan, filters and a
reverb send, glued with a bus compressor, limited and loudness-normalised.
Loops are rendered with extra tail bars which are folded back onto the start,
so reverb and ringing notes cross the loop point seamlessly.
"""
import random
from dataclasses import dataclass, field
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve, lfilter

SR = 44100


@dataclass
class Track:
    bank: int
    prog: int
    gain: float = 0.0          # dB
    pan: float = 0.0           # -1..1 balance applied after the sampler
    rev: float = 0.15          # reverb send (linear)
    hp: float = 0.0            # high-pass Hz
    lp: float = 0.0            # low-pass Hz
    hum: float = 0.006         # timing humanise, seconds (max)
    vel_hum: int = 6
    release: float = 1.0       # SF2 release multiplier
    width: float = 1.0         # stereo width of this track
    drums: bool = False
    notes: list = field(default_factory=list)


class Arrangement:
    def __init__(self, bpm, bars, beats_per_bar=4, swing=0.0, seed=1):
        self.bpm, self.bars, self.bpb, self.swing = bpm, bars, beats_per_bar, swing
        self.tracks = {}
        self.rng = random.Random(seed)
        self.automation = []  # (beat, seconds_ramp, gain_db) master fades

    @property
    def spb(self):
        return 60 / self.bpm

    @property
    def length_beats(self):
        return self.bars * self.bpb

    def track(self, name, **kw):
        self.tracks[name] = Track(**kw)
        return self.tracks[name]

    def add(self, name, beat, dur, key, vel=100):
        if key is None:
            return
        for k in (key if isinstance(key, (list, tuple)) else [key]):
            self.tracks[name].notes.append((beat, dur, int(k), int(max(1, min(127, vel)))))

    def seconds(self, beat):
        # 16th-note swing: delay every second 16th.
        frac = (beat * 4) % 2
        if self.swing and abs(frac - 1) < 1e-6:
            beat += self.swing * 0.25
        return beat * self.spb


def _reverb_ir(seconds=1.5, predelay=.018, seed=7, bright=6500):
    rng = np.random.default_rng(seed)
    n = int(seconds * SR)
    t = np.arange(n) / SR
    env = np.exp(-6.9 * t / seconds)
    ir = rng.standard_normal((n, 2)) * env[:, None]
    ir = sosfilt(butter(1, bright / (SR / 2), output='sos'), ir, axis=0)
    # Early reflections give a sense of a court-side room before the diffuse tail.
    for d, g in ((.011, .5), (.017, .35), (.023, .3), (.031, .22)):
        k = int(d * SR)
        ir[k, 0] += g
        ir[k + 37, 1] += g
    ir = np.pad(ir, ((int(predelay * SR), 0), (0, 0)))
    return (ir / np.sqrt((ir ** 2).sum(0).mean())).astype(np.float32)


IR = None


def peaking(x, f0, gain_db, q=1.0):
    a = 10 ** (gain_db / 40)
    w = 2 * np.pi * f0 / SR
    al = np.sin(w) / (2 * q)
    b = [1 + al * a, -2 * np.cos(w), 1 - al * a]
    aa = [1 + al / a, -2 * np.cos(w), 1 - al / a]
    return lfilter(np.array(b) / aa[0], np.array(aa) / aa[0], x, axis=0)


def shelf(x, f0, gain_db, high=True):
    a = 10 ** (gain_db / 40)
    w = 2 * np.pi * f0 / SR
    cs, al = np.cos(w), np.sin(w) / 2 * np.sqrt(2)
    s = 1 if high else -1
    b0 = a * ((a + 1) + s * (a - 1) * cs + 2 * np.sqrt(a) * al)
    b1 = -2 * s * a * ((a - 1) + s * (a + 1) * cs)
    b2 = a * ((a + 1) + s * (a - 1) * cs - 2 * np.sqrt(a) * al)
    a0 = (a + 1) - s * (a - 1) * cs + 2 * np.sqrt(a) * al
    a1 = 2 * s * ((a - 1) - s * (a + 1) * cs)
    a2 = (a + 1) - s * (a - 1) * cs - 2 * np.sqrt(a) * al
    return lfilter(np.array([b0, b1, b2]) / a0, np.array([1, a1 / a0, a2 / a0]), x, axis=0)


def compress(x, thr_db=-18, ratio=2.5, attack=.01, release=.15, makeup=0.0):
    lvl = np.abs(x).max(1)
    # Peak-ish envelope: fast attack, slower release, one-pole each.
    a_att, a_rel = np.exp(-1 / (attack * SR)), np.exp(-1 / (release * SR))
    env = lfilter([1 - a_rel], [1, -a_rel], lfilter([1 - a_att], [1, -a_att], lvl))
    db = 20 * np.log10(np.maximum(env, 1e-6))
    over = np.maximum(db - thr_db, 0)
    g = 10 ** ((-over * (1 - 1 / ratio) + makeup) / 20)
    return x * g[:, None]


def limit(x, ceiling_db=-1.0, look=.004, release=.08):
    c = 10 ** (ceiling_db / 20)
    k = int(look * SR)
    pk = np.abs(x).max(1)
    # Running max over the look-ahead window, then smooth the gain reduction.
    from scipy.ndimage import maximum_filter1d
    pk = maximum_filter1d(pk, 2 * k + 1)
    # Gain reduction in dB, held over the look-ahead window, then released with a one-pole
    # filter. The smoothing can undershoot a reduction slightly; the final clip catches it.
    red = np.maximum(0, 20 * np.log10(np.maximum(pk, 1e-9) / c))
    red = maximum_filter1d(red, 2 * k + 1)
    a = np.exp(-1 / (release * SR))
    red = np.maximum(red, lfilter([1 - a], [1, -a], red))
    g = 10 ** (-red / 20)
    return np.clip(x * g[:, None], -c, c)


def loudness(x):
    """Approximate integrated loudness (LUFS, ungated K-weighting) for level matching."""
    y = sosfilt(butter(2, 38 / (SR / 2), 'high', output='sos'), x, axis=0)
    y = shelf(y, 1500, 4.0)
    ms = (y ** 2).mean()
    return -0.691 + 10 * np.log10(max(ms, 1e-12))


def render(arr, sf, *, loop=False, tail_s=2.5, target_lufs=-16.0, ceiling_db=-1.0,
           contact_dip=0.0, master_hp=32, glue=(-16, 2.2), fade_in=0.0):
    global IR
    if IR is None:
        IR = _reverb_ir()
    length = arr.length_beats * arr.spb
    n = int(round(length * SR))
    total = n + int(tail_s * SR)
    dry = np.zeros((total, 2), np.float32)
    send = np.zeros((total, 2), np.float32)
    cache = {}
    for name, tr in arr.tracks.items():
        buf = np.zeros((total, 2), np.float32)
        for beat, dur, key, vel in tr.notes:
            v = vel + (arr.rng.randint(-tr.vel_hum, tr.vel_hum) if tr.vel_hum else 0)
            v = max(1, min(127, v))
            t = arr.seconds(beat) + (arr.rng.uniform(-tr.hum, tr.hum) if tr.hum else 0)
            t = max(0.0, t)
            d = max(.03, dur * arr.spb)
            ck = (tr.bank, tr.prog, key, v // 4, round(d, 2), tr.release)
            if ck not in cache:
                cache[ck] = sf.note(tr.bank, tr.prog, key, v // 4 * 4 + 2, round(d, 2), SR, tr.release)
            y = cache[ck]
            i = int(t * SR)
            if i >= total:
                continue
            m = min(len(y), total - i)
            buf[i:i + m] += y[:m]
        if tr.hp:
            buf = sosfilt(butter(2, tr.hp / (SR / 2), 'high', output='sos'), buf, axis=0)
        if tr.lp:
            buf = sosfilt(butter(2, tr.lp / (SR / 2), output='sos'), buf, axis=0)
        if tr.width != 1.0:
            mid, side = (buf[:, 0] + buf[:, 1]) / 2, (buf[:, 0] - buf[:, 1]) / 2 * tr.width
            buf = np.stack([mid + side, mid - side], 1)
        g = 10 ** (tr.gain / 20)
        lg, rg = (1 - max(0, tr.pan)), (1 + min(0, tr.pan))
        buf = buf * np.array([lg * g, rg * g], np.float32)
        dry += buf
        send += buf * tr.rev
    wet = fftconvolve(send, IR, axes=0)[:total] * .35
    wet = sosfilt(butter(2, 220 / (SR / 2), 'high', output='sos'), wet, axis=0)
    mix = dry + wet.astype(np.float32)
    if loop:
        # Fold everything after the loop point back onto the start (wrap-around tail).
        out = mix[:n].copy()
        rest = mix[n:]
        while len(rest):
            m = min(len(rest), n)
            out[:m] += rest[:m]
            rest = rest[m:]
        mix = out
    else:
        # Trim trailing near-silence after the tail.
        pk = np.abs(mix).max(1)
        last = np.nonzero(pk > pk.max() * 10 ** (-60 / 20))[0]
        mix = mix[:last[-1] + int(.05 * SR)] if len(last) else mix
        fade = min(len(mix), int(.25 * SR))
        mix[-fade:] *= np.linspace(1, 0, fade)[:, None] ** 2
    if loop:
        # Process two copies and keep the second so filters, compressor and limiter are in
        # steady state at the loop point (no gain jump when the buffer wraps).
        mix = np.concatenate([mix, mix])
    mix = sosfilt(butter(2, master_hp / (SR / 2), 'high', output='sos'), mix, axis=0)
    # Master tone: less low-mid mud, presence and air above the racket band so the score reads on
    # TV speakers (measured: the first renders put ~1% of energy at 1.5-5 kHz, like the old loop).
    mix = peaking(mix, 300, -3.0, q=.8)
    mix = peaking(mix, 3300, 2.5, q=.9)
    mix = shelf(mix, 6500, 5.0)
    if contact_dip:
        # Leave space where the racket recording carries its energy (measured peak ~1 kHz).
        mix = peaking(mix, 1050, -abs(contact_dip), q=1.1)
    mix = compress(mix, *glue)
    if fade_in:
        f = int(fade_in * SR)
        mix[:f] *= np.linspace(0, 1, f)[:, None]
    body = mix[len(mix) // 2:] if loop else mix
    gain = 10 ** ((target_lufs - loudness(body)) / 20)
    mix = limit(mix * gain, ceiling_db)
    if loop:
        mix = mix[len(mix) // 2:]
    return mix.astype(np.float32)


def write(path, x, quality=.62):
    """OGG Vorbis via libsndfile. Written in small blocks: one large write overflows the
    encoder's stack on Windows builds of libsndfile 1.2."""
    import soundfile as sf
    with sf.SoundFile(path, 'w', SR, x.shape[1], format='OGG', subtype='VORBIS',
                      compression_level=1 - quality) as f:
        for i in range(0, len(x), 4096):
            f.write(np.ascontiguousarray(x[i:i + 4096]))
