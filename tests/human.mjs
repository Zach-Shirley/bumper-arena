// A clumsy human-like player (reacts ~8x a second, charges the nearest bot): how long do they last?
import { createRound, step } from "../js/sim.js";
import { mulberry32 } from "./rng.mjs";
for (const level of ["easy", "normal", "hard"]) {
  let life = 0, wins = 0, early = 0, self = 0; const N = 150;
  for (let i = 0; i < N; i++) {
    const s = createRound({ level, rng: mulberry32(i + 3), human: true }), m = s.pucks[0];
    let f = 0, held = 0;
    while (!s.over && m.alive) {
      if (f++ % 8 === 0) {
        const d = Math.hypot(m.x, m.y); let x, y;
        if (d > s.R - 110) { x = -m.x; y = -m.y; } else {
          let best, bd = 1e9;
          for (const o of s.pucks.slice(1)) if (o.alive) { const k = Math.hypot(o.x - m.x, o.y - m.y); if (k < bd) { bd = k; best = o; } }
          x = best.x - m.x; y = best.y - m.y;
        }
        const l = Math.hypot(x, y) || 1; m.ix = x / l; m.iy = y / l;
        // GRAPPLE=1: also mash grapple and let go at a random moment, like a first-time player
        if (process.env.GRAPPLE) {
          if (held > 0) { if (--held === 0) m.wantAnchor = false; }
          else if (d < s.R - 140 && s.rng() < 0.08) { m.wantAnchor = true; held = 3 + Math.floor(s.rng() * 5); }
        }
      }
      step(s, 1 / 60);
      for (const e of s.events) if (e.type === "ko" && e.id === 0 && e.by < 0) self++;
      s.events.length = 0;
    }
    life += s.t; if (s.winner === m) wins++; else if (s.t < 8) early++;
  }
  console.log(level, `avg survival ${(life / N).toFixed(1)}s, wins ${(100 * wins / N).toFixed(0)}%, out before 8s ${(100 * early / N).toFixed(0)}%, self-falls ${(100 * self / N).toFixed(0)}%`);
}
