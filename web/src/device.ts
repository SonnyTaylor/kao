import { NF, NS, SS, type Frame } from './frame';

/** The board's own renderer: core/face.cpp running as WASM. */
export interface Work { tile: number; probe: number; bg: number; fill: number; eye: number; mouth: number; brow: number; sprite: number; pattern: number; noise: number; blend: number; dirty: number; lerp: number }
const KEYS: (keyof Work)[] = ['tile', 'probe', 'bg', 'fill', 'eye', 'mouth', 'brow', 'sprite', 'pattern', 'noise', 'blend', 'dirty', 'lerp'];

export class Device {
  private x!: Record<string, (...a: number[]) => number>; private mem!: WebAssembly.Memory;
  w = 320; h = 240; round = false;
  static async load(url = 'face.wasm') {
    const d = new Device();
    const { instance } = await WebAssembly.instantiate(await (await fetch(url)).arrayBuffer(), {});
    d.x = instance.exports as never; d.mem = instance.exports.memory as WebAssembly.Memory;
    return d;
  }
  render(fr: Frame): Work {
    new Float32Array(this.mem.buffer, this.x.kao_frame(), NF).set(fr.f);
    new Float32Array(this.mem.buffer, this.x.kao_sprites(), NS * SS).set(fr.s);
    this.x.kao_render(this.w, this.h, this.round ? 1 : 0);
    const c = new Uint32Array(this.mem.buffer, this.x.kao_counts(), KEYS.length);
    return Object.fromEntries(KEYS.map((k, i) => [k, c[i]])) as unknown as Work;
  }
  get pixels() { return new Uint16Array(this.mem.buffer, this.x.kao_pixels(), this.w * this.h); }
  get dirty() { return new Uint8Array(this.mem.buffer, this.x.kao_dirty(), (this.w >> 3) * (this.h >> 3)); }
}
