// The one description of what a face looks like, compiled twice:
//   - as GLSL ES 3.00 into the studio shader (web/src/studio.ts)
//   - as C++ into the board renderer (core/face.cpp -> WASM here, ESP32-S3 later)
// So it stays inside the subset both languages accept: floats only, every
// literal suffixed with f, no vectors, no structs. The prelude in each host
// supplies F(i) (frame slot i), S(i) (sprite slot i), ATAN2 and the maths names.
//
// Space: y runs -1 (top) to 1 (bottom); x runs -aspect..aspect.
// Frame slots are documented in web/src/frame.ts.

float sat(float v) { return min(max(v, 0.0f), 1.0f); }
float mixf(float a, float b, float t) { return a + (b - a) * t; }
float len2(float x, float y) { return sqrt(x * x + y * y); }
float frac(float v) { return v - floor(v); }
float hash1(float n) { return frac(sin(n * 12.9898f) * 43758.547f); }

// smooth maximum: carves one shape with another and leaves a soft corner
float smax(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0f) / k;
  return max(a, b) + h * h * k * 0.25f;
}

float sdBox(float x, float y, float w, float h, float r) {
  float ax = abs(x) - w + r;
  float ay = abs(y) - h + r;
  float ox = max(ax, 0.0f);
  float oy = max(ay, 0.0f);
  return min(max(ax, ay), 0.0f) + sqrt(ox * ox + oy * oy) - r;
}

float sdSeg(float x, float y, float ax, float ay, float bx, float by) {
  float px = x - ax; float py = y - ay;
  float dx = bx - ax; float dy = by - ay;
  float t = sat((px * dx + py * dy) / (dx * dx + dy * dy));
  return len2(px - dx * t, py - dy * t);
}

// unit shapes: roughly fill -1..1
float sdHeart(float x, float y) {
  float k = 1.72f;
  float qx = abs(x) / k;
  float qy = 0.56f - y / k;
  if (qx + qy > 1.0f) {
    return (len2(qx - 0.25f, qy - 0.75f) - 0.35355f) * k;
  }
  float m = max(qx + qy, 0.0f) * 0.5f;
  float a = qx * qx + (qy - 1.0f) * (qy - 1.0f);
  float b = (qx - m) * (qx - m) + (qy - m) * (qy - m);
  float d = sqrt(min(a, b));
  return (qx > qy ? d : -d) * k;
}

float sdStar(float x, float y, float r, float rf) {
  float k1x = 0.809017f; float k1y = -0.587785f;
  float px = abs(x); float py = -y;
  float d = max(k1x * px + k1y * py, 0.0f) * 2.0f;
  px -= d * k1x; py -= d * k1y;
  d = max(-k1x * px + k1y * py, 0.0f) * 2.0f;
  px += d * k1x; py -= d * k1y;
  px = abs(px); py -= r;
  float bx = rf * 0.587785f; float by = rf * 0.809017f - 1.0f;
  float h = min(max((px * bx + py * by) / (bx * bx + by * by), 0.0f), r);
  float s = py * bx - px * by;
  return len2(px - bx * h, py - by * h) * (s < 0.0f ? -1.0f : 1.0f);
}

float sdSpark(float x, float y) {           // four-point twinkle
  float ax = abs(x); float ay = abs(y);
  return (sqrt(ax + 0.0001f) + sqrt(ay + 0.0001f) - 1.0f) * 0.45f;
}

float sdSpiral(float x, float y, float spin) {
  float r = len2(x, y);
  float a = (ATAN2(y, x) + spin) * 0.159155f;
  float pitch = 0.44f;
  float v = frac(r / pitch - a) - 0.5f;
  return max(abs(v) * pitch - 0.105f, r - 1.0f);
}

float sdArcUp(float x, float y, float t) {  // the happy eye, an upside-down U
  float qy = y - 0.38f;
  float r = 0.86f;
  if (qy < 0.0f) { return abs(len2(x, qy) - r) - t; }
  return len2(abs(x) - r, qy) - t;
}

float sdSpinner(float x, float y, float spin) {
  float c = cos(spin); float s = sin(spin);
  float qx = x * c + y * s; float qy = y * c - x * s;
  float r = 0.78f; float t = 0.17f;
  if (qx > 0.0f && qy > 0.0f) {             // one quarter is the gap
    return min(len2(qx - r, qy), len2(qx, qy - r)) - t;
  }
  return abs(len2(x, y) - r) - t;
}

float sdBars(float x, float y, float phase, float level) {
  float cell = 0.5f;
  float i = floor((x + 1.0f) / cell);
  i = min(max(i, 0.0f), 3.0f);
  float cx = -1.0f + (i + 0.5f) * cell;
  float h = 0.16f + (0.18f + 0.66f * level) * (0.5f + 0.5f * sin(phase * (2.3f + i * 0.7f) + i * 2.1f));
  return sdBox(x - cx, y, 0.15f, h, 0.14f);
}

float sdLens(float x, float y) {            // almond, for the burning eye
  float ax = abs(x); float ay = abs(y);
  float d = 0.62f; float r = 1.1766f;       // two circles meeting at x = +-1
  if ((ax - 1.0f) * d > ay) { return len2(ax - 1.0f, ay); }
  return len2(ax, ay + d) - r;
}

// 0 rounded box, 1 heart, 2 star, 3 spiral, 4 cross, 5 tick, 6 happy arc,
// 7 spinner, 8 equaliser bars, 9 lens
float shapeD(float sh, float x, float y, float w, float h, float rnd, float spin) {
  float m = min(w, h);
  if (sh < 0.5f) { return sdBox(x, y, w, h, m * rnd); }
  float ux = x / w; float uy = y / h;
  if (sh < 1.5f) { return sdHeart(ux, uy) * m; }
  if (sh < 2.5f) { return (sdStar(ux, uy, 1.05f, 0.5f) - 0.09f) * m; }
  if (sh < 3.5f) { return sdSpiral(ux, uy, spin) * m; }
  if (sh < 4.5f) {
    float a = (ux + uy) * 0.70711f; float b = (uy - ux) * 0.70711f;
    return min(sdBox(a, b, 1.0f, 0.24f, 0.2f), sdBox(a, b, 0.24f, 1.0f, 0.2f)) * m;
  }
  if (sh < 5.5f) {
    return (min(sdSeg(ux, uy, -0.75f, 0.08f, -0.2f, 0.62f), sdSeg(ux, uy, -0.2f, 0.62f, 0.8f, -0.6f)) - 0.2f) * m;
  }
  if (sh < 6.5f) { return sdArcUp(ux, uy, 0.2f) * m; }
  if (sh < 7.5f) { return sdSpinner(ux, uy, spin) * m; }
  if (sh < 8.5f) { return sdBars(ux, uy, spin, F(26)) * m; }
  return sdLens(ux, uy) * m;
}

// Signed distance to an eye. o = 32 (left) or 54 (right).
float eyeD(int o, float x, float y) {
  float w = F(o + 2); float h = F(o + 3);
  if (w < 0.004f || h < 0.002f) { return 9.0f; }
  float dx = x - F(o); float dy = y - F(o + 1);
  float c = F(o + 4); float s = F(o + 5);
  float lx = dx * c + dy * s; float ly = dy * c - dx * s;
  float mx = F(o + 9);
  float d = 0.0f;
  if (mx < 0.999f) { d = shapeD(F(o + 7), lx, ly, w, h, F(o + 6), F(o + 17)); }
  if (mx > 0.001f) {
    float e = shapeD(F(o + 8), lx, ly, w, h, F(o + 6), F(o + 17));
    d = mx < 0.999f ? mixf(d, e, mx) : e;   // blending distances IS the morph
  }
  float lt = F(o + 10);
  float k = 0.05f;
  if (lt > 0.002f) {
    d = smax(d, (-h + 2.0f * h * lt + F(o + 11) * lx) - ly, k);
  }
  float lb = F(o + 12);
  if (lb > 0.002f) {
    float u = lx / w; float cv = F(o + 13) * h * 1.25f;
    float v = u * u; float q = 1.0f / (1.0f + 0.6f * v * v);      // the arch levels off past the corners, or light leaks down below them
    float g = 2.0f * cv * u * (1.0f - 0.6f * v * v) * q * q / w;
    d = smax(d, (ly - (h - 2.0f * h * lb + cv * v * q)) / sqrt(1.0f + g * g), k);
  }
  float ho = F(o + 18);
  if (ho > 0.002f) { d = mixf(d, abs(d + 0.03f) - 0.022f, ho); }
  return d;
}

// Distance to one lip line: y = -cv (u^2 - 0.45) + h (1 - u^4) + ripple, |u| <= 1.
// Walks to the nearest point of the curve, so corners stay round and the glow has no seams.
float lipD(float lx, float ly, float w, float cv, float h, float wv, float ph) {
  float q = min(max(lx, -w), w); float iw = 1.0f / w; float dy = 0.0f;
  for (int i = 0; i < 3; i++) {
    float u = q * iw; float u2 = u * u;
    dy = -cv * (u2 - 0.45f) + h * (1.0f - u2 * u2) - ly;
    float s = (-2.0f * cv * u - 4.0f * h * u2 * u) * iw;
    float c = (-2.0f * cv - 12.0f * h * u2) * iw * iw;
    if (wv > 0.001f) { dy += wv * sin(u * 8.0f + ph); s += wv * 8.0f * iw * cos(u * 8.0f + ph); }
    if (i == 2) { break; }
    q -= (q - lx + dy * s) / (1.0f + s * s + max(dy * c, 0.0f));
    q = min(max(q, -w), w);
  }
  return len2(q - lx, dy);
}

// Mouth: two lip lines, or an oval once it is taller than it is wide.
// up / lo come back as the height below the upper lip and below the lower one.
float mouthD(float x, float y, OUTF up, OUTF lo) {
  float w = F(78);
  float lx = x - F(76);
  float ly = y - F(77) - F(81) * lx;
  float u = min(max(lx / w, -1.0f), 1.0f); float u2 = u * u;
  float cv = F(80); float wv = F(86); float op = F(79); float b = F(89);
  float cy = -cv * (u2 - 0.45f);
  if (wv > 0.001f) { cy += wv * sin(u * 8.0f + F(87)); }
  float pr = op * (1.0f - u2 * u2);
  up = ly - cy + pr * (1.0f - b);
  lo = ly - cy - pr * (1.0f + b);
  float d = 0.0f;
  float r = sat((op / w - 0.55f) * 2.5f);
  if (r < 1.0f) {
    d = lipD(lx, ly, w, cv, -op * (1.0f - b), wv, F(87));
    if (op > 0.003f) {
      d = min(d, lipD(lx, ly, w, cv, op * (1.0f + b), wv, F(87)));
      if (abs(lx) < w && up > 0.0f && lo < 0.0f) { d = -d; }
    }
  }
  if (r > 0.0f) {
    float ey = ly - cv * 0.45f - op * b;
    float ax = lx / w; float ay = ey / op; float k = len2(ax, ay);
    float e = k * (k - 1.0f) / max(len2(ax / w, ay / op), 0.001f);
    e = max(e, -min(w, op));
    up = mixf(up, ey + op, r); lo = mixf(lo, ey - op, r);
    d = mixf(d, e, r);
  }
  return d - F(82);
}

float browD(int o, float x, float y) {
  if (F(o + 7) < 0.01f) { return 9.0f; }
  float dx = x - F(o); float dy = y - F(o + 1);
  float c = F(o + 4); float s = F(o + 5);
  float lx = dx * c + dy * s; float ly = dy * c - dx * s;
  float l = F(o + 2);
  float u = min(max(lx / l, -1.0f), 1.0f);
  ly += F(o + 6) * (1.0f - u * u);
  return len2(lx - u * l, ly) - F(o + 3) * (1.0f - 0.35f * u * u);
}

// Sprites: 1 dot, 2 heart, 3 twinkle, 4 drop, 5 Z, 6 ?, 7 !, 8 ring, 9 note, 10 streak
float spriteD(int o, float x, float y) {
  float sz = S(o + 3);
  float dx = (x - S(o + 1)) / sz; float dy = (y - S(o + 2)) / sz;
  float c = S(o + 4); float s = S(o + 5);
  float a = dx * c + dy * s; float b = dy * c - dx * s;
  float t = S(o);
  float d;
  if (t < 1.5f) { d = len2(a, b) - 1.0f; }
  else if (t < 2.5f) { d = sdHeart(a, b); }
  else if (t < 3.5f) { d = sdSpark(a, b); }
  else if (t < 4.5f) {
    float k = sat((b + 1.0f) * 0.62f);
    d = len2(a, b - 0.35f) - 0.65f;
    if (b < 0.35f) { d = max(abs(a) - 0.65f * k, -1.0f - b); }
  }
  else if (t < 5.5f) {
    d = min(min(sdSeg(a, b, -0.6f, -0.75f, 0.6f, -0.75f), sdSeg(a, b, 0.6f, -0.75f, -0.6f, 0.75f)), sdSeg(a, b, -0.6f, 0.75f, 0.6f, 0.75f)) - 0.17f;
  }
  else if (t < 6.5f) {
    float r = len2(a, b + 0.42f);
    d = (a < 0.0f && b > -0.42f) ? min(len2(a + 0.45f, b + 0.42f), len2(a, b - 0.03f)) : abs(r - 0.45f);
    d = min(min(d, sdSeg(a, b, 0.0f, 0.03f, 0.0f, 0.3f)) - 0.17f, len2(a, b - 0.8f) - 0.2f);
  }
  else if (t < 7.5f) { d = min(sdSeg(a, b, 0.0f, -0.8f, 0.0f, 0.2f) - 0.2f, len2(a, b - 0.75f) - 0.22f); }
  else if (t < 8.5f) { d = abs(len2(a, b) - 0.92f) - 0.045f; }
  else if (t < 9.5f) { d = min(len2(a + 0.25f, b - 0.6f) - 0.36f, min(sdSeg(a, b, 0.05f, 0.6f, 0.05f, -0.8f), sdSeg(a, b, 0.05f, -0.8f, 0.65f, -0.45f)) - 0.1f); }
  else { d = sdBox(a, b, 1.0f, 0.09f, 0.09f); }
  return d * sz;
}

// Backdrop patterns: 1 rain, 2 radar, 3 ripples, 4 rays, 5 progress ring
float patternV(float t, float x, float y, float ph) {
  if (t < 1.5f) {
    float cx = floor(x * 11.0f);
    float cy = floor(y * 11.0f);
    float h = hash1(cx + 31.0f);
    float v = frac(y * 0.36f - ph * (0.25f + h * 0.4f) + h * 7.0f);
    float gx = frac(x * 11.0f) - 0.5f; float gy = frac(y * 11.0f) - 0.5f;
    float on = hash1(cx * 3.1f + cy * 7.7f + floor(ph * 5.0f + h * 9.0f)) > 0.35f ? 1.0f : 0.35f;
    float g = max(abs(gx), abs(gy)) < 0.33f ? on : 0.0f;
    return v * v * v * g;
  }
  float r = len2(x, y);
  if (t < 2.5f) {
    float a = frac((ATAN2(y, x) - ph) * 0.159155f);
    float ring = abs(frac(r * 2.6f) - 0.5f) > 0.475f ? 0.32f : 0.0f;
    return a * a * a * a * 0.7f + ring;
  }
  if (t < 3.5f) {
    float v = frac(r * 1.35f - ph);
    return v * v * v * v * sat(1.35f - r * 0.8f);
  }
  if (t < 4.5f) {
    float v = sin(ATAN2(y, x) * 9.0f + ph);
    return sat(v * 6.0f) * sat(r * 1.1f - 0.1f);
  }
  float a = frac(ATAN2(x, -y) * 0.159155f);
  float d = abs(r - 0.9f);
  return d < 0.035f ? (a < F(27) ? 1.0f : 0.16f) : 0.0f;
}

float vnoise(float x, float y) {
  float ix = floor(x); float iy = floor(y);
  float fx = x - ix; float fy = y - iy;
  fx = fx * fx * (3.0f - 2.0f * fx); fy = fy * fy * (3.0f - 2.0f * fy);
  float n = ix + iy * 57.0f;
  return mixf(mixf(hash1(n), hash1(n + 1.0f), fx), mixf(hash1(n + 57.0f), hash1(n + 58.0f), fx), fy);
}
