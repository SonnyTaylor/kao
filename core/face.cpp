// The board renderer. No GPU, no libc, no heap: one RGB565 framebuffer and
// single-precision floats, which is what an ESP32-S3 is good at. The simulator
// runs this file as WASM, and it also builds with Espressif's own compiler
// (core/build.sh esp), so what you see on the simulated panel is code the chip
// can run.
//
// How it stays affordable:
//   1. The panel is cut into 8x8 tiles. Each part's distance is sampled once at
//      the tile centre; a distance is a promise that nothing is nearer than
//      that, so most tiles are settled as "background" or "solid" immediately.
//   2. Only edge and glow tiles run the maths per pixel.
//   3. Tiles that are clear of an edge (inside an eye, or out in its glow) take
//      the distance at their four corners and interpolate.
//   4. Empty tiles that were empty last frame are not drawn at all.
//   5. Tiles that came out identical to last frame are never sent to the panel.
// Every kind of work is counted, and the counts drive the timing model.

typedef unsigned short u16;
typedef unsigned int u32;
typedef unsigned char u8;

#define MAXW 320
#define MAXH 240
#define NF 106
#define NS 24
#define SS 10

#ifdef __wasm__
#define API extern "C" __attribute__((visibility("default")))
#else
#define API extern "C"
#endif

static float g_frame[NF];
static float g_sprites[NS * SS];
static u16 g_fb[MAXW * MAXH];
static u8 g_dirty[(MAXW / 8) * (MAXH / 8)];
static float g_heat[(MAXW / 8 + 2) * (MAXH / 8 + 2) * 4];

// work counters, read by the timing model (web/src/board.ts)
enum { C_TILE, C_PROBE, C_BG, C_FILL, C_EYE, C_MOUTH, C_BROW, C_SPRITE, C_PATTERN, C_NOISE, C_BLEND, C_DIRTY, C_LERP, C_N };
static u32 g_count[C_N];

#define F(i) g_frame[i]
#define S(i) g_sprites[i]
#define OUTF float&

static inline float abs(float v) { return __builtin_fabsf(v); }
static inline float min(float a, float b) { return a < b ? a : b; }
static inline float max(float a, float b) { return a > b ? a : b; }
static inline float sqrt(float v) { return __builtin_sqrtf(v); }
static inline float floor(float v) { int i = (int)v; return (float)(i - (v < (float)i)); }
static float sin(float v) {                       // 5th-order, plenty for a face
  v *= 0.159154943f; v -= floor(v + 0.5f);
  float y = v * (8.0f - 16.0f * abs(v));
  return y * (0.775f + 0.225f * abs(y));
}
static float cos(float v) { return sin(v + 1.57079633f); }
static float ATAN2(float y, float x) {
  float ax = abs(x), ay = abs(y);
  float mx = max(ax, ay); if (mx < 1e-6f) return 0.0f;
  float a = min(ax, ay) / mx, s = a * a;
  float r = ((-0.0464964749f * s + 0.15931422f) * s - 0.327622764f) * s * a + a;
  if (ay > ax) r = 1.57079637f - r;
  if (x < 0.0f) r = 3.14159274f - r;
  return y < 0.0f ? -r : r;
}

namespace shp {
#include "shapes.h"
}
using namespace shp;

static const u8 BAYER[16] = { 0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5 };

// float rgb (0..1) -> RGB565 with an ordered dither, which is what keeps dark
// gradients from turning into stripes on a 16-bit panel
static inline u16 pack(float r, float g, float b, int x, int y) {
  float t = (float)BAYER[(y & 3) * 4 + (x & 3)] * 0.0625f;
  int R = (int)(r * 31.0f + t), G = (int)(g * 63.0f + t), B = (int)(b * 31.0f + t);
  if (R > 31) R = 31; if (G > 63) G = 63; if (B > 31) B = 31;
  if (R < 0) R = 0; if (G < 0) G = 0; if (B < 0) B = 0;
  return (u16)((R << 11) | (G << 5) | B);
}

static u32 g_idle[(MAXW / 8) * (MAXH / 8)];  // backdrop key of tiles that held nothing last frame
static float g_glow[128];     // glow falloff by distance, 1/64 unit steps
static float g_bg[65][3];     // backdrop by squared radius

struct Px { float r, g, b; };
static inline void over(Px& p, float r, float g, float b, float a) {
  p.r += (r - p.r) * a; p.g += (g - p.g) * a; p.b += (b - p.b) * a;
  g_count[C_BLEND]++;
}
static inline void add(Px& p, int col, float a) {
  p.r += F(col) * a; p.g += F(col + 1) * a; p.b += F(col + 2) * a;
  g_count[C_BLEND]++;
}

static int W, H; static float U, PXU, ASP;   // pixels -> units
static bool ROUND;

static inline void put(int x, int y, u16 v) {
  u16& d = g_fb[y * W + x];
  if (d != v) { d = v; g_dirty[(y >> 3) * (W >> 3) + (x >> 3)] = 1; }
}

// one eye's surface. d is its distance, (x, y) the point in face space
static void shadeEye(Px& p, int o, float d, float x, float y, int look) {
  float cov = sat(0.5f - d * PXU);
  float br = F(o + 19);
  if (look == 0 || look == 4) {
    float g = d <= 0.0f ? 0.0f : (d < 1.98f ? g_glow[(int)(d * 64.0f)] : 0.0f);
    if (g > 0.004f) add(p, 7, g * br);
    if (cov > 0.0f) {
      float t = sat((y - F(o + 1)) / (F(o + 3) * 2.0f + 0.001f) + 0.5f);
      over(p, mixf(F(7), F(10), t) * br, mixf(F(8), F(11), t) * br, mixf(F(9), F(12), t) * br, cov);
    }
    return;
  }
  if (cov <= 0.0f) return;
  if (look == 1) {                                // flat cartoon: ink with two catchlights
    over(p, F(7), F(8), F(9), cov);
    float pr = F(o + 16);
    if (pr > 0.01f) {
      float hx = F(o) + F(o + 14) * 0.55f - F(o + 2) * 0.3f, hy = F(o + 1) + F(o + 15) * 0.55f - F(o + 3) * 0.36f;
      float h1 = len2(x - hx, y - hy) - pr;
      float h2 = len2(x - hx - pr * 1.5f, y - hy - pr * 2.6f) - pr * 0.45f;
      over(p, 1.0f, 1.0f, 1.0f, sat(0.5f - min(h1, h2) * PXU) * cov);
    }
    return;
  }
  // gel: a ball with an iris, lit from the top left
  float t = sat((y - F(o + 1)) / (F(o + 3) * 2.0f + 0.001f) + 0.5f);
  float rim = sat(1.0f + d * 9.0f);
  float lum = (1.06f - 0.3f * t) * (1.0f - 0.34f * rim * rim);
  over(p, F(7) * lum, F(8) * (lum * 0.95f), F(9) * min(1.0f, lum * 1.12f), cov);
  float pr = F(o + 16);
  if (pr > 0.01f) {
    float px = x - F(o) - F(o + 14), py = y - F(o + 1) - F(o + 15);
    float r = len2(px, py);
    float ic = sat(0.5f - (r - pr) * PXU) * cov;
    if (ic > 0.0f) {
      float k = r / pr;
      float l = 0.35f + 0.9f * k * k * (0.55f + 0.45f * sat(py / pr + 0.5f));
      over(p, F(10) * l, F(11) * l, F(12) * l, ic);
      over(p, 0.02f, 0.01f, 0.05f, sat(0.5f - (r - pr * 0.52f) * PXU) * cov);
    }
    float hx = px + pr * 0.42f, hy = py + pr * 0.48f;
    over(p, 1.0f, 1.0f, 1.0f, sat(0.5f - (len2(hx, hy) - pr * 0.27f) * PXU) * cov);
  }
}

static void shadeMouth(Px& p, float d, float up, float lo, float x, int look) {
  float al = F(88);
  float cov = sat(0.5f - d * PXU) * al;
  if (look == 0 || look == 4) {
    float g = d <= 0.0f ? 0.0f : (d < 1.98f ? g_glow[(int)(d * 64.0f)] : 0.0f);
    if (g > 0.004f) add(p, 7, g * al * 0.8f);
    if (look == 4) cov *= sat(1.0f - (-d - 0.03f) * PXU);
    if (cov > 0.0f) {
      over(p, F(7), F(8), F(9), cov);
      float in = sat((-d - 0.035f) * PXU) * sat(F(79) * 40.0f - 0.7f);
      if (in > 0.0f && look == 0) {               // lit lips, darker throat, tongue
        float tg = sat(0.5f - (len2(x - F(76), (lo - F(79) * 0.15f) * 1.25f) - F(78) * 0.62f * F(85)) * PXU);
        over(p, mixf(F(13) * 0.3f, F(13), tg), mixf(F(14) * 0.12f, F(14), tg), mixf(F(15) * 0.2f, F(15), tg), in * al);
        if (F(84) > 0.01f) over(p, 1.0f, 0.99f, 0.96f, sat((F(84) * F(79) * 0.6f - up) * PXU) * in * al);
      }
    }
    return;
  }
  if (cov <= 0.0f) return;
  over(p, look == 1 ? F(7) : F(7) * 0.9f, look == 1 ? F(8) : F(8) * 0.9f, look == 1 ? F(9) : F(9) * 0.9f, cov);
  float in = sat((-d - F(82) * 0.75f) * PXU) * sat(F(79) * 40.0f - 0.7f);
  if (in > 0.0f) {
    over(p, F(13) * 0.45f, F(14) * 0.3f, F(15) * 0.36f, in * al);
    float mx = x - F(76);
    float tg = len2(mx, (lo - F(79) * 0.15f) * 1.25f) - F(78) * 0.62f * F(85);
    over(p, F(13), F(14), F(15), sat(0.5f - tg * PXU) * in * al);
    if (F(84) > 0.01f) over(p, 1.0f, 1.0f, 0.97f, sat((F(84) * F(79) * 0.6f - up) * PXU) * in * al);
  }
}

static inline Px backdrop(float x, float y) {
  float r2 = (x * x / (ASP * ASP) + y * y) * 32.0f;
  int i = r2 > 63.0f ? 63 : (int)r2; float t = r2 > 63.0f ? 1.0f : r2 - (float)i;
  Px p = { mixf(g_bg[i][0], g_bg[i + 1][0], t), mixf(g_bg[i][1], g_bg[i + 1][1], t), mixf(g_bg[i][2], g_bg[i + 1][2], t) };
  return p;
}

// Dot-matrix look: one distance sample per LED, then a stamped 8x8 dot. By far
// the cheapest face here, and it is meant to look like this.
static void renderDots() {
  static const u8 MASK[64] = {
    0,0,3,6,6,3,0,0, 0,6,14,16,16,14,6,0, 3,14,16,16,16,16,14,3, 6,16,16,16,16,16,16,6,
    6,16,16,16,16,16,16,6, 3,14,16,16,16,16,14,3, 0,6,14,16,16,14,6,0, 0,0,3,6,6,3,0,0 };
  float cell = 8.0f / PXU, pt = F(22), pa = F(23);
  for (int ty = 0; ty < H; ty += 8) for (int tx = 0; tx < W; tx += 8) {
    float x = ((float)tx + 4.0f) * U - ASP, y = ((float)ty + 4.0f) * U - 1.0f;
    g_count[C_TILE]++;
    float a, b, d = min(eyeD(32, x, y), eyeD(54, x, y));
    float m = mouthD(x, y, a, b);
    if (F(88) > 0.05f) d = min(d, F(79) > 0.05f ? abs(m) - 0.012f : m);
    d = min(d, min(browD(90, x, y), browD(98, x, y)));
    g_count[C_EYE] += 2; g_count[C_MOUTH]++; g_count[C_BROW] += 2;
    float v = sat(0.62f - d / cell);
    float halo = d > 0.0f && d < 1.98f ? g_glow[(int)(d * 64.0f)] * 0.8f : 0.0f;
    float R = 0.0f, G = 0.0f, B = 0.0f;
    for (int i = 0; i < NS; i++) { int o = i * SS; if (S(o) > 0.5f) {
      float sx = S(o + 1) - x, sy = S(o + 2) - y, rr = S(o + 3) * 1.6f + cell;
      if (sx * sx + sy * sy > rr * rr) continue;
      g_count[C_SPRITE]++;
      float c = sat(0.62f - spriteD(o, x, y) / cell) * S(o + 6);
      R = max(R, S(o + 7) * c); G = max(G, S(o + 8) * c); B = max(B, S(o + 9) * c);
    } }
    if (pa > 0.01f) { g_count[C_PATTERN]++; halo = max(halo, patternV(pt, x, y, F(24)) * pa * 0.8f); }
    v = max(max(v, halo), 0.055f);
    R = max(R, F(7) * v); G = max(G, F(8) * v); B = max(B, F(9) * v);
    for (int j = 0; j < 8; j++) for (int i = 0; i < 8; i++) {
      float k = (float)MASK[j * 8 + i] * 0.0625f;
      put(tx + i, ty + j, pack(F(4) + (R - F(4)) * k, F(5) + (G - F(5)) * k, F(6) + (B - F(6)) * k, tx + i, ty + j));
    }
    g_count[C_FILL] += 64;
  }
}

// The burning eye. Fire is noise everywhere, every frame, which is exactly what
// a microcontroller is bad at, so heat is computed on a quarter-size grid and
// stretched. This is the honest on-board version; the streamed one is prettier.
static void renderEmber() {
  int gw = W / 4 + 2, gh = H / 4 + 2; float env = F(26), t = F(0);
  for (int j = 0; j < gh; j++) for (int i = 0; i < gw; i++) {
    float x = (float)(i * 4) * U - ASP, y = (float)(j * 4) * U - 1.0f;
    float d = eyeD(32, x, y); g_count[C_EYE]++;
    float up = sat(-y * 0.8f + 0.45f) * sat(1.25f - abs(x) * 0.9f);
    float n = vnoise(x * 5.0f + 40.0f, y * 3.2f + t * 2.6f + 40.0f);
    n = n * 0.65f + vnoise(x * 11.0f + 90.0f, y * 7.0f + t * 4.7f + 40.0f) * 0.35f;
    g_count[C_NOISE] += 2;
    float h = d > 0.0f ? sat(1.0f - d * (5.4f - 3.7f * up - env * 1.2f)) * (0.1f + n * 1.15f)
                       : 0.72f + 0.5f * n - sat(-d * 2.4f) * 0.35f;
    float px = x - F(32) - F(46), py = y - F(33);
    float slit = sdLens(py / (F(35) * 0.6f + 0.001f), px / ((0.05f + F(48) * 0.55f) * 1.8f));
    if (d < 0.02f) h *= sat(slit * 2.2f + 0.1f);
    g_heat[j * gw + i] = h * F(51);
  }
  for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) {
    int i = x >> 2, j = y >> 2; float fx = (float)(x & 3) * 0.25f, fy = (float)(y & 3) * 0.25f;
    float* q = g_heat + j * gw + i;
    float h = mixf(mixf(q[0], q[1], fx), mixf(q[gw], q[gw + 1], fx), fy);
    h *= h;
    put(x, y, pack(sat(h * 2.4f), sat(h * 1.15f - 0.12f), sat(h * 0.8f - 0.55f), x, y));
  }
  g_count[C_FILL] += (u32)(W * H); g_count[C_BLEND] += (u32)(W * H);
}

// An eye's distance across one tile: exact near edges, interpolated elsewhere.
struct Patch { bool on, flat; int o; float a, b, c, d; };
static float partD(int o, float x, float y) { float a, b; return o == 76 ? mouthD(x, y, a, b) : eyeD(o, x, y); }
static Patch patch(int o, float cx, float cy, float reach, float half) {
  Patch q; q.o = o; float m = partD(o, cx, cy); g_count[C_PROBE]++;
  q.on = m < half * 1.25f + reach;
  q.flat = q.on && (o == 76 ? m > half * 2.4f : abs(m) > half * 1.9f && F(o + 18) < 0.01f);
  if (q.flat) {
    float e = 3.5f * U;
    q.a = partD(o, cx - e, cy - e); q.b = partD(o, cx + e, cy - e);
    q.c = partD(o, cx - e, cy + e); q.d = partD(o, cx + e, cy + e);
    g_count[C_PROBE] += 4;
  }
  return q;
}
static inline float patchD(const Patch& q, float x, float y, int i, int j) {
  if (!q.flat) return eyeD(q.o, x, y);
  float u = (float)i * 0.14285714f, v = (float)j * 0.14285714f;
  float t = q.a + (q.b - q.a) * u, w = q.c + (q.d - q.c) * u;
  return t + (w - t) * v;
}

static void renderParts(int look) {
  float glow = F(17), pt = F(22), pa = F(23);
  bool lit = look == 0 || look == 4;
  float reach = lit && glow > 0.01f ? 0.27f : 0.012f;       // how far a part can colour a pixel
  float half = 4.0f * U * 1.4143f;
  u32 key = 2166136261u;                                    // anything that repaints the whole backdrop
  for (int i = 1; i < 7; i++) key = (key ^ (u32)(int)(F(i) * 1023.0f)) * 16777619u;
  if (pa > 0.01f || F(31) > 0.004f) key = 0;
  for (int ty = 0; ty < H; ty += 8) for (int tx = 0; tx < W; tx += 8) {
    float cx = ((float)tx + 3.5f) * U - ASP, cy = ((float)ty + 3.5f) * U - 1.0f;
    g_count[C_TILE]++;
    if (ROUND && len2(cx, cy) > 1.0f + half) {              // behind the round bezel
      for (int j = 0; j < 8; j++) for (int i = 0; i < 8; i++) put(tx + i, ty + j, 0);
      g_count[C_FILL] += 64; continue;
    }
    // settle the tile from one sample per part
    Patch eL = patch(32, cx, cy, reach, half), eR = patch(54, cx, cy, reach, half);
    Patch mq; mq.on = mq.flat = false; if (F(88) > 0.01f) mq = patch(76, cx, cy, reach, half * 1.15f);
    bool mo = mq.on, bL = false, bR = false; int ns = 0; u8 near[NS];
    { float m = half * 1.25f + reach;
      bL = browD(90, cx, cy) < m; bR = browD(98, cx, cy) < m; g_count[C_PROBE] += 2; }
    for (int i = 0; i < NS; i++) { int o = i * SS; if (S(o) > 0.5f) {
      float dx = cx - S(o + 1), dy = cy - S(o + 2), r = S(o + 3) * 1.45f + half + 0.01f;
      if (dx * dx + dy * dy < r * r) near[ns++] = (u8)o; } }
    float ck = F(28); bool chk = false;
    if (ck > 0.01f) { float dx = abs(cx) - F(30), dy = cy - F(29); chk = len2(dx * 0.7f, dy) < 0.24f + half; }
    bool busy = eL.on || eR.on || mo || bL || bR || ns || chk;
    u32& idle = g_idle[(ty >> 3) * (W >> 3) + (tx >> 3)];
    if (!busy && key && idle == key) continue;
    idle = busy ? 0 : key;
    float pv[4] = { 0.0f, 0.0f, 0.0f, 0.0f };
    for (int j = 0; j < 8; j++) {
      float y = ((float)(ty + j) + 0.5f) * U - 1.0f;
      for (int i = 0; i < 8; i++) {
        float x = ((float)(tx + i) + 0.5f) * U - ASP;
        Px p = backdrop(x, y);
        if (pa > 0.01f) {                                   // one pattern sample per 2x2
          if (!((i | j) & 1)) pv[i >> 1] = patternV(pt, x + 0.5f * U, y + 0.5f * U, F(24)) * pa;
          add(p, look == 0 || look == 4 ? 10 : 7, pv[i >> 1]);
        }
        if (busy) {
          if (chk) {
            float dx = (abs(x) - F(30)) * 0.62f, dy = y - F(29), q = sat(1.0f - (dx * dx + dy * dy) * 60.0f);
            if (q > 0.0f) over(p, F(13), F(14), F(15), q * q * ck);
          }
          if (eL.on) shadeEye(p, 32, patchD(eL, x, y, i, j), x, y, look);
          if (eR.on) shadeEye(p, 54, patchD(eR, x, y, i, j), x, y, look);
          if (mo) { float u = 1.0f, l = 1.0f; float d = mq.flat ? patchD(mq, x, y, i, j) : mouthD(x, y, u, l); shadeMouth(p, d, u, l, x, look); }
          if (bL) { float d = browD(90, x, y); over(p, F(7), F(8), F(9), sat(0.5f - d * PXU) * F(97)); }
          if (bR) { float d = browD(98, x, y); over(p, F(7), F(8), F(9), sat(0.5f - d * PXU) * F(105)); }
          for (int k = 0; k < ns; k++) { int o = near[k];
            over(p, S(o + 7), S(o + 8), S(o + 9), sat(0.5f - spriteD(o, x, y) * PXU) * S(o + 6)); }
        }
        if (F(31) > 0.004f) over(p, 1.0f, 1.0f, 1.0f, F(31));
        put(tx + i, ty + j, pack(p.r, p.g, p.b, tx + i, ty + j));
      }
    }
    g_count[C_BG] += 64;
    if (pa > 0.01f) g_count[C_PATTERN] += 16;
    if (eL.on) g_count[eL.flat ? C_LERP : C_EYE] += 64;
    if (eR.on) g_count[eR.flat ? C_LERP : C_EYE] += 64;
    if (mo) g_count[mq.flat ? C_LERP : C_MOUTH] += 64;
    g_count[C_BROW] += ((u32)bL + (u32)bR) * 64; g_count[C_SPRITE] += (u32)ns * 64;
  }
}

API float* kao_frame() { return g_frame; }
API float* kao_sprites() { return g_sprites; }
API u16* kao_pixels() { return g_fb; }
API u8* kao_dirty() { return g_dirty; }
API u32* kao_counts() { return g_count; }

API void kao_render(int w, int h, int round) {
  W = w; H = h; ROUND = round != 0;
  U = 2.0f / (float)h; PXU = (float)h * 0.5f; ASP = (float)w / (float)h;
  for (int i = 0; i < C_N; i++) g_count[i] = 0;
  for (int i = 0; i < (W / 8) * (H / 8); i++) g_dirty[i] = 0;
  float glow = F(17);
  for (int i = 0; i < 128; i++) {
    float d = (float)i * 0.015625f, k = 1.0f - d / 0.3f;
    g_glow[i] = k > 0.0f ? glow * 0.5f * k * k * k : 0.0f;
  }
  for (int i = 0; i <= 64; i++) {
    float t = sat(sqrt((float)i / 64.0f) * 1.08f); t = t * t * (3.0f - 2.0f * t);
    for (int c = 0; c < 3; c++) g_bg[i][c] = mixf(F(1 + c), F(4 + c), t);
  }
  int look = (int)(F(16) + 0.5f);
  static int was = -1; int now = look + W * 8 + (F(25) > 0.02f ? 4096 : 0);
  if (now != was || F(25) > 0.02f) for (u32 i = 0; i < sizeof(g_idle) / 4; i++) g_idle[i] = 0;
  was = now;
  if (look == 2) renderDots();
  else if (look == 5) renderEmber();
  else renderParts(look);
  // glitch: rows slide sideways. Cheap here because it only moves finished pixels.
  float gl = F(25);
  if (gl > 0.02f) {
    float t = floor(F(0) * 14.0f);
    for (int y = 0; y < H; y++) {
      float k = hash1(floor((float)y / 14.0f) * 3.7f + t);
      if (k < 1.0f - gl * 0.55f) continue;
      int s = (int)((hash1(k * 91.0f) - 0.5f) * 60.0f * gl); if (!s) continue;
      u16 row[MAXW]; u16* r = g_fb + y * W;
      for (int x = 0; x < W; x++) { int q = x + s; row[x] = r[q < 0 ? q + W : (q >= W ? q - W : q)]; }
      for (int x = 0; x < W; x++) put(x, y, row[x]);
      g_count[C_FILL] += (u32)W;
    }
  }
  u32 n = 0; for (int i = 0; i < (W / 8) * (H / 8); i++) n += g_dirty[i];
  g_count[C_DIRTY] = n;
}
