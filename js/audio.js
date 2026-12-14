// All sound is synthesised here; there are no audio files.
let ctx = null, out = null, muted = false, lastHit = 0;

export function setMuted(m) { muted = m; if (out) out.gain.value = m ? 0 : 0.6; }
export const isMuted = () => muted;

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    out = ctx.createGain(); out.gain.value = muted ? 0 : 0.6; out.connect(ctx.destination);
  }
  if (ctx.state === "suspended") ctx.resume();
}

function tone(freq, dur, type, vol, slide = 1, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.02);
}

function noise(dur, from, to, vol) {
  if (!ctx || muted) return;
  const t = ctx.currentTime, n = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.Q.value = 1.2;
  f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f); f.connect(g); g.connect(out); src.start(t);
}

export const sfx = {
  hit(power, volume = 1) {
    if (!ctx || ctx.currentTime - lastHit < 0.04) return;
    lastHit = ctx.currentTime;
    const k = Math.min(1, power / 600);
    tone(190 - k * 90, 0.12 + k * 0.16, "sine", (0.25 + k * 0.5) * volume, 0.45);
    tone(520 + k * 200, 0.06, "square", (0.04 + k * 0.1) * volume, 0.5);
    if (k > 0.5) noise(0.14, 1800, 300, 0.22 * volume);
  },
  post(volume = 1) { tone(880, 0.09, "square", 0.1 * volume, 0.6); tone(330, 0.12, "sine", 0.2 * volume, 1.6); },
  crown(mine) { if (mine) [0, 7, 12].forEach((s, i) => tone(523 * 2 ** (s / 12), 0.14, "triangle", 0.18, 1, i * 0.06)); else tone(392, 0.1, "triangle", 0.08, 0.8); },
  anchor() { tone(700, 0.08, "square", 0.08, 1.5); },
  fling() { noise(0.28, 500, 2600, 0.2); },
  ko(mine) {
    tone(mine ? 620 : 380, 0.45, "sawtooth", mine ? 0.16 : 0.09, 0.2);
    if (mine) [0, 4, 7, 12].forEach((s, i) => tone(440 * 2 ** (s / 12), 0.16, "triangle", 0.2, 1, i * 0.055));
  },
  win() { [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => tone(330 * 2 ** (s / 12), 0.5, "triangle", 0.2, 1, i * 0.09)); },
  lose() { [7, 3, 0, -5].forEach((s, i) => tone(262 * 2 ** (s / 12), 0.35, "triangle", 0.2, 0.97, i * 0.13)); },
  go() { tone(520, 0.25, "triangle", 0.25, 1.5); },
  click() { tone(600, 0.06, "sine", 0.15, 1.3); },
};
