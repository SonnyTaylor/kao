import { hex, SHAPE as SH, SPRITE as SP, PATTERN as PT, type RGB } from './frame';

/**
 * Expressions are choreography, not still pictures. Each has
 *   pose   where every part wants to be (relative to the character's own build)
 *   enter  a short additive performance played on arrival
 *   loop   what it keeps doing while it is held
 *   emit   little props thrown off along the way
 * The springs in animator.ts supply wind-up, overshoot and settle in between.
 */
export interface Eye {
  w?: number; h?: number;           // multiples of the character's eye
  dx?: number; dy?: number; rot?: number;
  shape?: number; size?: number;    // icon shapes are sized evenly
  lid?: number; slope?: number;     // upper lid cover, + slope = inner end down
  cheek?: number; arch?: number;    // lower lid push, and how much it arches
  px?: number; py?: number; pupil?: number;
}
export interface Pose extends Eye {
  L?: Eye; R?: Eye;
  gap?: number;
  mx?: number; my?: number; mw?: number; open?: number; smile?: number; skew?: number; wave?: number; teeth?: number; tongue?: number; mouth?: number; round?: number;
  brow?: number; browUp?: number; browTilt?: number; browBend?: number; browL?: number; browR?: number;
  cheeks?: number;
  yaw?: number; pitch?: number; roll?: number; scale?: number; fy?: number;
  pattern?: number; amount?: number; glitch?: number; dim?: number;
}
export interface Body { pan?: number; tilt?: number; lean?: number; lift?: number; roll?: number }
export type Live = Record<string, number>;
export interface Emit { every: number; make: (n: number, rnd: () => number) => Particle; first?: number; max?: number }
export interface Particle { type: number; x: number; y: number; vx?: number; vy?: number; ay?: number; size: number; rot?: number; vr?: number; life: number; col?: RGB; sway?: number; pop?: boolean; grow?: number }
export interface Expression {
  id: string; name: string; group: 'Feelings' | 'Reactions' | 'Working' | 'Showing off';
  pose: Pose; body?: Body; tint?: { ink: RGB; bg: RGB };
  enter?: (u: number, p: Live) => void;
  loop?: (t: number, p: Live, env: number) => void;
  emit?: Emit[]; spin?: number; speed?: number;
  gaze?: number;                    // 0 locks the idle eye movement
  blink?: number;                   // multiplier on blink rate, 0 never
  bodyLoop?: (t: number) => Body;
}

const TAU = Math.PI * 2, { sin, cos, exp, abs, max, min, floor } = Math;
const ease = (t: number) => t * t * (3 - 2 * t);
/** smooth keyframes: [[seconds, value], ...] */
export const keys = (u: number, k: [number, number][]) => {
  if (u <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) if (u < k[i][0]) {
    const a = k[i - 1], b = k[i];
    return a[1] + (b[1] - a[1]) * ease((u - a[0]) / (b[0] - a[0]));
  }
  return k[k.length - 1][1];
};
const eyes = (p: Live, k: string, v: number) => { p['L' + k] += v; p['R' + k] += v; };
const eyesX = (p: Live, k: string, v: number) => { p['L' + k] *= v; p['R' + k] *= v; };
const ring = (u: number, f: number, d: number) => sin(u * TAU * f) * exp(-u * d);

const PINK = hex('#ff9fc0'), RED = hex('#ff6a55'), GREEN = hex('#8dffa8'), GOLD = hex('#ffd76a'), ICE = hex('#8fd0ff'), WHITE = hex('#ffffff');

export const EXPRESSIONS: Expression[] = [
  { id: 'neutral', name: 'Neutral', group: 'Feelings', pose: { smile: 0.55 } },
  {
    id: 'happy', name: 'Happy', group: 'Feelings',
    pose: { h: 1.02, w: 1.12, cheek: 0.44, arch: 0.62, dy: -0.02, smile: 1.5, mw: 1.4, open: 0.08, teeth: 0.55, tongue: 0.7, cheeks: 0.5, browUp: 0.05 },
    body: { tilt: 6, roll: 4, lift: 4 },
    enter: (u, p) => { const j = keys(u, [[0, 0], [0.09, 0.06], [0.24, -0.1], [0.42, 0.03], [0.6, 0]]); p.fy += j; p.scale *= 1 - j * 0.7; },
    loop: (t, p) => { p.roll += sin(t * TAU * 0.55) * 0.035; p.fy += -abs(sin(t * TAU * 0.55)) * 0.02; },
    bodyLoop: t => ({ roll: sin(t * TAU * 0.55) * 4 }),
  },
  {
    id: 'joy', name: 'Laughing', group: 'Feelings',
    pose: { shape: SH.arc, size: 1.12, dy: -0.04, smile: 1.7, mw: 1.75, open: 0.21, tongue: 0.8, teeth: 0.5, cheeks: 0.8 },
    body: { tilt: 14, lift: 8 },
    loop: (t, p) => { const b = (t % 2.6), k = exp(-b * 1.1), s = abs(sin(b * TAU * 2.4)); p.fy -= s * 0.075 * k; p.mo *= 0.72 + 0.4 * s * k + 0.1; p.scale *= 1 + s * 0.03 * k; p.roll += sin(b * TAU * 1.2) * 0.05 * k; eyesX(p, 'h', 1 - 0.16 * s * k); },
    bodyLoop: t => { const b = t % 2.6; return { tilt: abs(sin(b * TAU * 2.4)) * 7 * exp(-b * 1.1) }; },
    emit: [{ every: 0.5, make: (n, r) => ({ type: SP.twinkle, x: (n % 2 ? 1 : -1) * (0.85 + r() * 0.3), y: -0.6 + r() * 0.7, size: 0.09 + r() * 0.05, life: 0.7, vr: 2, pop: true, col: GOLD }) }],
    blink: 0,
  },
  {
    id: 'love', name: 'In love', group: 'Feelings', tint: { ink: PINK, bg: hex('#4a1030') },
    pose: { shape: SH.heart, size: 1.35, smile: 1.4, mw: 1.25, open: 0.08, teeth: 0.4, tongue: 0.7, cheeks: 1, dy: -0.02 },
    body: { tilt: 8, lean: 8 },
    enter: (u, p) => { eyesX(p, 'w', keys(u, [[0, 1], [0.16, 0.5], [0.3, 1.32], [0.46, 0.94], [0.6, 1]])); eyesX(p, 'h', keys(u, [[0, 1], [0.12, 0.3], [0.3, 1.36], [0.46, 0.94], [0.6, 1]])); },
    loop: (t, p) => { const b = t % 0.95, k = exp(-b * 9) + 0.75 * exp(-max(0, b - 0.2) * 9) * (b > 0.2 ? 1 : 0); eyesX(p, 'w', 1 + 0.15 * k); eyesX(p, 'h', 1 + 0.15 * k); p.roll += sin(t * 1.7) * 0.04; },
    emit: [{ every: 0.38, make: (n, r) => ({ type: SP.heart, x: (r() - 0.5) * 2.2, y: 1.12, vy: -0.55 - r() * 0.3, sway: 0.12, size: 0.05 + r() * 0.06, rot: (r() - 0.5) * 0.5, life: 3.2, col: n % 3 ? PINK : hex('#ff5f8f') }) }],
    blink: 0, bodyLoop: t => ({ roll: sin(t * 1.7) * 6 }),
  },
  {
    id: 'sad', name: 'Sad', group: 'Feelings', speed: 0.55, tint: { ink: ICE, bg: hex('#0d2036') },
    pose: { h: 0.92, lid: 0.26, slope: -0.42, dy: 0.06, smile: -1.1, mw: 0.95, brow: 0.9, browTilt: -0.36, browUp: -0.01, py: 0.05, pitch: 0.35, my: 0.03 },
    body: { tilt: -14, lean: -6 },
    loop: (t, p) => { const q = max(0, sin(t * 0.9) - 0.5) * 2; p.mx += sin(t * 31) * 0.007 * q; p.mc += sin(t * 27) * 0.012 * q; p.fy += sin(t * 0.9) * 0.02; },
    gaze: 0.35, blink: 0.7,
  },
  {
    id: 'cry', name: 'Crying', group: 'Feelings', tint: { ink: ICE, bg: hex('#0d2036') },
    pose: { h: 0.7, w: 1.1, cheek: 0.5, arch: 0.75, slope: -0.4, lid: 0.12, smile: -1.15, mw: 1.35, open: 0.17, tongue: 0.7, brow: 0.9, browTilt: -0.45, dy: -0.04 },
    body: { tilt: 8 },
    loop: (t, p) => { const s = sin(t * TAU * 3.1); p.fy += s * 0.016; p.mw *= 1 + s * 0.05; p.wv += 0.006; p.wph = t * 16; p.pitch -= 0.15 * abs(sin(t * 1.3)); },
    emit: [-1, 1].map(sd => ({ every: 0.16, make: (_: number, r: () => number) => ({ type: SP.drop, x: sd * (0.5 + r() * 0.12), y: 0.02, vx: sd * (0.35 + r() * 0.25), vy: -0.55, ay: 3.2, size: 0.05 + r() * 0.03, life: 1.1, col: hex('#bfe6ff') }) })),
    blink: 0, gaze: 0, bodyLoop: t => ({ tilt: sin(t * TAU * 3.1) * 2 }),
  },
  {
    id: 'angry', name: 'Angry', group: 'Feelings', speed: 1.35, tint: { ink: RED, bg: hex('#471009') },
    pose: { h: 0.86, w: 1.12, lid: 0.36, slope: 0.62, gap: 0.92, smile: -0.9, mw: 1.15, brow: 1, browTilt: 0.42, browUp: -0.1, scale: 1.06, py: 0.02, pupil: 0.8 },
    body: { tilt: -6, lean: 14 },
    enter: (u, p) => { p.scale *= keys(u, [[0, 1], [0.13, 0.86], [0.24, 1.16], [0.42, 1]]); p.flash += keys(u, [[0, 0], [0.2, 0], [0.24, 0.35], [0.4, 0]]); },
    loop: (t, p) => { const k = 0.35 + 0.65 * max(0, sin(t * 1.9)); p.fx += sin(t * 71) * 0.011 * k; p.fy += sin(t * 57) * 0.008 * k; p.brU += 0.02 * sin(t * 1.9); },
    emit: [{ every: 0.75, make: (n, r) => ({ type: SP.dot, x: (n % 2 ? 1 : -1) * 1.02, y: -0.5, vx: (n % 2 ? 1 : -1) * 0.3, vy: -0.45, size: 0.06, grow: 1.9, life: 0.7, col: hex('#ffb3a4') }) }],
    gaze: 0.2, blink: 0.4,
  },
  {
    id: 'scared', name: 'Scared', group: 'Feelings', speed: 1.5,
    pose: { h: 1.22, w: 1.02, pupil: 0.5, dy: -0.03, smile: -0.4, wave: 0.035, mw: 1.3, brow: 0.9, browTilt: -0.4, browUp: 0.1, scale: 0.86, gap: 0.92, fy: 0.08 },
    body: { lean: -16, tilt: -4 },
    loop: (t, p) => { p.fx += sin(t * 83) * 0.012; p.fy += sin(t * 67) * 0.007; p.wph = t * 21; const g = floor(t / 0.55); p.yaw += (g % 3 - 1) * 0.35; },
    emit: [{ every: 0.9, make: (n, r) => ({ type: SP.drop, x: n % 2 ? 0.98 : -0.98, y: -0.55, vy: 0.12, ay: 0.8, size: 0.075, life: 0.9, pop: true, col: hex('#bfe6ff') }) }],
    gaze: 0, blink: 2, bodyLoop: t => ({ pan: sin(t * 47) * 1.2 }),
  },
  {
    id: 'shy', name: 'Shy', group: 'Feelings', speed: 0.8,
    pose: { h: 0.8, cheek: 0.2, arch: 0.4, lid: 0.12, smile: 0.7, wave: 0.02, mw: 0.7, cheeks: 1.3, yaw: 0.55, pitch: 0.35, roll: 0.09, px: 0.06, py: 0.04, brow: 0.6, browTilt: -0.24 },
    body: { pan: 26, tilt: -10, roll: 6 },
    loop: (t, p) => { const peek = keys(t % 3.4, [[0, 0], [1.5, 0], [1.75, 1], [2.3, 1], [2.55, 0], [3.4, 0]]); p.yaw -= peek * 0.7; p.pitch -= peek * 0.3; eyesX(p, 'h', 1 + peek * 0.18); p.wph = t * 5; },
    gaze: 0.1, bodyLoop: t => ({ pan: -keys(t % 3.4, [[0, 0], [1.5, 0], [1.75, 1], [2.3, 1], [2.55, 0], [3.4, 0]]) * 12 }),
  },

  {
    id: 'surprised', name: 'Surprised', group: 'Reactions', speed: 1.7,
    pose: { h: 1.18, w: 1.42, pupil: 0.62, dy: -0.05, gap: 1.06, open: 0.15, mw: 0.52, round: 1, smile: 0, my: 0.03, brow: 0.8, browUp: 0.17, browBend: 0.05 },
    body: { lean: -14, tilt: 12, lift: 10 },
    enter: (u, p) => { const k = keys(u, [[0, 1], [0.1, 0.35], [0.2, 1.28], [0.34, 0.95], [0.5, 1]]); eyesX(p, 'w', k); eyesX(p, 'h', k); p.fy += keys(u, [[0, 0], [0.1, 0.07], [0.22, -0.12], [0.5, 0]]); p.mo *= keys(u, [[0, 0], [0.12, 0], [0.26, 1.5], [0.42, 1]]); },
    emit: [{ every: 99, first: 0.12, make: () => ({ type: SP.ring, x: 0, y: 0, size: 0.3, grow: 4.6, life: 0.55, col: WHITE }) }],
    gaze: 0.15, blink: 0.25,
  },
  {
    id: 'curious', name: 'Curious', group: 'Reactions',
    pose: { roll: -0.13, L: { h: 0.86, w: 0.94, lid: 0.12 }, R: { h: 1.2, w: 1.14, dy: -0.03 }, py: -0.05, px: 0.05, mw: 0.62, smile: 0.4, mx: 0.05, brow: 0.8, browL: -0.03, browR: 0.12, browBend: 0.03 },
    body: { roll: -13, pan: 12, tilt: 6, lean: 8 },
    loop: (t, p) => { const s = keys(t % 4.4, [[0, 0], [1.6, 0], [1.85, 1], [3.6, 1], [3.9, 0]]); p.roll += s * 0.25; p.yaw += s * 0.5 - 0.2; const a = 1 - s * 0.24, b = 1 - s * 0.24; p.Rh *= a; p.Rw *= 1 - s * 0.12; p.Lh /= b; p.Lw *= 1 + s * 0.12; },
    emit: [{ every: 2.2, first: 0.35, make: (n) => ({ type: SP.what, x: n % 2 ? -0.95 : 0.95, y: -0.55, vy: -0.12, size: 0.15, rot: n % 2 ? -0.2 : 0.2, life: 1.3, pop: true, col: GOLD }) }],
    bodyLoop: t => ({ roll: keys(t % 4.4, [[0, 0], [1.6, 0], [1.85, 1], [3.6, 1], [3.9, 0]]) * 24, pan: keys(t % 4.4, [[0, 0], [1.6, 0], [1.85, 1], [3.6, 1], [3.9, 0]]) * -22 }),
  },
  {
    id: 'wink', name: 'Wink', group: 'Reactions', speed: 1.3,
    pose: { smile: 1.3, mw: 1.3, skew: -0.14, mx: 0.04, roll: 0.09, L: { h: 1.08, w: 1.06 }, R: { cheek: 0.5, arch: 0.5, lid: 0.3, w: 1.14 }, cheeks: 0.5, brow: 0.5, browL: 0.09, browR: -0.05 },
    body: { roll: 10, tilt: 6 },
    enter: (u, p) => { p.Rh *= keys(u, [[0, 1], [0.1, 1.25], [0.2, 0.6], [0.34, 1]]); },
    emit: [{ every: 99, first: 0.2, make: () => ({ type: SP.twinkle, x: 0.86, y: -0.42, size: 0.2, vr: 3, life: 0.7, pop: true, col: WHITE }) }],
    blink: 0,
  },
  {
    id: 'smug', name: 'Smug', group: 'Reactions', speed: 0.75,
    pose: { lid: 0.42, w: 1.12, slope: 0.08, cheek: 0.12, arch: 0.3, smile: 1.1, skew: -0.26, mx: 0.08, mw: 1.15, px: 0.07, yaw: -0.25, roll: 0.05, pitch: -0.25, brow: 0.9, browL: -0.06, browR: 0.1 },
    body: { tilt: 14, pan: -14, roll: 5 },
    loop: (t, p) => { const b = keys(t % 3, [[0, 0], [1.2, 0], [1.35, 1], [1.5, 0], [1.65, 1], [1.8, 0]]); p.brR += b * 0.07; p.ms -= b * 0.05; },
    gaze: 0.3, blink: 0.5,
  },
  {
    id: 'skeptical', name: 'Skeptical', group: 'Reactions', speed: 0.8,
    pose: { L: { lid: 0.46, slope: 0.12, cheek: 0.14 }, R: { lid: 0.1, h: 1.04 }, smile: -0.45, skew: 0.1, mx: -0.05, mw: 0.85, brow: 1, browL: -0.08, browR: 0.12, browTilt: 0.12, px: -0.05, roll: 0.05 },
    body: { lean: -8, roll: 6, pan: 8 }, gaze: 0.2, blink: 0.4,
    loop: (t, p) => { p.Llt += 0.05 * sin(t * 1.4); p.mx += 0.025 * sin(t * 1.4); },
  },
  {
    id: 'starstruck', name: 'Starstruck', group: 'Reactions', tint: { ink: GOLD, bg: hex('#3a2208') },
    pose: { shape: SH.star, size: 1.5, smile: 1.5, mw: 1.35, open: 0.16, teeth: 0.45, tongue: 0.7, cheeks: 0.8, pattern: PT.rays, amount: 0.12, dy: -0.03 },
    body: { tilt: 14, lift: 12 },
    enter: (u, p) => { const k = keys(u, [[0, 1], [0.14, 0.2], [0.32, 1.4], [0.48, 0.92], [0.62, 1]]); eyesX(p, 'w', k); eyesX(p, 'h', k); eyes(p, 'rot', keys(u, [[0, 0], [0.14, -1.6], [0.5, 0]])); },
    loop: (t, p) => { eyes(p, 'rot', sin(t * 3) * 0.13); const s = 1 + 0.06 * sin(t * 9); eyesX(p, 'w', s); eyesX(p, 'h', s); p.fy -= abs(sin(t * 4.5)) * 0.035; },
    emit: [{ every: 0.22, make: (_, r) => ({ type: SP.twinkle, x: (r() - 0.5) * 2.4, y: (r() - 0.5) * 1.8, size: 0.05 + r() * 0.09, life: 0.6, vr: 3, pop: true, col: WHITE }) }],
    blink: 0,
  },
  {
    id: 'dizzy', name: 'Dizzy', group: 'Reactions', spin: -7,
    pose: { shape: SH.spiral, size: 1.35, wave: 0.05, mw: 1.5, smile: -0.1 },
    loop: (t, p) => { p.roll += sin(t * 2.3) * 0.15; p.fx += cos(t * 2.3) * 0.06; p.fy += sin(t * 4.6) * 0.03; p.wph = t * 7; },
    emit: [{ every: 0.3, make: (n) => ({ type: SP.twinkle, x: cos(n * 1.1) * 0.95, y: -0.72 + sin(n * 1.1) * 0.16, size: 0.085, life: 0.7, pop: true, vr: 2, col: GOLD }) }],
    blink: 0, gaze: 0, bodyLoop: t => ({ roll: sin(t * 2.3) * 15, pan: cos(t * 2.3) * 12, tilt: sin(t * 4.6) * 6 }),
  },
  {
    id: 'sneeze', name: 'Sneeze', group: 'Reactions', speed: 1.4,
    pose: { smile: 0.2, mw: 0.8 },
    loop: (t0, p) => {
      const t = min(t0, 3.2);
      const a = keys(t, [[0, 0], [0.35, 0.45], [0.6, 0.35], [0.95, 0.75], [1.15, 0.65], [1.5, 1], [1.62, 1], [1.7, 0]]);      // ah... ah...
      const c = keys(t, [[1.62, 0], [1.7, 1], [1.95, 0.85], [2.3, 0]]);                                                      // CHOO
      eyes(p, 'lt', a * 0.42 + c * 0.6); eyes(p, 'lb', a * 0.1 + c * 0.34); p.mo += a * 0.12 + c * 0.17; p.mw *= 1 - a * 0.25 + c * 0.8;
      p.pitch -= a * 0.75; p.pitch += c * 1.1; p.fy += -a * 0.1 + c * 0.16; p.scale *= 1 - a * 0.07 + c * 0.2; p.fx += sin(t * 60) * 0.02 * c; p.brU += a * 0.12;
    },
    emit: [{ every: 0.012, first: 1.68, max: 14, make: (_, r) => ({ type: SP.dot, x: (r() - 0.5) * 0.3, y: 0.5, vx: (r() - 0.5) * 3.4, vy: 0.5 + r() * 1.2, ay: 1.5, size: 0.02 + r() * 0.035, life: 0.6, col: WHITE }) }],
    blink: 0, gaze: 0, bodyLoop: t => ({ tilt: keys(t, [[0, 0], [1.5, 24], [1.62, 24], [1.72, -26], [2.1, -18], [2.6, 0]]), lean: keys(t, [[0, 0], [1.6, -14], [1.72, 26], [2.4, 0]]) }),
  },

  {
    id: 'listening', name: 'Listening', group: 'Working',
    pose: { h: 1.1, w: 1.06, dy: -0.02, smile: 0.35, mw: 0.6, brow: 0.6, browUp: 0.09, roll: 0.07, pattern: PT.ripples, amount: 0.16 },
    body: { lean: 14, roll: 9, tilt: 4 },
    loop: (t, p) => { p.pph = -t * 0.8; const n = keys(t % 3.1, [[0, 0], [1.9, 0], [2.05, 1], [2.2, 0], [2.35, 0.7], [2.55, 0]]); p.fy += n * 0.05; },
    gaze: 0.25, blink: 0.7,
  },
  {
    id: 'thinking', name: 'Thinking', group: 'Working', speed: 0.8,
    pose: { lid: 0.16, h: 0.94, px: 0.07, py: -0.08, yaw: 0.4, pitch: -0.4, mw: 0.6, smile: -0.1, skew: -0.12, mx: 0.07, brow: 0.8, browL: 0.02, browR: 0.1, roll: 0.05 },
    body: { pan: 16, tilt: 16, roll: 6 },
    loop: (t, p) => { const s = keys(t % 5, [[0, 0], [2.1, 0], [2.4, 1], [4.6, 1], [4.9, 0]]); p.yaw -= s * 0.8; p.mx -= s * 0.12; p.ms += s * 0.22; p.fy += sin(t * 1.1) * 0.012; },
    emit: [{ every: 0.36, make: (n) => ({ type: SP.dot, x: 0.78 + (n % 3) * 0.17, y: -0.72 - (n % 3) * 0.05, size: 0.045 + (n % 3) * 0.012, life: 1.0, pop: true }) }],
    gaze: 0.2, blink: 0.8, bodyLoop: t => ({ pan: -keys(t % 5, [[0, 0], [2.1, 0], [2.4, 1], [4.6, 1], [4.9, 0]]) * 30 }),
  },
  {
    id: 'focus', name: 'Focused', group: 'Working',
    pose: { lid: 0.3, cheek: 0.24, w: 1.1, slope: 0.18, gap: 0.94, smile: 0, mw: 0.6, brow: 0.8, browTilt: 0.16, browUp: -0.06, scale: 1.05 },
    body: { lean: 16, tilt: -6 },
    loop: (t, p) => { p.yaw += (((t * 0.62) % 1) - 0.5) * 0.7; },   // reading a line, then snapping back
    gaze: 0, blink: 0.4,
  },
  {
    id: 'loading', name: 'Loading', group: 'Working', spin: 5,
    pose: { shape: SH.spinner, size: 1.15, mw: 0.9, smile: 0, pattern: PT.progress, amount: 0.7 },
    loop: (t, p) => { const c = t % 7; p.prog = min(1, ease(min(1, c / 5.6)) + 0.02 * sin(c * 9)); p.spinK = 1 + 0.8 * sin(t * 2.6); },
    blink: 0, gaze: 0,
  },
  {
    id: 'scan', name: 'Searching', group: 'Working',
    pose: { h: 0.42, w: 1.1, smile: 0, mw: 0.7, pattern: PT.radar, amount: 0.55 },
    loop: (t, p) => { p.pph = t * 2.4; p.yaw += cos(t * 2.4) * 0.7; p.pitch += sin(t * 2.4) * 0.35; },
    emit: [{ every: 1.4, make: (_, r) => ({ type: SP.dot, x: (r() - 0.5) * 1.9, y: (r() - 0.5) * 1.5, size: 0.035, life: 1.2, pop: true, col: WHITE }) }],
    blink: 0, gaze: 0, bodyLoop: t => ({ pan: sin(t * 0.8) * 55 }),
  },
  {
    id: 'success', name: 'Nailed it', group: 'Working', tint: { ink: GREEN, bg: hex('#0b3a20') }, speed: 1.2,
    pose: { shape: SH.tick, size: 1.25, smile: 1.6, mw: 1.5, open: 0.12, teeth: 0.45, tongue: 0.6, pattern: PT.rays, amount: 0.1, cheeks: 0.4 },
    body: { tilt: 16, lift: 12 },
    enter: (u, p) => { p.flash += keys(u, [[0, 0], [0.2, 0], [0.24, 0.4], [0.45, 0]]); p.fy += keys(u, [[0, 0], [0.13, 0.12], [0.3, -0.2], [0.5, 0.04], [0.66, 0]]); },
    loop: (t, p) => { p.pph = t * 0.9; p.fy += ring(t % 2, 1.6, 2.4) * 0.03; },
    emit: [{ every: 0.03, first: 0.2, max: 18, make: (n, r) => ({ type: n % 3 ? SP.streak : SP.dot, x: (r() - 0.5) * 0.5, y: 0.1, vx: (r() - 0.5) * 3.2, vy: -1.6 - r() * 1.6, ay: 3.4, size: 0.05, vr: (r() - 0.5) * 16, rot: r() * 6, life: 1.6, col: [GOLD, PINK, ICE, GREEN][n % 4] }) }],
    blink: 0, bodyLoop: t => ({ tilt: t < 1.2 ? abs(sin(t * 8)) * 8 : 0 }),
  },
  {
    id: 'error', name: 'Broken', group: 'Working', tint: { ink: RED, bg: hex('#3c0a10') }, speed: 1.6,
    pose: { shape: SH.cross, size: 1.2, smile: -0.9, mw: 1.1, wave: 0.02, glitch: 0.75 },
    body: { tilt: -10, roll: -6 },
    loop: (t, p) => { p.wph = t * 12; const b = hashish(floor(t * 7)); p.gl *= b > 0.45 ? 1 : 0.1; p.fx += b > 0.85 ? 0.08 : 0; },
    blink: 0, gaze: 0, bodyLoop: t => ({ pan: hashish(floor(t * 5)) > 0.8 ? 9 : 0 }),
  },
  {
    id: 'sleepy', name: 'Sleepy', group: 'Working', speed: 0.5,
    pose: { lid: 0.48, cheek: 0.06, smile: 0, mw: 0.7, pitch: 0.2, dim: 0.25, brow: 0.5, browUp: 0.04 },
    body: { tilt: -8 },
    loop: (t, p) => { const n = keys(t % 5.2, [[0, 0], [3.3, 1], [3.6, 1], [3.72, -0.5], [4.1, 0]]); p.pitch += n * 0.8; eyes(p, 'lt', n * 0.36); p.fy += n * 0.14; p.roll += n * 0.09; },
    blink: 0, gaze: 0, bodyLoop: t => ({ tilt: keys(t % 5.2, [[0, 0], [3.3, -18], [3.6, -18], [3.72, 9], [4.1, 0]]) }),
  },
  {
    id: 'yawn', name: 'Yawn', group: 'Working', speed: 0.7,
    pose: { lid: 0.3, smile: 0, mw: 0.8 },
    loop: (t0, p) => { const t = min(t0, 4.4), k = keys(t, [[0.2, 0], [1.3, 1], [2.5, 1.08], [3.2, 0]]); p.mo += k * 0.27; p.mw *= 1 + k * 0.5; eyes(p, 'lt', k * 0.28); eyes(p, 'lb', k * 0.3); eyes(p, 'y', -k * 0.05); p.my += k * 0.04; p.pitch -= k * 0.6; p.brU += k * 0.09; p.roll += k * 0.07; p.fx += k > 0.95 ? sin(t * 40) * 0.004 : 0; },
    emit: [{ every: 99, first: 2.7, make: () => ({ type: SP.drop, x: 0.68, y: -0.02, vy: 0.02, ay: 0.7, size: 0.06, life: 1.3, col: hex('#bfe6ff') }) }],
    blink: 0, gaze: 0, bodyLoop: t => ({ tilt: keys(t, [[0.2, 0], [1.3, 20], [2.5, 22], [3.2, 0]]) }),
  },
  {
    id: 'sleep', name: 'Asleep', group: 'Working', speed: 0.45,
    pose: { lid: 0.62, cheek: 0.31, arch: -0.25, w: 1.12, dy: 0.08, smile: 0.3, mw: 0.55, open: 0.012, dim: 0.5, roll: 0.07 },
    body: { tilt: -22, roll: 6 },
    loop: (t, p) => { const b = sin(t * 1.35); p.fy += b * 0.035; p.scale *= 1 + b * 0.018; p.mo += max(0, b) * 0.035; },
    emit: [{ every: 1.5, first: 0.6, make: (_, r) => ({ type: SP.zed, x: 0.55, y: -0.35, vx: 0.13, vy: -0.24, sway: 0.07, size: 0.07, grow: 2.2, rot: -0.2, life: 2.7 }) }],
    blink: 0, gaze: 0, bodyLoop: t => ({ tilt: sin(t * 1.35) * 3 }),
  },

  {
    id: 'groove', name: 'Grooving', group: 'Showing off',
    pose: { cheek: 0.4, arch: 0.55, w: 1.1, smile: 1.3, mw: 1.2, skew: -0.08 },
    loop: (t, p) => { const b = t * 2, s = sin(b * Math.PI), h = abs(sin(b * Math.PI)); p.roll += s * 0.13; p.fx += s * 0.09; p.fy += -h * 0.07; p.Lh *= 1 + s * 0.2; p.Rh *= 1 - s * 0.2; p.scale *= 1 + (1 - h) * -0.04; p.mw *= 1 + (1 - h) * 0.12; },
    emit: [{ every: 0.5, make: (n, r) => ({ type: SP.note, x: (n % 2 ? 1 : -1) * 0.9, y: 0.3, vy: -0.6, sway: 0.16, size: 0.12, life: 1.9, rot: (r() - 0.5) * 0.5, col: [GOLD, PINK, ICE][n % 3] }) }],
    blink: 0.3, gaze: 0, bodyLoop: t => ({ roll: sin(t * TAU) * 13, pan: sin(t * Math.PI) * 16, tilt: abs(sin(t * TAU)) * 9, lean: sin(t * TAU) * 5 }),
  },
  {
    id: 'equalizer', name: 'Equaliser', group: 'Showing off', spin: 6,
    pose: { shape: SH.bars, size: 1.45, smile: 0.6, mw: 1.3 },
    loop: (t, p, env) => { p.fy -= env * 0.03; }, blink: 0, gaze: 0.2,
  },
  {
    id: 'matrix', name: 'The one', group: 'Showing off', tint: { ink: GREEN, bg: hex('#04140a') },
    pose: { h: 0.55, w: 1.3, lid: 0.1, slope: 0.15, smile: 0.1, skew: -0.06, mw: 0.9, pattern: PT.rain, amount: 0.7 },
    body: { tilt: 5 }, loop: (t, p) => { p.pph = t; }, gaze: 0.2, blink: 0.3,
  },
  {
    id: 'party', name: 'Party trick', group: 'Showing off', spin: 5,
    pose: { smile: 1.4, mw: 1.4, open: 0.1, tongue: 0.7, size: 1.35, cheeks: 0.5 },
    loop: (t, p) => { p.shapeSeq = [SH.heart, SH.star, SH.spiral, SH.tick, SH.arc, SH.bars][floor(t / 0.62) % 6]; p.fy -= abs(sin(t * TAU / 1.24)) * 0.05; p.roll += sin(t * TAU / 1.24) * 0.06; p.hue = t * 0.35; },
    emit: [{ every: 0.16, make: (n, r) => ({ type: [SP.dot, SP.twinkle, SP.heart, SP.note][n % 4], x: (r() - 0.5) * 2.4, y: 1.1, vy: -1 - r(), sway: 0.1, size: 0.05 + r() * 0.05, life: 1.7, col: [GOLD, PINK, ICE, GREEN][n % 4] }) }],
    blink: 0, gaze: 0, bodyLoop: t => ({ roll: sin(t * TAU / 1.24) * 9, pan: sin(t * 2.5) * 20 }),
  },
];
function hashish(n: number) { const x = sin(n * 127.1 + 3.3) * 43758.5; return x - floor(x); }
export const exprById = (id: string) => EXPRESSIONS.find(e => e.id === id) ?? EXPRESSIONS[0];
