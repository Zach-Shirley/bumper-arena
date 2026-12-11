import { createRound, step, standings, alivePucks, arenaRadius, flingTarget, LEVELS, ANCHOR_COOLDOWN } from "./sim.js";
import * as audio from "./audio.js";

const $ = (id) => document.getElementById(id);
const canvas = $("game"), ctx = canvas.getContext("2d");
const KEY = "bumper-arena.";
const load = (k, d) => { try { const v = localStorage.getItem(KEY + k); return v === null ? d : JSON.parse(v); } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch { /* storage blocked: play on */ } };

let level = LEVELS[load("level", "normal")] ? load("level", "normal") : "normal";
const stats = load("stats", {});
let learned = load("grappled", false);
audio.setMuted(load("muted", false));

let state = "menu"; // menu | play | pause | over
let round = createRound({ level, human: false });
let countdown = 0, overDelay = 0, recorded = false, acc = 0, hitStop = 0, shake = 0, slow = 0;
let particles = [], floaters = [], trails = new Map();
let W = 0, H = 0, dpr = 1;
const cam = { x: 0, y: 0, scale: 1 };

// ---------- input ----------
const keys = new Set();
let stick = null; // touch joystick {id, ox, oy, x, y}
let mouse = null; // last mouse position, when the mouse is steering
let grappleSources = new Set();
const me = () => round.pucks[0];

function setGrapple(source, on) {
  if (on) grappleSources.add(source); else grappleSources.delete(source);
  const p = me();
  if (state !== "play" || !p.human) return;
  p.wantAnchor = grappleSources.size > 0;
}

function readInput() {
  const p = me();
  let x = 0, y = 0;
  if (keys.has("arrowleft") || keys.has("a")) x -= 1;
  if (keys.has("arrowright") || keys.has("d")) x += 1;
  if (keys.has("arrowup") || keys.has("w")) y -= 1;
  if (keys.has("arrowdown") || keys.has("s")) y += 1;
  if (!x && !y) {
    if (stick) { x = (stick.x - stick.ox) / 42; y = (stick.y - stick.oy) / 42; }
    else if (mouse) {
      const sx = W / 2 + (p.x - cam.x) * cam.scale, sy = H / 2 + (p.y - cam.y) * cam.scale;
      x = (mouse.x - sx) / 70; y = (mouse.y - sy) / 70;
    }
  }
  const l = Math.hypot(x, y);
  p.ix = l > 1 ? x / l : x; p.iy = l > 1 ? y / l : y;
}

canvas.addEventListener("pointerdown", (e) => {
  audio.unlock();
  if (state !== "play") return;
  if (e.pointerType === "mouse") { mouse = { x: e.clientX, y: e.clientY }; if (e.button === 0) setGrapple("mouse", true); }
  else if (!stick) { stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); }
});
canvas.addEventListener("pointermove", (e) => {
  if (e.pointerType === "mouse") { mouse = { x: e.clientX, y: e.clientY }; return; }
  if (stick && e.pointerId === stick.id) {
    stick.x = e.clientX; stick.y = e.clientY;
    // the stick base follows a far-travelled thumb so reversing stays quick
    const dx = stick.x - stick.ox, dy = stick.y - stick.oy, d = Math.hypot(dx, dy);
    if (d > 60) { stick.ox = stick.x - (dx / d) * 60; stick.oy = stick.y - (dy / d) * 60; }
  }
});
const endPointer = (e) => {
  if (e.pointerType === "mouse") setGrapple("mouse", false);
  else if (stick && e.pointerId === stick.id) stick = null;
};
window.addEventListener("pointerup", endPointer);
window.addEventListener("pointercancel", endPointer);
window.addEventListener("contextmenu", (e) => e.preventDefault());

const grappleBtn = $("grapple");
grappleBtn.addEventListener("pointerdown", (e) => { e.preventDefault(); audio.unlock(); grappleBtn.setPointerCapture(e.pointerId); setGrapple("btn", true); });
for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) grappleBtn.addEventListener(ev, () => setGrapple("btn", false));

window.addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  audio.unlock();
  if (k === " " || k === "shift") {
    if (state === "play") { e.preventDefault(); if (!e.repeat) setGrapple("key", true); return; }
  }
  if (e.repeat) return;
  if (k === "m") return toggleMute();
  if (k === "p" || k === "escape") { if (state === "play") pause(); else if (state === "pause") resume(); return; }
  if (k === "enter" && (state === "menu" || state === "over") && !(document.activeElement instanceof HTMLButtonElement)) return startRound();
  if (k === "r" && (state === "play" || state === "over")) return startRound();
  if (["arrowleft", "arrowright", "arrowup", "arrowdown", "w", "a", "s", "d"].includes(k)) { e.preventDefault(); keys.add(k); mouse = null; }
});
window.addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  keys.delete(k);
  if (k === " " || k === "shift") setGrapple("key", false);
});
window.addEventListener("blur", () => { keys.clear(); grappleSources.clear(); stick = null; });
document.addEventListener("visibilitychange", () => { if (document.hidden && state === "play") pause(); });

// ---------- screens ----------
function show(id) {
  for (const s of ["menu", "paused", "over"]) $(s).hidden = s !== id;
}
function startRound() {
  audio.unlock();
  document.activeElement?.blur?.();
  round = createRound({ level });
  particles = []; floaters = []; trails = new Map();
  stick = null; grappleSources.clear();
  countdown = 1.2; recorded = false; overDelay = 0; slow = 0; hitStop = 0; acc = 0;
  cam.x = me().x * 0.5; cam.y = me().y * 0.5; cam.scale = targetScale();
  state = "play"; show(null); $("hud").hidden = false;
  updateHud();
}
function pause() { state = "pause"; keys.clear(); grappleSources.clear(); stick = null; me().wantAnchor = false; show("paused"); }
function resume() { document.activeElement?.blur?.(); state = "play"; show(null); }
function toMenu() {
  state = "menu"; round = createRound({ level, human: false }); particles = []; floaters = []; trails = new Map();
  $("hud").hidden = true; show("menu"); renderRecord();
}
function finish() {
  const p = me();
  const won = round.winner === p;
  const place = won ? 1 : p.place;
  const s = (stats[level] ||= { played: 0, wins: 0, bestKos: 0 });
  const newBest = p.kos > s.bestKos;
  s.played++; if (won) s.wins++; s.bestKos = Math.max(s.bestKos, p.kos);
  save("stats", stats);
  state = "over";
  $("overtitle").textContent = won ? "Last one standing!" : "Knocked out";
  $("place").textContent = "#" + place;
  $("overstats").textContent = `${p.kos} knock-out${p.kos === 1 ? "" : "s"}${newBest && p.kos > 0 ? " (new best)" : ""} · ${LEVELS[level].label} wins: ${s.wins} of ${s.played}`;
  show("over"); $("hud").hidden = true;
  // a thumb still mashing the screen shouldn't skip the result
  $("over").style.pointerEvents = "none";
  setTimeout(() => { $("over").style.pointerEvents = ""; }, 600);
  won ? audio.sfx.win() : audio.sfx.lose();
}
function renderRecord() {
  const s = stats[level];
  $("record").textContent = s ? `${LEVELS[level].label}: ${s.wins} win${s.wins === 1 ? "" : "s"} in ${s.played} · best ${s.bestKos} knock-outs` : "";
  document.querySelectorAll("[data-level]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.level === level)));
}
function syncMute() {
  const m = audio.isMuted();
  $("mute").textContent = m ? "🔇" : "🔊";
  $("mute").setAttribute("aria-label", m ? "Unmute sound" : "Mute sound");
  $("menumute").textContent = m ? "Sound: off" : "Sound: on";
}
function toggleMute() { audio.unlock(); audio.setMuted(!audio.isMuted()); save("muted", audio.isMuted()); syncMute(); }

$("play").onclick = startRound;
$("again").onclick = startRound;
$("restart").onclick = startRound;
$("resume").onclick = resume;
$("quit").onclick = toMenu;
$("tomenu").onclick = toMenu;
$("pause").onclick = (e) => { e.currentTarget.blur(); pause(); };
$("mute").onclick = (e) => { e.currentTarget.blur(); toggleMute(); };
$("menumute").onclick = toggleMute;
document.querySelectorAll("[data-level]").forEach((b) => (b.onclick = () => { level = b.dataset.level; save("level", level); audio.unlock(); audio.sfx.click(); renderRecord(); }));

let hudKey = "";
function updateHud() {
  const p = me();
  const cool = Math.max(0, p.cooldown / ANCHOR_COOLDOWN);
  grappleBtn.firstElementChild.style.height = (1 - cool) * 100 + "%";
  grappleBtn.classList.toggle("cooling", cool > 0);
  grappleBtn.classList.toggle("on", !!p.anchor);
  const rows = standings(round);
  const key = rows.map((r) => `${r.id}:${r.kos}:${r.alive}`).join();
  if (key === hudKey) return;
  hudKey = key;
  $("alive").textContent = alivePucks(round).length;
  // top five, but your own row is always visible
  let top = rows.slice(0, 5);
  if (!top.includes(p)) top = [...rows.slice(0, 4), p];
  $("board").innerHTML = top.map((r) => `<li class="${r.id === 0 ? "me" : ""} ${r.alive ? "" : "out"}" style="--c:hsl(${r.hue} 90% 62%)"><span>${r.name}</span><b>${r.kos}</b></li>`).join("");
}

// ---------- effects ----------
function burst(x, y, hue, n, speed) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, v = speed * (0.3 + Math.random());
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, max: 0.3 + Math.random() * 0.4, hue, size: 2 + Math.random() * 4 });
  }
  if (particles.length > 350) particles.splice(0, particles.length - 350);
}
const floater = (text, x, y, hue, size) => floaters.push({ text, x, y, hue, size, life: 0 });

function handleEvents() {
  const live = state === "play";
  for (const e of round.events) {
    if (e.type === "hit") {
      const mine = live && (e.a === 0 || e.b === 0);
      const k = Math.min(1, e.power / 600);
      burst(e.x, e.y, 50, 4 + Math.floor(k * 18), 90 + k * 260);
      if (live) audio.sfx.hit(e.power, mine ? 1 : 0.35);
      if (mine && k > 0.3) {
        shake = Math.max(shake, k * 12);
        if (k > 0.6) { hitStop = 0.06; floater(k > 0.85 ? "SMASH!" : "WHAM!", e.x, e.y - 30, 48, 30); navigator.vibrate?.(30); }
        else navigator.vibrate?.(10);
      }
    } else if (e.type === "ko") {
      const v = round.pucks[e.id], by = e.by >= 0 ? round.pucks[e.by] : null;
      burst(e.x, e.y, v.hue, 34, 260);
      if (!live) continue;
      audio.sfx.ko(e.by === 0);
      if (e.by === 0 && by.alive) {
        floater(`${v.name} is out!`, e.x * 0.8, e.y * 0.8, v.hue, 26);
        floater("HEAVIER +1", by.x, by.y - 50, 185, 22);
        shake = Math.max(shake, 10); slow = 0.35; navigator.vibrate?.([20, 30, 40]);
      } else floater(by ? `${by.name} ✕ ${v.name}` : `${v.name} fell`, e.x * 0.8, e.y * 0.8, v.hue, 18);
    } else if (e.type === "anchor") {
      if (live && e.id === 0) { audio.sfx.anchor(); }
    } else if (e.type === "fling") {
      burst(e.x, e.y, round.pucks[e.id].hue, 8, 120);
      if (live && e.id === 0) {
        audio.sfx.fling();
        if (!learned) { learned = true; save("grappled", true); }
      }
    }
  }
  round.events.length = 0;
}

// ---------- drawing ----------
const backdrop = document.createElement("canvas");

function resize() {
  W = window.innerWidth; H = window.innerHeight;
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  // the sky never changes, so paint it once and copy it each frame
  backdrop.width = canvas.width; backdrop.height = canvas.height;
  const b = backdrop.getContext("2d");
  b.setTransform(dpr, 0, 0, dpr, 0, 0);
  const bg = b.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.75);
  bg.addColorStop(0, "#111a42"); bg.addColorStop(1, "#04060f");
  b.fillStyle = bg; b.fillRect(0, 0, W, H);
  b.fillStyle = "#9db6ff";
  for (const s of stars) { b.globalAlpha = 0.2 + 0.3 * Math.abs(Math.sin(s.p)); b.beginPath(); b.arc(s.x * W, s.y * H, s.r, 0, 7); b.fill(); }
}
window.addEventListener("resize", resize);

function targetScale() {
  const short = Math.min(W, H);
  const span = Math.max(430, Math.min(2 * round.R + 140, short < 520 ? 620 : 980));
  return short / span;
}

const stars = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random(), r: Math.random() * 1.6 + 0.3, p: Math.random() * 6 }));

function drawPlatform(t) {
  const R = round.R;
  if (R <= 1) return;
  ctx.fillStyle = "#0b1030";
  ctx.beginPath(); ctx.arc(0, 14, R, 0, 7); ctx.fill();
  const g = ctx.createRadialGradient(0, -R * 0.3, R * 0.1, 0, 0, R);
  g.addColorStop(0, "#27366f"); g.addColorStop(1, "#182152");
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.fill();
  ctx.strokeStyle = "rgba(150,180,255,.13)"; ctx.lineWidth = 2;
  for (let r = 70; r < R - 10; r += 70) { ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.stroke(); }
  // the strip that is about to disappear
  const soon = arenaRadius(round.t + 4);
  const shrinking = soon < R - 1;
  if (shrinking) {
    ctx.fillStyle = `rgba(255,70,120,${0.13 + 0.07 * Math.sin(t * 6)})`;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.arc(0, 0, Math.max(0, soon), 0, 7, true); ctx.fill();
  }
  // glow as two wide faint strokes: far cheaper than a canvas shadow on a circle this big
  const edge = shrinking ? "255,95,147" : "85,230,255";
  for (const [width, alpha] of [[26, 0.09], [14, 0.2], [6, 1]]) {
    ctx.strokeStyle = `rgba(${edge},${alpha})`; ctx.lineWidth = width;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.stroke();
  }
}

function drawPuck(p, t, leader) {
  let scale = 1, alpha = 1;
  if (!p.alive) {
    const k = p.fall / 0.7;
    if (k >= 1) return;
    scale = 1 - k * 0.85; alpha = 1 - k;
  }
  const trail = trails.get(p.id) || [];
  const speed = Math.hypot(p.vx, p.vy);
  if (p.alive && speed > 260) trail.push({ x: p.x, y: p.y });
  else trail.shift();
  while (trail.length > 10) trail.shift();
  trails.set(p.id, trail);
  trail.forEach((q, i) => {
    ctx.fillStyle = `hsla(${p.hue},95%,65%,${(i / trail.length) * 0.3})`;
    ctx.beginPath(); ctx.arc(q.x, q.y, p.r * (0.4 + 0.6 * i / trail.length), 0, 7); ctx.fill();
  });
  if (p.anchor) {
    ctx.strokeStyle = `hsl(${p.hue},100%,80%)`; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(p.anchor.x, p.anchor.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(p.anchor.x, p.anchor.y, 7, 0, 7); ctx.fill();
    ctx.strokeStyle = `hsl(${p.hue},100%,70%)`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(p.anchor.x, p.anchor.y, 13, 0, 7); ctx.stroke();
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(p.x, p.y); ctx.scale(scale, scale);
  ctx.fillStyle = "rgba(0,0,0,.28)"; ctx.beginPath(); ctx.arc(0, 7, p.r, 0, 7); ctx.fill();
  ctx.fillStyle = `hsl(${p.hue},85%,38%)`; ctx.beginPath(); ctx.arc(0, 0, p.r, 0, 7); ctx.fill();
  ctx.fillStyle = `hsl(${p.hue},95%,63%)`; ctx.beginPath(); ctx.arc(0, -2, p.r * 0.76, 0, 7); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.35)"; ctx.beginPath(); ctx.ellipse(-p.r * 0.25, -p.r * 0.42, p.r * 0.28, p.r * 0.15, -0.5, 0, 7); ctx.fill();
  if (p.id === 0) { ctx.strokeStyle = "#fff"; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.arc(0, 0, p.r + 3, 0, 7); ctx.stroke(); }
  // eyes look where the puck is heading
  const lx = speed > 20 ? p.vx / speed : 0, ly = speed > 20 ? p.vy / speed : 0.3;
  for (const side of [-1, 1]) {
    const ex = side * p.r * 0.3 + lx * p.r * 0.18, ey = -2 + ly * p.r * 0.18;
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(ex, ey, p.r * 0.23, 0, 7); ctx.fill();
    ctx.fillStyle = "#10132a"; ctx.beginPath(); ctx.arc(ex + lx * p.r * 0.09, ey + ly * p.r * 0.09, p.r * 0.12, 0, 7); ctx.fill();
  }
  ctx.restore();
  if (p.alive) {
    ctx.textAlign = "center"; ctx.font = "800 15px system-ui, sans-serif";
    ctx.lineWidth = 4; ctx.strokeStyle = "rgba(6,10,28,.8)";
    const label = (leader ? "♛ " : "") + p.name;
    ctx.strokeText(label, p.x, p.y - p.r - 10);
    ctx.fillStyle = p.id === 0 ? "#fff" : leader ? "#ffe27a" : "#cfdcff";
    ctx.fillText(label, p.x, p.y - p.r - 10);
  }
}

function render(t) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(backdrop, 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.save();
  ctx.translate(W / 2 + (Math.random() - 0.5) * shake, H / 2 + (Math.random() - 0.5) * shake);
  ctx.scale(cam.scale, cam.scale);
  ctx.translate(-cam.x, -cam.y);
  drawPlatform(t);
  const top = Math.max(...round.pucks.filter((p) => p.alive).map((p) => p.kos), 0);
  const leader = top > 0 ? round.pucks.find((p) => p.alive && p.kos === top) : null;
  for (const p of round.pucks) if (!p.alive) drawPuck(p, t, false);
  for (const p of round.pucks) if (p.alive) drawPuck(p, t, p === leader);
  const mine = me();
  if (state === "play" && mine.alive && mine.anchor) {
    const target = flingTarget(round, mine);
    const v = Math.hypot(mine.vx, mine.vy) || 1;
    const ex = target ? target.x : mine.x + (mine.vx / v) * 120, ey = target ? target.y : mine.y + (mine.vy / v) * 120;
    ctx.strokeStyle = target ? "#fff" : "rgba(255,255,255,.4)"; ctx.lineWidth = target ? 4 : 3;
    ctx.setLineDash([10, 10]); ctx.beginPath(); ctx.moveTo(mine.x, mine.y); ctx.lineTo(ex, ey); ctx.stroke(); ctx.setLineDash([]);
    if (target) { ctx.beginPath(); ctx.arc(target.x, target.y, target.r + 9, 0, 7); ctx.stroke(); }
  }
  ctx.globalCompositeOperation = "lighter";
  for (const q of particles) {
    const a = 1 - q.life / q.max;
    ctx.fillStyle = `hsla(${q.hue},100%,65%,${a})`;
    ctx.beginPath(); ctx.arc(q.x, q.y, q.size * a + 0.5, 0, 7); ctx.fill();
  }
  ctx.globalCompositeOperation = "source-over";
  for (const f of floaters) {
    ctx.globalAlpha = Math.min(1, (1.1 - f.life) * 3);
    ctx.textAlign = "center"; ctx.font = `900 ${f.size}px system-ui, sans-serif`;
    ctx.lineWidth = 6; ctx.strokeStyle = "rgba(6,10,28,.85)";
    ctx.strokeText(f.text, f.x, f.y - f.life * 40);
    ctx.fillStyle = `hsl(${f.hue},100%,75%)`; ctx.fillText(f.text, f.x, f.y - f.life * 40);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  if (state !== "play") return;
  if (stick) {
    ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(stick.ox, stick.oy, 48, 0, 7); ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,.4)"; ctx.beginPath(); ctx.arc(stick.x, stick.y, 20, 0, 7); ctx.fill();
  }
  if (countdown > 0) banner(countdown > 0.45 ? "Ready…" : "GO!", H * 0.34, 46);
  else {
    const touch = matchMedia("(pointer: coarse)").matches;
    if (round.t < 5) banner(touch ? "Drag to roll. Ram them off!" : "Mouse or WASD to roll. Ram them off!", H * 0.2, 18);
    else if (!learned && me().alive && round.t < 20) banner(touch ? "Hold GRAPPLE, let go to fling" : "Hold click or Space, let go to fling", H * 0.2, 18);
  }
}

function banner(text, y, size) {
  ctx.textAlign = "center"; ctx.font = `900 ${size}px system-ui, sans-serif`;
  ctx.lineWidth = 6; ctx.strokeStyle = "rgba(6,10,28,.85)";
  ctx.strokeText(text, W / 2, y, W - 24); ctx.fillStyle = "#fff"; ctx.fillText(text, W / 2, y, W - 24);
}

// ---------- loop ----------
let last = performance.now(), clock = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now; clock += dt;
  if (state !== "pause") {
    if (state === "play" && countdown > 0) {
      const before = countdown;
      countdown -= dt;
      if (before > 0.45 && countdown <= 0.45) audio.sfx.go();
    } else if (hitStop > 0) hitStop -= dt;
    else {
      acc += dt * (slow > 0 ? 0.45 : 1);
      let n = 0;
      while (acc >= 1 / 60 && n < 3) {
        if (state === "play") readInput();
        step(round, 1 / 60);
        handleEvents();
        acc -= 1 / 60; n++;
      }
      if (n === 3) acc = 0;
    }
    slow = Math.max(0, slow - dt);
    if (state === "play" && (!me().alive || round.over)) {
      overDelay += dt;
      if (overDelay > 1.1 && !recorded) { recorded = true; finish(); }
    }
    // the menu and result screens keep a bot match going behind them
    if (round.over && state !== "play") {
      overDelay += dt;
      if (overDelay > 3) { overDelay = 0; round = createRound({ level, human: false }); trails = new Map(); }
    }
    for (const q of particles) { q.life += dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.94; q.vy *= 0.94; }
    particles = particles.filter((q) => q.life < q.max);
    for (const f of floaters) f.life += dt;
    floaters = floaters.filter((f) => f.life < 1.1);
    shake = Math.max(0, shake - dt * 45);
  }
  // camera: frame the whole platform when it fits, otherwise follow you
  const want = targetScale();
  cam.scale += (want - cam.scale) * Math.min(1, dt * 3);
  const p = me();
  const fits = (2 * round.R + 60) * want <= Math.min(W, H) || !p.human || !p.alive;
  const tx = fits ? 0 : p.x * 0.75, ty = fits ? 0 : p.y * 0.75;
  cam.x += (tx - cam.x) * Math.min(1, dt * 5);
  cam.y += (ty - cam.y) * Math.min(1, dt * 5);
  render(clock);
  if (state === "play") updateHud();
  requestAnimationFrame(frame);
}

if (matchMedia("(hover: hover) and (pointer: fine)").matches) $("grapplekey").textContent = "Space";
resize();
cam.scale = targetScale();
syncMute();
renderRecord();
requestAnimationFrame(frame);

// read-only view for automated play tests
window.__bumper = {
  get state() { return state; },
  get round() { return round; },
  get me() { const p = me(); return { x: p.x, y: p.y, alive: p.alive, kos: p.kos, anchored: !!p.anchor, cooldown: p.cooldown }; },
  screen(x, y) { return { x: W / 2 + (x - cam.x) * cam.scale, y: H / 2 + (y - cam.y) * cam.scale }; },
};
