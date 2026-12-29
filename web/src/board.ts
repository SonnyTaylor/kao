import { EL, ER, E, G, LOOK, newFrame, packetBytes, type Frame } from './frame';
import type { Device, Work } from './device';

/**
 * What the robot's panel really shows, and why.
 *
 * Measured or published: panel sizes, SPI clocks, JPEG decode rate, memory type.
 * Modelled: CPU cost of drawing (instruction counts read from the ESP32-S3 build
 * of core/face.cpp, times the work each frame actually did) and the WiFi link.
 * Sources are listed in docs/hardware.md.
 */
export interface Board { id: 'stack' | 'rig'; name: string; w: number; h: number; round: boolean; spiHz: number; psram: string; memPenalty: number; diag: number; driver: string }
export const BOARDS: Record<'stack' | 'rig', Board> = {
  stack: { id: 'stack', name: 'StackChan', w: 320, h: 240, round: false, spiHz: 40e6, psram: 'quad', memPenalty: 1.25, diag: 2.0, driver: 'ILI9342C' },
  rig: { id: 'rig', name: 'RIG-Arm', w: 240, h: 240, round: true, spiHz: 80e6, psram: 'octal', memPenalty: 1, diag: 1.09, driver: 'GC9A01' },
};
export type Mode = 'studio' | 'stream' | 'board' | 'hybrid';
export interface Link { id: string; name: string; mbps: number; lat: number; jit: number; loss: number }
export const LINKS: Link[] = [
  { id: 'great', name: 'Same room', mbps: 25, lat: 3, jit: 3, loss: 0 },
  { id: 'normal', name: 'Next room', mbps: 12, lat: 7, jit: 9, loss: 0.004 },
  { id: 'busy', name: 'Busy house', mbps: 4, lat: 18, jit: 32, loss: 0.02 },
  { id: 'bad', name: 'Far corner', mbps: 1.3, lat: 50, jit: 80, loss: 0.06 },
  { id: 'off', name: 'WiFi drops', mbps: 0, lat: 0, jit: 0, loss: 1 },
];

// cycles per unit of work on one 240 MHz LX7 core
const CYC: Partial<Record<keyof Work, number>> = { tile: 380, probe: 170, bg: 74, fill: 14, eye: 235, lerp: 70, mouth: 430, brow: 95, sprite: 125, pattern: 200, noise: 330, blend: 9 };
const CORES = 1.7;            // two cores, less the split overhead
const SPARE = 0.86;           // what WiFi, audio and servos leave over
export const drawMs = (w: Work, b: Board) => {
  let c = 90_000; for (const k in CYC) c += w[k as keyof Work] * CYC[k as keyof Work]!;
  return c * (1 + (b.memPenalty - 1) * 0.35) / 240e3 / CORES / SPARE;
};
/** esp_new_jpeg decodes 320x240 4:2:0 to RGB565 at 66.3 fps: 15.1 ms, scaled by pixels */
export const decodeMs = (b: Board, bytes: number) => (15.1 * b.w * b.h / 76800) * (0.85 + 0.15 * bytes / 9000) * b.memPenalty / SPARE;
export const pushMs = (b: Board, bytes: number) => bytes * 8 / b.spiHz * 1e3;

const LUT = new Uint32Array(65536);
for (let i = 0; i < 65536; i++) {
  const r = i >> 11, g = (i >> 5) & 63, b = i & 31;
  LUT[i] = 0xff000000 | (((b << 3) | (b >> 2)) << 16) | (((g << 2) | (g >> 4)) << 8) | ((r << 3) | (r >> 2));
}
export const to8888 = (src: Uint16Array, dst: Uint32Array) => { for (let i = 0; i < src.length; i++) dst[i] = LUT[src[i]]; };

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
function to565(d: Uint8ClampedArray, w: number, h: number) {
  const o = new Uint16Array(w * h);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const t = BAYER[(y & 3) * 4 + (x & 3)] / 16, j = i * 4;
    o[i] = (Math.min(31, d[j] * 31 / 255 + t) << 11) | (Math.min(63, d[j + 1] * 63 / 255 + t) << 5) | Math.min(31, d[j + 2] * 31 / 255 + t);
  }
  return o;
}

export interface Bar { lane: 'wifi' | 'cpu' | 'spi'; a: number; b: number; kind: string }
interface Push { a: number; b: number; px: Uint16Array; rows: [number, number, number][]; total: number; done: number; made: number }
export interface Stats { fps: number; latency: number; cpu: number; push: number; kbps: number; bytes: number; dropped: number; route: 'studio' | 'stream' | 'board'; sent: number; stale: number; work: Work | null }

export class BoardSim {
  board: Board = BOARDS.stack; mode: Mode = 'hybrid'; link: Link = LINKS[1]; quality = 0.72; streamFps = 30;
  canvas = document.createElement('canvas');
  bars: Bar[] = [];
  stats: Stats = { fps: 0, latency: 0, cpu: 0, push: 0, kbps: 0, bytes: 0, dropped: 0, route: 'board', sent: 100, stale: 0, work: null };
  private x = this.canvas.getContext('2d')!; private im!: ImageData; private out!: Uint32Array;
  private gram = new Uint16Array(0);
  private grab = document.createElement('canvas'); private gx = this.grab.getContext('2d', { willReadFrequently: true })!;
  private dec = document.createElement('canvas'); private dx = this.dec.getContext('2d', { willReadFrequently: true })!;
  private pushes: Push[] = []; private cpuFree = 0; private spiFree = 0; private linkFree = 0; private lastArrive = 0;
  private inbox: { at: number; px: Uint16Array; bytes: number; made: number }[] = [];
  private flying = 0; private nextShot = 0; private encoding = false; private epoch = 0;
  private params: { at: number; fr: Frame; made: number }[] = []; private shown: Frame = newFrame(); private lastParam = 0; private nextParam = 0;
  private lit: number[] = []; private traffic: [number, number][] = []; private heavy = 0; private fresh = true;

  constructor(private dev: Device) { this.setBoard(BOARDS.stack); }
  setBoard(b: Board) {
    this.board = b; this.epoch++;
    for (const c of [this.canvas, this.grab, this.dec]) { c.width = b.w; c.height = b.h; }
    this.im = this.x.createImageData(b.w, b.h); this.out = new Uint32Array(this.im.data.buffer); this.gram = new Uint16Array(b.w * b.h);
    this.dev.w = b.w; this.dev.h = b.h; this.dev.round = b.round; this.reset();
  }
  setMode(m: Mode) { this.mode = m; this.epoch++; this.reset(); }
  setLink(l: Link) { this.link = l; this.linkFree = this.lastArrive = 0; this.flying = 0; this.epoch++; this.inbox = []; }
  private reset() { this.pushes = []; this.inbox = []; this.params = []; this.cpuFree = this.spiFree = this.linkFree = this.lastArrive = 0; this.flying = 0; this.fresh = true; this.heavy = 0; this.lit = []; }

  /** One packet over WiFi. Loss on TCP isn't a gap, it's a stall that everything behind waits for. */
  private send(now: number, bytes: number, kind: string): number {
    const l = this.link; if (!l.mbps) return Infinity;
    const start = Math.max(now, this.linkFree), dur = (bytes + 60) * 8 / (l.mbps * 1e3);
    this.linkFree = start + dur;
    let at = this.linkFree + l.lat + l.jit * -Math.log(1 - Math.random() * 0.98) * 0.5;
    if (Math.random() < 1 - Math.pow(1 - l.loss, Math.ceil(bytes / 1400))) at += 120 + Math.random() * 120;
    at = Math.max(at, this.lastArrive + 0.2); this.lastArrive = at;
    this.traffic.push([now, bytes]);
    if (kind !== 'params' || dur > 0.4) this.bars.push({ lane: 'wifi', a: start, b: Math.max(this.linkFree, start + 0.6), kind });
    else this.bars.push({ lane: 'wifi', a: start, b: start + 0.7, kind });
    return at;
  }

  private route(fr: Frame): Stats['route'] {
    if (this.mode !== 'hybrid') return this.mode;
    // Hybrid: draw it on the robot unless this face is beyond the chip and the link is healthy.
    const wants = fr.f[G.look] === LOOK.ember || this.heavy > 62;
    return wants && this.link.mbps >= 4 ? 'stream' : 'board';
  }

  tick(now: number, fr: Frame, studio: HTMLCanvasElement) {
    const route = this.route(fr); if (route !== this.stats.route) { this.stats.route = route; this.inbox = []; this.fresh = true; }
    if (route === 'studio') { this.x.imageSmoothingQuality = 'high'; this.x.drawImage(studio, 0, 0, this.board.w, this.board.h); Object.assign(this.stats, { fps: 60, latency: 0, cpu: 0, push: 0, kbps: 0, bytes: 0, dropped: 0, sent: 100 }); this.fresh = true; return; }
    if (route === 'stream') { if (this.link.mbps) { this.shown = { f: fr.f.slice(), s: fr.s.slice() }; this.lastParam = now; this.params = []; } this.stream(now, studio); } else this.draw(now, fr);
    this.scanout(now);
    this.bars = this.bars.filter(b => b.b > now - 400);
    this.lit = this.lit.filter(t => t > now - 1500); this.traffic = this.traffic.filter(t => t[0] > now - 1500);
    this.stats.fps += (this.lit.length / 1.5 - this.stats.fps) * 0.06;
    this.stats.kbps = this.traffic.reduce((s, t) => s + t[1], 0) * 8 / 1.5 / 1e3;
  }

  // ---- streamed: studio -> JPEG -> WiFi -> decode -> panel
  private stream(now: number, studio: HTMLCanvasElement) {
    if (now >= this.nextShot) {
      this.nextShot = Math.max(this.nextShot + 1000 / this.streamFps, now - 20);
      if (this.link.mbps && !this.encoding && this.flying < 4 && this.linkFree - now < 90) {
        this.encoding = true; const ep = this.epoch;
        this.gx.imageSmoothingQuality = 'high'; this.gx.drawImage(studio, 0, 0, this.board.w, this.board.h);
        this.grab.toBlob(async blob => {
          try {
            if (!blob || ep !== this.epoch) return;
            const bm = await createImageBitmap(blob); if (ep !== this.epoch) return;
            this.dx.drawImage(bm, 0, 0); bm.close();
            const px = to565(this.dx.getImageData(0, 0, this.board.w, this.board.h).data, this.board.w, this.board.h);
            const at = this.send(performance.now(), blob.size, 'video'); this.flying++;
            this.inbox.push({ at, px, bytes: blob.size, made: now });
          } finally { this.encoding = false; }
        }, 'image/jpeg', this.quality);
      } else this.stats.dropped++;
    }
    const ready = this.inbox.filter(f => f.at <= now);
    if (ready.length && now >= this.cpuFree && this.pushes.length < 2) {
      const f = ready[ready.length - 1];                         // newest wins, late ones are thrown away
      this.stats.dropped += ready.length - 1; this.flying = Math.max(0, this.flying - ready.length);
      this.inbox = this.inbox.filter(q => q.at > f.at);
      const ms = decodeMs(this.board, f.bytes), a = Math.max(f.at, this.cpuFree, now - 16), b = a + ms;
      this.cpuFree = b; this.bars.push({ lane: 'cpu', a, b, kind: 'decode' });
      this.stats.cpu += (ms - this.stats.cpu) * 0.2; this.stats.bytes += (f.bytes - this.stats.bytes) * 0.2; this.stats.work = null;
      this.push(b, f.px, null, f.made);
    }
    this.stats.stale = this.lit.length ? now - this.lit[this.lit.length - 1] : 9999;
  }

  // ---- drawn on the chip, from numbers sent over WiFi (hybrid) or made on the spot
  private draw(now: number, fr: Frame) {
    let src = fr, made = now;
    if (this.mode === 'hybrid') {
      if (now >= this.nextParam) {
        this.nextParam = Math.max(this.nextParam + 20, now - 10);
        const at = this.send(now, packetBytes(fr), 'params');
        if (at < Infinity && this.params.length < 40) this.params.push({ at, fr: { f: fr.f.slice(), s: fr.s.slice() }, made: now });
      }
      while (this.params.length && this.params[0].at <= now) { const p = this.params.shift()!; this.shown = p.fr; this.lastParam = p.at; made = p.made; this.fresh = this.fresh && false; }
      if (!this.lastParam) { this.shown = { f: fr.f.slice(), s: fr.s.slice() }; this.lastParam = now; }
      src = now - this.lastParam > 260 ? this.reflex(now) : this.shown;
      this.stats.stale = now - this.lastParam; made = Math.min(made, now);
    } else this.stats.stale = 0;
    if (now < this.cpuFree || this.pushes.length > 1) return;
    const work = this.dev.render(src), ms = drawMs(work, this.board), a = Math.max(this.cpuFree, now - 16), b = a + ms;
    this.heavy += (ms - this.heavy) * 0.08;
    this.cpuFree = Math.max(b, this.pushes.length ? this.spiFree - ms * 0.2 : 0);
    this.bars.push({ lane: 'cpu', a, b, kind: 'draw' });
    this.stats.cpu += (ms - this.stats.cpu) * 0.15; this.stats.work = work; this.stats.bytes = this.mode === 'hybrid' ? packetBytes(src) : 0;
    this.push(b, this.dev.pixels.slice(), this.dev.dirty.slice(), made - (this.mode === 'hybrid' ? this.link.lat : 0));
  }

  /** The link died: the robot keeps blinking and breathing on its own instead of freezing. */
  private reflex(now: number): Frame {
    const f = this.shown.f.slice(), s = new Float32Array(this.shown.s.length), t = now / 1000, c = t % 3.1;
    const k = c < 0.07 ? c / 0.07 : c < 0.12 ? 1 : c < 0.26 ? 1 - (c - 0.12) / 0.14 : 0;
    for (const o of [EL, ER]) { f[o + E.y] += Math.sin(t * 1.7) * 0.014; f[o + E.h] *= 1 - 0.88 * k; f[o + E.x] += Math.sin(t * 0.6) * 0.03; }
    f[77] += Math.sin(t * 1.7) * 0.014; f[79] *= 0.1; f[G.glitch] = 0;
    return { f, s };
  }

  private push(at: number, px: Uint16Array, dirty: Uint8Array | null, made: number) {
    const { w, h } = this.board, rows: Push['rows'] = []; const tw = w >> 3, th = h >> 3; let area = 0;
    if (dirty && !this.fresh) for (let y = 0; y < th; y++) {
      let a = -1, b = -1; for (let x = 0; x < tw; x++) if (dirty[y * tw + x]) { if (a < 0) a = x; b = x; }
      if (a >= 0) for (let r = 0; r < 8; r++) { rows.push([y * 8 + r, a * 8, (b + 1) * 8]); area += (b + 1 - a) * 8; }
    } else { for (let y = 0; y < h; y++) rows.push([y, 0, w]); area = w * h; }
    this.fresh = false;
    if (!rows.length) { this.lit.push(at); return; }
    const ms = pushMs(this.board, area * 2) + rows.length / 8 * 0.012, a = Math.max(at, this.spiFree), b = a + ms;
    this.spiFree = b; this.pushes.push({ a, b, px, rows, total: rows.length, done: 0, made });
    this.bars.push({ lane: 'spi', a, b, kind: 'push' });
    this.stats.push += (ms - this.stats.push) * 0.15; this.stats.sent += (area / (w * h) * 100 - this.stats.sent) * 0.15;
  }

  /** Rows land on the glass in order while the bus is still busy, so fast moves can tear, as they do on the real thing. */
  private scanout(now: number) {
    const w = this.board.w; let touched = false;
    for (const p of this.pushes) {
      const n = Math.floor(Math.min(1, Math.max(0, (now - p.a) / (p.b - p.a))) * p.total);
      for (; p.done < n; p.done++) { const [y, a, b] = p.rows[p.done]; this.gram.set(p.px.subarray(y * w + a, y * w + b), y * w + a); touched = true; }
      if (p.done >= p.total) { this.lit.push(p.b); this.stats.latency += (Math.max(0, p.b - p.made) - this.stats.latency) * 0.12; }
    }
    this.pushes = this.pushes.filter(p => p.done < p.total);
    if (touched) { to8888(this.gram, this.out); this.x.putImageData(this.im, 0, 0); }
  }
}
