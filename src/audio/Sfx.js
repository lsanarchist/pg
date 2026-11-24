/** Malé syntetické zvuky cez Web Audio API (bez zvukových súborov). Predvolene vypnuté. */
export class Sfx {
  constructor() {
    this.enabled = false;
    this.ctx = null;
  }

  setEnabled(on) {
    this.enabled = on;
    if (on && !this.ctx) this.ctx = new AudioContext();
    if (on) this.ctx.resume();
  }

  tone(freq, { dur = 0.08, type = 'sine', gain = 0.08, slide = 0, delay = 0 } = {}) {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  click() {
    this.tone(880, { dur: 0.04, type: 'square', gain: 0.03 });
  }

  lever() {
    this.tone(180, { dur: 0.25, type: 'sawtooth', gain: 0.05, slide: -90 });
  }

  reelStop(i) {
    this.tone(120 + i * 30, { dur: 0.14, type: 'triangle', gain: 0.12, slide: -60 });
  }

  step(i) {
    this.tone([660, 520, 780][i] ?? 600, { dur: 0.03, type: 'sine', gain: 0.018 });
  }

  win(big) {
    const notes = big ? [523, 659, 784, 1047, 1319] : [523, 659, 784];
    notes.forEach((f, k) => this.tone(f, { dur: 0.18, type: 'triangle', gain: 0.08, delay: k * 0.09 }));
  }

  lose() {
    this.tone(220, { dur: 0.35, type: 'sine', gain: 0.06, slide: -80 });
  }
}
