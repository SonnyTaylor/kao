"""When does the mouth do what?

espeak-ng says every line quietly in the background and reports each phoneme it
speaks, with its time. For any other voice we line the two recordings up with
dynamic time warping, so the mouth follows the voice you actually hear.
"""
import ctypes as C
import threading
import numpy as np
import espeakng_loader

RATE = 22050


class _Id(C.Union):
    _fields_ = [("number", C.c_int), ("name", C.c_char_p), ("string", C.c_char * 8)]


class _Event(C.Structure):
    _fields_ = [("type", C.c_int), ("uid", C.c_uint), ("text_position", C.c_int), ("length", C.c_int),
                ("audio_position", C.c_int), ("sample", C.c_int), ("user_data", C.c_void_p), ("id", _Id)]


_CB = C.CFUNCTYPE(C.c_int, C.POINTER(C.c_short), C.c_int, C.POINTER(_Event))
_lock = threading.Lock()
_lib = None
_wav, _events = [], []


@_CB
def _on_audio(wav, n, ev):
    if wav and n > 0:
        _wav.append(np.ctypeslib.as_array(wav, (n,)).copy())
    i = 0
    while ev[i].type != 0:
        e = ev[i]
        if e.type == 1:
            _events.append(("word", e.audio_position / 1000, e.text_position - 1, e.length))
        elif e.type == 7:
            _events.append(("ph", e.audio_position / 1000, C.string_at(C.addressof(e.id), 8).split(b"\0")[0].decode("utf8", "ignore"), 0))
        i += 1
    return 0


def _load():
    global _lib
    if _lib:
        return _lib
    lib = C.CDLL(str(espeakng_loader.get_library_path()))
    if lib.espeak_Initialize(1, 500, str(espeakng_loader.get_data_path()).encode(), 3) < 0:
        raise RuntimeError("espeak-ng would not start")
    lib.espeak_SetSynthCallback(_on_audio)
    _lib = lib
    return lib


def espeak(text: str, voice="en-us", speed=165, pitch=50, spread=50):
    """-> samples, words [(t, char, length)], phones [(start, end, ipa)]"""
    with _lock:
        lib = _load()
        _wav.clear(); _events.clear()
        lib.espeak_SetVoiceByName(voice.encode())
        for k, v in ((1, speed), (2, 100), (3, pitch), (4, spread)):
            lib.espeak_SetParameter(k, v, 0)
        b = text.encode("utf8")
        lib.espeak_Synth(b, len(b) + 1, 0, 1, 0, 1, None, None)
        lib.espeak_Synchronize()
        wav = np.concatenate(_wav).astype(np.float32) / 32768 if _wav else np.zeros(1, np.float32)
        ev = list(_events)
    words = [(t, a, n) for k, t, a, n in ev if k == "word"]
    ph = [(t, s) for k, t, s, _ in ev if k == "ph"]
    end = len(wav) / RATE
    phones = [(t, ph[i + 1][0] if i + 1 < len(ph) else end, s) for i, (t, s) in enumerate(ph)]
    return wav, words, [p for p in phones if p[1] > p[0]]


_V = {}
for _k, _s in {"PP": "p b m", "FF": "f v", "TH": "θ ð", "DD": "t d n l ɾ ʔ", "kk": "k g ɡ ŋ h x", "CH": "ʃ ʒ tʃ dʒ", "SS": "s z", "RR": "r ɹ ɜ ɝ ɚ",
               "aa": "a ɑ ʌ æ ɐ", "E": "e ɛ ə", "I": "i ɪ j ᵻ", "O": "o ɔ ɒ", "U": "u ʊ w"}.items():
    for _x in _s.split():
        _V[_x] = _k
VOWELS = {"aa", "E", "I", "O", "U"}


def visemes(ipa: str):
    """One phoneme can be two shapes: 'aɪ' opens, then smiles."""
    s = "".join(c for c in ipa if c not in "ˈˌː_: |‖'")
    if not s:
        return ["sil"]
    if s[:2] in _V:
        return [_V[s[:2]]]
    out = []
    for c in s:
        v = _V.get(c)
        if v and (not out or out[-1] != v):
            out.append(v)
    return out or ["sil"]


def resample(x, a, b):
    if a == b or not len(x):
        return x.astype(np.float32)
    n = int(len(x) * b / a)
    if b < a:                                     # cheap anti-alias
        k = max(1, int(a / b))
        x = np.convolve(x, np.ones(k) / k, "same")
    return np.interp(np.arange(n) * a / b, np.arange(len(x)), x).astype(np.float32)


HOP = 0.01


def _feat(x):
    """14 log bands every 10 ms, levelled so two very different voices can be compared."""
    n, hop = 512, int(16000 * HOP)
    x = np.pad(x, (n // 2, n))
    k = max(1, (len(x) - n) // hop)
    fr = x[np.arange(n)[None] + hop * np.arange(k)[:, None]] * np.hanning(n)
    p = np.abs(np.fft.rfft(fr)) ** 2
    ed = np.geomspace(150, 7000, 15) / 8000 * (n / 2)
    b = np.log(np.stack([p[:, int(ed[i]):max(int(ed[i]) + 1, int(ed[i + 1]))].mean(1) for i in range(14)], 1) + 1e-7)
    e = np.log(p.mean(1) + 1e-7)
    lo, hi = np.percentile(e, 5), np.percentile(e, 95)
    e = np.clip((e - lo) / max(hi - lo, 1), 0, 1)
    b = b - b.mean(1, keepdims=True)
    b = (b - b.mean(0)) / (b.std(0) + 1e-3)
    return np.concatenate([b * 0.32 * (0.15 + e[:, None]), e[:, None] * 3.2], 1), e


def warp(ref, hyp):
    """A function from times in ref (16 kHz) to times in hyp (16 kHz)."""
    A, ea = _feat(ref); B, eb = _feat(hyp)
    n, m = len(A), len(B)
    D = np.sqrt(((A[:, None] - B[None]) ** 2).sum(2)) if n * m < 6e6 else None
    if D is None:                                 # very long lines: straight stretch
        return lambda t: t * m / n
    band = max(60, int(0.22 * max(n, m)))
    D[np.abs(np.arange(n)[:, None] * m / n - np.arange(m)[None]) > band] = 1e3
    # cost by anti-diagonals so numpy does the work
    T = np.full((n + 1, m + 1), 1e9); T[0, 0] = 0
    for s in range(2, n + m + 1):
        i = np.arange(max(1, s - m), min(n, s - 1) + 1); j = s - i
        d = D[i - 1, j - 1]
        T[i, j] = np.minimum(T[i - 1, j - 1] + d, np.minimum(T[i - 1, j], T[i, j - 1]) + d * 1.25 + 0.05)
    i, j, path = n, m, []
    while i > 0 and j > 0:
        path.append((i - 1, j - 1))
        c = (T[i - 1, j - 1], T[i - 1, j], T[i, j - 1]); k = int(np.argmin(c))
        i, j = (i - 1, j - 1) if k == 0 else (i - 1, j) if k == 1 else (i, j - 1)
    p = np.array(path[::-1], float)
    xs, idx = np.unique(p[:, 0], return_inverse=True)
    ys = np.bincount(idx, p[:, 1]) / np.bincount(idx)
    return lambda t: float(np.interp(t / HOP, xs, ys) * HOP)


def beats(x, rate, vis):
    """Moments worth a nod: vowels that start clearly louder than their neighbours."""
    h = int(rate * 0.02); k = len(x) // h
    if k < 3:
        return []
    e = np.sqrt((x[:k * h].reshape(k, h) ** 2).mean(1)); top = np.percentile(e, 95) + 1e-6
    out = []
    for t, v in vis:
        if v in VOWELS:
            a = int(t / 0.02); s = float(e[a:a + 6].max() / top) if a < k else 0
            if s > 0.62 and (not out or t - out[-1][0] > 0.24):
                out.append([round(t, 3), round(min(1, s), 2)])
    return out


def track(phones, words, fn=lambda t: t):
    vis = [[0.0, "sil"]]
    for a, b, s in phones:
        a, b = fn(a), fn(b); vs = visemes(s); w = [0.6, 0.4] if len(vs) == 2 else [1 / len(vs)] * len(vs)
        for v, k in zip(vs, w):
            if vis[-1][1] != v:
                vis.append([round(a, 3), v])
            a += (b - a if len(vs) == 1 else (b - a) * k)
    return vis, [[round(fn(t), 3), c, n] for t, c, n in words]


def timing(text, wav, rate, known=None):
    """known: (phones, words) if the voice told us itself."""
    if known:
        vis, words = track(*known)
    else:
        r, w, p = espeak(text)
        vis, words = track(p, w, warp(resample(r, RATE, 16000), resample(wav, rate, 16000)))
    # never flap during real silence
    dur = len(wav) / rate
    if vis[-1][1] != "sil":
        vis.append([round(max(vis[-1][0] + 0.06, dur - 0.05), 3), "sil"])
    return {"dur": round(dur, 3), "vis": vis, "words": words, "beats": beats(wav, rate, vis)}
