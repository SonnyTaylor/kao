import { hex, LOOK, type RGB } from './frame';

/** A character: how it is drawn, how it is built, and how it moves. */
export interface Character {
  id: string; name: string; blurb: string;
  look: number;
  stage: string;                      // the room takes this colour
  bgA: RGB; bgB: RGB; ink: RGB; ink2: RGB; acc: RGB; glow: number;
  voice: string;
  /** proportions, in half-panel-heights */
  face: { gap: number; y: number; w: number; h: number; rnd: number; hollow?: number; lid?: number; pupil?: number; mouthY: number; mouthW: number; thick: number; curve: number; browY: number; brow: number; cheeks?: number; cheekX?: number; cheekY?: number };
  /** second-order motion: f speed, z damping (<1 bounces), r wind-up (<0 anticipates) */
  move: { f: number; z: number; r: number; energy: number; blink: number };
  led: string;
}

const c = (x: Character) => x;
export const CAST: Character[] = [
  c({
    id: 'cooper', name: 'Cooper', blurb: 'Warm, quick, a bit of a show-off',
    look: LOOK.lumen, stage: '#8fd3c4', led: '#4fe0c0',
    bgA: hex('#0f3a42'), bgB: hex('#041318'), ink: hex('#c9fff0'), ink2: hex('#3fd9bd'), acc: hex('#ff7d8e'), glow: 0.85,
    voice: 'kok-fable',
    face: { gap: 0.48, y: -0.17, w: 0.21, h: 0.3, rnd: 1, mouthY: 0.46, mouthW: 0.2, thick: 0.038, curve: 0.1, browY: 0.43, brow: 0 },
    move: { f: 3.6, z: 0.5, r: -0.9, energy: 1, blink: 3.4 },
  }),
  c({
    id: 'mochi', name: 'Mochi', blurb: 'Tiny, squishy, easily thrilled',
    look: LOOK.cartoon, stage: '#ffb9a8', led: '#ff9a8a',
    bgA: hex('#ffd9c4'), bgB: hex('#ffb59c'), ink: hex('#4a2230'), ink2: hex('#4a2230'), acc: hex('#ff6f7d'), glow: 0,
    voice: 'sam-small',
    face: { gap: 0.56, y: 0, w: 0.125, h: 0.165, rnd: 1, pupil: 0.042, mouthY: 0.2, mouthW: 0.125, thick: 0.026, curve: 0.075, browY: 0.32, brow: 0, cheeks: 0.75, cheekX: 0.8, cheekY: 0.24 },
    move: { f: 4.2, z: 0.36, r: -1.2, energy: 1.35, blink: 2.8 },
  }),
  c({
    id: 'dot', name: 'Dot', blurb: 'A scoreboard with opinions',
    look: LOOK.dots, stage: '#f4c04a', led: '#ffab1f',
    bgA: hex('#0e0a06'), bgB: hex('#0e0a06'), ink: hex('#ffb52e'), ink2: hex('#ff6a1a'), acc: hex('#ff5a36'), glow: 0.5,
    voice: 'sam-default',
    face: { gap: 0.5, y: -0.2, w: 0.22, h: 0.27, rnd: 0.45, mouthY: 0.5, mouthW: 0.3, thick: 0.045, curve: 0.13, browY: 0.45, brow: 0 },
    move: { f: 6, z: 0.8, r: 0, energy: 0.8, blink: 4 },
  }),
  c({
    id: 'vesper', name: 'Vesper', blurb: 'Glossy, unhurried, unimpressed',
    look: LOOK.gel, stage: '#bcaef0', led: '#a07bff',
    bgA: hex('#3b2a63'), bgB: hex('#150d2c'), ink: hex('#f6efff'), ink2: hex('#9a5cff'), acc: hex('#ff5f97'), glow: 0,
    voice: 'kok-nicole',
    face: { gap: 0.48, y: -0.12, w: 0.27, h: 0.3, rnd: 1, lid: 0.2, pupil: 0.165, mouthY: 0.5, mouthW: 0.17, thick: 0.03, curve: 0.07, browY: 0.46, brow: 0.9 },
    move: { f: 2.3, z: 0.72, r: -0.4, energy: 0.65, blink: 4.6 },
  }),
  c({
    id: 'scope', name: 'Scope', blurb: 'One bright line, always listening',
    look: LOOK.wire, stage: '#9cc3f2', led: '#5ab4ff',
    bgA: hex('#0a2140'), bgB: hex('#030b18'), ink: hex('#a9e1ff'), ink2: hex('#5ab4ff'), acc: hex('#ffffff'), glow: 1,
    voice: 'dt-paul',
    face: { gap: 0.48, y: -0.16, w: 0.23, h: 0.25, rnd: 1, hollow: 1, mouthY: 0.46, mouthW: 0.32, thick: 0.018, curve: 0.1, browY: 0.42, brow: 0 },
    move: { f: 4.4, z: 0.42, r: -0.5, energy: 1.1, blink: 5 },
  }),
  c({
    id: 'ember', name: 'Ember', blurb: 'Ancient, on fire, needs streaming',
    look: LOOK.ember, stage: '#f07a4e', led: '#ff4a12',
    bgA: hex('#200500'), bgB: hex('#000000'), ink: hex('#ff8a1f'), ink2: hex('#ff3d00'), acc: hex('#ffd36a'), glow: 1,
    voice: 'chi-deep',
    face: { gap: 0, y: 0.06, w: 0.8, h: 0.62, rnd: 1, pupil: 0.05, mouthY: 0.6, mouthW: 0.1, thick: 0.02, curve: 0, browY: 0.4, brow: 0 },
    move: { f: 2.6, z: 0.6, r: -0.6, energy: 0.8, blink: 7 },
  }),
];
export const byId = (id: string) => CAST.find(x => x.id === id) ?? CAST[0];
