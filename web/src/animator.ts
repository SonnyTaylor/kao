import { G, E as EO, M, EL, ER, MO, BL, BR, NS, SS, LOOK, SHAPE, newFrame, type Frame, type RGB } from './frame';
import { CAST, type Character } from './cast';
import { exprById, keys, type Body, type Expression, type Eye, type Live, type Particle } from './expressions';

const { sin, cos, abs, max, min, exp, PI } = Math;
const clamp = (v: number, a = 0, b = 1) => max(a, min(b, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Second-order follower: f = quickness, z = damping, r = wind-up (negative leans back first). */
class Spring {
  y: number; v = 0; x: number; xs: number;
  constructor(v: number) { this.y = this.x = this.xs = v; }
  step(dt: number, f: number, z: number, r: number) {
    const prev = this.xs;
    this.xs += (this.x - this.xs) * (1 - exp(-dt * f * 9));       // rounds the step so wind-up is visible
    const xd = (this.xs - prev) / dt, w = 2 * PI * f;
    const k1 = z / (PI * f), k2 = 1 / (w * w), k3 = r * z / w;
    const k = max(k2, dt * dt / 2 + dt * k1 / 2, dt * k1);
    this.y += dt * this.v;
    this.v += dt * (this.xs + k3 * xd - this.y - k1 * this.v) / k;
    return this.y;
  }
}

/** Mouth shapes for speech: how open, how wide, teeth, tongue. */
export const VISEME: Record<string, [number, number, number, number]> = {
  sil: [0, 1, 0, 0], PP: [0, 0.94, 0, 0], FF: [0.12, 1.02, 0.9, 0], TH: [0.28, 0.98, 0.5, 0.9], DD: [0.26, 0.98, 0.5, 0.6],
  kk: [0.34, 1, 0.2, 0.3], CH: [0.24, 0.66, 0.9, 0], SS: [0.15, 1.12, 1, 0], RR: [0.3, 0.7, 0.1, 0.3],
  aa: [1, 0.98, 0.35, 0.75], E: [0.66, 1.18, 0.5, 0.6], I: [0.36, 1.28, 0.7, 0.4], O: [0.76, 0.66, 0, 0.5], U: [0.36, 0.48, 0, 0.1],
};
export interface SpeechFrame { on: boolean; viseme: string; level: number; beat: number }
const QUIET: SpeechFrame = { on: false, viseme: 'sil', level: 0, beat: 0 };

interface Live2 { p: Particle; x: number; y: number; vy: number; t: number; seed: number }
const DELAY: Record<string, number> = { b: 0, L: 0.045, R: 0.06, c: 0.11, m: 0.1 };   // brows lead, eyes follow, mouth lands last

export class Animator {
  ch: Character = CAST[0];
  ex: Expression = exprById('neutral');
  frame: Frame = newFrame();
  body: Required<Body> = { pan: 0, tilt: 0, lean: 0, lift: 0, roll: 0 };
  t = 0; since = 0;
  gaze: { x: number; y: number } | null = null;     // someone to look at, -1..1
  speech = QUIET;
  round = false;                                    // keep props inside a circular panel
  alive = 1;                                        // 0..1, power
  private sp: Record<string, Spring> = {};
  private queue: { at: number; k: string; v: number }[] = [];
  private shape = { a: 0, b: 0, m: 1 };
  private spin = 0;
  private blinkAt = 2; private blinkT = 9; private twice = false;
  private look = { x: 0, y: 0, next: 1 };
  private col: Record<string, RGB> = {};
  private parts: Live2[] = [];
  private emitted: number[] = [];
  private level = 0; private bob = 0; private energy = 0;
  private hitT = 9; private seed = 7;
  private wipe = 9; private nextCh: Character | null = null;

  constructor() { this.applyPose(true); this.colours(true); }
  private rnd = () => { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; };

  /** Swap character behind a blink: eyes shut, everything changes, eyes open. */
  setCharacter(ch: Character, now = false) {
    if (now) { this.ch = ch; this.nextCh = null; this.applyPose(true); this.colours(true); this.parts = []; return; }
    if (ch === this.ch && !this.nextCh) return;
    this.nextCh = ch; this.wipe = 0;
  }
  get character() { return this.nextCh ?? this.ch; }

  setExpression(id: string) {
    const ex = exprById(id);
    if (ex === this.ex) { this.since = 0; this.emitted = []; return; }
    this.ex = ex; this.since = 0; this.emitted = []; this.hitT = 0;
    this.applyPose(false);
    this.blinkAt = max(this.blinkAt, this.t + 0.9);
  }
  blink() { this.blinkT = 0; }

  private morphTo(s: number) {
    if (this.shape.b === s) return;
    this.shape.a = this.shape.m > 0.5 ? this.shape.b : this.shape.a;
    this.shape.b = s; this.shape.m = 0;
  }

  private applyPose(snap: boolean) {
    const { face: f, look } = this.ch, p = this.ex.pose, T: Live = {};
    const one = look === LOOK.ember;
    const icon = p.shape ?? 0;
    for (const sd of ['L', 'R'] as const) {
      const e: Eye = { ...p, ...(p[sd] ?? {}) } as Eye, s = sd === 'L' ? -1 : 1;
      let w = f.w * (e.w ?? 1), h = f.h * (e.h ?? 1);
      if (icon && !one) w = h = max(0.19, Math.sqrt(f.w * f.h)) * (e.size ?? 1);
      T[sd + 'x'] = s * f.gap * (p.gap ?? 1) + (e.dx ?? 0);
      T[sd + 'y'] = f.y + (e.dy ?? 0);
      T[sd + 'w'] = one && s > 0 ? 0 : w;
      T[sd + 'h'] = one && s > 0 ? 0 : h;
      T[sd + 'rot'] = e.rot ?? 0;
      T[sd + 'lt'] = icon && !one ? 0 : clamp((e.lid ?? 0) + (f.lid ?? 0) * (1 - (e.lid ?? 0)) * clamp((1.16 - (e.h ?? 1)) * 6));       // wide eyes lose the droop
      T[sd + 'lts'] = -s * (e.slope ?? 0) * (one ? 0.3 : 1);
      T[sd + 'lb'] = icon && !one ? 0 : (e.cheek ?? 0) * (one ? 0.6 : 1);
      T[sd + 'lbc'] = (e.arch ?? 0);
      T[sd + 'px'] = (e.px ?? 0) * (one ? 2.5 : 1);
      T[sd + 'py'] = (e.py ?? 0);
      T[sd + 'pr'] = icon && !one ? 0 : (f.pupil ?? 0) * (e.pupil ?? 1);
      T[sd + 'hol'] = f.hollow ? (icon ? 0 : 1) : 0;
    }
    Object.assign(T, {
      mx: p.mx ?? 0, my: f.mouthY + (p.my ?? 0), mw: f.mouthW * (p.mw ?? 1), mo: (p.open ?? 0) * (0.55 + f.mouthW * 2.4),
      mc: f.curve * (p.smile ?? 0.55), ms: p.skew ?? 0, mt: f.thick, mte: p.teeth ?? 0, mto: p.tongue ?? 0.4, mwv: p.wave ?? 0,
      ma: one ? 0 : p.mouth ?? 1, mr: p.round ?? 0,
      brA: one ? 0 : max(f.brow, p.brow ?? 0), brU: p.browUp ?? 0, brL: p.browL ?? 0, brR: p.browR ?? 0, brT: p.browTilt ?? 0, brB: 0.03 + (p.browBend ?? 0),
      ck: (f.cheeks ?? 0) + (look === LOOK.cartoon ? 0.35 : 0.5) * (p.cheeks ?? 0),
      fyaw: p.yaw ?? 0, fpitch: p.pitch ?? 0, froll: p.roll ?? 0, fscale: p.scale ?? 1, ffy: p.fy ?? 0,
      famt: p.amount ?? 0, fgl: p.glitch ?? 0, fdim: p.dim ?? 0,
    });
    for (const k in T) {
      if (snap || !this.sp[k]) this.sp[k] = new Spring(T[k]);
      else {
        this.queue = this.queue.filter(q => q.k !== k);
        this.queue.push({ at: this.t + (DELAY[k[0]] ?? 0), k, v: T[k] });
      }
    }
    if (snap) this.shape = { a: icon, b: icon, m: 1 }; else this.morphTo(one ? SHAPE.lens : icon);
    if (one) this.shape = { a: SHAPE.lens, b: SHAPE.lens, m: 1 };
  }

  private colours(snap: boolean, dt = 0) {
    const c = this.ch, t = this.ex.tint, mono = c.look === LOOK.cartoon || c.look === LOOK.gel || c.look === LOOK.dots;
    const tone = (a: RGB, b: RGB, k: number): RGB => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
    const want: Record<string, RGB> = { bgA: c.bgA, bgB: c.bgB, ink: c.ink, ink2: c.ink2, acc: c.acc };
    if (t) {
      const light = c.look === LOOK.cartoon;
      want.bgA = light ? tone(c.bgA, t.ink, 0.42) : c.look === LOOK.dots ? c.bgA : t.bg;
      want.bgB = light ? tone(c.bgB, t.ink, 0.6) : c.look === LOOK.dots ? c.bgB : tone(t.bg, [0, 0, 0], 0.72);
      if (!mono || c.look === LOOK.dots) { want.ink = tone(t.ink, [1, 1, 1], 0.35); want.ink2 = t.ink; }
      if (c.look === LOOK.gel) want.ink2 = t.ink;
      // coloured icons on characters whose eyes are normally ink or white
      if (this.ex.pose.shape && mono) want.ink = c.look === LOOK.gel ? tone(t.ink, [1, 1, 1], 0.2) : c.look === LOOK.cartoon ? tone(t.ink, [0.75, 0.05, 0.2], 0.62) : want.ink;
    }
    const k = snap ? 1 : 1 - exp(-dt * 7);
    for (const n in want) this.col[n] = this.col[n] ? tone(this.col[n], want[n], k) : want[n];
  }

  update(dtRaw: number) {
    const dt = clamp(dtRaw, 0.001, 0.05);
    this.t += dt; this.since += dt; this.hitT += dt;
    if (this.wipe < 2) {
      this.wipe += dt;
      if (this.nextCh && this.wipe > 0.16) { const n = this.nextCh; this.setCharacter(n, true); this.wipe = 0.17; }
    }
    const { ch, ex, t } = this, mv = ch.move, spd = ex.speed ?? 1;

    // springs
    this.queue = this.queue.filter(q => { if (t >= q.at) { this.sp[q.k].x = q.v; return false; } return true; });
    const p: Live = {};
    for (const k in this.sp) {
      const g = k[0], bend = g === 'c' ? 0.7 : 1;
      const col = k === 'ck' || k === 'famt' || k === 'fgl' || k === 'fdim' || k === 'ma' || k === 'brA' || k.endsWith('hol');
      const n = k.slice(1); const lid = n === 'lt' || n === 'lb' || n === 'pr';
      p[k] = this.sp[k].step(dt, mv.f * spd * bend * (g === 'b' ? 1.25 : g === 'm' ? 1.1 : 1), col || lid ? 1 : mv.z, col || lid ? 0 : mv.r);
    }
    // friendlier names for the choreography
    p.yaw = p.fyaw; p.pitch = p.fpitch; p.roll = p.froll; p.scale = p.fscale; p.fy = p.ffy; p.fx = 0; p.gl = p.fgl; p.wv = p.mwv; p.wph = 0;
    p.flash = 0; p.prog = 0; p.pph = t; p.spinK = 1; p.shapeSeq = -1; p.hue = -1;

    // breathing and idle drift, so it is never a still image
    const en = mv.energy;
    p.fy += sin(t * 1.7) * 0.012 * en; p.scale *= 1 + sin(t * 1.7 + 0.6) * 0.007;
    p.yaw += sin(t * 0.37) * 0.06; p.roll += sin(t * 0.29 + 2) * 0.012;

    // gaze: quick jumps with holds, or follow a target
    if (t > this.look.next) {
      const g = ex.gaze ?? 1, far = this.rnd() < 0.3;
      const nx = (this.rnd() - 0.5) * (far ? 1.7 : 0.7) * g, ny = (this.rnd() - 0.5) * (far ? 0.9 : 0.4) * g;
      if (abs(nx - this.look.x) > 0.7 && this.rnd() < 0.6 && ex.blink !== 0) this.blink();   // big looks hide behind a blink
      this.look.x = nx; this.look.y = ny; this.look.next = t + 0.5 + this.rnd() * (far ? 1.1 : 2.6);
    }
    const gx = this.gaze ? this.gaze.x : this.look.x, gy = this.gaze ? this.gaze.y : this.look.y;
    const eyeK = 1 - exp(-dt * 26), headK = 1 - exp(-dt * 5);
    this.gzx += (gx - this.gzx) * eyeK; this.gzy += (gy - this.gzy) * eyeK;
    this.hdx += (gx - this.hdx) * headK; this.hdy += (gy - this.hdy) * headK;
    p.yaw += this.gzx * 0.34 + this.hdx * 0.3; p.pitch += this.gzy * 0.3 + this.hdy * 0.26;
    for (const s of ['L', 'R']) { p[s + 'px'] += this.gzx * ch.face.w * 0.34; p[s + 'py'] += this.gzy * ch.face.h * 0.26; }

    ex.enter?.(this.since, p);
    ex.loop?.(max(0, this.since - 0.25), p, this.speech.level);

    // talking: the whole face is one piece of rubber, not a flapping mouth
    const sp = this.speech, vis = VISEME[sp.viseme] ?? VISEME.sil;
    const vk = 1 - exp(-dt * (vis[0] > this.vo ? 34 : 24));
    const amp = sp.on ? 0.55 + 0.6 * sp.level : 0;
    this.vo += ((sp.on ? vis[0] * amp : 0) - this.vo) * vk; this.vw += ((sp.on ? vis[1] : 1) - this.vw) * vk;
    this.vte += ((sp.on ? vis[2] : 0) - this.vte) * vk; this.vto += ((sp.on ? vis[3] : 0) - this.vto) * vk;
    this.level += (sp.level - this.level) * (1 - exp(-dt * 18));
    this.energy += ((sp.on ? sp.level : 0) - this.energy) * (1 - exp(-dt * 5));
    this.bob = this.bob * exp(-dt * 7) + (sp.on ? sp.beat * 0.9 : 0);
    const talk = this.vo, mBase = 0.12 + ch.face.mouthW * 0.62;
    p.mo += talk * mBase * (1 - clamp(p.mo * 2.2)); p.mw *= mix(1, this.vw, 0.9) * (1 + 0.3 * talk); p.mw = max(p.mw, 0.05);
    p.mte = max(p.mte, this.vte); p.mto = max(p.mto, this.vto); p.my += talk * 0.035;
    const push = this.bob * en;
    p.fy -= push * 0.05; p.scale *= 1 + push * 0.028; p.brU += push * 0.07 + this.energy * 0.03; p.roll += push * 0.045 * sin(t * 1.9);
    for (const s of ['L', 'R']) { p[s + 'h'] *= 1 + push * 0.13 - talk * 0.05; p[s + 'w'] *= 1 - push * 0.05 + talk * 0.03; p[s + 'y'] -= talk * 0.012; }

    // blinks, sometimes doubled, plus the shut-eye wipe between characters
    const rate = ex.blink ?? 1;
    if (rate > 0 && t > this.blinkAt) { this.blink(); this.twice = this.rnd() < 0.2; this.blinkAt = t + (0.6 + this.rnd() * 1.4) * mv.blink / rate; }
    if (this.twice && this.blinkT > 0.26) { this.twice = false; this.blink(); }
    this.blinkT += dt;
    let shut = keys(this.blinkT, [[0, 0], [0.065, 1], [0.1, 1], [0.24, -0.1], [0.34, 0]]);
    shut = max(shut, keys(this.wipe, [[0, 0], [0.13, 1], [0.22, 1], [0.4, -0.15], [0.55, 0]]), 1 - this.alive);
    const icon = this.shape.b !== 0 || (this.shape.a !== 0 && this.shape.m < 0.5);

    // shape morphs squash through the middle, so it reads as one thing turning into another
    if (p.shapeSeq >= 0) this.morphTo(p.shapeSeq);
    this.shape.m = min(1, this.shape.m + dt * 4.6 * spd);
    const m = smooth(this.shape.m), gulp = sin(m * PI);
    this.spin += dt * (ex.spin ?? 0) * p.spinK;

    this.colours(false, dt);
    this.emit(dt);
    this.flatten(p, shut, icon, m, gulp);
    this.pose(p, dt);
  }
  private gzx = 0; private gzy = 0; private hdx = 0; private hdy = 0; private vo = 0; private vw = 1; private vte = 0; private vto = 0;

  private emit(dt: number) {
    this.ex.emit?.forEach((e, i) => {
      let n = this.emitted[i] ?? 0;
      while (this.since > (e.first ?? 0) + n * e.every && n < (e.max ?? 1e9) && this.parts.length < NS) {
        const q = e.make(n, this.rnd); this.parts.push({ p: q, x: q.x, y: q.y, vy: q.vy ?? 0, t: 0, seed: this.rnd() * 6 }); n++;
      }
      this.emitted[i] = n;
    });
    for (const q of this.parts) { q.t += dt; q.vy += (q.p.ay ?? 0) * dt; q.x += (q.p.vx ?? 0) * dt; q.y += q.vy * dt; }
    this.parts = this.parts.filter(q => q.t < q.p.life);
  }

  private flatten(p: Live, shut: number, icon: boolean, m: number, gulp: number) {
    const { f, s: sl } = this.frame, { ch } = this, one = ch.look === LOOK.ember;
    f.fill(0); sl.fill(0);
    const yaw = clamp(p.yaw, -1.2, 1.2), pit = clamp(p.pitch, -1.2, 1.2), sc = p.scale;
    const cr = cos(p.roll), sr = sin(p.roll), cy0 = 0.08;
    // fake turn of a rounded head: parts slide, and the far side narrows
    const place = (x: number, y: number, depth: number): [number, number] => {
      const X = (x + yaw * 0.2 * depth) * sc + p.fx, Y = (y - cy0 + pit * 0.17 * depth) * sc;
      return [X * cr - Y * sr, X * sr + Y * cr + cy0 + p.fy];
    };
    const set3 = (i: number, c: RGB, k = 1) => { f[i] = c[0] * k; f[i + 1] = c[1] * k; f[i + 2] = c[2] * k; };
    const bright = 1 - p.fdim * 0.6;
    f[G.time] = this.t % 1000;
    set3(G.bgA, this.col.bgA, bright * this.alive); set3(G.bgB, this.col.bgB, bright * this.alive);
    let ink = this.col.ink, ink2 = this.col.ink2;
    if (p.hue >= 0 && ch.look !== LOOK.cartoon) { const h = (o: number) => 0.62 + 0.38 * cos(6.283 * (p.hue + o)); ink = [h(0), h(0.33), h(0.67)]; ink2 = [h(0.12), h(0.45), h(0.79)]; }
    set3(G.ink, ink, bright); set3(G.ink2, ink2, bright); set3(G.acc, this.col.acc, bright);
    f[G.look] = ch.look; f[G.glow] = ch.glow * (1 + this.level * 0.35) * (1 - p.fdim * 0.5);
    f[G.pat] = this.ex.pose.pattern ?? this.pat; if (this.ex.pose.pattern) this.pat = this.ex.pose.pattern;
    f[G.patAmt] = clamp(p.famt) * bright; f[G.patPh] = p.pph; f[G.glitch] = clamp(p.gl); f[G.env] = this.level; f[G.prog] = p.prog;
    f[G.flash] = clamp(p.flash); f[G.cheeks] = clamp(p.ck); f[G.cheekX] = (ch.face.cheekX ?? ch.face.gap + 0.24) * sc;
    f[G.cheekY] = place(0, (ch.face.cheekY ?? ch.face.y + 0.42), 0.9)[1];

    for (const [o, k, sd] of [[EL, 'L', -1], [ER, 'R', 1]] as const) {
      const turn = 1 - 0.24 * clamp(yaw * sd, -0.35, 1);
      let w = max(0, p[k + 'w']) * sc * turn, h = max(0, p[k + 'h']) * sc * (1 - 0.1 * abs(pit));
      w *= 1 - 0.26 * gulp; h *= 1 - 0.5 * gulp;
      let lt = p[k + 'lt'], lb = p[k + 'lb'];
      if (icon && !one) { h *= max(0.09, 1 - 0.93 * max(0, shut)) * (1 - min(0, shut) * 0.8); w *= 1 + 0.1 * max(0, shut); }
      else { const c = clamp(shut); lt = mix(lt, max(lt, 0.56), c); lb = mix(lb, max(lb, 0.345), c); w *= 1 + 0.09 * c; h *= 1 - min(0, shut) * 0.7; if (c > 0) p[k + 'lbc'] *= 1 - c * 0.8; }
      if (lt + lb > 0.915 && !one) lt = max(0, 0.915 - lb);            // always leaves a lash line
      if (one) lt = lt * 0.86;
      const [x, y] = place(p[k + 'x'], p[k + 'y'], 1), a = p[k + 'rot'] * -sd + p.roll;
      const E = (n: keyof typeof EO, v: number) => { f[o + EO[n]] = v; };
      E('x', x); E('y', y); E('w', w); E('h', h); E('c', cos(a)); E('s', sin(a)); E('rnd', ch.face.rnd);
      E('a', this.shape.a); E('b', this.shape.b); E('mix', m);
      E('lt', max(0, lt)); E('lts', p[k + 'lts']); E('lb', max(0, lb)); E('lbc', p[k + 'lbc']);
      E('px', p[k + 'px'] * sc + yaw * w * 0.2); E('py', p[k + 'py'] * sc + pit * h * 0.18); E('pr', max(0, p[k + 'pr'] * sc * (one ? 1 + this.level * 1.6 : 1)));
      E('spin', this.shape.b === SHAPE.spiral || this.shape.b === SHAPE.spinner || this.shape.b === SHAPE.bars ? this.spin * (this.shape.b === SHAPE.spiral ? sd : 1) : 0);
      E('hollow', clamp(p[k + 'hol'])); E('br', bright * (this.alive < 1 ? this.alive : 1));
    }
    {
      const [x, y] = place(p.mx, p.my, 0.85), Q = (n: keyof typeof M, v: number) => { f[MO + M[n]] = v; };
      let w = p.mw * sc * (1 - 0.14 * abs(yaw)), open = max(0, p.mo) * sc;
      if (this.speech.on) open = min(open, max(w * (this.vw < 0.8 ? 0.95 : 0.6), (this.ex.pose.open ?? 0) * 0.8));
      // an open smile is a flat top lip and a full lower one, not a thin crescent
      let mc = p.mc * sc, th = p.mt * sc; { const o = clamp(open * 9) * clamp(mc * 14), flat = mc * 0.62 * o; mc -= flat; open += flat * 0.42; th *= 1 - 0.3 * clamp(open * 9); }
      if (p.mr > 0.05) w = mix(w, max(open * 0.72, 0.05), clamp(p.mr) * clamp(open * 9));
      const low = y + open * 1.75 + th; Q('x', x); Q('y', low > 0.94 ? y - (low - 0.94) : y); Q('w', max(0.03, w)); Q('open', open); Q('curve', mc); Q('skew', p.ms + Math.tan(p.roll));
      Q('thick', th); Q('teeth', clamp(p.mte)); Q('tongue', clamp(p.mto)); Q('wave', p.wv); Q('waveph', p.wph);
      Q('alpha', clamp(p.ma) * (this.alive < 1 ? this.alive * this.alive : 1)); Q('bias', clamp(p.mc * 5, -0.75, 0.75));
      // the waveform mouth: on the scope the lips are the signal
      if (ch.look === LOOK.wire) { Q('wave', p.wv + Math.min(this.level * 0.11, w * 0.26)); Q('waveph', this.t * 26); Q('open', open * 0.35); Q('w', p.mw * sc * (1 + this.level * 0.25)); }
    }
    for (const [o, k, sd] of [[BL, 'L', -1], [BR, 'R', 1]] as const) {
      const [x, y] = place(p[k + 'x'] * 1.02, ch.face.y - ch.face.browY - p.brU - p['br' + k], 1.1), a = p.brT * -sd + p.roll;
      f[o] = x; f[o + 1] = y + max(0, shut) * 0.03; f[o + 2] = ch.face.w * 0.82 * sc; f[o + 3] = ch.face.thick * 1.05 * sc; f[o + 4] = cos(a); f[o + 5] = sin(a); f[o + 6] = p.brB; f[o + 7] = clamp(p.brA) * bright;
    }
    this.parts.forEach((q, i) => {
      if (i >= NS) return;
      const o = i * SS, u = q.t / q.p.life, c = q.p.col ?? this.col.ink;
      const inn = q.p.pop ? keys(q.t, [[0, 0], [0.11, 1.25], [0.2, 1]]) : clamp(q.t * 8), out = 1 - smooth(clamp((u - 0.7) / 0.3));
      const a = (q.p.rot ?? 0) + (q.p.vr ?? 0) * q.t;
      sl[o] = q.p.type; sl[o + 1] = q.x + sin(q.t * 3 + q.seed) * (q.p.sway ?? 0); sl[o + 2] = q.y;
      sl[o + 3] = max(0.004, q.p.size * inn * (1 + ((q.p.grow ?? 1) - 1) * u)); sl[o + 4] = cos(a); sl[o + 5] = sin(a);
      if (this.round && sl[o + 3] < 0.3) { const r = Math.hypot(sl[o + 1], sl[o + 2]), lim = 0.9 - sl[o + 3]; if (r > lim) { sl[o + 1] *= lim / r; sl[o + 2] *= lim / r; } }
      const dark = ch.look === LOOK.cartoon && c[0] + c[1] + c[2] > 2.7;
      sl[o + 6] = out * (q.p.pop && !q.p.vr ? 1 : 0.95) * this.alive; sl[o + 7] = dark ? 1 : c[0]; sl[o + 8] = dark ? 1 : c[1]; sl[o + 9] = dark ? 1 : c[2];
    });
  }
  private pat = 0;

  /** where the neck wants to be, in degrees; the robot's servos do their best */
  private pose(p: Live, dt: number) {
    const b = this.ex.body ?? {}, l = this.ex.bodyLoop?.(max(0, this.since - 0.2)) ?? {}, en = this.ch.move.energy;
    const h = this.hitT, wind = keys(h, [[0, 0], [0.12, -0.35], [0.32, 1.15], [0.6, 1]]);
    const B = (k: keyof Body) => (b[k] ?? 0) * wind + (l[k] ?? 0);
    const push = this.bob * en;
    this.body = {
      pan: B('pan') + this.hdx * 24 + sin(this.t * 0.37) * 3,
      tilt: B('tilt') - this.hdy * 14 + push * 7 + sin(this.t * 1.7) * 0.8 - (1 - this.alive) * 26,
      lean: B('lean') + push * 4 + this.energy * 4, lift: B('lift') + sin(this.t * 1.7) * 0.7 - (1 - this.alive) * 30,
      roll: B('roll') + this.bob * 3 * sin(this.t * 1.9),
    };
    void dt;
  }
}
