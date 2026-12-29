// The flat picture of a face that both renderers read. One Float32Array, so it
// can go to a shader uniform, into WASM memory, or over WiFi in ~150 bytes.
export const NF = 106;
export const NS = 24;
export const SS = 10;

export const G = {
  time: 0, bgA: 1, bgB: 4, ink: 7, ink2: 10, acc: 13, look: 16, glow: 17,
  pat: 22, patAmt: 23, patPh: 24, glitch: 25, env: 26, prog: 27,
  cheeks: 28, cheekY: 29, cheekX: 30, flash: 31,
} as const;
export const EL = 32, ER = 54, MO = 76, BL = 90, BR = 98;
/** eye slots: x y w h cos sin round shapeA shapeB mix lidT lidTslope lidB lidBcurve pupX pupY pupR spin hollow bright */
export const E = { x: 0, y: 1, w: 2, h: 3, c: 4, s: 5, rnd: 6, a: 7, b: 8, mix: 9, lt: 10, lts: 11, lb: 12, lbc: 13, px: 14, py: 15, pr: 16, spin: 17, hollow: 18, br: 19 } as const;
export const M = { x: 0, y: 1, w: 2, open: 3, curve: 4, skew: 5, thick: 6, teeth: 8, tongue: 9, wave: 10, waveph: 11, alpha: 12, bias: 13 } as const;

export const LOOK = { lumen: 0, cartoon: 1, dots: 2, gel: 3, wire: 4, ember: 5 } as const;
export const SHAPE = { box: 0, heart: 1, star: 2, spiral: 3, cross: 4, tick: 5, arc: 6, spinner: 7, bars: 8, lens: 9 } as const;
export const SPRITE = { dot: 1, heart: 2, twinkle: 3, drop: 4, zed: 5, what: 6, bang: 7, ring: 8, note: 9, streak: 10 } as const;
export const PATTERN = { none: 0, rain: 1, radar: 2, ripples: 3, rays: 4, progress: 5 } as const;

export type RGB = [number, number, number];
export const hex = (h: string): RGB => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255) as RGB;

export interface Frame { f: Float32Array; s: Float32Array }
export const newFrame = (): Frame => ({ f: new Float32Array(NF), s: new Float32Array(NS * SS) });

/** Bytes this frame would cost on the wire: a byte per changing slot, eight per live sprite. */
export function packetBytes(fr: Frame) {
  let n = 0;
  for (let i = 0; i < NS; i++) if (fr.s[i * SS] > 0.5) n++;
  return 28 + NF + n * 8;
}
