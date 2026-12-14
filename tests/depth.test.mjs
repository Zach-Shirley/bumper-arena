import { test } from "node:test";
import assert from "node:assert/strict";
import { createRound, step, overshoot, edgeNorm, ARENAS, MODES, CROWN_GOAL, BOSS } from "../js/sim.js";
import { loadProfile, recordRound, owns, ACHIEVEMENTS, LOOKS } from "../js/meta.js";
import { mulberry32 } from "./rng.mjs";

const run = (s, seconds = 130) => { const events = []; while (!s.over && s.t < seconds) { step(s, 1 / 60); events.push(...s.events.splice(0)); } return events; };

test("every arena and mode finishes with a winner", () => {
  for (const arena of Object.keys(ARENAS)) for (const mode of Object.keys(MODES)) for (let i = 0; i < 4; i++) {
    const s = createRound({ arena, mode, human: false, rng: mulberry32(i + 1), boss: true });
    run(s);
    assert.ok(s.over && s.winner, `${arena} ${mode} ${i}`);
  }
});

test("the donut pit and the hex corners are real edges", () => {
  const donut = createRound({ arena: "donut", human: false });
  assert.ok(overshoot(donut, 0, 0) > 0);
  assert.ok(overshoot(donut, 200, 0) < 0);
  // a hexagon reaches further toward a corner than toward a side
  assert.ok(edgeNorm("ice", 420, 0) > edgeNorm("ice", 0, 420));
});

test("posts push a bumper back out", () => {
  const s = createRound({ arena: "pinball", human: true, bots: 1, rng: mulberry32(2) });
  const p = s.pucks[0], post = s.posts[0];
  p.x = post.x - (p.r + post.r - 4); p.y = post.y; p.vx = 300; p.vy = 0;
  step(s, 1 / 60);
  assert.ok(p.vx < 0);
  assert.ok(Math.hypot(p.x - post.x, p.y - post.y) >= p.r + post.r - 0.01);
});

test("teams: team-mates are not targets and one side has to go", () => {
  const s = createRound({ mode: "teams", human: false, rng: mulberry32(5) });
  assert.equal(s.pucks.filter((p) => p.team === 0).length, 4);
  const events = run(s);
  assert.equal(new Set(s.pucks.filter((p) => p.alive).map((p) => p.team)).size, 1);
  for (const e of events) if (e.type === "ko" && e.by >= 0) assert.notEqual(s.pucks[e.id].team, s.pucks[e.by].team);
});

test("crown: falls respawn and the crown decides it", () => {
  const s = createRound({ mode: "crown", human: false, rng: mulberry32(9) });
  const events = run(s);
  assert.ok(events.some((e) => e.type === "respawn"));
  assert.equal(s.winner.score, Math.max(...s.pucks.map((p) => p.score)));
  assert.ok(s.winner.score > 0 && s.winner.score <= CROWN_GOAL + 0.1);
});

test("the boss is bigger and only turns up in knockout", () => {
  const s = createRound({ boss: true, human: false });
  const boss = s.pucks.find((p) => p.boss);
  assert.equal(boss.name, BOSS.name);
  assert.ok(boss.mass > 2 && boss.r > 30);
  assert.ok(!createRound({ mode: "teams", boss: true }).pucks.some((p) => p.boss));
});

test("an old save keeps its records and earns what it had already done", () => {
  const p = loadProfile(null, { normal: { played: 7, wins: 2, bestKos: 3 }, hard: { played: 1, wins: 1, bestKos: 1 } });
  assert.equal(p.wins.knockout, 3);
  assert.ok(["first-ko", "hat-trick", "knockout", "hard"].every((id) => p.unlocked.includes(id)));
  assert.ok(owns(p, "hat", "crown") && !owns(p, "hat", "halo"));
});

test("achievements unlock once, and every reward exists", () => {
  const p = loadProfile(null, {});
  const round = { mode: "knockout", arena: "donut", level: "easy", won: true, kos: 1, flingKos: 1, bossKos: 0, grappled: true };
  assert.deepEqual(recordRound(p, round).map((a) => a.id).sort(), ["first-ko", "fling", "knockout"]);
  assert.deepEqual(recordRound(p, round), []);
  for (const a of ACHIEVEMENTS) assert.ok(LOOKS[a.reward[0]][a.reward[1]], a.id);
  const again = loadProfile(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(again, p);
});
