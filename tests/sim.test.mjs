import { test } from "node:test";
import assert from "node:assert/strict";
import { createRound, step, arenaRadius, standings, alivePucks, START_R } from "../js/sim.js";
import { mulberry32 } from "./rng.mjs";

const quiet = () => { const s = createRound({ rng: mulberry32(1), human: true, bots: 1 }); s.pucks[1].human = true; return s; };
const run = (s, sec) => { for (let i = 0; i < sec * 60; i++) step(s, 1 / 60); };

test("platform never grows and eventually vanishes", () => {
  let prev = START_R;
  for (let t = 0; t <= 90; t += 0.5) { assert.ok(arenaRadius(t) <= prev + 1e-9); prev = arenaRadius(t); }
  assert.equal(arenaRadius(90), 0);
});

test("ramming someone off the edge credits the knock-out and makes you heavier", () => {
  const s = quiet(), [a, b] = s.pucks;
  Object.assign(a, { x: 280, y: 0, vx: 600, vy: 0 });
  Object.assign(b, { x: 360, y: 0, vx: 0, vy: 0 });
  run(s, 0.8);
  assert.equal(b.alive, false);
  assert.equal(a.alive, true);
  assert.equal(a.kos, 1);
  assert.ok(a.mass > 1 && a.r > 24);
  assert.equal(s.winner, a);
});

test("hits are gentler in the opening seconds", () => {
  const hit = (t) => { const s = quiet(), [a, b] = s.pucks; s.t = t; Object.assign(a, { x: -60, y: 0, vx: 500, vy: 0 }); Object.assign(b, { x: 0, y: 0 }); run(s, 0.15); return b.vx; };
  assert.ok(hit(0) < hit(20) * 0.75);
});

test("the charging puck hits harder than it gets hit back", () => {
  const s = quiet(), [a, b] = s.pucks;
  s.t = 20; // past the soft opening
  Object.assign(a, { x: -60, y: 0, vx: 500, vy: 0 });
  Object.assign(b, { x: 0, y: 0, vx: 0, vy: 0 });
  run(s, 0.15);
  assert.ok(b.vx > Math.abs(a.vx) * 2);
});

test("grapple builds speed, then releases into a fling with a cooldown", () => {
  const s = quiet(), a = s.pucks[0];
  Object.assign(a, { x: 100, y: 0, vx: 0, vy: 200 });
  a.wantAnchor = true;
  run(s, 0.8);
  assert.ok(a.anchor);
  assert.ok(Math.hypot(a.vx, a.vy) > 500);
  a.wantAnchor = false;
  run(s, 0.05);
  assert.equal(a.anchor, null);
  assert.ok(a.cooldown > 1.5);
});

test("grapple saves you past the edge while the anchor is on the platform", () => {
  const s = quiet(), a = s.pucks[0];
  Object.assign(a, { x: 415, y: 0, vx: 0, vy: 300 });
  a.wantAnchor = true;
  run(s, 0.5);
  assert.equal(a.alive, true);
});

test("every bot round ends with distinct finishing places", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const s = createRound({ rng: mulberry32(seed), human: false });
    run(s, 90);
    assert.ok(s.over);
    assert.ok(alivePucks(s).length <= 1);
    assert.equal(standings(s).length, 8);
  }
});
