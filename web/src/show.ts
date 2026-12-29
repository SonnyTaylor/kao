import type { Animator } from './animator'; import type { Speech, Clip, Tune } from './speech'; import type { Stage } from './robots'; import type { Mode } from './board'; import { byId, type Character } from './cast';

export interface Rig { face: Animator; speech: Speech; stage: Stage; setCharacter(c: Character): void; setRobot(r: 'stack' | 'rig'): void; setView(v: 'robot' | 'screen' | 'compare'): void; setMode(m: Mode): void; setLink(l: string): void; setExpression(e: string): void; fit(): void; quit(): void }
interface Beat { who?: string; robot?: 'stack' | 'rig'; view?: 'robot' | 'screen' | 'compare'; mode?: Mode; link?: string; ex?: string; cam?: [number, number, number]; wait?: number; say?: string; voice?: string; tune?: Tune; hold?: number; gaze?: [number, number] | null; wake?: boolean; sleep?: boolean; at?: [number, Omit<Beat, 'say' | 'at'>][] }
const n = (...x: number[]): [number, number][] => { const o: [number, number][] = []; for (let i = 0; i < x.length; i += 2) o.push([x[i], x[i + 1]]); return o; };

/** The running order. One line per beat; faces inside a line are in [brackets]. */
const SCRIPT: Beat[] = [
  { who: 'cooper', robot: 'stack', view: 'robot', mode: 'hybrid', link: 'normal', ex: 'sleep', cam: [0.5, 0.05, 0.72], wake: true, wait: 1.6 },
  { ex: 'yawn', wait: 2.1 },
  { cam: [0.12, 0.08, 0.62], say: "[surprised] Oh! [happy] Hello. How long have you been sitting there? [curious] Wait. Is this thing on?", hold: 0.3 },
  { cam: [-0.3, 0.12, 0.85], say: "[joy] It is! I have a face! [wink] And between you and me, it's a very good one.", hold: 0.5 },
  { cam: [0.3, 0.1, 0.8], say: "[thinking] But I only fit one personality at a time, so, [party] let me show you the others!", hold: 0.5 },
  { who: 'mochi', ex: 'surprised', cam: [0, 0.02, 0.55], wait: 0.7 },
  { say: "[love] Hello! I am Mochi! I am very small, and I love you!", hold: 0.2 },
  { say: "[curious] What is that? [scared] Is it a cat? [cry] Please, no cats!", hold: 0.5 },
  { ex: 'shy', say: 'Meow meow. Meow?', voice: 'chi-cat', cam: [-0.4, 0.06, 0.7], at: [[1.2, { ex: 'surprised' }], [2.6, { ex: 'joy' }]], hold: 0.3 },
  { who: 'dot', ex: 'loading', cam: [0.42, 0.1, 0.8], wait: 1.3 },
  { say: "[focus] Good evening. I am Dot. I have eight hundred lights, [equalizer] and I use all of them.", hold: 0.2 },
  { say: 'boots and cats', voice: 'chi-beatbox', cam: [-0.2, 0.04, 0.62], ex: 'groove', at: [[1.9, { ex: 'equalizer', cam: [0.25, 0.1, 0.62] }], [3.7, { ex: 'matrix' }]], hold: 0.2 },
  { ex: 'smug', wait: 1.1 },
  { who: 'vesper', robot: 'rig', ex: 'sleepy', cam: [0.9, 0.06, 1], wait: 1.5 },
  { cam: [0.4, 0.04, 0.5], say: "[smug] Finally. Something with a neck. [skeptical] You're still using lights? How sweet.", hold: 0.3 },
  { cam: [0.12, 0.06, 0.4], say: "[wink] Watch the eyes. Everyone does.", hold: 0.8, at: [[1.6, { gaze: [0.8, -0.3] }], [2.2, { gaze: [-0.7, 0.2] }], [2.9, { gaze: null }]] },
  { who: 'scope', ex: 'scan', cam: [0.55, 0.08, 0.62], wait: 1.4 },
  { say: "[listening] I have been listening to all of this. [thinking] My voice is from nineteen eighty four. [success] It still works!", hold: 0.3 },
  { robot: 'stack', who: 'scope', view: 'compare', mode: 'hybrid', ex: 'happy', say: "Here is the honest part. On the left, what a big computer draws. On the right, what a tiny chip can really show.", hold: 0.3 },
  { who: 'ember', view: 'compare', ex: 'neutral', wait: 0.9 },
  { say: "[angry] Some of us are too much for a tiny chip. The server must draw me, and send me through the air.", hold: 0.2 },
  { mode: 'stream', link: 'bad', say: "[scared] And when the signal is weak, this is what becomes of me.", hold: 1.2 },
  { mode: 'hybrid', link: 'off', ex: 'neutral', say: "So the robot keeps a smaller fire of its own. Lose the signal. I will still be here.", hold: 0.8 },
  { view: 'robot', link: 'normal', robot: 'rig', cam: [0.45, -0.02, 0.5], ex: 'angry', wait: 1.6 },
  { who: 'cooper', robot: 'stack', ex: 'happy', cam: [0.35, 0.1, 0.85], say: "[joy] Okay! That is everyone. [curious] Oh, one more thing. [groove] I can sing now.", hold: 0.3 },
  { voice: 'chi-sing-low', cam: [-0.25, 0.05, 0.62], ex: 'groove', say: 'I was built to make you smile. Won\'t you stay with me a while?', tune: { bpm: 112, notes: n(48, 1, 52, .5, 55, 1, 57, .5, 55, 1, 52, 1, 55, 2, 0, 1, 53, .5, 57, 1, 55, .5, 53, 1, 52, .5, 50, 1, 48, 3) }, at: [[2, { ex: 'love', cam: [0.2, 0.08, 0.6] }], [4.6, { ex: 'groove' }], [7, { ex: 'love' }]], hold: 0.4 },
  { cam: [0.1, 0.08, 0.75], say: "[shy] Thank you for watching. [wink] Your turn. Type something, and I'll say it.", hold: 1 },
];

export class Show {
  on = false; at = 0; private to = 0; private clips = new Map<Beat, Clip>(); private id = 0; private timers: number[] = [];
  constructor(private r: Rig) {}
  async prepare(tell: (n: number, all: number) => void) {
    const q: [Beat, string][] = []; let who = 'cooper'; for (const b of SCRIPT) { who = b.who ?? who; if (b.say) q.push([b, b.voice ?? byId(who).voice]); }
    if (!this.r.speech.server) throw new Error('The show needs the voice server. Run start.ps1, then reload this page.');
    let done = 0; const all = q.length; tell(0, all);
    const work = async () => { for (let j = q.shift(); j; j = q.shift()) { this.clips.set(j[0], this.clips.get(j[0]) ?? await this.r.speech.prepare(j[0].say!, j[1], j[0].tune)); tell(++done, all); } };
    await Promise.all([work(), work(), work()]);
  }
  private apply(b: Beat) {
    const r = this.r; if (b.robot) r.setRobot(b.robot); if (b.who) r.setCharacter(byId(b.who)); if (b.view) r.setView(b.view); if (b.mode) r.setMode(b.mode); if (b.link) r.setLink(b.link); if (b.ex) r.setExpression(b.ex);
    if (b.cam) { r.stage.orbit.x = b.cam[0]; r.stage.orbit.y = b.cam[1]; r.stage.close(b.cam[2]); } if (b.gaze !== undefined) r.face.gaze = b.gaze && { x: b.gaze[0], y: b.gaze[1] };
  }
  async run() {
    const me = ++this.id, ok = () => this.on && me === this.id, nap = (s: number) => new Promise<void>(d => { this.timers.push(setTimeout(d, s * 1000)); this.wakes.push(d); });
    this.on = true; this.to = 0; this.r.fit(); this.r.face.gaze = null; this.r.stage.slow = true;
    for (this.at = 0; this.at < SCRIPT.length; this.at++) {
      const b = SCRIPT[this.at]; if (!ok()) return; this.apply(b);
      if (this.at < this.to) continue;
      if (b.wake) { this.r.face.alive = 0; for (let i = 0; i <= 40 && ok(); i++) { this.r.face.alive = Math.min(1, i / 36); await nap(0.03); } }
      if (b.wait) await nap(b.wait); if (!ok()) return;
      if (b.say) { b.at?.forEach(([t, x]) => this.timers.push(setTimeout(() => ok() && this.apply(x), t * 1000))); await this.r.speech.play(this.clips.get(b)!); }
      if (!ok()) return; if (b.hold) await nap(b.hold); this.r.face.gaze = null;
    }
  }
  /** jump ahead to a beat, still setting the scene along the way */
  skip(n: number) { this.to = n; this.timers.forEach(clearTimeout); this.timers = []; this.wakes.forEach(f => f()); this.wakes = []; this.r.speech.stop(); }
  private wakes: (() => void)[] = [];
  stop() { this.on = false; this.id++; this.timers.forEach(clearTimeout); this.timers = []; this.wakes.forEach(f => f()); this.wakes = []; this.r.face.alive = 1; this.r.face.gaze = null; this.r.stage.slow = false; this.r.stage.orbit.x = 0.34; this.r.stage.orbit.y = 0.1; this.r.stage.close(1); }
}
