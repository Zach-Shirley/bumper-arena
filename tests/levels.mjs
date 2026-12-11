// A fixed "normal" player proxy in seat 0 against each bot level: win rate should fall as the level rises.
import { createRound, step, LEVELS } from "../js/sim.js";
import { mulberry32 } from "./rng.mjs";
const N = Number(process.argv[2] || 200);
for (const level of Object.keys(LEVELS)) {
  let wins = 0, place = 0;
  for (let i = 0; i < N; i++) {
    const s = createRound({ level, rng: mulberry32(i + 7), human: false });
    s.pucks[0].level = "normal";
    while (!s.over) { step(s, 1 / 60); s.events.length = 0; }
    if (s.winner?.id === 0) wins++;
    place += s.pucks[0].place || 1;
  }
  console.log(`vs ${level}: proxy wins ${(100 * wins / N).toFixed(0)}%, avg place ${(place / N).toFixed(1)} of 8`);
}
