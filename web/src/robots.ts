import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Body } from './expressions';

/** Small serial servo (SCS0009 class): 0.29 degree steps, a top speed, and inertia. */
class Servo {
  a = 0; v = 0;
  constructor(public lo: number, public hi: number, private vmax = 330, private acc = 3600) {}
  step(want: number, dt: number) {
    const q = Math.round(Math.min(this.hi, Math.max(this.lo, want)) / 0.293) * 0.293, e = q - this.a;
    const go = Math.sign(e) * Math.min(this.vmax, Math.sqrt(2 * this.acc * Math.abs(e)) * 0.8, Math.abs(e) / 0.03);
    this.v += Math.max(-this.acc * dt, Math.min(this.acc * dt, go - this.v)); this.a += this.v * dt; return this.a * Math.PI / 180;
  }
}
const std = (color: string, roughness = 0.5, metalness = 0) => new T.MeshStandardMaterial({ color, roughness, metalness });
const add = (p: T.Object3D, g: T.BufferGeometry, m: T.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = o.receiveShadow = true; p.add(o); return o; };
const grp = (p: T.Object3D, x = 0, y = 0, z = 0) => { const g = new T.Group(); g.position.set(x, y, z); p.add(g); return g; };

export class Stage {
  renderer: T.WebGLRenderer; scene = new T.Scene(); cam = new T.PerspectiveCamera(24, 1, 1, 4000);
  tex: T.CanvasTexture; which: 'stack' | 'rig' = 'stack'; orbit = { x: 0.34, y: 0.1 }; shift = 0; drop = 0; quiet = false; slow = false; private z = 1; private size = 0; private ox = 0.34; private oy = 0.1; private zoom = 1;
  private stack = new T.Group(); private rig = new T.Group(); private leds: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>[] = [];
  private s: Record<string, Servo> = { pan: new Servo(-150, 150), tilt: new Servo(5, 85), yaw: new Servo(-140, 140), sh: new Servo(-80, 70), el: new Servo(0, 140), wr: new Servo(-120, 120), nod: new Servo(-100, 70) };
  private j: Record<string, T.Group> = {}; private screen: T.MeshBasicMaterial; private floor = std('#8fd3c4', 0.95); private glow = new T.PointLight('#fff', 0, 260, 1.6); private bg = new T.Color('#8fd3c4'); private want = new T.Color('#8fd3c4');
  private hemi = new T.HemisphereLight('#ffffff', '#ffffff', 0.75);

  constructor(host: HTMLElement, face: HTMLCanvasElement) {
    const r = this.renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(2, devicePixelRatio)); r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap; r.toneMapping = T.NoToneMapping; host.append(r.domElement);
    const pm = new T.PMREMGenerator(r); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; this.scene.environmentIntensity = 0.32;
    this.tex = new T.CanvasTexture(face); this.tex.colorSpace = T.SRGBColorSpace; this.tex.generateMipmaps = false; this.tex.minFilter = T.LinearFilter; this.tex.magFilter = T.LinearFilter;
    this.screen = new T.MeshBasicMaterial({ map: this.tex, toneMapped: false });
    this.scene.background = this.bg;
    const fl = new T.Mesh(new T.CircleGeometry(1600, 48), new T.ShadowMaterial({ opacity: 0.2 })); fl.rotation.x = -Math.PI / 2; fl.receiveShadow = true; this.scene.add(fl);
    const key = new T.DirectionalLight('#fff6ea', 1.75); key.position.set(-160, 330, 240); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 9; key.shadow.bias = -0.0006; key.shadow.normalBias = 0.6;
    const c = key.shadow.camera; c.left = c.bottom = -340; c.right = c.top = 340; c.near = 50; c.far = 900; this.scene.add(key, this.hemi, this.glow);
    const rim = new T.DirectionalLight('#ffffff', 0.9); rim.position.set(220, 180, -220); this.scene.add(rim);
    this.buildStack(); this.buildRig(); this.scene.add(this.stack, this.rig); this.rig.visible = false;
  }

  // 54 x 70.5 x 61.5 mm, the size on M5Stack's page; details from their product pictures
  private buildStack() {
    const sh = std('#dcdddf', 0.55), rear = std('#d3d4d7', 0.6), dark = std('#53555a', 0.65), blk = std('#0b0c10', 0.45), ink = std('#1c1f26', 0.8), g = this.stack, side = Math.PI / 2;
    const poly = (pts: number[][], depth: number, bev = 0.8) => { const q = new T.Shape(); pts.forEach(([x, y], i) => i ? q.lineTo(x, y) : q.moveTo(x, y)); q.closePath(); const e = new T.ExtrudeGeometry(q, { depth: depth - bev * 2, bevelEnabled: true, bevelSize: bev, bevelThickness: bev, bevelSegments: 3 }); e.translate(0, 0, -(depth - bev * 2) / 2); return e; };
    const card = (w: number, h: number, draw: (x: CanvasRenderingContext2D) => void) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return new T.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.6 }); };
    // foot: a chamfered plate with a slot, and a turntable
    const H = 26, k = 10; add(g, poly([[-H, -H + k], [-H + k, -H], [-1.7, -H], [-1.7, -H + 11], [1.7, -H + 11], [1.7, -H], [H - k, -H], [H, -H + k], [H, H - k], [H - k, H], [-H + k, H], [-H, H - k]], 9.5, 1), dark, 0, 4.9, 0, side);
    for (const x of [-18, 18]) for (const z of [-15, 15]) add(g, new T.CylinderGeometry(2, 2, 0.4, 24), blk, x, 9.75, z);
    add(g, new T.CylinderGeometry(21, 21.5, 2.6, 72), blk, 0, 10.4, 0);
    const pan = this.j.pan = grp(g, 0, 12, 0); add(pan, new T.CylinderGeometry(20, 20.5, 3, 72), dark, 0, 1, 0); add(pan, new RoundedBoxGeometry(37, 11, 33, 4, 2), std('#c4c6ca', 0.6), 0, 6.5, -7);
    add(pan, new RoundedBoxGeometry(36, 25, 29, 4, 2.5), dark, 0, 20, -10); add(pan, new RoundedBoxGeometry(26, 12, 20, 4, 1.5), sh, 0, 35, -10);
    const head = this.j.tilt = grp(pan, 0, 26, -7);            // tilts about the servo inside the shell
    const y0 = 4.5, core = grp(head, 0, y0, 26.5);
    add(core, new RoundedBoxGeometry(54, 54, 15, 6, 5), sh);
    const glass = add(core, new RoundedBoxGeometry(49.6, 49.6, 2, 5, 0.98), blk, 0, 0, 7.05); glass.receiveShadow = false;
    const rr = new T.Shape(), a = 24.7, r = 4; rr.moveTo(-a + r, -a); rr.lineTo(a - r, -a); rr.absarc(a - r, -a + r, r, -side, 0, false); rr.lineTo(a, a - r); rr.absarc(a - r, a - r, r, 0, side, false); rr.lineTo(-a + r, a); rr.absarc(-a + r, a - r, r, side, Math.PI, false); rr.lineTo(-a, -a + r); rr.absarc(-a + r, -a + r, r, Math.PI, side * 3, false);
    glass.visible = false; const gl = add(core, new T.ExtrudeGeometry(rr, { depth: 0.5, bevelEnabled: true, bevelSize: 0.3, bevelThickness: 0.3, curveSegments: 20 }), blk, 0, 0, 7.2); gl.castShadow = false;
    const p = add(core, new T.PlaneGeometry(40.6, 30.5), this.screen, 0, 3.6, 8.06); p.castShadow = p.receiveShadow = false;
    const dot = (x: number, r: number, m: T.Material, z = 8.06) => { add(core, new T.CircleGeometry(r, 28), m, x, -18.6, z).castShadow = false; };
    dot(0, 1.7, std('#e0843a', 0.5)); dot(0, 1.35, std('#101319', 0.3), 8.1); dot(0, 0.6, std('#3d5a78', 0.2), 8.14); for (const x of [-17, 17]) dot(x, 0.55, std('#33363d')); for (const x of [6, 9]) dot(x, 0.6, std('#33363d'));
    // right side: speaker holes and the maker's mark. left side: button and ports
    for (let i = 0; i < 9; i++) for (let j = 0; j < 3; j++) if (i + j < 10) add(core, new T.CylinderGeometry(0.55, 0.55, 0.3, 12), ink, 27, 21 - i * 2.7 - j * 0.9, 3.6 - j * 2.6, 0, 0, side).castShadow = false;
    const m5 = add(core, new T.PlaneGeometry(9, 9), card(128, 128, x => { x.fillStyle = '#8f9297'; x.font = '300 84px "Bricolage Grotesque Variable"'; x.textAlign = 'center'; x.fillText('M5', 64, 92); }), 27.06, -13, 0, 0, side); m5.castShadow = false;
    add(core, new RoundedBoxGeometry(1, 6, 3.4, 4, 0.48), sh, -27.1, 15, 0); add(core, new RoundedBoxGeometry(0.5, 9, 3, 4, 0.24), blk, -26.95, 0, 0); add(core, new RoundedBoxGeometry(0.6, 9.5, 4.4, 2, 0.2), std('#8c2f22', 0.6), -26.95, -15, 0);
    // rear shell: two cheeks and a roof, open at the back, cut away underneath
    for (const s of [-1, 1]) {
      add(head, poly([[19, -27 + y0], [19, 27 + y0], [-27, 27 + y0], [-27, -6 + y0], [-12, -27 + y0]].map(([z, y]) => [-z, y]), 3.4), rear, s * 25.3, 0, 0, 0, side);
      for (let i = 0; i < 3; i++) { const c = [2, 8.5, 15][i]; add(head, new T.CylinderGeometry(2.9, 2.9, 0.4, 32), std('#7d8086', 0.7), s * 27, y0 + 17, 5 - c, 0, 0, side).castShadow = false; add(head, new T.CylinderGeometry(1.9, 1.9, 0.5, 32), blk, s * 27.02, y0 + 17, 5 - c, 0, 0, side).castShadow = false; }
      const tag = card(560, 90, x => { x.fillStyle = '#fff'; x.fillRect(0, 0, 560, 90); x.fillStyle = '#111'; x.font = '700 74px "Bricolage Grotesque Variable"'; x.textBaseline = 'middle'; x.fillText('StackChan', 24, 48); x.beginPath(); x.moveTo(436, 0); x.lineTo(560, 0); x.lineTo(560, 90); x.lineTo(404, 90); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.arc(478, 34, 6, 0, 7); x.arc(522, 34, 6, 0, 7); x.fill(); x.fillRect(482, 58, 36, 5); });
      const lab = add(head, new T.PlaneGeometry(42, 6.75), tag, s * 27.08, y0 + 1, 13); lab.castShadow = false; lab.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(new T.Vector3(0, s, 0), new T.Vector3(0, 0, 1), new T.Vector3(s, 0, 0)));
      // twelve lights, six under a frosted strip on each top edge
      for (let i = 0; i < 6; i++) { const m = std('#5f8c92', 0.35); m.emissive = new T.Color('#4fe0c0'); const l = add(head, new RoundedBoxGeometry(4.6, 1.7, 6.3, 3, 0.7), m, s * 24.7, y0 + 26.9, 14.6 - i * 6.6) as (typeof this.leds)[0]; l.castShadow = false; this.leds.push(l); }
    }
    add(head, new RoundedBoxGeometry(45, 3, 45.6, 3, 1), rear, 0, y0 + 25.6, -4); add(head, new T.BoxGeometry(47, 49, 1), std('#123a34', 0.7), 0, y0, 18.4);
    for (const x of [-13, 0, 13]) add(head, new RoundedBoxGeometry(9, 0.3, 4, 2, 0.12), std('#c4c6ca', 0.4), x, y0 + 27.2, 2).castShadow = false;
    g.scale.setScalar(2.05);
  }

  // Proportions read off a product photo and scaled to its 250 mm height. Upper arm leans back, forearm comes forward.
  private buildRig() {
    const wh = std('#eeeef0', 0.55), gy = std('#a9acb1', 0.6, 0.1), dk = std('#14161b', 0.5), al = std('#d6d9de', 0.28, 0.85), scr = std('#b9bcc2', 0.3, 0.8), g = this.rig;
    /** a flat bar with round ends: pivot at 0, the other end at y = len */
    const bar = (len: number, r: number, th: number) => {
      const s = new T.Shape(); s.absarc(0, 0, r - 1.6, Math.PI, 0, false); s.absarc(0, len, r - 1.6, 0, Math.PI, false); s.closePath();
      const q = new T.ExtrudeGeometry(s, { depth: th - 3.2, bevelEnabled: true, bevelSize: 1.6, bevelThickness: 1.6, bevelSegments: 4, curveSegments: 40 }); q.translate(0, 0, -(th - 3.2) / 2); q.rotateY(Math.PI / 2); return q;
    };
    const cyl = (r: number, h: number, r2 = r) => new T.CylinderGeometry(r, r2, h, 72), side = Math.PI / 2;
    for (let i = 0; i < 4; i++) {                              // four lengths of aluminium rail
      const f = grp(g); f.rotation.y = Math.PI / 4 + i * side;
      add(f, new RoundedBoxGeometry(24, 23, 20, 3, 1.5), gy, 0, 17, 27); add(f, new T.BoxGeometry(15, 16, 34), dk, 0, 15, 50);
      for (const x of [-7.6, 7.6]) for (const y of [7.6, 22.6]) add(f, new RoundedBoxGeometry(4.6, 4.6, 36, 2, 0.8), al, x, y, 50);
      add(f, new RoundedBoxGeometry(22, 23, 11, 4, 2.6), gy, 0, 15.5, 71); add(f, cyl(6, 5), gy, 0, 2.4, 71);
    }
    add(g, new T.CylinderGeometry(25, 27, 25, 8), gy, 0, 17, 0, 0, Math.PI / 8); add(g, cyl(22, 8, 25), gy, 0, 33, 0);
    const yaw = this.j.yaw = grp(g, 0, 37, 0); add(yaw, cyl(18, 34), gy, 0, 17, 0); add(yaw, cyl(16.6, 2), gy, 0, 34.6, 0); add(yaw, cyl(13, 14), gy, 16, 24, 0, 0, 0, side);
    for (const y of [6, 26]) add(yaw, cyl(1.4, 1), scr, 9, y, 15.8, side, 0, 0);
    const sh = this.j.sh = grp(yaw, 27, 24, 0); add(sh, bar(88, 16.5, 17), gy);
    for (const [y, z] of [[4, 8], [40, 11], [84, 9]]) add(sh, cyl(1.7, 1), scr, 8.6, y, z, 0, 0, side);
    const c = document.createElement('canvas'); c.width = 512; c.height = 128; const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.font = '700 118px "Bricolage Grotesque Variable"'; x.textBaseline = 'middle'; x.fillText('luwu', 120, 60); x.beginPath(); x.arc(56, 66, 44, 0, 7); x.fill();
    const word = add(sh, new T.PlaneGeometry(52, 13), new T.MeshBasicMaterial({ map: new T.CanvasTexture(c), transparent: true, opacity: 0.75 }), 8.72, 42, -1); word.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(new T.Vector3(0, 1, 0), new T.Vector3(0, 0, 1), new T.Vector3(1, 0, 0))); word.castShadow = false;
    const el = this.j.el = grp(sh, 0, 88, 0); add(el, cyl(14.5, 16), gy, -13, 0, 0, 0, 0, side); add(el, cyl(13, 20, 14), gy, -20, 15, 0);
    const wr = this.j.wr = grp(el, -20, 25, 0); add(wr, cyl(13, 26), wh, 0, 13, 0); add(wr, bar(46, 11.5, 13), wh, 8, 8, 0); add(wr, new RoundedBoxGeometry(2, 30, 13, 3, 0.9), wh, 15, 22, 0);
    for (const y of [4, 28]) add(wr, cyl(1.4, 1), scr, 16, y, 4, 0, 0, side);
    const nod = this.j.nod = grp(wr, 0, 54, 0); add(nod, cyl(7.6, 3), wh, 15, 0, 0, 0, 0, side); add(nod, new T.BoxGeometry(0.6, 1.3, 13), dk, 16.7, 0, 0, 0.5); add(nod, new RoundedBoxGeometry(17, 17, 40, 4, 3), wh, -4, 5, 17);
    add(nod, cyl(6.4, 13), wh, -4, 1, 41, side); add(nod, cyl(4.4, 1), dk, -4, 1, 47.8, side); add(nod, cyl(1.9, 1), scr, -4, 1, 48.2, side);        // camera
    const hd = grp(nod, -4, 31, 24); add(hd, cyl(21, 72), wh, 0, 0, 0, side); add(hd, new T.TorusGeometry(19.4, 1.7, 20, 90), wh, 0, 0, 35.8); add(hd, new T.TorusGeometry(19.4, 1.7, 20, 90), wh, 0, 0, -35.8);
    add(hd, new T.CircleGeometry(15.2, 72), dk, 0, 0, 36.15).castShadow = false; const p = add(hd, new T.CircleGeometry(13.85, 96), this.screen, 0, 0, 36.4); p.castShadow = p.receiveShadow = false;
    for (const s of [-1, 1]) { add(hd, cyl(4.2, 5), wh, s * 20.6, 3, -22, 0, 0, side); add(hd, cyl(1.7, 44, 2.3), wh, s * 22, 26, -22); add(hd, new T.SphereGeometry(1.7, 20, 12), wh, s * 22, 48, -22); }
    for (let i = 0; i < 6; i++) add(hd, cyl(0.9, 0.5), dk, 0, 20.9, -8 + i * 4); for (let i = 0; i < 3; i++) add(hd, new T.BoxGeometry(0.6, 7 - i, 1), dk, 20.9, -3, 2 + i * 2.2, 0.6);
  }

  set robot(w: 'stack' | 'rig') { this.which = w; this.stack.visible = w === 'stack'; this.rig.visible = w === 'rig'; }
  source(c: HTMLCanvasElement) { if (this.tex.image !== c || this.size !== c.width) { this.tex.dispose(); this.tex.image = c; this.size = c.width; } this.tex.needsUpdate = true; }
  colour(hex: string) { this.want.set(hex); }
  resize(w: number, h: number) { this.renderer.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }

  update(dt: number, b: Required<Body>, led: string, level: number, power: number, t: number) {
    this.stack.visible = !this.quiet && this.which === 'stack'; this.rig.visible = !this.quiet && this.which === 'rig';
    const s = this.s, j = this.j, k = 1 - Math.exp(-dt * (this.slow ? 1.5 : 5)); this.bg.lerp(this.want, 1 - Math.exp(-dt * 4)); this.hemi.groundColor.copy(this.bg); this.floor.color.copy(this.bg);
    this.ox += (this.orbit.x - this.ox) * k; this.oy += (this.orbit.y - this.oy) * k; this.z += (this.zoom - this.z) * k; const L = new T.Color(led), rig = this.which === 'rig';
    if (!rig) {
      j.pan.rotation.y = s.pan.step(b.pan, dt); j.tilt.rotation.x = -s.tilt.step(12 + b.tilt * 0.7, dt); j.tilt.rotation.z = 0;
      this.leds.forEach((m, i) => { const n = i % 6, bar = Math.max(0, Math.min(1, level * 7 - (5 - n))), idle = 0.32 + 0.22 * Math.sin(t * 2 - n * 0.7); m.material.emissive.copy(L); m.material.emissiveIntensity = power * (level > 0.02 ? 0.2 + bar * 1.1 : idle); });
    } else {
      const up = b.lift, D = 180 / Math.PI;                    // lift straightens the arm, lean brings it forward, the head stays level unless told to nod
      j.yaw.rotation.y = s.yaw.step(b.pan * 0.9, dt); j.sh.rotation.x = s.sh.step(-35 + up * 0.7 + b.lean * 0.9, dt); j.el.rotation.x = s.el.step(71 - up * 1.4 + b.lean * 0.2, dt);
      j.wr.rotation.y = s.wr.step(b.roll * 0.8, dt); j.nod.rotation.x = s.nod.step(-(j.sh.rotation.x + j.el.rotation.x) * D - b.tilt * 0.9, dt);
    }
    const face = rig ? j.nod : j.tilt; this.glow.color.copy(L); this.glow.intensity = power * (rig ? 260 : 380) * (0.5 + level * 0.7); face.getWorldPosition(this.glow.position); this.glow.position.z += rig ? 95 : 130;
    const R = (rig ? 925 : 600) * this.z * Math.max(1, 1.15 / Math.max(0.5, this.cam.aspect)), y = rig ? 137 + Math.max(0, 1 - this.z) * 165 : 84 + Math.max(0, 1 - this.z) * 34;
    this.cam.position.set(Math.sin(this.ox) * Math.cos(this.oy) * R, y + 14 + Math.sin(this.oy) * R, Math.cos(this.ox) * Math.cos(this.oy) * R); this.cam.lookAt(0, y, 0);
    const el = this.renderer.domElement; this.cam.setViewOffset(el.width, el.height, this.shift * el.width, this.drop * el.height, el.width, el.height);
    this.renderer.render(this.scene, this.cam);
  }
  wheel(d: number) { this.zoom = Math.min(1.7, Math.max(0.45, this.zoom * Math.exp(d * 0.0009))); }
  close(z: number) { this.zoom = z; }
}
