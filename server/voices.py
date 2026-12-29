"""Every voice the robot has, from 1980 to now. Each engine returns (samples, rate, known timing or None)."""
import json
import pathlib
import subprocess
import sys
import tempfile
import threading
import wave
import numpy as np
import phones

HERE = pathlib.Path(__file__).parent
ENG = HERE / "engines"
MODELS = HERE.parent / "models"
NOWIN = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def V(id, name, family, note, **k):
    return {"id": id, "name": name, "family": family, "note": note, **k}


CATALOG = [
    # ---- Kokoro: the natural ones
    *[V("kok-" + i, n, "Kokoro", d, engine="kokoro", voice=v, speed=s) for i, n, d, v, s in [
        ("fable", "Fable", "Warm British storyteller", "bm_fable", 1.0), ("george", "George", "Measured British butler", "bm_george", 1),
        ("emma", "Emma", "Clear British presenter", "bf_emma", 1), ("heart", "Heart", "Bright and friendly", "af_heart", 1),
        ("bella", "Bella", "Lively, close to the mic", "af_bella", 1), ("nicole", "Nicole", "Whispery and unhurried", "af_nicole", 0.98),
        ("sky", "Sky", "Light and young", "af_sky", 1), ("michael", "Michael", "Easygoing American", "am_michael", 1),
        ("fenrir", "Fenrir", "Punchy trailer voice", "am_fenrir", 1), ("onyx", "Onyx", "Deep and level", "am_onyx", 1)]],
    # ---- Piper: small, fast, local
    *[V("pip-" + i, n, "Piper", d, engine="piper", model=m) for i, n, d, m in [
        ("alan", "Alan", "Scottish-tinged British", "en_GB-alan-medium"), ("alba", "Alba", "Scottish", "en_GB-alba-medium"),
        ("cori", "Cori", "Audiobook British", "en_GB-cori-high"), ("jenny", "Jenny", "Irish-leaning, gentle", "en_GB-jenny_dioco-medium"),
        ("north", "Northern", "Northern English", "en_GB-northern_english_male-medium"), ("hfc", "Hannah", "Everyday American", "en_US-hfc_female-medium"),
        ("lessac", "Lessac", "Polished American", "en_US-lessac-high"), ("sam", "Sam", "Neutral, a little odd", "en_US-sam-medium")]],
    # ---- Chimera: a simulated throat, tongue and lips
    V("chi-male", "Throat, low", "Chimera", "A physical model of a man's vocal tract", engine="chimera", body="male"),
    V("chi-female", "Throat, high", "Chimera", "The same model, a woman's proportions", engine="chimera", body="female"),
    V("chi-child", "Throat, small", "Chimera", "The same model, child-sized", engine="chimera", body="child"),
    V("chi-california", "Californian throat", "Chimera", "Its second accent", engine="chimera", body="female", dialect="california"),
    V("chi-deep", "The old one", "Chimera", "The low throat, slowed down in a stone room", engine="chimera", body="male", drop=0.78, room=1),
    V("chi-sing", "Sings it", "Chimera", "Makes up a tune and sings your words", engine="chimera", body="female", sing=1),
    V("chi-sing-low", "Sings it low", "Chimera", "The same trick, an octave down", engine="chimera", body="male", sing=1),
    V("chi-beatbox", "Beatbox", "Chimera", "Ignores your words, drops a beat", engine="chimera", special="beatbox"),
    V("chi-cat", "Cat", "Chimera", "A miaow for every word", engine="chimera", special="cat"),
    # ---- DECtalk, 1984
    *[V("dt-" + i, n, "DECtalk", d, engine="dectalk", code=c) for i, n, d, c in [
        ("paul", "Perfect Paul", "The one everyone knows", "np"), ("betty", "Beautiful Betty", "Poised", "nb"), ("harry", "Huge Harry", "Enormous", "nh"),
        ("frank", "Frail Frank", "Old and thin", "nf"), ("dennis", "Doctor Dennis", "Breathy", "nd"), ("kit", "Kit the Kid", "A child, sort of", "nk"),
        ("ursula", "Uppity Ursula", "Firm", "nu"), ("rita", "Rough Rita", "Gravelly", "nr"), ("wendy", "Whispering Wendy", "All breath", "nw")]],
    # ---- SAM, 1982 (runs in the browser)
    *[V("sam-" + i, n, "SAM", d, engine="sam", sam=p) for i, n, d, p in [
        ("default", "SAM", "The 1982 original", [64, 72, 128, 128]), ("small", "Little SAM", "Tiny and quick", [40, 60, 60, 190]),
        ("drawl", "Slow SAM", "Chewing every vowel", [50, 45 + 45, 150, 150]), ("deep", "Big SAM", "Down in his boots", [105, 80, 190, 100])]],
    # ---- Votrax SC-01A, 1980: the chip itself, emulated
    V("vtx-stock", "Votrax", "Votrax", "The 1980 arcade speech chip", engine="votrax", clock=1.0),
    V("vtx-low", "Votrax, underclocked", "Votrax", "The chip run slow and low", engine="votrax", clock=0.85),
    V("vtx-hot", "Votrax, overclocked", "Votrax", "The chip run too fast", engine="votrax", clock=1.25),
    # ---- espeak-ng characters
    *[V("esp-" + i, n, "eSpeak", d, engine="espeak", variant=v, pitch=p, speed=s) for i, n, d, v, p, s in [
        ("klatt", "Klatt", "Clean lab synthesiser", "klatt", 45, 165), ("robot", "UniRobot", "Classic flat robot", "UniRobot", 45, 160),
        ("croak", "Croak", "Needs a glass of water", "croak", 35, 150), ("m7", "Number Seven", "Dry and clipped", "m7", 40, 170),
        ("whisper", "Whisper", "No voice at all", "whisper", 50, 150), ("demon", "Demonic", "Do not feed after midnight", "Demonic", 20, 140),
        ("announcer", "Announcer", "Station platform", "announcer", 45, 155)]],
    # ---- Kao's own little synthesiser
    *[V("kao-" + i, n, "Homebrew", d, engine="formant", p=p) for i, n, d, p in [
        ("smooth", "Smooth", "Soft electric hum", dict(f0=118, size=1.0, tilt=1.6, vib=1)), ("buzzy", "Buzzy", "Wasp in a tin", dict(f0=98, size=1.0, tilt=0.35, narrow=0.6)),
        ("chip", "Chip", "8-bit cartridge", dict(f0=210, size=1.12, tilt=0.5, step=1, crush=5, rate=8000)), ("toy", "Toy", "Pull-string doll", dict(f0=310, size=1.32, tilt=0.8, vib=2, speed=185)),
        ("dalek", "Ring mod", "Would like to exterminate", dict(f0=120, size=0.98, tilt=0.4, flat=1, ring=31, speed=140)), ("deep", "Cellar", "From under the floor", dict(f0=58, size=0.8, tilt=0.9, speed=135)),
        ("gremlin", "Gremlin", "Small, fast, up to something", dict(f0=260, size=1.42, tilt=0.4, rasp=0.5, speed=215)), ("gremlin2", "Gremlin's boss", "Bigger, rougher", dict(f0=88, size=1.2, tilt=0.3, rasp=0.8, speed=175))]],
]
BY_ID = {v["id"]: v for v in CATALOG}


def available(v):
    e = v["engine"]
    if e == "kokoro": return (MODELS / "kokoro/kokoro-v1.0.onnx").exists()
    if e == "piper": return (MODELS / f"piper/{v['model']}.onnx").exists()
    if e == "chimera": return (ENG / "chimera/chimera.exe").exists()
    if e == "dectalk": return (ENG / "dectalk/DECtalk.dll").exists()
    if e == "votrax": return (ENG / "votrax/votrax-sc01a.bin").exists()
    return True


def read_wav(p):
    with wave.open(str(p)) as w:
        x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
        return (x.reshape(-1, w.getnchannels()).mean(1) if w.getnchannels() > 1 else x), w.getframerate()


_once = {}
_lock = threading.Lock()


def once(k, f):
    with _lock:
        if k not in _once: _once[k] = f()
        return _once[k]


def kokoro(v, text):
    from kokoro_onnx import Kokoro
    k = once("kokoro", lambda: Kokoro(str(MODELS / "kokoro/kokoro-v1.0.onnx"), str(MODELS / "kokoro/voices-v1.0.bin")))
    x, r = k.create(text, voice=v["voice"], speed=v["speed"], lang="en-gb" if v["voice"][0] == "b" else "en-us")
    return x, r, None


def piper(v, text):
    from piper_tts import PiperVoice
    p = once(v["model"], lambda: PiperVoice.load(str(MODELS / f"piper/{v['model']}.onnx")))
    c = list(p.synthesize(text))
    return np.concatenate([a.audio_float_array for a in c]), c[0].sample_rate, None


_DT = r"""
import ctypes as C, os, sys
d, out, code = sys.argv[1:4]; os.add_dll_directory(d); os.chdir(d)
L = C.WinDLL(os.path.join(d, 'DECtalk.dll')); h = C.c_void_p()
cb = C.WINFUNCTYPE(None, C.c_long, C.c_long, C.c_uint32, C.c_uint32)(lambda *a: None)
assert L.TextToSpeechStartupEx(C.byref(h), C.c_uint(0xffffffff), C.c_uint32(0x80000000), cb, C.c_long(0)) == 0
assert L.TextToSpeechOpenWaveOutFile(h, out.encode('mbcs'), C.c_uint32(4)) == 0
t = f'[:{code}] '.encode() + sys.stdin.buffer.read()
f = getattr(L, 'TextToSpeechSpeakA', None) or L.TextToSpeechSpeak
f(h, t, C.c_uint32(1)); L.TextToSpeechSync(h); L.TextToSpeechCloseWaveOutFile(h); L.TextToSpeechShutdown(h)
"""


def dectalk(v, text):
    t = text.replace("[", "(").replace("]", ")").encode("cp1252", "ignore")     # its control codes can open files
    with tempfile.TemporaryDirectory() as d:
        o = pathlib.Path(d) / "o.wav"
        subprocess.run([sys.executable, "-c", _DT, str(ENG / "dectalk"), str(o), v["code"]], input=t, check=True, timeout=40, creationflags=NOWIN, capture_output=True)
        x, r = read_wav(o)
    return x, r, None


def espeak(v, text):
    x, w, p = phones.espeak(text, "en-gb+" + v["variant"], v["speed"], v["pitch"])
    return x, phones.RATE, (p, w)


# ---------------------------------------------------------------- Chimera
def _chi(*a):
    r = subprocess.run([str(ENG / "chimera/chimera.exe"), *map(str, a)], capture_output=True, timeout=90, creationflags=NOWIN)
    if r.returncode: raise RuntimeError((r.stderr or r.stdout).decode("utf8", "ignore")[-300:])
    return r.stdout.decode("utf8")


def room(x, r):
    n = int(r * 1.6); g = np.random.default_rng(4)
    ir = g.standard_normal(n) * np.exp(-np.arange(n) / r * 4.2); ir = np.convolve(ir, np.ones(6) / 6, "same"); ir[:int(r * 0.012)] = 0
    size = 1 << int(np.ceil(np.log2(len(x) + n)))
    wet = np.fft.irfft(np.fft.rfft(x, size) * np.fft.rfft(ir, size), size)[:len(x) + int(r * 0.9)]
    wet *= 0.3 * np.abs(x).max() / (np.abs(wet).max() + 1e-6); wet[:len(x)] += x
    return wet * np.minimum(1, np.arange(len(wet))[::-1] / (r * 0.3))


SCALE = [0, 2, 4, 7, 9, 12]


def tune(syl, low, seed):
    """A small melody that breathes with the sentence: rises to the middle of a phrase, comes home at the end."""
    g = np.random.default_rng(seed); notes = []; base = 48 if low else 60; at = 2; n = len(syl)
    for i, s in enumerate(syl):
        end = s.get("phraseEnd") or i == n - 1
        at = int(np.clip(at + g.choice([-1, 0, 1, 1, -1, 2, -2], p=[.22, .1, .26, .1, .16, .1, .06]), 0, 5))
        if end: at = 0 if i == n - 1 else g.choice([1, 3])
        long = s["nucleus"]["stress"] and s.get("wordEnd")
        notes.append([base + SCALE[at], 2 if end else 1 if long else 0.5])
        if end and i < n - 1: notes.append([0, 0.5])
    return notes


def sing(text, body, notes=None, bpm=104, seed=None):
    syl = json.loads(_chi("syllables", text, "en"))
    if not syl: raise RuntimeError("Nothing to sing in that line")
    notes = notes or tune(syl, body == "male", seed if seed is not None else sum(map(ord, text)))
    with tempfile.TemporaryDirectory() as d:
        d = pathlib.Path(d); (d / "i.json").write_text(json.dumps({"bpm": bpm, "lyrics": text, "notes": notes, "vibrato": 38}), "utf8")
        _chi("render", "notes", d / "i.json", d / "o", body); x, r = read_wav(d / "o.wav")
    ph, words, t, k, pos = [], [], 0.3, 0, 0; b = 60 / bpm
    for m, q in notes:
        if m > 0:
            s = syl[k]; k += 1; L = q * b; on, co = s["onset"], s["coda"]; a = t - 0.07 * len(on)
            for c in on: ph.append((a, a + 0.07, c["ipa"])); a += 0.07
            e = t + L - 0.08 * len(co); ph.append((t, e, s["nucleus"]["ipa"]))
            for c in co: ph.append((e, e + 0.08, c["ipa"])); e += 0.08
            i = text.lower().find(s["text"].lower(), pos)
            if i >= 0: words.append((t, i, len(s["text"]))); pos = i + len(s["text"]) if s["wordEnd"] else i
        else: ph.append((t, t + q * b, ""))
        t += q * b
    return x, r, (ph, words)


def chimera(v, text):
    if v.get("sing"): return sing(text, v["body"])
    with tempfile.TemporaryDirectory() as d:
        d = pathlib.Path(d)
        if v.get("special") == "beatbox":
            _chi("render", "beatbox", d); x, r = read_wav(d / "boots-and-cats.wav")
        elif v.get("special") == "cat":
            x, r = once("cat", lambda: _cat(d)); x = _miaow(x, r, text)
        else:
            a = ["render", "text", d / "o", text, v["body"]] + (["--dialect", v["dialect"]] if "dialect" in v else [])
            _chi(*a); x, r = read_wav(d / "o.wav")
    if v.get("special"): return x, r, _loud(x, r)
    if "drop" in v:
        r0 = r; x = np.interp(np.arange(int(len(x) / v["drop"])) * v["drop"], np.arange(len(x)), x)
        if v.get("room"): x = room(x, r0)
    return x, r, None


def _cat(d):
    _chi("render", "creature", "cat", d); return read_wav(d / "cat.wav")


def _runs(x, r, gap=0.12, th=0.09):
    h = int(r * 0.01); e = np.sqrt((x[:len(x) // h * h].reshape(-1, h) ** 2).mean(1)); on = e > th * e.max(); out = []
    for i in np.flatnonzero(on):
        if out and i - out[-1][1] < gap * 100: out[-1][1] = i
        else: out.append([i, i])
    return [(a * 0.01, (b + 1) * 0.01) for a, b in out]


def _miaow(x, r, text):
    calls = [c for c in _runs(x, r) if 0.15 < c[1] - c[0] < 2.5] or [(0, 1.0)]
    out = [np.zeros(int(r * 0.1))]; g = np.random.default_rng(len(text))
    for i, w in enumerate(text.split()[:9]):
        a, b = calls[(i * 3 + len(w)) % len(calls)]; s = x[int(a * r):int(b * r)]; k = 0.85 + g.random() * 0.5 + (0.15 if w[-1] in "?!" else 0)
        s = np.interp(np.arange(int(len(s) / k)) * k, np.arange(len(s)), s); out += [s, np.zeros(int(r * (0.3 if w[-1] in ".,?!" else 0.07)))]
    return np.concatenate(out)


def _loud(x, r):
    """No words, so the mouth just follows the noise."""
    ph, last = [], 0
    for a, b in _runs(x, r, 0.05, 0.12):
        ph += [(last, a, ""), (a, a + (b - a) * 0.25, "ɪ"), (a + (b - a) * 0.25, a + (b - a) * 0.7, "a"), (a + (b - a) * 0.7, b, "u")]; last = b
    return [p for p in ph if p[1] > p[0]], []


# ---------------------------------------------------------------- Votrax SC-01A
_VX = {"p": "P", "b": "B", "m": "M", "f": "F", "v": "V", "θ": "TH", "ð": "THV", "t": "T", "d": "D", "n": "N", "l": "L", "ɾ": "DT", "ʔ": "PA0", "k": "K", "ɡ": "G", "g": "G", "ŋ": "NG",
       "h": "H", "x": "H", "ʃ": "SH", "ʒ": "ZH", "tʃ": "T CH", "dʒ": "D J", "s": "S", "z": "Z", "r": "R", "ɹ": "R", "w": "W", "j": "Y1",
       "a": "AE1 EH3", "ɑ": "AH1", "ɑː": "AH1 UH3", "ʌ": "UH1", "æ": "AE", "ɐ": "UH2", "ɛ": "EH1", "ə": "UH2", "i": "E1", "iː": "E1 Y", "ɪ": "I1", "ᵻ": "I2", "ɔ": "AW1", "ɔː": "AW", "ɒ": "AW1",
       "uː": "U1 U1", "u": "U1", "ʊ": "OO1", "ɜː": "ER", "ɚ": "ER", "ɝ": "ER", "e": "A1",
       "aɪ": "AH1 I3 Y", "aʊ": "AH1 UH3 U1", "eɪ": "A1 AY Y", "ɔɪ": "O1 UH3 I3 Y", "oʊ": "O1 U1", "əʊ": "O1 U1", "ɪɹ": "I1 R", "ɛɹ": "EH1 R", "ɑːɹ": "AH1 R", "ɔːɹ": "O1 R", "oːɹ": "O1 R", "ʊɹ": "OO1 R", "əl": "UH3 L", "": "PA1"}


def _split(ipa, table):
    s = "".join(c for c in ipa if c not in "ˈˌ_:|‖"); out = []
    while s:
        for n in (3, 2, 1):
            if s[:n] in table: out.append(table[s[:n]]); s = s[n:]; break
        else: s = s[1:]
    return out or ([table[""]] if "" in table else [])


def votrax(v, text):
    if str(ENG / "votrax") not in sys.path: sys.path.insert(0, str(ENG / "votrax"))
    import votrax as vx
    _, words, ph = phones.espeak(text); names = {n: i for i, n in enumerate(vx.S_PHONE_TABLE)}
    c = vx.VotraxSC01A(str(ENG / "votrax/votrax-sc01a.bin")); rate = c.sclock * v["clock"]
    out, known, at, tm = [], [], 0, []
    for a, b, s in ph:
        t0 = at / rate
        for n in " ".join(_split(s, _VX)).split():
            # the real driver held the chip's inflection pins; a small fall over the line sounds intended
            c.inflection = 1 if a < ph[-1][1] * 0.55 else 2; c.write_phone(names[n]); k = c.get_phoneme_duration_samples()
            k = int(k * (0.72 if len(s) > 2 else 1)); out.append(c.generate_samples(k)); at += k
        known.append((t0, at / rate, s)); tm.append((a, t0))
    x = np.concatenate(out); f = lambda t: float(np.interp(t, [q[0] for q in tm], [q[1] for q in tm]))
    return phones.resample(x, int(rate), 22050), 22050, (known, [(f(t), a, n) for t, a, n in words])


# ---------------------------------------------------------------- Homebrew: pulses ringing through formants
_F = {"i": (280, 2250, 2900), "ɪ": (400, 1950, 2550), "ᵻ": (400, 1900, 2550), "e": (440, 2050, 2600), "ɛ": (550, 1800, 2500), "æ": (680, 1700, 2450), "a": (740, 1450, 2450), "ɑ": (730, 1090, 2440), "ʌ": (620, 1200, 2500),
      "ɐ": (620, 1250, 2500), "ə": (500, 1450, 2450), "ɒ": (600, 900, 2450), "ɔ": (520, 850, 2450), "o": (460, 850, 2400), "ʊ": (400, 1050, 2300), "u": (300, 900, 2250), "ɜ": (480, 1350, 1750), "ɚ": (470, 1350, 1700), "ɝ": (470, 1350, 1700),
      "w": (300, 650, 2200), "j": (270, 2250, 3000), "r": (330, 1150, 1600), "ɹ": (320, 1080, 1480), "l": (340, 1150, 2750), "m": (260, 1000, 2200), "n": (260, 1600, 2500), "ŋ": (260, 2100, 2600)}
_N = {"s": (6200, 2200, .5), "z": (6000, 2200, .3), "ʃ": (3000, 1500, .6), "ʒ": (2900, 1500, .35), "f": (5000, 6000, .16), "v": (4500, 6000, .08), "θ": (5500, 6000, .13), "ð": (4500, 6000, .05), "h": (1500, 2400, .16), "x": (1700, 1500, .2)}
_B = {"p": (900, 1500, .5), "b": (500, 900, .3), "t": (4200, 3000, .7), "d": (3600, 2600, .4), "k": (2000, 1400, .7), "g": (1700, 1200, .4), "ɡ": (1700, 1200, .4), "ɾ": (3000, 2000, .15)}
_VOICED = set("zʒvðbdgɡɾ")
# where the tongue is while the mouth is shut: the bend into this is most of what makes a "b" a "b"
_L = {"p": (220, 720, 2150), "b": (220, 720, 2150), "f": (260, 900, 2100), "v": (260, 900, 2100), "t": (240, 1800, 2700), "d": (240, 1800, 2700), "ɾ": (300, 1700, 2600), "s": (260, 1750, 2650), "z": (260, 1750, 2650),
      "θ": (270, 1350, 2550), "ð": (270, 1350, 2550), "k": (240, 2000, 2350), "g": (240, 2000, 2350), "ɡ": (240, 2000, 2350), "ʃ": (270, 1950, 2550), "ʒ": (270, 1950, 2550)}


def formant(v, text):
    p = v["p"]; g = np.random.default_rng(1); _, words, ph = phones.espeak(text, "en-us", p.get("speed", 160)); r = 22050
    end = ph[-1][1] + 0.15 if ph else 0.2; n = int(end * r); x = np.zeros(n + r); T = np.arange(0, end, 0.005)
    F = np.tile(np.array([500., 1450., 2450.]), (len(T), 1)); A = np.zeros(len(T)); tones = "ˈ"
    for a, b, s in ph:
        cs = [c for c in s if c in _F or c in _N or c in _B]
        for i, c in enumerate(cs):
            u0, u1 = a + (b - a) * i / len(cs), a + (b - a) * (i + 1) / len(cs); m = (T >= u0) & (T < u1)
            if c in _F: F[m] = _F[c]; A[m] = 0.45 if c in "mnŋ" else 0.7 if c in "wjrɹl" else 1
            else:
                if c in _VOICED: A[m] = 0.18
                if c in _L: F[m] = _L[c]
            if c in _N or c in _B:
                f, bw, amp = (_N.get(c) or _B[c]); L = u1 - u0 if c in _N else 0.03 if c in _VOICED else 0.055; k = max(16, int(L * r)); o = int((u0 if c in _N else max(u0, u1 - L)) * r)
                q = np.fft.rfft(g.standard_normal(k)); fr = np.fft.rfftfreq(k, 1 / r); q *= np.exp(-((fr - f * p["size"] ** .5) / bw) ** 2)
                y = np.fft.irfft(q, k); y *= amp * (0.32 if c in _N else 0.55) / (np.sqrt((y ** 2).mean()) + 1e-6) * (np.sin(np.linspace(0, np.pi, k)) ** .5 if c in _N else np.exp(-np.linspace(0, 5, k)))
                x[o:o + k] += y[:len(x) - o]
    ker = np.hanning(9); ker /= ker.sum()                    # the tongue takes ~50 ms to get anywhere
    F = np.stack([np.convolve(np.pad(F[:, i], 4, "edge"), ker, "valid") for i in range(3)], 1) * p["size"]; A = np.convolve(np.pad(A, 1), np.ones(3) / 3, "valid")
    marks = [t for t, *_ in words]; q = text.strip().endswith("?"); t = 0.0; nb = p.get("narrow", 1.0)
    env = np.arange(int(r * 0.03)) / r; up = p["tilt"]; parts = [(1.0, 70), (0.62 / up ** .3, 95), (0.36 / up ** .6, 140), (0.2 / up, 200)]
    while t < end - 0.01:
        k = min(len(T) - 1, int(t / 0.005)); w = [t - m for m in marks if m <= t]; since = w[-1] if w else 1
        f0 = p["f0"] if p.get("flat") else p["f0"] * (1.12 - 0.22 * t / end + 0.16 * np.exp(-((since - 0.09) / 0.09) ** 2) + (0.35 * max(0, t / end - 0.75) * 4 * 0.5 if q else 0))
        f0 *= 1 + 0.012 * p.get("vib", 0) * np.sin(t * 35)
        if p.get("step"): f0 = 55 * 2 ** (np.round(np.log2(f0 / 55) * 12) / 12)
        if A[k] > 0.02:
            amp = A[k] * (1 - p.get("rasp", 0) * g.random() * 0.8); o = int(t * r); fs = [*F[k], 3500 * p["size"]]
            y = sum(a * np.exp(-np.pi * bw * nb * env) * np.sin(2 * np.pi * f * env) for (a, bw), f in zip(parts, fs) if f < r / 2)
            m = min(len(y), len(x) - o); x[o:o + m] += amp * 0.4 * y[:m]
        t += 1 / f0 * (1 + p.get("rasp", 0) * 0.12 * (g.random() - .5))
    x = x[:n]
    if "ring" in p: x = x * np.sin(2 * np.pi * p["ring"] * np.arange(n) / r) * 1.4
    if "rate" in p: h = r // p["rate"] + 1; x = np.repeat(x[::h], h)[:n]
    if "crush" in p: m = np.abs(x).max() + 1e-6; q2 = 2 ** (p["crush"] - 1); x = np.round(x / m * q2) / q2 * m
    return x, r, (ph, words)


ENGINES = dict(kokoro=kokoro, piper=piper, dectalk=dectalk, espeak=espeak, chimera=chimera, votrax=votrax, formant=formant)
_busy = {k: threading.Lock() for k in ENGINES}


def finish(x, r):
    x = np.nan_to_num(np.asarray(x, np.float32)); x = x - x.mean() if len(x) else np.zeros(100, np.float32)
    h = max(1, int(r * 0.03)); e = np.sqrt((x[:len(x) // h * h].reshape(-1, h) ** 2).mean(1)) if len(x) > h else np.array([1.])
    loud = np.percentile(e[e > e.max() * 0.1], 80) if e.max() > 0 else 1
    x = x * (0.17 / max(loud, 1e-5)); return np.tanh(x * 1.05) * 0.95       # same loudness for all, soft limit


def say(vid, text):
    v = BY_ID[vid]
    with _busy[v["engine"]]:
        x, r, known = ENGINES[v["engine"]](v, text)
    x = finish(x, r); return x, r, phones.timing(text, x, r, known)
