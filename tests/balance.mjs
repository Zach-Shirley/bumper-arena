// Headless balance report: how long rounds last and how a "player-like" bot fares at each level.
// Usage: node tests/balance.mjs [rounds]
import { createRound, step, LEVELS } from "../js/sim.js";
import { mulberry32 } from "./rng.mjs";

const N = Number(process.argv[2] || 150);
for (const level of Object.keys(LEVELS)) {
  let time = 0, wins = 0, noWinner = 0, kos = 0, credited = 0, falls = 0, maxT = 0;
  for (let i = 0; i < N; i++) {
    const s = createRound({ level, rng: mulberry32(i + 1), human: false });
    while (!s.over) {
      step(s, 1 / 60);
      for (const e of s.events) if (e.type === "ko") { falls++; if (e.by >= 0) credited++; }
      s.events.length = 0;
    }
    time += s.t; maxT = Math.max(maxT, s.t);
    if (!s.winner) noWinner++; else if (s.winner.id === 0) wins++;
    kos += s.pucks[0].kos;
  }
  console.log(level, `avg ${(time / N).toFixed(1)}s max ${maxT.toFixed(1)}s, seat-0 win ${(100 * wins / N).toFixed(0)}% (fair=13%), no winner ${noWinner}, KOs credited ${(100 * credited / falls).toFixed(0)}%`);
}
