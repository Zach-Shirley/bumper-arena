// Headless rounds for every arena and mode: how long they last and whether the edges are fair.
// The "player" is a normal-strength bot, so its win share against a level is comparable across arenas.
import { createRound, step, ARENAS, MODES } from "../js/sim.js";
import { mulberry32 as rng } from "./rng.mjs";

const N = Number(process.env.N || 150);
const modes = (process.env.MODES || Object.keys(MODES).join()).split(",");
for (const mode of modes) for (const arena of Object.keys(ARENAS)) {
  const row = [];
  for (const level of ["easy", "normal", "hard"]) {
    let time = 0, max = 0, wins = 0, stuck = 0, self = 0, kos = 0, posts = 0, boss = 0;
    for (let i = 0; i < N; i++) {
      const s = createRound({ level, arena, mode, rng: rng(i * 7 + 3), human: false, boss: process.env.BOSS === "1" });
      s.pucks[0].level = "normal";
      while (!s.over && s.t < 120) {
        step(s, 1 / 60);
        for (const e of s.events) if (e.type === "ko") { kos++; if (e.by < 0) self++; if (e.boss) boss++; } else if (e.type === "post") posts++;
        s.events.length = 0;
      }
      if (!s.over) stuck++;
      time += s.t; max = Math.max(max, s.t);
      if (mode === "teams" ? s.winTeam === 0 : s.winner === s.pucks[0]) wins++;
    }
    row.push(`${level}: ${(time / N).toFixed(0)}s max ${max.toFixed(0)} win ${(100 * wins / N).toFixed(0)}% solo-falls ${(100 * self / Math.max(1, kos)).toFixed(0)}%${stuck ? " STUCK " + stuck : ""}${process.env.BOSS === "1" ? ` boss-fell ${(100 * boss / N).toFixed(0)}%` : ""}`);
  }
  console.log(`${mode.padEnd(8)} ${arena.padEnd(8)} | ${row.join(" | ")}`);
}
