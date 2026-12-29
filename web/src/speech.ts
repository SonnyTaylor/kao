import SamJs from 'sam-js';
import type { SpeechFrame } from './animator';

export interface Voice { id: string; name: string; family: string; note: string; engine: string; ok: boolean; sam?: number[] }
export interface Clip { buf: AudioBuffer; dur: number; vis: [number, string][]; words: [number, number, number][]; beats: [number, number][]; env: Float32Array; text: string; marks: { t: number; id: string }[] }
export interface Tune { notes: [number, number][]; bpm: number }

const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
function wav8(d: Uint8Array, rate: number) {
  const o = new DataView(new ArrayBuffer(44 + d.length * 2)), S = (p: number, s: string) => [...s].forEach((c, i) => o.setUint8(p + i, c.charCodeAt(0)));
  S(0, 'RIFF'); o.setUint32(4, 36 + d.length * 2, true); S(8, 'WAVEfmt '); o.setUint32(16, 16, true); o.setUint16(20, 1, true); o.setUint16(22, 1, true);
  o.setUint32(24, rate, true); o.setUint32(28, rate * 2, true); o.setUint16(32, 2, true); o.setUint16(34, 16, true); S(36, 'data'); o.setUint32(40, d.length * 2, true);
  for (let i = 0; i < d.length; i++) o.setInt16(44 + i * 2, (d[i] - 128) * 150, true);
  return new Uint8Array(o.buffer);
}

/** "[happy] Hi! [love] It's you." -> plain words, plus where each mood starts. */
export function parse(src: string, known: Set<string>) {
  let text = ''; const tags: { at: number; id: string }[] = [];
  for (const p of src.replace(/\s+/g, ' ').trim().split(/(\[[a-z]+\])/i)) {
    const m = /^\[([a-z]+)\]$/i.exec(p);
    if (m) { if (known.has(m[1].toLowerCase())) tags.push({ at: text.length, id: m[1].toLowerCase() }); }
    else text += text.endsWith(' ') || !text ? p.trimStart() : p;
  }
  return { text: text.trim(), tags };
}

const PAUSE = /\s*\[pause(?:\s+([\d.]+))?\]\s*/i;
/** Split a line where it should hold its breath: at [pause], [pause 1.5], and after a question when the mood changes. */
export function beatsOf(src: string): { text: string; gap: number }[] {
  const out: { text: string; gap: number }[] = [];
  for (const [i, bit] of src.replace(/\?(["']?)\s*(?=\[(?!pause)[a-z]+\]\s*[^\s\[])/gi, '?$1 [pause 0.6] ').split(new RegExp(PAUSE.source, 'gi')).entries()) {
    if (i % 2) { if (out.length) out[out.length - 1].gap += Math.min(4, bit ? +bit || 0 : 0.8); } else if (/[\p{L}\p{N}]/u.test(bit.replace(/\[[a-z]+\]/gi, ''))) out.push({ text: bit.trim(), gap: 0 });
  }
  return out;
}

export class Speech {
  voices: Voice[] = []; server = false; clip: Clip | null = null; started = 0;
  onMark: (id: string) => void = () => {}; onEnd: () => void = () => {};
  private cx: AudioContext | null = null; private out!: GainNode; private dry!: GainNode; private wet!: GainNode; private src: AudioBufferSourceNode | null = null;
  private cache = new Map<string, Promise<Clip>>(); private mark = 0; private beat = 0; private done: (() => void) | null = null;
  known = new Set<string>(); private box = true; private vol = 1;

  async load() {
    try { const r = await fetch('/api/voices'); if (!r.ok) throw 0; this.voices = await r.json(); this.server = true; }
    catch {
      this.server = false;
      this.voices = ([['default', 'SAM', [64, 72, 128, 128]], ['small', 'Little SAM', [40, 60, 60, 190]], ['drawl', 'Slow SAM', [50, 90, 150, 150]], ['deep', 'Big SAM', [105, 80, 190, 100]]] as const)
        .map(([i, name, sam]) => ({ id: 'sam-' + i, name, family: 'SAM', note: 'Runs in the browser', engine: 'sam', ok: true, sam: [...sam] }));
    }
    return this.server;
  }
  voice(id: string) { return this.voices.find(v => v.id === id && v.ok) ?? this.voices.find(v => v.ok)!; }

  audio() {
    if (!this.cx) {
      const c = this.cx = new AudioContext(); this.out = c.createGain(); this.out.gain.value = this.vol; this.out.connect(c.destination);
      this.dry = c.createGain(); this.dry.connect(this.out);
      // a 1 W speaker in a plastic box: no bass, a honk in the middle, a little strain
      this.wet = c.createGain(); const f = (type: BiquadFilterType, fr: number, q: number, g = 0) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = fr; b.Q.value = q; b.gain.value = g; return b; };
      const sh = c.createWaveShaper(), cv = new Float32Array(257); for (let i = 0; i < 257; i++) cv[i] = Math.tanh((i / 128 - 1) * 1.7) / Math.tanh(1.7); sh.curve = cv;
      const ch: AudioNode[] = [this.wet, f('highpass', 330, 0.8), f('peaking', 1900, 1, 5), sh, f('lowpass', 7200, 0.7), this.out]; ch.reduce((a, b) => (a.connect(b), b));
      this.speaker = this.box;
    }
    if (this.cx.state === 'suspended') void this.cx.resume();
    return this.cx;
  }
  set speaker(v: boolean) { this.box = v; if (this.cx) { this.dry.gain.value = v ? 0 : 1; this.wet.gain.value = v ? 1 : 0; } }
  get speaker() { return this.box; }
  set volume(v: number) { this.vol = v; if (this.cx) this.out.gain.value = v; }

  prepare(src: string, voiceId: string, tune?: Tune): Promise<Clip> {
    const v = this.voice(voiceId), key = v.id + '|' + src; let p = this.cache.get(key);
    if (!p) { p = this.make(src, v, tune); this.cache.set(key, p); p.catch(() => this.cache.delete(key)); if (this.cache.size > 80) this.cache.delete(this.cache.keys().next().value!); }
    return p;
  }
  private async make(src: string, v: Voice, tune?: Tune): Promise<Clip> {
    const bits = tune || v.id === 'chi-beatbox' ? [] : beatsOf(src);
    if (bits.length < 2) return this.one(tune ? src : bits[0]?.text ?? src, v, tune);
    const cs = await Promise.all(bits.map(b => this.prepare(b.text, v.id))), cx = this.audio(), R = cs[0].buf.sampleRate, at: number[] = []; let end = 0;
    cs.forEach((c, i) => { at.push(end); end += c.dur + (i < cs.length - 1 ? bits[i].gap : 0); });
    const buf = cx.createBuffer(1, Math.ceil(end * R) + 8, R), out: Clip = { buf, dur: buf.duration, vis: [], words: [], beats: [], env: new Float32Array(Math.ceil(end * 100) + 2), text: '', marks: [] };
    cs.forEach((c, i) => {
      const t = at[i], n = out.text ? out.text.length + 1 : 0; buf.copyToChannel(c.buf.getChannelData(0), 0, Math.round(t * R)); out.env.set(c.env.subarray(0, out.env.length - Math.round(t * 100)), Math.round(t * 100));
      out.vis.push(...c.vis.map(([a, s]) => [a + t, s] as [number, string]), [t + c.dur, 'sil']); out.beats.push(...c.beats.map(([a, s]) => [a + t, s] as [number, number])); out.words.push(...c.words.map(([a, k, l]) => [a + t, k + n, l] as [number, number, number]));
      out.marks.push(...c.marks.map(m => ({ t: Math.max(0, m.t + t - (m.t ? 0 : 0.16)), id: m.id }))); out.text += (n ? ' ' : '') + c.text;
    });
    return out;
  }
  private async one(src: string, v: Voice, tune?: Tune): Promise<Clip> {
    const { text, tags } = parse(src, this.known); if (!/[\p{L}\p{N}]/u.test(text)) throw new Error('Type something for it to say first.');
    const cx = this.audio(); let bytes: ArrayBuffer, meta: Pick<Clip, 'vis' | 'words' | 'beats'>;
    const json = (body: object) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (v.engine === 'sam') {
      const [pitch, speed, throat, mouth] = v.sam!, sam = new SamJs({ pitch, speed, throat, mouth }), parts: Uint8Array[] = [];
      for (const s of text.match(/[^.!?,;:]+[.!?,;:]*/g) ?? [text]) for (const w of s.length > 90 ? s.match(/.{1,80}(\s|$)/g)! : [s]) {
        const q = w.replace(/[^\w\s.!?,'-]/g, ' ').trim(); if (!/\w/.test(q)) continue;
        const o = sam.buf8(q); if (o instanceof Uint8Array) { parts.push(o, new Uint8Array(/[.!?]$/.test(q) ? 4400 : 1600).fill(128)); }
      }
      const all = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
      if (!all.length) throw new Error("SAM couldn't read that line. Try plain English words.");
      const w = wav8(all, 22050); bytes = w.buffer as ArrayBuffer;
      meta = { vis: [], words: [], beats: [] };
      if (this.server) { const r = await fetch('/api/align', json({ text, wav: b64(w) })); if (r.ok) meta = await r.json(); }
    } else {
      const r = await fetch('/api/speak', json({ text, voice: v.id, notes: tune?.notes ?? null, bpm: tune?.bpm ?? 104 }));
      if (!r.ok) { const e = await r.json().catch(() => null); throw new Error(e?.detail && typeof e.detail === 'string' ? e.detail : 'The voice server stopped answering. Start it again with start.ps1.'); }
      const m = await r.json(); meta = m; bytes = await (await fetch(m.url)).arrayBuffer();
    }
    const buf = await cx.decodeAudioData(bytes), d = buf.getChannelData(0), h = buf.sampleRate / 100, n = Math.floor(d.length / h), env = new Float32Array(n);
    let top = 0; for (let i = 0; i < n; i++) { let s = 0; const a = Math.floor(i * h), b = Math.floor((i + 1) * h); for (let k = a; k < b; k++) s += d[k] * d[k]; env[i] = Math.sqrt(s / (b - a)); if (env[i] > top) top = env[i]; }
    for (let i = 0; i < n; i++) env[i] = Math.min(1, Math.pow(env[i] / (top * 0.8 + 1e-6), 0.75));
    if (!meta.vis.length) {                                    // no server: read the mouth off the loudness
      let last = ''; for (let i = 0; i < n; i += 6) { const e = env[i], v = e < 0.12 ? 'sil' : e < 0.35 ? 'E' : e < 0.7 ? ['O', 'I', 'E'][(i / 6) % 3 | 0] : 'aa'; if (v !== last) meta.vis.push([i / 100, last = v]); }
    }
    const marks = tags.map(g => {
      if (!g.at) return { t: 0, id: g.id };
      const w = meta.words.find(w => w[1] >= g.at - 1);
      return { t: Math.max(0, (w ? w[0] : buf.duration * g.at / text.length) - 0.18), id: g.id };       // faces change just before the words do
    });
    return { buf, dur: buf.duration, ...meta, env, text, marks };
  }

  play(c: Clip): Promise<void> {
    this.stop(); const cx = this.audio(), s = cx.createBufferSource(); s.buffer = c.buf; s.connect(this.dry); s.connect(this.wet);
    this.clip = c; this.src = s; this.mark = this.beat = 0; this.started = cx.currentTime + 0.05; s.start(this.started);
    return new Promise(r => { this.done = r; });
  }
  stop() { const s = this.src; this.src = null; this.clip = null; if (s) { try { s.stop(); } catch { /* already over */ } } const d = this.done; this.done = null; d?.(); }
  get time() { return this.cx && this.clip ? this.cx.currentTime - this.started : -1; }
  get playing() { return !!this.clip; }

  frame(): SpeechFrame {
    const c = this.clip; if (!c) return { on: false, viseme: 'sil', level: 0, beat: 0 };
    const t = this.time + 0.045;                               // lips lead the sound slightly, like real ones
    if (t > c.dur + 0.1) { this.stop(); this.onEnd(); return { on: false, viseme: 'sil', level: 0, beat: 0 }; }
    while (this.mark < c.marks.length && t >= c.marks[this.mark].t) this.onMark(c.marks[this.mark++].id);
    let v = 'sil'; for (let i = c.vis.length - 1; i >= 0; i--) if (c.vis[i][0] <= t) { v = c.vis[i][1]; break; }
    let b = 0; while (this.beat < c.beats.length && t >= c.beats[this.beat][0]) b = c.beats[this.beat++][1];
    const level = c.env[Math.max(0, Math.min(c.env.length - 1, Math.floor(t * 100)))] ?? 0;
    return { on: true, viseme: v, level: t < 0 ? 0 : level, beat: b };
  }
  /** characters already spoken, for captions */
  get spoken() { const c = this.clip; if (!c) return 0; const t = this.time + 0.08; let n = 0; for (const w of c.words) if (w[0] <= t) n = w[1] + w[2]; return c.words.length ? n : Math.floor(c.text.length * Math.min(1, t / c.dur)); }
}
