import '@fontsource-variable/bricolage-grotesque'; import './style.css';
import { Animator } from './animator'; import { Studio } from './studio'; import { Device } from './device'; import { BoardSim, BOARDS, LINKS, to8888, type Mode } from './board';
import { CAST, byId, type Character } from './cast'; import { EXPRESSIONS } from './expressions'; import { Speech } from './speech'; import { Stage } from './robots'; import { Show } from './show';
import { OWN, SHARED } from './lines'; import { parse } from './speech';
import { G, LOOK } from './frame';

const $ = <E extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as E;
const el = (tag: string, text = '', p: Record<string, string> = {}) => { const e = document.createElement(tag); e.textContent = text; for (const k in p) e.setAttribute(k, p[k]); return e; };
const MODES: { id: Mode; name: string; note: string }[] = [
  { id: 'hybrid', name: 'Best of both', note: 'The server sends numbers, the robot draws' }, { id: 'board', name: 'All on the robot', note: 'No server, the chip does everything' },
  { id: 'stream', name: 'Streamed video', note: 'The server draws and sends pictures' }, { id: 'studio', name: 'No limits', note: 'Pretend the hardware is perfect' }];

await Promise.all([document.fonts.load('700 40px "Bricolage Grotesque Variable"'), document.fonts.load('300 40px "Bricolage Grotesque Variable"')]);    // the robots' stickers are drawn with it
const [dev, thumbDev] = await Promise.all([Device.load(), Device.load()]); thumbDev.w = 160; thumbDev.h = 120;
const studio = new Studio(3), sim = new BoardSim(dev), face = new Animator(), speech = new Speech(), stage = new Stage($('stage'), sim.canvas);
let robot: 'stack' | 'rig' = 'stack', view: 'robot' | 'screen' | 'compare' = 'robot', busy = false;
speech.known = new Set(EXPRESSIONS.map(e => e.id));

// ---- pickers
function radio<X extends string>(host: HTMLElement, items: { id: X; html: (b: HTMLElement) => void }[], on: (id: X) => void) {
  const bs = items.map(i => { const b = el('button', '', { type: 'button', role: 'radio', 'data-id': i.id }); i.html(b); b.onclick = () => on(i.id); host.append(b); return b; });
  host.onkeydown = e => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); const i = bs.indexOf(document.activeElement as HTMLElement), n = bs[(i + d + bs.length) % bs.length]; n.focus(); n.click(); };
  return (id: string) => bs.forEach(b => { const y = b.dataset.id === id; b.setAttribute('aria-checked', String(y)); b.tabIndex = y ? 0 : -1; });
}
const thumbs = CAST.map(c => { const a = new Animator(); a.setCharacter(c, true); a.t = Math.random() * 9; const cv = document.createElement('canvas'); cv.width = 160; cv.height = 120; const x = cv.getContext('2d')!, im = x.createImageData(160, 120); return { a, cv, x, im, px: new Uint32Array(im.data.buffer) }; });
const markCast = radio($('cast'), CAST.map((c, i) => ({ id: c.id, html: b => { b.title = c.blurb; b.append(thumbs[i].cv, c.name); } })), id => setCharacter(byId(id)));
const markRobot = radio($('robot'), [{ id: 'stack' as const, html: b => b.append('StackChan') }, { id: 'rig' as const, html: b => b.append('RIG-Arm') }], setRobot);
const markView = radio($('view'), [{ id: 'robot' as const, html: b => b.append('Robot') }, { id: 'screen' as const, html: b => b.append('Screen') }, { id: 'compare' as const, html: b => b.append('Compare') }], setView);
const markMode = radio($('modes'), MODES.map(m => ({ id: m.id, html: b => b.append(el('b', m.name), el('span', m.note)) })), setMode);
const markLink = radio($('links'), LINKS.map(l => ({ id: l.id, html: b => b.append(l.name) })), setLink);
const exBtns = new Map<string, HTMLElement>();
for (const g of ['Feelings', 'Reactions', 'Working', 'Showing off']) { const d = el('div'); d.append(el('strong', g)); for (const e of EXPRESSIONS.filter(e => e.group === g)) { const b = el('button', e.name, { type: 'button' }); b.onclick = () => setExpression(e.id); exBtns.set(e.id, b); d.append(b); } $('exprs').append(d); }

function setCharacter(c: Character, keepVoice = false) {
  face.setCharacter(c); stage.colour(c.stage); document.documentElement.style.setProperty('--stage', c.stage); markCast(c.id);
  const v = $<HTMLSelectElement>('voice'); if (!keepVoice && [...v.options].some(o => o.value === c.voice)) v.value = c.voice;
}
function setRobot(id: 'stack' | 'rig') { robot = id; const b = BOARDS[id]; sim.setBoard(b); face.round = b.round; studio.size(b.w, b.h, b.round); stage.robot = id; stage.orbit.x = id === 'rig' ? 0.62 : 0.34; markRobot(id); fit(); }
function setView(v: typeof view) { view = v; markView(v); $('screens').hidden = v === 'robot'; $('figA').hidden = v !== 'compare'; fit(); }
function setMode(m: Mode) { sim.setMode(m); markMode(m); }
function setLink(id: string) { sim.setLink(LINKS.find(l => l.id === id)!); markLink(id); }
let settle = 0;
function setExpression(id: string) { clearTimeout(settle); face.setExpression(id); exBtns.forEach((b, k) => b.setAttribute('aria-pressed', String(k === id))); }
speech.onMark = setExpression;
// hold the last look for a beat, then relax
speech.onEnd = () => { if (!show.on) settle = window.setTimeout(() => { if (!speech.playing) setExpression('neutral'); }, 900); };

// ---- talking
const msg = (t: string, bad = false) => { $('msg').textContent = t; $('msg').className = bad ? 'bad' : ''; };
const history: { role: string; content: string }[] = [];
async function say(e?: Event) {
  e?.preventDefault(); if (busy) return; if (speech.playing) { speech.stop(); setExpression('neutral'); return; }
  let text = $<HTMLInputElement>('text').value; busy = true; const go = $<HTMLButtonElement>('go'); go.disabled = true; go.textContent = 'Thinking'; msg('');
  try {
    speech.audio(); const c = face.character;
    if ($<HTMLInputElement>('ask').checked) {
      setExpression('thinking'); const q = text; const r = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: q, who: c.name, about: c.blurb, history }) });
      if (!r.ok) throw new Error('It could not think of an answer. Check that Ollama is running.'); text = (await r.json()).text; history.push({ role: 'user', content: q }, { role: 'assistant', content: text });
    }
    const clip = await speech.prepare(text, $<HTMLSelectElement>('voice').value); go.textContent = 'Stop'; go.disabled = false; busy = false; await speech.play(clip);
  } catch (x) { msg((x as Error).message, true); setExpression('neutral'); } finally { busy = false; go.disabled = false; go.textContent = 'Say it'; }
}
$('say').addEventListener('submit', say);

// ---- ready-made lines
const picker = $('picker'), nice = (l: string) => parse(l.replace(/\[pause[^\]]*\]/g, ''), speech.known).text;
function openPicker(on: boolean) {
  picker.hidden = !on; $('lines').setAttribute('aria-expanded', String(on)); if (!on) return; picker.textContent = '';
  for (const [name, lines] of [[`${face.character.name}'s own`, OWN[face.character.id]], ...SHARED] as [string, string[]][]) { const g = el('section'); g.append(el('h3', name)); for (const l of lines) { const b = el('button', nice(l), { type: 'button' }); b.onclick = () => use(l); g.append(b); } picker.append(g); }
  picker.scrollTop = 0; picker.querySelector('button')?.focus({ preventScroll: true });
}
async function use(l: string) { openPicker(false); $('lines').focus(); $<HTMLInputElement>('ask').checked = false; $<HTMLInputElement>('text').value = l; own = false; if (speech.playing) { speech.stop(); await new Promise(r => setTimeout(r, 30)); } void say(); }
$('lines').onclick = () => openPicker(!!picker.hidden);
let recent: string[] = [];
$('any').onclick = () => { const all = [...OWN[face.character.id], ...OWN[face.character.id], ...SHARED.flatMap(s => s[1])].filter(l => !recent.includes(l)); const l = all[Math.floor(Math.random() * all.length)]; recent = [l, ...recent].slice(0, 25); void use(l); };
addEventListener('pointerdown', e => { if (!picker.hidden && !picker.contains(e.target as Node) && e.target !== $('lines')) openPicker(false); });
$('spk').onchange = () => { speech.speaker = $<HTMLInputElement>('spk').checked; };
let lastCap = '', own = false;
function captions() {
  const c = speech.clip, n = speech.spoken, key = c ? c.text + n : ''; if (key === lastCap) return; lastCap = key; const p = $('caption'); p.textContent = '';
  if (c && (show.on || view === 'robot')) { const s = el('span'); s.append(el('b', c.text.slice(0, n)), c.text.slice(n)); p.append(s); }
}

// ---- pointer: drag to look around the robot, and its eyes follow you
let drag = false, lastMove = -9;
const st = $('stage'); st.onpointerdown = e => { drag = true; st.setPointerCapture(e.pointerId); }; st.onpointerup = st.onpointercancel = () => { drag = false; };
addEventListener('pointermove', e => { if (drag) { stage.orbit.x -= e.movementX * 0.007; stage.orbit.y = Math.max(-0.12, Math.min(1.1, stage.orbit.y + e.movementY * 0.005)); return; } if (e.pointerType === 'mouse') { lastMove = performance.now(); const w = innerWidth - 326; face.gaze = { x: Math.max(-1, Math.min(1, (e.clientX - w / 2) / (w * 0.5))), y: Math.max(-1, Math.min(1, (e.clientY - innerHeight * 0.45) / (innerHeight * 0.5))) }; } });
st.onwheel = e => stage.wheel(e.deltaY);

function fit() {
  const w = innerWidth, r = $('stage').getBoundingClientRect(); stage.resize(r.width, r.height); stage.shift = show.on || w <= 860 ? 0 : 163 / w; stage.drop = show.on ? 0.045 : w <= 860 ? 0 : 0.02;
  const b = BOARDS[robot]; $('screens').className = b.round ? 'round' : ''; const box = $('screens').getBoundingClientRect(), n = view === 'compare' ? 2 : 1;
  const W = Math.min((box.width - (n - 1) * 26) / n - 20, 760), H = box.height - 60, k = Math.max(0.3, Math.min(W / b.w, H / b.h));
  for (const id of ['cvA', 'cvB']) { const c = $<HTMLCanvasElement>(id); c.style.width = b.w * k + 'px'; c.style.height = b.h * k + 'px'; } $<HTMLCanvasElement>('cvB').width = b.w; $<HTMLCanvasElement>('cvB').height = b.h;
}

// ---- side panel
const tl = $<HTMLCanvasElement>('tl'), tx = tl.getContext('2d')!; const LANE = { wifi: 0, cpu: 1, spi: 2 } as const, COL: Record<string, string> = { video: '#ffc861', params: '#ffc861', decode: '#8ff0d8', draw: '#8ff0d8', push: '#a9c4ff' };
function timeline(now: number) {
  const d = Math.min(2, devicePixelRatio), w = tl.clientWidth, h = tl.clientHeight; if (!w) return; if (tl.width !== (w * d | 0)) { tl.width = w * d | 0; tl.height = h * d; } tx.setTransform(d, 0, 0, d, 0, 0); tx.clearRect(0, 0, w, h);
  tx.font = '560 12px "Bricolage Grotesque Variable"'; const L = 58, S = 250, X = (t: number) => L + (t - now + S) / S * (w - L - 6);
  ['WiFi', 'Chip', 'Screen'].forEach((n, i) => { tx.fillStyle = '#c3cee4'; tx.fillText(n, 9, 22 + i * 28); tx.fillStyle = '#23345a'; tx.fillRect(L, 9 + i * 28, w - L - 6, 18); });
  if (sim.stats.route === 'studio') return; tx.save(); tx.beginPath(); tx.rect(L, 0, w - L - 6, h); tx.clip();
  for (const b of sim.bars) { tx.fillStyle = COL[b.kind]; tx.fillRect(X(b.a), 9 + LANE[b.lane] * 28, Math.max(1.4, X(b.b) - X(b.a) - 0.8), 18); } tx.restore();
}
function why(): string {
  const s = sim.stats, m = sim.mode, off = !sim.link.mbps, ember = face.frame.f[G.look] === LOOK.ember, b = sim.board.name;
  if (m === 'studio') return `This is the face with no chip, screen or WiFi in the way. No real ${b} can do this; it's here so you can compare.`;
  if (m === 'board') return ember ? `Fire is more than this chip can draw properly, so you get a chunkier flame. It still runs with no server at all.` : `The chip draws every frame itself. WiFi can fail and nothing changes, but the robot has to run its own animation.`;
  if (m === 'stream') return off ? `No WiFi, no pictures. The last frame just sits there, which is the weakness of streaming.` : `Every frame is a JPEG the robot must receive, unpack and push to the screen. Any face works, but it lags and it stutters when WiFi does.`;
  if (off) return `The server is gone, so the robot keeps blinking and breathing by itself until it comes back.`;
  return s.route === 'stream' ? `This face is too heavy for the chip, so the server is streaming it as video. If WiFi gets bad, the robot switches to its own simpler version.` : `Only ${s.bytes | 0} bytes per frame cross the WiFi: where each eyelid, pupil and lip should be. The chip draws the rest, so it stays sharp and quick.`;
}
let nextNums = 0, lastWhy = '';
function numbers(now: number) {
  if (now < nextNums) return; nextNums = now + 250; const s = sim.stats, perfect = s.route === 'studio';
  const rows: [string, string][] = [['Frames per second', s.fps.toFixed(0)], ['Delay from server to eye', perfect || sim.mode === 'board' ? 'None' : !sim.link.mbps ? 'Lost' : `${s.latency.toFixed(0)} ms`], [s.route === 'stream' ? 'Unpacking each picture' : 'Drawing each frame', perfect ? 'None' : `${s.cpu.toFixed(0)} ms`], ['Sending it to the screen', perfect ? 'None' : `${s.push.toFixed(0)} ms`], ['WiFi used', s.kbps > 999 ? `${(s.kbps / 1000).toFixed(1)} Mbit/s` : `${s.kbps.toFixed(0)} kbit/s`]];
  const dl = $('nums'); if (dl.children.length !== 10) { dl.textContent = ''; rows.forEach(() => dl.append(el('dt'), el('dd'))); } rows.forEach(([a, b], i) => { dl.children[i * 2].textContent = a; dl.children[i * 2 + 1].textContent = b; });
  const y = why(); if (y !== lastWhy) $('why').textContent = lastWhy = y;
}

// ---- the show
const show = new Show({ face, speech, stage, setCharacter: c => setCharacter(c, true), setRobot, setView, setMode, setLink, setExpression, fit: () => fit(), quit: () => endShow() });
let before: (() => void) | null = null;
async function startShow() {
  if (show.on) return; speech.stop(); speech.audio(); const b = $<HTMLButtonElement>('show'), keep = { c: face.character, robot, view, m: sim.mode, l: sim.link.id }; b.disabled = true;
  try {
    await show.prepare((n, all) => { b.textContent = `Rehearsing ${n} of ${all}`; });
    before = () => { setCharacter(keep.c); setRobot(keep.robot); setView(keep.view); setMode(keep.m); setLink(keep.l); setExpression('neutral'); };
    document.body.classList.add('show'); $('quit').hidden = false; $('quit').focus(); void show.run().finally(endShow); fit();
  } catch (x) { msg((x as Error).message, true); } finally { b.disabled = false; b.textContent = 'Watch the show'; }
}
function endShow() { if (!before) return; show.stop(); speech.stop(); document.body.classList.remove('show'); $('quit').hidden = true; const f = before; before = null; f(); fit(); $('show').focus(); }
$('show').onclick = startShow; $('quit').onclick = endShow; addEventListener('keydown', e => { if (e.key === 'Escape') { if (!picker.hidden) { openPicker(false); $('lines').focus(); return; } if (show.on) endShow(); else if (speech.playing) { speech.stop(); setExpression('neutral'); } } });

// ---- go
await document.fonts.ready;
const server = await speech.load(); const sel = $<HTMLSelectElement>('voice');
for (const f of [...new Set(speech.voices.map(v => v.family))]) { const g = document.createElement('optgroup'); g.label = f; for (const v of speech.voices.filter(v => v.family === f)) { const o = new Option(v.name, v.id); o.disabled = !v.ok; o.title = v.note; g.append(o); } sel.append(g); }
if (!server) { msg('Only the four SAM voices work right now, because the voice server is off. Run start.ps1 to get the rest.'); }
else fetch('/api/brain').then(r => r.json()).then(b => { $('askwrap').hidden = !b.model; }).catch(() => {});
$('ask').onchange = () => { $('tlabel').textContent = $<HTMLInputElement>('ask').checked ? 'Ask it something' : 'Line to say. Put a mood in brackets, like [happy], to change face, or [pause] to wait.'; $<HTMLInputElement>('text').value = ''; };
const text = $<HTMLInputElement>('text'); text.oninput = () => { own = true; };
const pick = setCharacter; $('cast').addEventListener('click', () => { if (!own) text.value = OWN[face.character.id][0]; });
setRobot('stack'); setView('robot'); setMode('hybrid'); setLink('normal'); pick(CAST[0]); setExpression('neutral'); text.value = OWN.cooper[0];
addEventListener('resize', fit); fit();

let last = performance.now(), turn = 0, frameNo = 0; const A = $<HTMLCanvasElement>('cvA'), ax = A.getContext('2d')!, bx = $<HTMLCanvasElement>('cvB').getContext('2d')!;
function tick() {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now; frameNo++;
  if (now - lastMove > 2500 && !show.on) face.gaze = null;
  face.speech = speech.frame(); face.update(dt);
  const needs = view === 'compare' || sim.mode === 'studio' || sim.mode === 'stream' || face.ch.look === LOOK.ember || sim.stats.route !== 'board'; if (needs || frameNo < 5) studio.render(face.frame);
  sim.tick(now, face.frame, studio.canvas); const src = sim.stats.route === 'studio' ? studio.canvas : sim.canvas;
  if (view !== 'screen' && view !== 'compare') stage.source(src);
  if (view !== 'robot') { const c = bx.canvas, hi = src === studio.canvas; if (hi && c.width !== src.width) { c.width = src.width; c.height = src.height; } if (!hi && c.width !== src.width) { c.width = src.width; c.height = src.height; } bx.drawImage(src, 0, 0); }
  if (view === 'compare') { if (A.width !== studio.canvas.width) { A.width = studio.canvas.width; A.height = studio.canvas.height; } ax.drawImage(studio.canvas, 0, 0); }
  stage.quiet = view !== 'robot'; stage.update(dt, face.body, face.ch.led, face.speech.level, face.alive, face.t);
  if (!show.on) { const i = turn++ % CAST.length, h = thumbs[i]; h.a.update(Math.min(0.05, dt * CAST.length)); h.a.update(Math.min(0.05, dt * CAST.length * 0.5)); thumbDev.render(h.a.frame); to8888(thumbDev.pixels, h.px); h.x.putImageData(h.im, 0, 0); timeline(now); numbers(now); }
  captions(); requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
Object.assign(window, { kao: { face, sim, speech, stage, studio, show, setCharacter, setRobot, setView, setMode, setLink, setExpression, startShow } });
document.body.dataset.ready = '1';
