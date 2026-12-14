// Pure game simulation: no DOM, so it also runs headless in tests.
export const START_R = 420;
export const BASE_RADIUS = 24;
export const ACCEL = 620;
export const DRAG = 1.7;
export const ROPE = 78;
export const ANCHOR_MAX = 1.6;
export const ANCHOR_COOLDOWN = 2.2;
export const SWING_MAX = 720;
export const CROWN_GOAL = 15; // seconds wearing the crown to win
export const CROWN_TIME = 60;

export const LEVELS = {
  easy:   { label: "Easy",   think: 0.34, noise: 0.55, power: 0.62, edge: 55,  lead: 0.0,  grapple: 0.10, save: 0.10 },
  normal: { label: "Normal", think: 0.20, noise: 0.26, power: 0.80, edge: 80,  lead: 0.18, grapple: 0.40, save: 0.50 },
  hard:   { label: "Hard",   think: 0.09, noise: 0.07, power: 0.97, edge: 100, lead: 0.30, grapple: 0.85, save: 0.95 },
};

export const ARENAS = {
  classic: { label: "Classic", blurb: "A plain shrinking disc", accel: ACCEL, drag: DRAG, hole: 0, hex: false, posts: 0 },
  donut:   { label: "Donut",   blurb: "A pit in the middle too", accel: ACCEL, drag: DRAG, hole: 66, hex: false, posts: 0 },
  pinball: { label: "Pinball", blurb: "Posts that kick you away", accel: ACCEL, drag: DRAG, hole: 0, hex: false, posts: 3 },
  ice:     { label: "Ice Hex", blurb: "Six sides and very slippery", accel: 430, drag: 1.0, hole: 0, hex: true, posts: 0 },
};

export const MODES = {
  knockout: { label: "Knockout", blurb: "Last one on the platform wins" },
  teams:    { label: "Teams",    blurb: "4 against 4" },
  crown:    { label: "Crown",    blurb: `Wear the crown for ${CROWN_GOAL} seconds. Falls respawn` },
};

export const BOTS = [
  { name: "Pip", hue: 38 }, { name: "Mochi", hue: 325 }, { name: "Bolt", hue: 55 },
  { name: "Zuzu", hue: 275 }, { name: "Nori", hue: 135 }, { name: "Taco", hue: 14 },
  { name: "Comet", hue: 225 },
];
export const BOSS = { name: "Big Moss", hue: 100, mass: 2.4, r: 40 };

/** Platform radius over time: calm opening, steady shrink, then a squeeze that always ends the round. */
export function arenaRadius(t, mode = "knockout") {
  if (t < 4) return START_R;
  // the crown game lasts a fixed minute, so its platform never closes up
  if (mode === "crown") return Math.max(270, START_R - (t - 4) * 4);
  if (t < 36) return START_R - (START_R - 170) * ((t - 4) / 32);
  return Math.max(0, 170 - (t - 36) * 7);
}

/** Distance from the centre in the arena's own shape: a puck is past the edge when this exceeds R. */
export function edgeNorm(arena, x, y) {
  if (!ARENAS[arena].hex) return Math.hypot(x, y);
  const h = Math.abs(x * 0.5 + y * 0.866), g = Math.abs(x * 0.5 - y * 0.866);
  return Math.max(Math.abs(x), h, g) / 0.952;
}
const holeOf = (s) => ARENAS[s.arena].hole;
/** How far past solid ground a point is (negative while safely on it). */
export function overshoot(s, x, y) {
  const out = edgeNorm(s.arena, x, y) - s.R;
  const hole = holeOf(s);
  return hole ? Math.max(out, hole - Math.hypot(x, y)) : out;
}

export const massFor = (kos, base = 1) => base + kos * 0.28;
export const radiusFor = (kos, base = BASE_RADIUS) => base * Math.sqrt(1 + kos * 0.2);

function makePuck(id, name, hue, x, y, human) {
  return {
    id, name, hue, human, x, y, vx: 0, vy: 0, kos: 0, mass: 1, r: BASE_RADIUS,
    baseMass: 1, baseR: BASE_RADIUS, boss: false, team: id, score: 0,
    ix: 0, iy: 0, wantAnchor: false, anchor: null, cooldown: 0, glide: 0, fling: 0,
    alive: true, fall: 0, respawn: 0, ghost: 0, lastHitBy: -1, lastHitAt: -10, lastHitFling: false, place: 0,
    ai: { timer: 0, target: -1, ix: 0, iy: 0, holdFor: 0 },
  };
}

export function createRound({ level = "normal", rng = Math.random, human = true, bots = BOTS.length, arena = "classic", mode = "knockout", boss = false } = {}) {
  const total = bots + 1;
  const pucks = [];
  const offset = rng() * Math.PI * 2;
  for (let i = 0; i < total; i++) {
    // teams start on opposite halves
    const slot = mode === "teams" ? (i % 2 ? (i - 1) / 2 + total / 2 : i / 2) : i;
    const a = offset + (slot / total) * Math.PI * 2;
    const x = Math.cos(a) * START_R * 0.52, y = Math.sin(a) * START_R * 0.52;
    const bot = i === 0 ? { name: "You", hue: 185 } : BOTS[(i - 1) % BOTS.length];
    const p = makePuck(i, bot.name, bot.hue, x, y, human && i === 0);
    if (mode === "teams") {
      p.team = i % 2;
      if (i) p.hue = p.team === 0 ? 170 + (i / 2) * 18 : (345 + ((i - 1) / 2) * 13) % 360;
    }
    pucks.push(p);
  }
  if (boss && mode === "knockout" && total > 2) {
    const p = pucks[total - 1];
    Object.assign(p, { name: BOSS.name, hue: BOSS.hue, boss: true, mass: BOSS.mass, baseMass: BOSS.mass, r: BOSS.r, baseR: BOSS.r });
  }
  const posts = [];
  for (let i = 0; i < ARENAS[arena].posts; i++) {
    const a = offset + Math.PI / total + (i / ARENAS[arena].posts) * Math.PI * 2;
    posts.push({ x: Math.cos(a) * 115, y: Math.sin(a) * 115, r: 24, flash: 0 });
  }
  const crown = mode === "crown" ? { holder: -1, x: 0, y: ARENAS[arena].hole ? 170 : 0, lock: 0 } : null;
  return { t: 0, R: START_R, level, arena, mode, rng, pucks, posts, crown, events: [], over: false, winner: null, winTeam: null };
}

export const alivePucks = (s) => s.pucks.filter((p) => p.alive);
const teamsLeft = (s) => new Set(alivePucks(s).map((p) => p.team)).size;

function startAnchor(s, p) {
  const speed = Math.hypot(p.vx, p.vy);
  const dist = Math.hypot(p.x, p.y) || 1;
  // toward the safest ground: the middle, or the middle of the ring on a donut
  const hole = holeOf(s);
  const side = hole && dist < (s.R + hole) / 2 ? -1 : 1;
  const cx = (-p.x / dist) * side, cy = (-p.y / dist) * side;
  let nx, ny, spin;
  if (speed > 40) {
    // pivot sits beside the direction of travel, on whichever side faces safety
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
    if (o === p || !o.alive || o.team === p.team || o.ghost > 0) continue;
    const dx = o.x - p.x, dy = o.y - p.y, d = Math.hypot(dx, dy) || 1;
    const facing = (dx * p.vx + dy * p.vy) / (d * v);
    if (facing < 0.57 || d > 450) continue;
    let score = facing - d / 1200;
    if (s.crown && s.crown.holder === o.id) score += 0.3;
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

/** Does the straight line from a to b cross the donut's pit? */
function crossesHole(hole, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const k = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + dx * k, ay + dy * k) < hole + 26;
}

function botThink(s, p, L) {
  const ai = p.ai, rng = s.rng;
  const dist = Math.hypot(p.x, p.y);
  const hole = holeOf(s), ice = s.arena === "ice";
  const soonR = arenaRadius(s.t + 0.8, s.mode);
  // on a narrow ring the margin shrinks with it, or everywhere reads as danger
  const wanted = L.edge * (ice ? 1.35 : 1);
  const margin = hole ? Math.min(wanted, (soonR - hole) * 0.42) : wanted;
  // where will I be shortly, compared with where the edge will be
  const look = ice ? 0.5 : 0.35;
  const fx = p.x + p.vx * look, fy = p.y + p.vy * look;
  const nearOut = edgeNorm(s.arena, fx, fy) > soonR - margin || edgeNorm(s.arena, p.x, p.y) > soonR - margin * 0.6;
  const nearPit = hole > 0 && (Math.hypot(fx, fy) < hole + margin * 0.8 || dist < hole + margin * 0.5);
  let ix = 0, iy = 0;
  if (nearOut || nearPit) {
    const d = Math.hypot(fx, fy) || 1;
    const sign = nearPit && !nearOut ? 1 : -1;
    ix = (sign * fx) / d; iy = (sign * fy) / d;
    if (!p.anchor && p.cooldown <= 0 && overshoot(s, p.x, p.y) > -40 && rng() < L.save) { p.wantAnchor = true; ai.holdFor = 0.5; }
  } else {
    let best = null, bestScore = -Infinity;
    const c = s.crown;
    if (c && c.holder === p.id) {
      // wearing it: keep away from the nearest rival without leaving solid ground
      let near = null, nd = Infinity;
      for (const o of s.pucks) if (o !== p && o.alive) { const d = Math.hypot(o.x - p.x, o.y - p.y); if (d < nd) { nd = d; near = o; } }
      const mid = hole ? (s.R + hole) / 2 : s.R * 0.35;
      const d = dist || 1;
      const home = (mid - dist) / 120;
      ix = (p.x / d) * home; iy = (p.y / d) * home;
      if (near && nd < 240) { ix += (p.x - near.x) / (nd || 1); iy += (p.y - near.y) / (nd || 1); }
      // slide round the middle instead of being cornered
      ix += (-p.y / d) * 0.6; iy += (p.x / d) * 0.6;
    } else if (c && c.holder < 0) {
      best = { x: c.x, y: c.y, vx: 0, vy: 0, id: -1 };
    } else {
      for (const o of s.pucks) {
        if (o === p || !o.alive || o.team === p.team || o.ghost > 0) continue;
        const d = Math.hypot(o.x - p.x, o.y - p.y);
        const nearEdge = edgeNorm(s.arena, o.x, o.y) / Math.max(1, s.R);
        let score = nearEdge * 220 - d * 0.7 - (o.mass - p.mass) * 90 + (o.id === ai.target ? 60 : 0);
        score += rng() * 120 * L.noise;
        if (c && c.holder === o.id) score += 500;
        // give a newcomer a moment to find their feet (not on Hard)
        if (o.human && s.t < 7 && s.level !== "hard") score -= 500;
        if (score > bestScore) { bestScore = score; best = o; }
      }
    }
    if (best) {
      ai.target = best.id;
      const tx = best.x + best.vx * L.lead, ty = best.y + best.vy * L.lead;
      const od = Math.hypot(tx, ty) || 1;
      const d = Math.hypot(tx - p.x, ty - p.y);
      // line up so the hit pushes them toward the nearer drop
      const outward = hole && od < (s.R + hole) / 2 ? -1 : 1;
      const back = best.id < 0 ? 0 : Math.min(60, d * 0.4);
      const gx = tx - (tx / od) * back * outward - p.x, gy = ty - (ty / od) * back * outward - p.y;
      const straight = d < 100;
      let ax = straight ? tx - p.x : gx, ay = straight ? ty - p.y : gy;
      if (hole && crossesHole(hole, p.x, p.y, p.x + ax, p.y + ay)) {
        // go round the pit, the short way
        const turn = p.x * ty - p.y * tx >= 0 ? 1 : -1;
        ax = -p.y * turn; ay = p.x * turn;
      }
      const al = Math.hypot(ax, ay) || 1;
      ix = ax / al; iy = ay / al;
      if (best.id >= 0 && !p.anchor && p.cooldown <= 0 && d > 110 && d < 300 && overshoot(s, p.x, p.y) < (hole ? -70 : -130) && rng() < L.grapple * L.think * 2.5) {
        p.wantAnchor = true; ai.holdFor = ANCHOR_MAX;
      }
    } else if (!ix && !iy) {
      const d = dist || 1; ix = -p.x / d; iy = -p.y / d;
    }
  }
  const il = Math.hypot(ix, iy);
  if (il > 1) { ix /= il; iy /= il; }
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

function giveCrown(s, id) {
  s.crown.holder = id; s.crown.lock = 1.8;
  s.events.push({ type: "crown", id });
}

function knockOut(s, p) {
  p.alive = false; p.anchor = null; p.fall = 0.0001;
  if (!p.human) p.wantAnchor = false;
  p.place = alivePucks(s).length + 1;
  let by = null;
  if (p.lastHitBy >= 0 && s.t - p.lastHitAt < 3.5) by = s.pucks[p.lastHitBy];
  if (by && by.alive) {
    by.kos += p.boss ? 2 : 1;
    // weight stops growing at five, so a long crown game stays playable
    const k = Math.min(5, by.kos);
    by.mass = massFor(k, by.baseMass); by.r = radiusFor(k, by.baseR);
  }
  if (s.mode === "crown") {
    p.respawn = 2;
    if (s.crown.holder === p.id) {
      if (by && by.alive) giveCrown(s, by.id);
      else s.crown.holder = -1;
    }
  }
  s.events.push({ type: "ko", id: p.id, by: by ? by.id : -1, x: p.x, y: p.y, flung: !!by && p.lastHitFling, boss: p.boss });
}

function respawn(s, p) {
  const hole = holeOf(s);
  const a = s.rng() * Math.PI * 2, d = hole ? (s.R + hole) / 2 : s.R * 0.5;
  // you keep your knock-out count but come back light
  Object.assign(p, { x: Math.cos(a) * d, y: Math.sin(a) * d, vx: 0, vy: 0, alive: true, fall: 0, respawn: 0, ghost: 1.4, lastHitBy: -1, cooldown: 0, fling: 0, glide: 0, mass: p.baseMass, r: p.baseR });
  s.events.push({ type: "respawn", id: p.id, x: p.x, y: p.y });
}

function collide(s, a, b) {
  if (a.ghost > 0 || b.ghost > 0) return;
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
  const friends = a.team === b.team;
  // whoever is charging in hits harder than they get hit back: speed is the weapon
  const aDrive = Math.max(0, a.vx * nx + a.vy * ny);
  const bDrive = Math.max(0, -(b.vx * nx + b.vy * ny));
  // hits start soft and reach full strength twelve seconds in, so nobody is out on the first touch
  // you get a few seconds to find the controls before a bump can carry you far (not on Hard)
  const braced = (p) => (p.human && s.t < 6 && s.level !== "hard" ? 0.45 : 1);
  const heat = (0.6 + 0.4 * Math.min(1, s.t / 12)) * (friends ? 0.4 : 1);
  const j = ((closing * 1.5 + 55) * heat) / (ima + imb);
  const share = (aDrive + 40) / (aDrive + bDrive + 80);
  const toB = j * (0.55 + 0.9 * share), toA = j * (0.55 + 0.9 * (1 - share));
  a.vx -= nx * toA * ima * braced(a); a.vy -= ny * toA * ima * braced(a);
  b.vx += nx * toB * imb * braced(b); b.vy += ny * toB * imb * braced(b);
  if (!friends) {
    a.lastHitBy = b.id; a.lastHitAt = s.t; a.lastHitFling = b.fling > 0;
    b.lastHitBy = a.id; b.lastHitAt = s.t; b.lastHitFling = a.fling > 0;
  }
  a.glide = Math.max(a.glide, 0.12); b.glide = Math.max(b.glide, 0.12);
  // a fling that connects spends its momentum on the target, so you don't follow them over the edge
  for (const [hitter, other, ahead] of [[a, b, share > 0.5], [b, a, share < 0.5]]) {
    if (hitter.fling > 0 && ahead && !other.anchor) { hitter.vx *= 0.25; hitter.vy *= 0.25; hitter.fling = 0; hitter.glide = 0; }
  }
  // a solid hit snaps the loser's rope
  if (closing > 230 && !friends) {
    const loser = share > 0.5 ? b : a;
    if (loser.anchor) { releaseAnchor(s, loser, false); loser.fling = 0; loser.wantAnchor = false; }
  }
  const c = s.crown;
  if (c && c.lock <= 0 && closing > 180) {
    if (c.holder === a.id && share < 0.5) giveCrown(s, b.id);
    else if (c.holder === b.id && share > 0.5) giveCrown(s, a.id);
  }
  s.events.push({ type: "hit", a: a.id, b: b.id, power: closing, x: a.x + nx * a.r, y: a.y + ny * a.r });
}

function bounceOffPosts(s, p) {
  for (const post of s.posts) {
    const dx = p.x - post.x, dy = p.y - post.y;
    const d = Math.hypot(dx, dy) || 1, min = p.r + post.r;
    if (d >= min) continue;
    const nx = dx / d, ny = dy / d;
    if (p.anchor) releaseAnchor(s, p, false);
    p.x = post.x + nx * min; p.y = post.y + ny * min;
    const into = p.vx * nx + p.vy * ny;
    if (into < 0) {
      const out = Math.max(240, -into * 1.15) / Math.sqrt(p.mass);
      p.vx += nx * (out - into); p.vy += ny * (out - into);
      p.glide = Math.max(p.glide, 0.15);
      post.flash = 0.25;
      s.events.push({ type: "post", id: p.id, x: post.x + nx * post.r, y: post.y + ny * post.r, power: -into });
    }
  }
}

function stepCrown(s, dt) {
  const c = s.crown;
  c.lock = Math.max(0, c.lock - dt);
  if (c.holder < 0) {
    for (const p of s.pucks) if (p.alive && p.ghost <= 0 && Math.hypot(p.x - c.x, p.y - c.y) < p.r + 18) { giveCrown(s, p.id); break; }
  } else s.pucks[c.holder].score += dt;
  const lead = [...s.pucks].sort((a, b) => b.score - a.score || b.kos - a.kos);
  if (lead[0].score >= CROWN_GOAL || (s.t >= CROWN_TIME && lead[0].score > lead[1].score)) finishRound(s, lead[0]);
  else if (s.t >= CROWN_TIME + 20) finishRound(s, lead[0]);
}

function finishRound(s, winner) {
  s.over = true;
  s.winner = winner;
  s.winTeam = winner ? winner.team : null;
  if (winner) winner.place = 1;
  s.events.push({ type: "end", winner: winner ? winner.id : -1 });
}

export function step(s, dt) {
  s.t += dt;
  if (!s.over) s.R = arenaRadius(s.t, s.mode); // the platform holds still once there is a winner
  const A = ARENAS[s.arena];
  for (const post of s.posts) post.flash = Math.max(0, post.flash - dt);
  for (const p of s.pucks) {
    if (!p.alive) {
      if (p.fall > 0) p.fall += dt;
      if (p.respawn > 0 && !s.over) { p.respawn -= dt; if (p.respawn <= 0) respawn(s, p); }
      continue;
    }
    if (!p.human) botControl(s, p, dt);
    p.cooldown = Math.max(0, p.cooldown - dt);
    p.glide = Math.max(0, p.glide - dt);
    p.fling = Math.max(0, p.fling - dt);
    p.ghost = Math.max(0, p.ghost - dt);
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
      // the crown is a little heavy to run with
      const a = (A.accel / Math.sqrt(p.mass)) * (s.crown && s.crown.holder === p.id ? 0.88 : 1);
      p.vx += ix * a * dt; p.vy += iy * a * dt;
      const k = Math.exp(-(p.glide > 0 ? A.drag * 0.35 : A.drag) * dt);
      p.vx *= k; p.vy *= k;
      // a fling that missed digs in as it nears a drop
      if (p.fling > 0) {
        const radial = p.x * p.vx + p.y * p.vy, d = Math.hypot(p.x, p.y);
        if ((radial > 0 && edgeNorm(s.arena, p.x, p.y) > s.R - 120) || (A.hole && radial < 0 && d < A.hole + 90)) {
          const brake = Math.exp(-7 * dt);
          p.vx *= brake; p.vy *= brake;
        }
      }
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
    bounceOffPosts(s, p);
  }
  const live = alivePucks(s);
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) collide(s, live[i], live[j]);
  // furthest out falls first, so a simultaneous finish still has one clear winner
  live.sort((a, b) => overshoot(s, b.x, b.y) - overshoot(s, a.x, a.y));
  for (const p of live) {
    if (s.mode !== "crown" && teamsLeft(s) <= 1) break;
    if (p.ghost > 0) continue;
    // the rope holds you up as long as it is planted on solid ground
    if (p.anchor && overshoot(s, p.anchor.x, p.anchor.y) < 0) continue;
    // the round is decided: winners can't fall afterwards
    if (s.over && (p === s.winner || (s.mode === "teams" && p.team === s.winTeam))) continue;
    if (overshoot(s, p.x, p.y) > p.r * 0.15) knockOut(s, p);
  }
  if (!s.over) {
    if (s.mode === "crown") stepCrown(s, dt);
    else if (teamsLeft(s) <= 1) finishRound(s, alivePucks(s)[0] || null);
  }
}

/** Crown: by time worn. Otherwise alive pucks first (most knock-outs), then the fallen in finishing order. */
export function standings(s) {
  if (s.mode === "crown") return [...s.pucks].sort((a, b) => b.score - a.score || b.kos - a.kos || a.id - b.id);
  return [...s.pucks].sort((a, b) => (b.alive - a.alive) || (a.alive ? b.kos - a.kos : a.place - b.place) || a.id - b.id);
}
