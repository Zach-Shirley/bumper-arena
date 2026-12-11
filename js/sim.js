// Pure game simulation: no DOM, so it also runs headless in tests.
export const START_R = 420;
export const BASE_RADIUS = 24;
export const ACCEL = 620;
export const DRAG = 1.7;
export const ROPE = 78;
export const ANCHOR_MAX = 1.6;
export const ANCHOR_COOLDOWN = 2.2;
export const SWING_MAX = 720;

export const LEVELS = {
  easy:   { label: "Easy",   think: 0.34, noise: 0.55, power: 0.62, edge: 55,  lead: 0.0,  grapple: 0.10, save: 0.10 },
  normal: { label: "Normal", think: 0.20, noise: 0.26, power: 0.80, edge: 80,  lead: 0.18, grapple: 0.40, save: 0.50 },
  hard:   { label: "Hard",   think: 0.09, noise: 0.07, power: 0.97, edge: 100, lead: 0.30, grapple: 0.85, save: 0.95 },
};

export const BOTS = [
  { name: "Pip", hue: 38 }, { name: "Mochi", hue: 325 }, { name: "Bolt", hue: 55 },
  { name: "Zuzu", hue: 275 }, { name: "Nori", hue: 135 }, { name: "Taco", hue: 14 },
  { name: "Comet", hue: 225 },
];

/** Platform radius over time: calm opening, steady shrink, then a squeeze that always ends the round. */
export function arenaRadius(t) {
  if (t < 4) return START_R;
  if (t < 36) return START_R - (START_R - 170) * ((t - 4) / 32);
  return Math.max(0, 170 - (t - 36) * 7);
}

export const massFor = (kos) => 1 + kos * 0.28;
export const radiusFor = (kos) => BASE_RADIUS * Math.sqrt(1 + kos * 0.2);

function makePuck(id, name, hue, x, y, human) {
  return {
    id, name, hue, human, x, y, vx: 0, vy: 0, kos: 0, mass: 1, r: BASE_RADIUS,
    ix: 0, iy: 0, wantAnchor: false, anchor: null, cooldown: 0, glide: 0, fling: 0,
    alive: true, fall: 0, lastHitBy: -1, lastHitAt: -10, place: 0,
    ai: { timer: 0, target: -1, ix: 0, iy: 0, holdFor: 0 },
  };
}

export function createRound({ level = "normal", rng = Math.random, human = true, bots = BOTS.length } = {}) {
  const total = bots + 1;
  const pucks = [];
  const offset = rng() * Math.PI * 2;
  for (let i = 0; i < total; i++) {
    const a = offset + (i / total) * Math.PI * 2;
    const x = Math.cos(a) * START_R * 0.52, y = Math.sin(a) * START_R * 0.52;
    const bot = i === 0 ? { name: "You", hue: 185 } : BOTS[(i - 1) % BOTS.length];
    pucks.push(makePuck(i, bot.name, bot.hue, x, y, human && i === 0));
  }
  return { t: 0, R: START_R, level, rng, pucks, events: [], over: false, winner: null };
}

export const alivePucks = (s) => s.pucks.filter((p) => p.alive);

function startAnchor(s, p) {
  const speed = Math.hypot(p.vx, p.vy);
  const dist = Math.hypot(p.x, p.y) || 1;
  const cx = -p.x / dist, cy = -p.y / dist; // toward the middle
  let nx, ny, spin;
  if (speed > 40) {
    // pivot sits beside the direction of travel, on whichever side faces the middle
    nx = -p.vy / speed; ny = p.vx / speed;
    if (nx * cx + ny * cy < 0) { nx = -nx; ny = -ny; }
  } else { nx = cx; ny = cy; }
  const ax = p.x + nx * ROPE, ay = p.y + ny * ROPE;
  // which way round keeps the current momentum
  const tx = -(p.y - ay) / ROPE, ty = (p.x - ax) / ROPE;
  spin = tx * p.vx + ty * p.vy >= 0 ? 1 : -1;
  p.anchor = { x: ax, y: ay, spin, time: 0, speed: Math.max(260, speed) };
  s.events.push({ type: "anchor", id: p.id, x: ax, y: ay });
}

/** The rival a release would aim at right now: the best one within about 55 degrees of the swing. */
export function flingTarget(s, p) {
  const v = Math.hypot(p.vx, p.vy) || 1;
  let best = null, bestScore = 0;
  for (const o of s.pucks) {
    if (o === p || !o.alive) continue;
    const dx = o.x - p.x, dy = o.y - p.y, d = Math.hypot(dx, dy) || 1;
    const facing = (dx * p.vx + dy * p.vy) / (d * v);
    if (facing < 0.57 || d > 450) continue;
    const score = facing - d / 1200;
    if (score > bestScore) { bestScore = score; best = o; }
  }
  return best;
}

export function releaseAnchor(s, p, aim = true) {
  if (!p.anchor) return;
  p.anchor = null;
  p.cooldown = ANCHOR_COOLDOWN;
  p.glide = 0.4;
  p.fling = 0.65;
  // the player's fling homes in on a rival that is roughly ahead; bots have to time theirs
  const target = aim && p.human ? flingTarget(s, p) : null;
  if (target) {
    const dx = target.x + target.vx * 0.12 - p.x, dy = target.y + target.vy * 0.12 - p.y;
    const d = Math.hypot(dx, dy) || 1, v = Math.hypot(p.vx, p.vy);
    p.vx = (dx / d) * v; p.vy = (dy / d) * v;
  }
  s.events.push({ type: "fling", id: p.id, x: p.x, y: p.y, speed: Math.hypot(p.vx, p.vy), aimed: !!target });
}

function botThink(s, p, L) {
  const ai = p.ai, rng = s.rng;
  const dist = Math.hypot(p.x, p.y);
  // where will I be shortly, compared with where the edge will be
  const fx = p.x + p.vx * 0.35, fy = p.y + p.vy * 0.35;
  const soonR = arenaRadius(s.t + 0.8);
  const danger = Math.hypot(fx, fy) > soonR - L.edge || dist > soonR - L.edge * 0.6;
  let ix = 0, iy = 0;
  if (danger) {
    const d = Math.hypot(fx, fy) || 1;
    ix = -fx / d; iy = -fy / d;
    if (!p.anchor && p.cooldown <= 0 && dist > s.R - 40 && rng() < L.save) { p.wantAnchor = true; ai.holdFor = 0.5; }
  } else {
    let best = null, bestScore = -Infinity;
    for (const o of s.pucks) {
      if (o === p || !o.alive) continue;
      const d = Math.hypot(o.x - p.x, o.y - p.y);
      const nearEdge = Math.hypot(o.x, o.y) / Math.max(1, s.R);
      let score = nearEdge * 220 - d * 0.7 - (o.mass - p.mass) * 90 + (o.id === ai.target ? 60 : 0);
      score += rng() * 120 * L.noise;
      // give a newcomer a moment to find their feet (not on Hard)
      if (o.human && s.t < 7 && s.level !== "hard") score -= 500;
      if (score > bestScore) { bestScore = score; best = o; }
    }
    if (best) {
      ai.target = best.id;
      const tx = best.x + best.vx * L.lead, ty = best.y + best.vy * L.lead;
      const od = Math.hypot(tx, ty) || 1;
      const d = Math.hypot(tx - p.x, ty - p.y);
      // line up from the inside so the hit pushes them outward
      const back = Math.min(60, d * 0.4);
      const gx = tx - (tx / od) * back - p.x, gy = ty - (ty / od) * back - p.y;
      const straight = d < 100;
      const ax = straight ? tx - p.x : gx, ay = straight ? ty - p.y : gy;
      const al = Math.hypot(ax, ay) || 1;
      ix = ax / al; iy = ay / al;
      if (!p.anchor && p.cooldown <= 0 && d > 110 && d < 300 && dist < s.R - 130 && rng() < L.grapple * L.think * 2.5) {
        p.wantAnchor = true; ai.holdFor = ANCHOR_MAX;
      }
    } else {
      const d = dist || 1; ix = -p.x / d; iy = -p.y / d;
    }
  }
  const wob = (rng() - 0.5) * 2 * L.noise;
  const c = Math.cos(wob), sn = Math.sin(wob);
  ai.ix = (ix * c - iy * sn) * L.power;
  ai.iy = (ix * sn + iy * c) * L.power;
}

function botControl(s, p, dt) {
  const L = LEVELS[p.level || s.level], ai = p.ai;
  ai.timer -= dt;
  if (ai.timer <= 0) { ai.timer = L.think * (0.7 + s.rng() * 0.6); botThink(s, p, L); }
  p.ix = ai.ix; p.iy = ai.iy;
  if (p.wantAnchor) {
    ai.holdFor -= dt;
    // let go when the swing points at the target
    if (p.anchor && p.anchor.time > 0.22) {
      const o = s.pucks[ai.target];
      if (o && o.alive) {
        const dx = o.x - p.x, dy = o.y - p.y;
        const d = Math.hypot(dx, dy) || 1, v = Math.hypot(p.vx, p.vy) || 1;
        if ((dx * p.vx + dy * p.vy) / (d * v) > 1 - 0.04 - L.noise * 0.3) p.wantAnchor = false;
      }
    }
    if (ai.holdFor <= 0) p.wantAnchor = false;
  }
}

function knockOut(s, p) {
  p.alive = false; p.anchor = null; p.fall = 0.0001;
  p.place = alivePucks(s).length + 1;
  let by = null;
  if (p.lastHitBy >= 0 && s.t - p.lastHitAt < 3.5) by = s.pucks[p.lastHitBy];
  if (by && by.alive) {
    by.kos++; by.mass = massFor(by.kos); by.r = radiusFor(by.kos);
  }
  s.events.push({ type: "ko", id: p.id, by: by ? by.id : -1, x: p.x, y: p.y });
}

function collide(s, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const d = Math.hypot(dx, dy), min = a.r + b.r;
  if (d >= min) return;
  const nx = d ? dx / d : 1, ny = d ? dy / d : 0;
  const ima = 1 / a.mass, imb = 1 / b.mass;
  const push = (min - d) / (ima + imb);
  a.x -= nx * push * ima; a.y -= ny * push * ima;
  b.x += nx * push * imb; b.y += ny * push * imb;
  const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  if (closing <= 0) return;
  // whoever is charging in hits harder than they get hit back: speed is the weapon
  const aDrive = Math.max(0, a.vx * nx + a.vy * ny);
  const bDrive = Math.max(0, -(b.vx * nx + b.vy * ny));
  // hits start soft and reach full strength twelve seconds in, so nobody is out on the first touch
  const heat = 0.6 + 0.4 * Math.min(1, s.t / 12);
  const j = ((closing * 1.5 + 55) * heat) / (ima + imb);
  const share = (aDrive + 40) / (aDrive + bDrive + 80);
  const toB = j * (0.55 + 0.9 * share), toA = j * (0.55 + 0.9 * (1 - share));
  a.vx -= nx * toA * ima; a.vy -= ny * toA * ima;
  b.vx += nx * toB * imb; b.vy += ny * toB * imb;
  a.lastHitBy = b.id; a.lastHitAt = s.t;
  b.lastHitBy = a.id; b.lastHitAt = s.t;
  a.glide = Math.max(a.glide, 0.12); b.glide = Math.max(b.glide, 0.12);
  // a fling that connects spends its momentum on the target, so you don't follow them over the edge
  for (const [hitter, other, ahead] of [[a, b, share > 0.5], [b, a, share < 0.5]]) {
    if (hitter.fling > 0 && ahead && !other.anchor) { hitter.vx *= 0.25; hitter.vy *= 0.25; hitter.fling = 0; hitter.glide = 0; }
  }
  // a solid hit snaps the loser's rope
  if (closing > 230) {
    const loser = share > 0.5 ? b : a;
    if (loser.anchor) { releaseAnchor(s, loser, false); loser.fling = 0; loser.wantAnchor = false; }
  }
  s.events.push({ type: "hit", a: a.id, b: b.id, power: closing, x: a.x + nx * a.r, y: a.y + ny * a.r });
}

export function step(s, dt) {
  s.t += dt;
  if (!s.over) s.R = arenaRadius(s.t); // the platform holds still once there is a winner
  for (const p of s.pucks) {
    if (!p.alive) { if (p.fall > 0) p.fall += dt; continue; }
    if (!p.human) botControl(s, p, dt);
    p.cooldown = Math.max(0, p.cooldown - dt);
    p.glide = Math.max(0, p.glide - dt);
    p.fling = Math.max(0, p.fling - dt);
    if (p.wantAnchor && !p.anchor && p.cooldown <= 0) startAnchor(s, p);
    if (p.anchor) {
      const an = p.anchor;
      an.time += dt;
      an.speed = Math.min(SWING_MAX, an.speed + 560 * dt);
      let rx = p.x - an.x, ry = p.y - an.y;
      const d = Math.hypot(rx, ry) || 1;
      rx /= d; ry /= d;
      // ease onto the rope length if we were knocked off it
      const len = d + (ROPE - d) * Math.min(1, dt * 12);
      const ang = Math.atan2(ry, rx) + (an.spin * an.speed / ROPE) * dt;
      p.x = an.x + Math.cos(ang) * len; p.y = an.y + Math.sin(ang) * len;
      p.vx = -Math.sin(ang) * an.spin * an.speed; p.vy = Math.cos(ang) * an.spin * an.speed;
      if (!p.wantAnchor || an.time >= ANCHOR_MAX) {
        releaseAnchor(s, p);
        if (an.time >= ANCHOR_MAX) p.wantAnchor = false;
      }
    } else {
      let ix = p.ix, iy = p.iy;
      const il = Math.hypot(ix, iy);
      if (il > 1) { ix /= il; iy /= il; }
      const a = ACCEL / Math.sqrt(p.mass);
      p.vx += ix * a * dt; p.vy += iy * a * dt;
      const k = Math.exp(-(p.glide > 0 ? DRAG * 0.35 : DRAG) * dt);
      p.vx *= k; p.vy *= k;
      // a fling that missed digs in as it nears the edge
      if (p.fling > 0 && p.x * p.vx + p.y * p.vy > 0 && Math.hypot(p.x, p.y) > s.R - 120) {
        const brake = Math.exp(-7 * dt);
        p.vx *= brake; p.vy *= brake;
      }
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
  }
  const live = alivePucks(s);
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) collide(s, live[i], live[j]);
  // furthest out falls first, so a simultaneous finish still has one clear winner
  live.sort((a, b) => Math.hypot(b.x, b.y) - Math.hypot(a.x, a.y));
  for (const p of live) {
    if (alivePucks(s).length <= 1) break;
    // the rope holds you up as long as it is planted on the platform
    if (p.anchor && Math.hypot(p.anchor.x, p.anchor.y) < s.R) continue;
    if (s.over && p === s.winner) continue; // the round is decided: the winner can't fall afterwards
    if (Math.hypot(p.x, p.y) > s.R + p.r * 0.15) knockOut(s, p);
  }
  if (!s.over) {
    const left = alivePucks(s);
    if (left.length <= 1) {
      s.over = true;
      s.winner = left.length ? left[0] : null;
      if (s.winner) s.winner.place = 1;
      s.events.push({ type: "end", winner: s.winner ? s.winner.id : -1 });
    }
  }
}

/** Alive pucks first (most knock-outs, then heaviest), then the fallen in finishing order. */
export function standings(s) {
  return [...s.pucks].sort((a, b) => (b.alive - a.alive) || (a.alive ? b.kos - a.kos : a.place - b.place) || a.id - b.id);
}
