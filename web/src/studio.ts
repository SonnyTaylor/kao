import shapes from '../../core/shapes.h?raw';
import { LOOK, type Frame } from './frame';

// The studio picture: what a server with a real GPU would draw. Same shapes as
// the board (shapes.h), but with light, depth and fire the ESP32 can't afford.
const FRAG = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D uT;
uniform vec2 uRes; uniform float uAsp, uRound, uMix;
out vec4 frag;
// a data texture, not uniform arrays: dynamic array indexing makes D3D unroll every loop
#define F(i) texelFetch(uT, ivec2(i, 0), 0).r
#define S(i) texelFetch(uT, ivec2(i, 1), 0).r
#define OUTF out float
#define ATAN2(y, x) atan(y, x)
${shapes}
vec3 col(int i) { return vec3(F(i), F(i + 1), F(i + 2)); }
float px;
float cover(float d) { return clamp(0.5 - d / px, 0.0, 1.0); }
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vnoise(p.x + 50.0, p.y + 50.0); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return s; }
float eyes(vec2 p) { return min(eyeD(32, p.x, p.y), eyeD(54, p.x, p.y)); }

vec3 ember(vec2 p) {
  float t = F(0), env = F(26), d = eyeD(32, p.x, p.y), out_ = max(d, 0.0);
  vec2 q = vec2(p.x * 3.1, p.y * 1.7 + t * 1.5);
  float w = fbm(q + 1.3 * vec2(fbm(q * 1.4 + 7.0 - t * 0.4), 0.4 * sin(q.y * 2.0 + p.x * 3.0)));
  float rise = clamp(0.45 - p.y * 0.9, 0.0, 0.98) * clamp(1.6 - abs(p.x) * 0.9, 0.0, 1.0) * smoothstep(-1.15, -0.45, p.y);
  float reach = 1.0 - out_ * (6.2 - 4.4 * rise - env * 1.3);
  float flame = smoothstep(0.05, 0.95, reach + (w - 0.5) * 1.5) * smoothstep(0.3, 0.66, w + 0.22 * reach);
  vec2 pc = vec2(p.x - F(32) - F(46), p.y - F(33));
  float r = length(pc * vec2(0.62, 1.0)), a = atan(pc.y, pc.x);
  float fibre = fbm(vec2(a * 6.0, r * 5.0 - t * 1.1)) * 0.75 + 0.25 * vnoise(a * 30.0 + 90.0, r * 4.0 - t * 2.4 + 60.0);
  float iris = pow(fibre * 1.55, 1.7) * (1.15 - r * 1.35) + 0.1 + env * 0.22;
  float slit = sdLens(pc.y / max(F(35) * 0.6, 0.02), pc.x / ((0.05 + F(48) * 0.6) * 1.8));
  float inside = cover(d);
  float edge = exp(-abs(d) * 26.0);
  float heat = mix(flame * 0.92, iris * (0.45 + 0.55 * smoothstep(0.0, 0.09, -d)), inside) + edge * 0.8;
  heat = mix(heat, heat * smoothstep(-0.02, 0.34, slit) + 0.75 * exp(-abs(slit - 0.03) * 11.0), inside);
  heat *= F(51);
  vec3 c = vec3(1.0, 0.24, 0.03) * heat * 1.25 + vec3(0.7, 0.62, 0.16) * pow(max(heat, 0.0), 2.6) * 0.8 + vec3(0.2, 0.3, 0.4) * pow(max(heat - 0.8, 0.0), 2.0);
  vec2 g = p * vec2(9.0, 5.0) + vec2(sin(t + p.y * 3.0) * 0.5, t * 2.6); vec2 id = floor(g);
  float sp = hash1(id.x + id.y * 41.0);
  c += vec3(1.0, 0.5, 0.12) * step(0.92, sp) * smoothstep(0.15, 0.0, length(fract(g) - 0.5 - 0.3 * vec2(sin(sp * 40.0), cos(sp * 60.0)))) * smoothstep(0.0, 0.3, d) * smoothstep(0.7, -0.6, p.y) * F(51);
  c += vec3(0.3, 0.04, 0.0) * exp(-out_ * 2.6) * F(51);
  return 1.0 - exp(-c * 1.25);
}

vec3 gelEye(vec3 c, vec2 p, int o, float d) {
  if (d > 0.25) return c;
  vec2 q = p - vec2(F(o), F(o + 1)); vec2 sz = vec2(F(o + 2), max(F(o + 3), 0.01));
  c *= 1.0 - 0.42 * smoothstep(0.16, -0.02, (d - 0.045 * clamp(q.y / sz.y, -1.0, 1.0)));                 // contact shadow
  float cov = cover(d); if (cov <= 0.0) return c;
  bool icon = F(o + 16) < 0.01;
  vec2 n2 = icon ? q * 1.6 : clamp(q / sz, -1.0, 1.0); float nz = sqrt(max(1.0 - dot(n2, n2) * 0.92, 0.02)); vec3 n = normalize(vec3(n2, nz));
  float dif = 0.5 + 0.5 * dot(n, normalize(vec3(-0.45, -0.75, 0.75)));
  vec3 e = col(7) * mix(vec3(0.42, 0.34, 0.62), vec3(1.05), smoothstep(0.1, 0.95, dif));
  e = mix(e, col(10) * 0.55, 0.5 * smoothstep(-0.07, 0.0, d));
  float pr = F(o + 16);
  if (!icon) {
    vec2 ip = q - vec2(F(o + 14), F(o + 15)); float r = length(ip) / pr, a = atan(ip.y, ip.x);
    float fib = 0.55 + 0.45 * fbm(vec2(a * 9.0 + 20.0, r * 2.5)) + 0.25 * sin(a * 46.0 + 4.0 * fbm(vec2(a * 5.0, r * 4.0)));
    float lit = clamp(0.35 + 0.95 * dot(ip / pr, normalize(vec2(0.45, 0.9))), 0.0, 1.3);    // light pools opposite the lamp
    vec3 ir = col(10) * (0.28 + fib * 0.5 * smoothstep(0.4, 0.95, r)) + col(10) * lit * 0.95 + vec3(1.0, 0.75, 1.0) * pow(max(lit, 0.0), 4.0) * 0.32;
    ir *= smoothstep(1.02, 0.86, r) * 0.75 + 0.25;
    e = mix(e, ir, cover((r - 1.0) * pr));
    e = mix(e, vec3(0.015, 0.005, 0.04), smoothstep(0.02, -0.02, (r - 0.54) * pr));
    float lid = -sz.y + 2.0 * sz.y * F(o + 10) + F(o + 11) * q.x;
    e *= 0.62 + 0.38 * smoothstep(0.0, 0.12, q.y - lid);
    vec2 h = ip + pr * vec2(0.42, 0.5);
    e += vec3(1.0) * smoothstep(0.02, -0.02, sdBox(h.x * 0.94 + h.y * 0.34, h.y * 0.94 - h.x * 0.34, pr * 0.27, pr * 0.2, pr * 0.09));
    e += vec3(0.8, 0.7, 1.0) * 0.6 * smoothstep(0.02, -0.03, length(ip - pr * vec2(0.44, 0.5)) - pr * 0.09);
  } else e += vec3(0.7) * smoothstep(0.05, -0.05, length((q + sz * vec2(0.35, 0.42)) * vec2(1.0, 1.6)) - 0.05);
  return mix(c, e, cov);
}

vec3 scene(vec2 p) {
  const int look = LOOK_ID;
#if LOOK_ID == 5
  return ember(p);
#else
  float rb = length(vec2(p.x / uAsp, p.y)); float bt = smoothstep(0.0, 1.08, rb);
  vec3 bg = mix(col(1), col(4), bt), c = bg, ink = col(7), ink2 = col(10), acc = col(13);
  if (look == 2) {                                                          // LED board
    float cell = 1.0 / 15.0; vec2 g = (floor(p / cell) + 0.5) * cell, l = (p - g) / cell;
    float up, lo, m = mouthD(g.x, g.y, up, lo); float d = min(eyes(g), min(browD(90, g.x, g.y), browD(98, g.x, g.y)));
    if (F(88) > 0.05) d = min(d, F(79) > 0.05 ? abs(m) - 0.012 : m);
    float v = clamp(0.62 - d / cell, 0.0, 1.0); float halo = d > 0.0 ? 0.32 * exp(-d * 9.0) : 0.0;
    if (F(23) > 0.01) halo = max(halo, patternV(F(22), g.x, g.y, F(24)) * F(23) * 0.8);
    vec3 led = mix(ink2, ink, v) * max(max(v, halo), 0.05);
    for (int i = 0; i < 24; i++) { int o = i * 10; if (S(o) > 0.5) led = max(led, vec3(S(o + 7), S(o + 8), S(o + 9)) * clamp(0.62 - spriteD(o, g.x, g.y) / cell, 0.0, 1.0) * S(o + 6)); }
    float r = length(l) * 2.0; float lum = dot(led, vec3(0.34));
    c = mix(col(4), vec3(0.035, 0.026, 0.02), smoothstep(1.02, 0.86, r));
    c += led * smoothstep(0.92, 0.55, r) * (1.0 + 0.55 * exp(-dot(l + 0.12, l + 0.12) * 26.0)) + led * 0.35 * exp(-r * 1.7);
    float dn = min(eyes(p), m); c += ink2 * 0.09 * exp(-max(dn, 0.0) * 5.0) * F(17);
    return c;
  }
  if (F(23) > 0.01) c += (look == 1 ? vec3(1.0) : ink2) * patternV(F(22), p.x, p.y, F(24)) * F(23);
  float dl = eyeD(32, p.x, p.y), dr = eyeD(54, p.x, p.y), up, lo, dm = mouthD(p.x, p.y, up, lo), ma = F(88);
  bool lit = look == 0 || look == 4;
  if (lit) {                                                                // two-part bloom plus light spilling on the "wall"
    float g = F(17);
    for (int k = 0; k < 3; k++) {
      float d = max(k == 0 ? dl : k == 1 ? dr : dm, 0.0), a = k == 2 ? ma * 0.6 : F(k == 0 ? 51 : 73);
      if (d > 8.0) continue;
      c += (mix(ink2, ink, 0.35) * 0.34 * exp(-d * 15.0) + ink2 * 0.17 * exp(-d * 4.2)) * g * a;
    }
  }
  float ck = F(28);
  if (ck > 0.01) { vec2 q = vec2((abs(p.x) - F(30)) * 0.68, p.y - F(29)); float b = exp(-dot(q, q) * 95.0); c = look == 1 ? mix(c, acc, b * ck * 0.8) : c + acc * b * ck * 0.42; }
  for (int k = 0; k < 2; k++) {
    int o = k == 0 ? 32 : 54; float d = k == 0 ? dl : dr;
    if (d > 0.4) continue;
    if (look == 3) { c = gelEye(c, p, o, d); continue; }
    vec2 q = (p - vec2(F(o), F(o + 1))) / vec2(max(F(o + 2), 0.01), max(F(o + 3), 0.01));
    if (look == 1) {
      c *= 1.0 - 0.13 * smoothstep(0.07, -0.02, (d - 0.03 * clamp(q.y, -1.0, 1.0)));
      vec3 e = mix(ink * 1.0, ink * 1.3 + vec3(0.07, 0.0, 0.03), smoothstep(-0.1, 1.0, q.y));
      float pr = F(o + 16);
      if (pr > 0.01) {
        vec2 h = p - vec2(F(o) + F(o + 14) * 0.55 - F(o + 2) * 0.3, F(o + 1) + F(o + 15) * 0.55 - F(o + 3) * 0.36);
        e = mix(e, vec3(1.0), cover(length(h) - pr)); e = mix(e, vec3(1.0), 0.95 * cover(length(h - pr * vec2(1.5, 2.6)) - pr * 0.45));
      }
      c = mix(c, e, cover(d)); continue;
    }
    vec3 e = mix(ink, ink2, smoothstep(-0.75, 1.15, q.y)) * F(o + 19);
    e += (1.0 - e) * 0.55 * smoothstep(-0.13, -0.015, d) * smoothstep(0.35, -0.9, q.y);     // light catching the upper rim
    e *= 0.9 + 0.1 * smoothstep(0.0, -0.09, d);
    c = mix(c, e, cover(d));
  }
  float mc = cover(dm) * ma, th = F(82);
  if (mc > 0.0) {
    if (look == 4) c = mix(c, mix(ink, vec3(1.0), 0.4), mc * smoothstep(0.05, 0.02, -dm));
    else {
      float open = F(79);
      vec3 lip = look == 0 ? mix(ink, ink2, smoothstep(-0.05, 0.25, p.y - F(77))) : look == 1 ? ink : ink * 0.95;
      float in_ = smoothstep(-px, px, -dm - (look == 0 ? 0.034 : th * 0.75)) * smoothstep(0.012, 0.035, open);
      vec3 throat = acc * vec3(0.3, 0.12, 0.2);
      vec2 t = vec2(p.x - F(76), (lo - open * 0.15) * 1.25); float tg = length(t) - F(78) * 0.62 * F(85);
      throat = mix(throat, acc * (1.02 - 0.3 * smoothstep(0.0, 0.03, abs(t.x) < 0.012 ? 0.03 : 0.0) * 0.5), cover(tg));
      throat = mix(throat, vec3(1.0, 0.99, 0.96), smoothstep(-px, px, F(84) * open * 0.6 - up) * step(0.01, F(84)));
      throat *= 0.72 + 0.28 * smoothstep(0.0, 0.07, up);
      c = mix(c, mix(lip, throat, in_), mc);
    }
  }
  for (int k = 0; k < 2; k++) { int o = k == 0 ? 90 : 98; c = mix(c, ink, cover(browD(o, p.x, p.y)) * F(o + 7)); }
  for (int i = 0; i < 24; i++) {
    int o = i * 10; if (S(o) < 0.5) continue;
    float d = spriteD(o, p.x, p.y); if (d > 0.35) continue;
    vec3 sc = vec3(S(o + 7), S(o + 8), S(o + 9));
    if (lit) c += sc * 0.26 * exp(-max(d, 0.0) * 20.0) * S(o + 6) * smoothstep(0.3, 0.0, length(p - vec2(S(o + 1), S(o + 2))) - S(o + 3));
    c = mix(c, sc * (look == 1 ? 1.0 : 1.05), cover(d) * S(o + 6));
  }
  return c;
#endif
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes; vec2 p = vec2((uv.x * 2.0 - 1.0) * uAsp, 1.0 - uv.y * 2.0);
  px = 2.0 / uRes.y;
  // One call site for the whole scene: the compiler inlines everything, so three
  // calls for the split-colour glitch would triple the shader's build time.
  float gl = F(25); vec3 c = vec3(0.0); vec2 q = p; float o = 0.0; int n = 1;
  if (gl > 0.03) {                                                          // torn sync with split colour guns
    float t = floor(F(0) * 14.0), k = hash1(floor((p.y + 1.0) * 8.6) * 3.7 + t);
    q.x += k > 1.0 - gl * 0.55 ? (hash1(k * 91.0) - 0.5) * 0.5 * gl : 0.0; o = 0.028 * gl; n = 3;
  }
  for (int i = 0; i < n; i++) {
    vec3 s = scene(q + vec2(o * (1.0 - float(i)), 0.0));
    if (n == 1) c = s; else c[i] = s[i];
  }
  if (n == 3) c *= 0.93 + 0.07 * sin(gl_FragCoord.y * 0.9);
  c = mix(c, vec3(1.0), F(31));
  if (uRound > 0.5) c *= smoothstep(1.0 + px, 1.0 - px, length(p));
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  frag = vec4(c, uMix);
}`;

interface Prog { p: WebGLProgram; ready: boolean; u: Record<string, WebGLUniformLocation | null> }

export class Studio {
  canvas = document.createElement('canvas');
  private gl: WebGL2RenderingContext;
  private progs: Prog[] = []; private par: { COMPLETION_STATUS_KHR: number } | null;
  private data = new Float32Array(256 * 2); private last = -1;
  w = 0; h = 0; round = false;

  /** One small program per look, built in parallel, so the page opens without waiting for all six. */
  constructor(public scale = 3) {
    const gl = this.canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, alpha: false });
    if (!gl) throw new Error('This browser has no WebGL 2, which the studio renderer needs.');
    this.gl = gl; this.par = gl.getExtension('KHR_parallel_shader_compile');
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
    for (let i = 0; i < 6; i++) {
      const p = gl.createProgram()!;
      gl.attachShader(p, sh(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 v=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(v*2.0-1.0,0,1);}'));
      gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG.replace('precision highp int;', `precision highp int;\n#define LOOK_ID ${i}`)));
      gl.linkProgram(p); this.progs.push({ p, ready: false, u: {} });
    }
    gl.bindVertexArray(gl.createVertexArray());
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 256, 2, 0, gl.RED, gl.FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  }
  ready(look: number): boolean {
    const gl = this.gl, q = this.progs[look];
    if (q.ready) return true;
    if (this.par && !gl.getProgramParameter(q.p, this.par.COMPLETION_STATUS_KHR)) return false;
    if (!gl.getProgramParameter(q.p, gl.LINK_STATUS)) {
      const f = gl.getAttachedShaders(q.p)!.map(s => gl.getShaderInfoLog(s)).join('\n');
      throw new Error('Studio shader: ' + (f || gl.getProgramInfoLog(q.p)));
    }
    for (const n of ['uT', 'uRes', 'uAsp', 'uRound', 'uMix']) q.u[n] = gl.getUniformLocation(q.p, n);
    return q.ready = true;
  }
  get allReady() { return this.progs.every((_, i) => this.ready(i)); }
  size(w: number, h: number, round: boolean) {
    this.w = w; this.h = h; this.round = round;
    this.canvas.width = w * this.scale; this.canvas.height = h * this.scale;
  }
  render(fr: Frame): boolean {
    const gl = this.gl, { width, height } = this.canvas, look = Math.round(fr.f[16]);
    if (!this.ready(look)) return false;                  // keep the previous picture until this look is built
    const { p, u } = this.progs[look]; gl.useProgram(p);
    this.data.set(fr.f, 0); this.data.set(fr.s, 256);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 2, gl.RED, gl.FLOAT, this.data);
    gl.viewport(0, 0, width, height); gl.uniform1i(u.uT, 0);
    gl.uniform2f(u.uRes, width, height); gl.uniform1f(u.uAsp, this.w / this.h); gl.uniform1f(u.uRound, this.round ? 1 : 0);
    const trail = look === LOOK.wire && this.last === look; this.last = look;   // phosphor: each frame only partly covers the last
    gl.uniform1f(u.uMix, trail ? 0.34 : 1);
    if (trail) gl.enable(gl.BLEND); else gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }
}
