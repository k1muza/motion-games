"""Minimal SoundFont 2 sampler used to render the original tennis score offline.

It reads an SF2 file as data (no external synth) and renders individual notes
with key/velocity zone selection, root-key/tuning, sample loops, a volume
envelope (DAHDSR), initial attenuation, pan and a static low-pass filter.
Modulators, LFOs and chorus are intentionally ignored; the arrangement code
adds its own mixing, reverb and dynamics.
"""
import struct
import numpy as np
from scipy.signal import butter, sosfilt

# Generator ids from the SF2.04 specification.
G = dict(startAddrsOffset=0, endAddrsOffset=1, startloopAddrsOffset=2, endloopAddrsOffset=3,
         startAddrsCoarseOffset=4, initialFilterFc=8, initialFilterQ=9, endAddrsCoarseOffset=12,
         pan=17, delayVolEnv=33, attackVolEnv=34, holdVolEnv=35, decayVolEnv=36, sustainVolEnv=37,
         releaseVolEnv=38, instrument=41, keyRange=43, velRange=44, startloopAddrsCoarseOffset=45,
         initialAttenuation=48, endloopAddrsCoarseOffset=50, coarseTune=51, fineTune=52, sampleID=53,
         sampleModes=54, scaleTuning=56, exclusiveClass=57, overridingRootKey=58)
RANGE = {G['keyRange'], G['velRange']}
# Generators that a preset zone may only *add* to (spec 8.5); sample addressing is instrument-only.
NON_ADDITIVE = {0, 1, 2, 3, 4, 12, 45, 50, 53, 54, 57, 58}
DEFAULTS = {G['initialFilterFc']: 13500, G['delayVolEnv']: -12000, G['attackVolEnv']: -12000,
            G['holdVolEnv']: -12000, G['decayVolEnv']: -12000, G['releaseVolEnv']: -12000,
            G['scaleTuning']: 100, G['overridingRootKey']: -1}


def _chunks(data, off, end):
    while off < end:
        cid, size = data[off:off + 4], struct.unpack('<I', data[off + 4:off + 8])[0]
        yield cid, off + 8, size
        off += 8 + size + (size & 1)


class SoundFont:
    def __init__(self, path):
        data = open(path, 'rb').read()
        assert data[:4] == b'RIFF' and data[8:12] == b'sfbk', 'not an SF2 file'
        pd = {}
        for cid, off, size in _chunks(data, 12, len(data)):
            if cid != b'LIST':
                continue
            kind = data[off:off + 4]
            for sub, so, ss in _chunks(data, off + 4, off + size):
                if kind == b'sdta' and sub == b'smpl':
                    self.smpl = np.frombuffer(data, '<i2', ss // 2, so).astype(np.float32) / 32768
                elif kind == b'pdta':
                    pd[sub] = data[so:so + ss]
        rec = lambda name, fmt: [struct.unpack(fmt, pd[name][i:i + struct.calcsize(fmt)])
                                 for i in range(0, len(pd[name]), struct.calcsize(fmt))]
        self.phdr = rec(b'phdr', '<20sHHHIII')
        self.pbag = rec(b'pbag', '<HH')
        self.pgen = rec(b'pgen', '<Hh')
        self.inst = rec(b'inst', '<20sH')
        self.ibag = rec(b'ibag', '<HH')
        self.igen = rec(b'igen', '<Hh')
        self.shdr = rec(b'shdr', '<20sIIIIIBbHH')
        self._presets = {}
        self._cache = {}

    def presets(self):
        return [(b, p, n.split(b'\0')[0].decode('latin1')) for n, p, b, *_ in self.phdr[:-1]]

    def _gens(self, gens, bags, i):
        out = {}
        for g in range(bags[i][0], bags[i + 1][0]):
            op, amt = gens[g]
            if op in RANGE:
                raw = struct.pack('<h', amt)
                out[op] = (raw[0], raw[1])
            else:
                out[op] = amt
        return out

    def _zones(self, gens, bags, first, last, link):
        zones, glob = [], {}
        for i in range(first, last):
            z = self._gens(gens, bags, i)
            if link not in z:
                if i == first:
                    glob = z
                continue
            zones.append({**glob, **z})
        return zones

    def preset(self, bank, program):
        key = (bank, program)
        if key in self._presets:
            return self._presets[key]
        idx = next((i for i, h in enumerate(self.phdr[:-1]) if h[2] == bank and h[1] == program), None)
        if idx is None:
            raise KeyError(f'preset {bank}:{program} not in soundfont')
        regions = []
        for pz in self._zones(self.pgen, self.pbag, self.phdr[idx][3], self.phdr[idx + 1][3], G['instrument']):
            ii = pz[G['instrument']]
            for iz in self._zones(self.igen, self.ibag, self.inst[ii][1], self.inst[ii + 1][1], G['sampleID']):
                r = dict(DEFAULTS)
                r.update(iz)
                for op, amt in pz.items():
                    if op in RANGE:
                        a, b = r.get(op, (0, 127))
                        r[op] = (max(a, amt[0]), min(b, amt[1]))
                    elif op not in NON_ADDITIVE and op != G['instrument']:
                        r[op] = r.get(op, DEFAULTS.get(op, 0)) + amt
                regions.append(r)
        self._presets[key] = regions
        return regions

    def note(self, bank, program, key, vel, dur, sr=44100, release_scale=1.0):
        """Render one note to a stereo float32 array (length includes release)."""
        out = None
        for r in self.preset(bank, program):
            k0, k1 = r.get(G['keyRange'], (0, 127))
            v0, v1 = r.get(G['velRange'], (0, 127))
            if not (k0 <= key <= k1 and v0 <= vel <= v1):
                continue
            y = self._render_region(r, key, vel, dur, sr, release_scale)
            if out is None:
                out = y
            else:
                n = max(len(out), len(y))
                out = np.pad(out, ((0, n - len(out)), (0, 0))) + np.pad(y, ((0, n - len(y)), (0, 0)))
        return out if out is not None else np.zeros((1, 2), np.float32)

    def _render_region(self, r, key, vel, dur, sr, release_scale):
        name, start, end, ls, le, rate, orig, corr, _, _ = self.shdr[r[G['sampleID']]]
        g = lambda n: r.get(G[n], DEFAULTS.get(G[n], 0))
        start += g('startAddrsOffset') + 32768 * g('startAddrsCoarseOffset')
        end += g('endAddrsOffset') + 32768 * g('endAddrsCoarseOffset')
        ls += g('startloopAddrsOffset') + 32768 * g('startloopAddrsCoarseOffset')
        le += g('endloopAddrsOffset') + 32768 * g('endloopAddrsCoarseOffset')
        root = g('overridingRootKey')
        root = orig if root < 0 else root
        semis = (key - root) * g('scaleTuning') / 100 + g('coarseTune') + (g('fineTune') + corr) / 100
        step = 2 ** (semis / 12) * rate / sr
        tc = lambda n: 2 ** (g(n) / 1200)
        att, hold, dec = tc('attackVolEnv'), tc('holdVolEnv'), tc('decayVolEnv')
        rel = max(.02, min(tc('releaseVolEnv'), 6.0)) * release_scale
        sus_db = -min(max(g('sustainVolEnv'), 0), 1440) / 10
        looping = g('sampleModes') in (1, 3) and le > ls + 8
        total = dur + rel
        n = int(total * sr) + 1
        pos = np.arange(n) * step
        if looping:
            loop_len = le - ls
            rel_start = ls - start
            idx = np.where(pos < rel_start, pos, rel_start + np.mod(pos - rel_start, loop_len))
        else:
            n = min(n, int((end - start - 2) / step))
            if n <= 1:
                return np.zeros((1, 2), np.float32)
            idx = pos[:n]
        src = self.smpl
        i0 = idx.astype(np.int64) + start
        frac = (idx - np.floor(idx)).astype(np.float32)
        y = src[i0] * (1 - frac) + src[np.minimum(i0 + 1, len(src) - 1)] * frac
        t = np.arange(n) / sr
        env = np.ones(n, np.float32)
        sus = 10 ** (sus_db / 20)
        a_end, h_end = att, att + hold
        env = np.where(t < a_end, t / max(att, 1e-4), env)
        decay_t = np.clip(t - h_end, 0, None)
        dec_env = np.where(t >= h_end, np.maximum(sus, 10 ** (-(96 * decay_t / max(dec, 1e-3)) / 20)), 1)
        env = env * dec_env
        level_at_release = np.interp(dur, t, env) if n else 0
        after = t >= dur
        env = np.where(after, level_at_release * 10 ** (-(96 * (t - dur) / rel) / 20), env)
        env[after & (t - dur > rel)] = 0
        atten = 10 ** (-(g('initialAttenuation') * 0.4) / 200)  # many banks expect the 0.4 EMU factor
        velgain = (vel / 127) ** 1.7
        y = y * env * atten * velgain
        fc = 8.176 * 2 ** (g('initialFilterFc') / 1200)
        if fc < min(sr * .45, 18000):
            y = sosfilt(butter(2, max(fc, 40) / (sr / 2), output='sos'), y)
        pan = max(-500, min(500, g('pan'))) / 500
        lg, rg = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
        return np.stack([y * lg, y * rg], 1).astype(np.float32)
