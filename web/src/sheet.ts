// Contact sheet for checking art: sheet.html?ch=cooper&t=0.9&r=both|studio|board&dev=stack|rig&ex=a,b
import { Animator } from './animator'; import { Studio } from './studio'; import { Device } from './device'; import { CAST } from './cast'; import { EXPRESSIONS } from './expressions'; import { to8888, drawMs, BOARDS } from './board';
const q = new URLSearchParams(location.search), rig = q.get('dev') === 'rig', W = rig ? 240 : 320, H = 240;
const st = new Studio(2); st.size(W, H, rig); const T0 = performance.now(); while (!st.allReady) await new Promise(r => setTimeout(r, 50)); console.info('shaders', Math.round(performance.now() - T0), 'ms');
const dv = await Device.load('/face.wasm'); dv.w = W; dv.h = H; dv.round = rig;
const chs = q.get('ch') ? q.get('ch')!.split(',') : CAST.map(c => c.id), exs = q.get('ex') ? q.get('ex')!.split(',') : EXPRESSIONS.map(e => e.id), r = q.get('r') ?? 'both';
const out = document.getElementById('o')!; out.style.gridTemplateColumns = `repeat(${q.get('n') ?? 8},1fr)`;
const add = (c: HTMLCanvasElement, l: string) => { const d = document.createElement('div'); c.style.width = '100%'; c.style.display = 'block'; d.append(c, l); out.append(d); };
for (const id of chs) for (const e of exs) for (const T of (q.get('t') ?? '1.1').split(',').map(Number)) {
  const a = new Animator(); a.round = rig; a.setCharacter(CAST.find(c => c.id === id)!, true); for (let i = 0; i < 40; i++) a.update(1 / 60);
  a.setExpression(e); const vis = q.get('v'); if (vis) a.speech = { on: true, viseme: vis, level: 0.8, beat: 0 };
  for (let i = 0; i < T * 60; i++) { a.update(1 / 60); if (i > T * 60 - 14) st.render(a.frame); } st.render(a.frame);
  if (r !== 'board') { const c = document.createElement('canvas'); c.width = W * 2; c.height = H * 2; c.getContext('2d')!.drawImage(st.canvas, 0, 0); add(c, `${id} ${e}`); }
  if (r !== 'studio') { dv.render(a.frame); a.update(1 / 30); const w = dv.render(a.frame); const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d')!, im = x.createImageData(W, H); to8888(dv.pixels, new Uint32Array(im.data.buffer)); x.putImageData(im, 0, 0); add(c, `board ${JSON.stringify(w)}`.slice(0, 0) + `${id} ${e} ${drawMs(w, BOARDS[rig ? 'rig' : 'stack']).toFixed(1)}ms`); }
}
document.title = 'ready';
