import { createRound, step, standings, alivePucks, arenaRadius, flingTarget, LEVELS, ARENAS, MODES, ANCHOR_COOLDOWN, CROWN_GOAL, CROWN_TIME } from "./sim.js";
import { ACHIEVEMENTS, LOOKS, DEFAULT_LOOK, loadProfile, recordRound, owns } from "./meta.js";
import * as audio from "./audio.js";

const $ = (id) => document.getElementById(id);
const canvas = $("game"), ctx = canvas.getContext("2d");
const KEY = "bumper-arena.";
const load = (k, d) => { try { const v = localStorage.getItem(KEY + k); return v === null ? d : JSON.parse(v); } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch { /* storage blocked: play on */ } };

let level = LEVELS[load("level", "normal")] ? load("level", "normal") : "normal";
const stats = load("stats", {});
const profile = loadProfile(load("profile", null), stats);
const look = { ...DEFAULT_LOOK, ...load("look", {}) };
let mode = MODES[load("mode", "knockout")] ? load("mode", "knockout") : "knockout";
let arenaChoice = load("arena", "mix");
if (arenaChoice !== "mix" && !ARENAS[arenaChoice]) arenaChoice = "mix";
// what this round has done so far, for achievements
let tally = { flingKos: 0, bossKos: 0, grappled: false };
// the grapple lesson ends once you have let go on a locked target
let learned = load("coached", false);
let coachMiss = 0;
audio.setMuted(load("muted", false));

let state = "menu"; // menu | play | pause | over
// the menu and result screens show bots playing on a random arena
const demoRound = () => createRound({ level, human: false, arena: Object.keys(ARENAS)[Math.floor(Math.random() * 4)] });
let round = demoRound();
let countdown = 0, overDelay = 0, recorded = false, acc = 0, hitStop = 0, shake = 0, slow = 0;
let particles = [], floaters = [], rings = [], trails = new Map(), bumps = new Map(), punch = 0;
let W = 0, H = 0, dpr = 1;
const cam = { x: 0, y: 0, scale: 1 };

// ---------- input ----------
const keys = new Set();
let stick = null; // touch joystick {id, ox, oy, x, y}
let mouse = null; // last mouse position, when the mouse is steering
let mouseRest = null; // where the cursor sat when the round began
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
  if (e.pointerType === "mouse") {
    // the cursor is still where the menu button was: don't roll toward it until it really moves
    if (!mouse) {
      mouseRest ||= { x: e.clientX, y: e.clientY };
      if (Math.hypot(e.clientX - mouseRest.x, e.clientY - mouseRest.y) < 14) return;
    }
    mouse = { x: e.clientX, y: e.clientY };
    return;
  }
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
  if (k === "enter" && $("locker").hidden && (state === "menu" || state === "over") && !(document.activeElement instanceof HTMLButtonElement)) return startRound();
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
// on a computer, a round pauses when the window loses focus or the cursor leaves it (say, onto another monitor)
const hasMouse = matchMedia("(any-pointer: fine)").matches;
const pauseAway = () => { if (hasMouse && state === "play") pause(); };
window.addEventListener("blur", pauseAway);
// the cursor leaving pauses only after a full second outside (brushing the window edge or tab bar doesn't), and never while steering by keyboard
let awayT = 0;
const stopAway = () => { window.clearTimeout(awayT); awayT = 0; };
const keySteer = () => ["arrowleft", "arrowright", "arrowup", "arrowdown", "w", "a", "s", "d"].some((k) => keys.has(k));
document.documentElement.addEventListener("mouseleave", () => { stopAway(); if (hasMouse && !keySteer()) awayT = window.setTimeout(() => { awayT = 0; if (!keySteer()) pauseAway(); }, 1000); });
document.documentElement.addEventListener("mouseenter", (e) => { stopAway(); if (e.buttons === 0) setGrapple("mouse", false); });
window.addEventListener("mousemove", (e) => { if (awayT && e.clientX >= 0 && e.clientY >= 0 && e.clientX < innerWidth && e.clientY < innerHeight) stopAway(); });
window.addEventListener("blur", stopAway);
// full screen: a button on the menu and pause screen where the browser allows it; leaving full screen pauses
const fsBtns = [...document.querySelectorAll(".fs-btn")];
const paintFs = () => { for (const b of fsBtns) { b.hidden = !document.fullscreenEnabled; b.textContent = document.fullscreenElement ? "⛶ Leave full screen" : "⛶ Full screen"; } };
for (const b of fsBtns) b.onclick = () => { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}); b.blur(); };
document.addEventListener("fullscreenchange", () => { paintFs(); if (!document.fullscreenElement && state === "play") pause(); });
paintFs();

// ---------- screens ----------
function show(id) {
  for (const s of ["menu", "paused", "over", "locker"]) $(s).hidden = s !== id;
}
function startRound() {
  recordLeft();
  audio.unlock();
  document.activeElement?.blur?.();
  const names = Object.keys(ARENAS);
  // "Mix" walks through the arenas, starting with the plain one
  const arena = arenaChoice === "mix" ? names[profile.rounds % names.length] : arenaChoice;
  round = createRound({ level, arena, mode, boss: mode === "knockout" && profile.knockouts % 3 === 2 });
  tally = { flingKos: 0, bossKos: 0, grappled: false };
  hudKey = "";
  clearEffects(); coachMiss = 0;
  stick = null; mouse = null; mouseRest = null; grappleSources.clear();
  countdown = 1.2; recorded = false; overDelay = 0; slow = 0; hitStop = 0; acc = 0;
  cam.x = me().x * 0.5; cam.y = me().y * 0.5; cam.scale = targetScale();
  state = "play"; show(null); $("hud").hidden = false;
  updateHud();
}
function pause() { state = "pause"; keys.clear(); grappleSources.clear(); stick = null; me().wantAnchor = false; show("paused"); }
function resume() {
  document.activeElement?.blur?.();
  // the rope may be all that holds you up: leave a moment to grab it again
  if (me().anchor) countdown = Math.max(countdown, 0.9);
  state = "play"; show(null);
}
function toMenu() {
  recordLeft();
  state = "menu"; round = demoRound(); clearEffects();
  $("hud").hidden = true; show("menu"); renderRecord();
}
const statKey = () => (mode === "knockout" ? level : `${mode}-${level}`);
/** Put this round into the records and unlocks, once. */
function record() {
  recorded = true;
  const p = me();
  const m = round.mode;
  const won = m === "teams" ? round.winTeam === p.team : round.winner === p;
  const s = (stats[statKey()] ||= { played: 0, wins: 0, bestKos: 0 });
  const newBest = p.kos > s.bestKos;
  s.played++; if (won) s.wins++; s.bestKos = Math.max(s.bestKos, p.kos);
  save("stats", stats);
  const fresh = recordRound(profile, { mode: m, arena: round.arena, level, won, kos: p.kos, ...tally });
  save("profile", profile);
  return { p, m, won, s, newBest, fresh };
}
// restarting or leaving part-way still counts what you did
function recordLeft() { if ((state === "play" || state === "pause") && !recorded && round.t > 0) record(); }
function finish() {
  const { p, m, won, s, newBest, fresh } = record();
  const place = won ? 1 : m === "crown" ? standings(round).indexOf(p) + 1 : p.place;
  state = "over";
  $("overtitle").textContent = m === "teams" ? (won ? "Your team wins!" : "Your team is out")
    : m === "crown" ? (won ? "Long may you reign!" : `${round.winner.name} takes the crown`)
    : won ? "Last one standing!" : "Knocked out";
  $("place").textContent = m === "teams" ? (won ? "WIN" : "LOSS") : "#" + place;
  const extra = m === "crown" ? `${Math.floor(p.score)}s with the crown · ` : "";
  $("overstats").textContent = `${extra}${p.kos} knock-out${p.kos === 1 ? "" : "s"}${newBest && p.kos > 0 ? " (new best)" : ""} · ${LEVELS[level].label} wins: ${s.wins} of ${s.played}`;
  $("unlocks").innerHTML = fresh.map((a) => `<li><b>${a.label}</b> unlocked: ${LOOKS[a.reward[0]][a.reward[1]]}</li>`).join("");
  show("over"); $("hud").hidden = true;
  // a thumb still mashing the screen shouldn't skip the result
  $("over").style.pointerEvents = "none";
  setTimeout(() => { $("over").style.pointerEvents = ""; }, 600);
  won ? audio.sfx.win() : audio.sfx.lose();
}
function renderRecord() {
  const s = stats[statKey()];
  $("record").textContent = s ? `${MODES[mode].label}, ${LEVELS[level].label}: ${s.wins} win${s.wins === 1 ? "" : "s"} in ${s.played} · best ${s.bestKos} knock-outs` : "";
  document.querySelectorAll("[data-level]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.level === level)));
  document.querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.mode === mode)));
  document.querySelectorAll("[data-arena]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.arena === arenaChoice)));
  $("blurb").textContent = `${MODES[mode].blurb}. ${arenaChoice === "mix" ? "A new arena each round" : ARENAS[arenaChoice].blurb}.`;
  $("lockercount").textContent = `${profile.unlocked.length}/${ACHIEVEMENTS.length}`;
}

// ---------- locker ----------
function renderLocker() {
  $("looks").innerHTML = Object.entries(LOOKS).map(([slot, items]) => `<div class="chips" role="radiogroup" aria-label="${slot}">` + Object.entries(items).map(([item, label]) => {
    const mine = owns(profile, slot, item);
    return `<button type="button" role="radio" data-slot="${slot}" data-item="${item}" aria-checked="${look[slot] === item}" ${mine ? "" : "disabled"}>${mine ? "" : "🔒 "}${label}</button>`;
  }).join("") + "</div>").join("");
  $("goals").innerHTML = ACHIEVEMENTS.map((a) => `<li class="${profile.unlocked.includes(a.id) ? "got" : ""}"><b>${a.label}</b><span>${a.how}</span><em>${LOOKS[a.reward[0]][a.reward[1]]}</em></li>`).join("");
  drawPreview();
}
function drawPreview() {
  const c = $("preview").getContext("2d");
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, 192, 192);
  c.setTransform(2.4, 0, 0, 2.4, 96, 110);
  drawBody(c, { id: 0, r: 24, hue: 185, vx: 0, vy: 0 }, null);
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
$("lockerbtn").onclick = () => { audio.unlock(); audio.sfx.click(); renderLocker(); show("locker"); };
$("lockerback").onclick = () => { show("menu"); renderRecord(); };
$("looks").onclick = (e) => {
  const b = e.target.closest("[data-slot]");
  if (!b || b.disabled) return;
  look[b.dataset.slot] = b.dataset.item; save("look", look); audio.sfx.click(); renderLocker();
};
const choose = (attr, set) => document.querySelectorAll(`[data-${attr}]`).forEach((b) => (b.onclick = () => { set(b.dataset[attr]); audio.unlock(); audio.sfx.click(); renderRecord(); }));
choose("mode", (v) => { mode = v; save("mode", v); });
choose("arena", (v) => { arenaChoice = v; save("arena", v); });
document.querySelectorAll("[data-level]").forEach((b) => (b.onclick = () => { level = b.dataset.level; save("level", level); audio.unlock(); audio.sfx.click(); renderRecord(); }));

let hudKey = "";
function updateHud() {
  const p = me();
  const cool = Math.max(0, p.cooldown / ANCHOR_COOLDOWN);
  grappleBtn.firstElementChild.style.height = (1 - cool) * 100 + "%";
  grappleBtn.classList.toggle("cooling", cool > 0);
  grappleBtn.classList.toggle("on", !!p.anchor);
  const rows = standings(round);
  const m = round.mode, crown = m === "crown";
  const live = alivePucks(round);
  const status = crown ? `<b>${Math.max(0, Math.ceil(CROWN_TIME - round.t))}</b>s · to ${CROWN_GOAL}`
    : m === "teams" ? `<b>${live.filter((q) => q.team === p.team).length}</b> v <b>${live.filter((q) => q.team !== p.team).length}</b>`
    : `<b>${live.length}</b> left`;
  const key = status + rows.map((r) => `${r.id}:${r.kos}:${r.alive}:${Math.floor(r.score)}`).join();
  if (key === hudKey) return;
  hudKey = key;
  $("status").innerHTML = status;
  // top five, but your own row is always visible
  let top = rows.slice(0, 5);
  if (!top.includes(p)) top = [...rows.slice(0, 4), p];
  $("board").innerHTML = top.map((r) => `<li class="${r.id === 0 ? "me" : ""} ${r.alive || crown ? "" : "out"}" style="--c:${tint(r)}"><span>${r.name}</span><b>${crown ? Math.floor(r.score) + "s" : r.kos}</b></li>`).join("");
}

// ---------- effects ----------
function clearEffects() { particles = []; floaters = []; rings = []; trails = new Map(); bumps = new Map(); punch = 0; shake = 0; }
const ring = (x, y, hue, size, width) => rings.push({ x, y, hue, size, width, life: 0 });
// squash along the line of impact, plus a white flash
function bump(p, x, y, k) {
  const old = bumps.get(p.id);
  if (old && old.life < 0.15 && old.k > k) return;
  bumps.set(p.id, { angle: Math.atan2(y - p.y, x - p.x), k, life: 0 });
}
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
      if (k > 0.12) { bump(round.pucks[e.a], e.x, e.y, k); bump(round.pucks[e.b], e.x, e.y, k); }
      if (k > 0.35) ring(e.x, e.y, 48, 30 + k * 70, 3 + k * 6);
      if (live) audio.sfx.hit(e.power, mine ? 1 : 0.35);
      if (mine && k > 0.3) {
        shake = Math.max(shake, k * 14);
        // the harder the hit, the longer the freeze frame
        hitStop = Math.max(hitStop, 0.02 + k * k * 0.09);
        punch = Math.max(punch, k * 0.07);
        if (k > 0.6) {
          // one shout at a time, or a pile-up turns into unreadable text
          if (!floaters.some((f) => f.shout && f.life < 0.6)) { floater(k > 0.85 ? "SMASH!" : "WHAM!", e.x, e.y - 30, 48, k > 0.85 ? 38 : 30); floaters.at(-1).shout = true; }
          navigator.vibrate?.(30);
        }
        else navigator.vibrate?.(10);
      }
    } else if (e.type === "ko") {
      const v = round.pucks[e.id], by = e.by >= 0 ? round.pucks[e.by] : null;
      burst(e.x, e.y, v.hue, v.boss ? 70 : 34, v.boss ? 380 : 260);
      ring(e.x, e.y, v.hue, v.boss ? 220 : 120, 9);
      if (!live) continue;
      if (e.by === 0) { if (e.flung) tally.flingKos++; if (e.boss) { tally.bossKos++; floater("TIMBER!", e.x * 0.6, e.y * 0.6 - 30, 48, 44); } }
      audio.sfx.ko(e.by === 0);
      if (e.by === 0 && by.alive) {
        floater(`${v.name} is out!`, e.x * 0.8, e.y * 0.8, v.hue, 26);
        floater(e.boss ? "HEAVIER +2" : by.kos > 5 ? "KNOCK-OUT" : "HEAVIER +1", by.x, by.y - 50, 185, 22);
        shake = Math.max(shake, 12); punch = 0.09; slow = 0.35; navigator.vibrate?.([20, 30, 40]);
      } else floater(by ? `${by.name} ✕ ${v.name}` : `${v.name} fell`, e.x * 0.8, e.y * 0.8, v.hue, 18);
    } else if (e.type === "anchor") {
      if (live && e.id === 0) { tally.grappled = true; audio.sfx.anchor(); }
    } else if (e.type === "post") {
      burst(e.x, e.y, 190, 6, 160);
      if (live) audio.sfx.post(e.id === 0 ? 1 : 0.3);
    } else if (e.type === "crown") {
      const holder = round.pucks[e.id];
      ring(holder.x, holder.y, 48, 70, 6);
      if (live) {
        audio.sfx.crown(e.id === 0);
        if (e.id === 0) floater("THE CROWN IS YOURS", holder.x, holder.y - 56, 48, 24);
      }
    } else if (e.type === "respawn") {
      ring(e.x, e.y, round.pucks[e.id].hue, 50, 4);
    } else if (e.type === "fling") {
      burst(e.x, e.y, round.pucks[e.id].hue, 8, 120);
      if (live && e.id === 0) {
        audio.sfx.fling();
        if (!learned && !grappleSources.size) {
          if (e.aimed) { learned = true; save("coached", true); floater("NICE FLING!", e.x, e.y - 60, 185, 30); }
          else coachMiss = 2.5;
        }
      }
    }
  }
  round.events.length = 0;
}

// ---------- drawing ----------
const backdrop = document.createElement("canvas");

function resize() {
  W = window.innerWidth; H = window.innerHeight;
  // very large screens render at a capped resolution so the frame rate holds up
  dpr = Math.min(window.devicePixelRatio || 1, 2, Math.max(1, Math.sqrt(4.2e6 / (W * H))));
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

/** Outline of the current arena at radius r, added to the current path. */
function outline(r, reverse = false) {
  if (!ARENAS[round.arena].hex) return ctx.arc(0, 0, r, reverse ? Math.PI * 2 : 0, reverse ? 0 : Math.PI * 2, reverse);
  const corner = (r * 0.952) / 0.866;
  for (let i = 0; i <= 6; i++) {
    const a = ((reverse ? -i : i) / 6) * Math.PI * 2 + Math.PI / 6;
    ctx[i ? "lineTo" : "moveTo"](Math.cos(a) * corner, Math.sin(a) * corner);
  }
  ctx.closePath();
}

const FLOOR = { classic: ["#27366f", "#182152"], donut: ["#3a2a6e", "#22184e"], pinball: ["#1f4a5e", "#132c48"], ice: ["#4d7fae", "#2a4a7c"] };

function drawPlatform(t) {
  const R = round.R;
  if (R <= 1) return;
  const hole = ARENAS[round.arena].hole;
  const [inner, outer] = FLOOR[round.arena];
  ctx.fillStyle = "#0b1030";
  ctx.save(); ctx.translate(0, 14); ctx.beginPath(); outline(R); ctx.fill(); ctx.restore();
  const g = ctx.createRadialGradient(0, -R * 0.3, R * 0.1, 0, 0, R);
  g.addColorStop(0, inner); g.addColorStop(1, outer);
  ctx.fillStyle = g; ctx.beginPath(); outline(R); ctx.fill();
  ctx.strokeStyle = "rgba(150,180,255,.13)"; ctx.lineWidth = 2;
  if (round.arena === "ice") {
    // skate scratches, so the ice reads as ice
    ctx.strokeStyle = "rgba(225,245,255,.22)";
    for (let i = 0; i < 26; i++) {
      const a = i * 2.4, d = ((i * 37) % 100) / 100 * R * 0.8;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * d, Math.sin(a) * d); ctx.lineTo(Math.cos(a) * d + 34, Math.sin(a) * d - 14); ctx.stroke();
    }
  } else for (let r = 70; r < R - 10; r += 70) { ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.stroke(); }
  // the strip that is about to disappear
  const soon = arenaRadius(round.t + 4, round.mode);
  const shrinking = soon < R - 1;
  if (shrinking) {
    ctx.fillStyle = `rgba(255,70,120,${0.13 + 0.07 * Math.sin(t * 6)})`;
    ctx.beginPath(); outline(R); outline(Math.max(0, soon), true); ctx.fill();
  }
  // glow as two wide faint strokes: far cheaper than a canvas shadow on a shape this big
  const edge = shrinking ? "255,95,147" : "85,230,255";
  for (const [width, alpha] of [[26, 0.09], [14, 0.2], [6, 1]]) {
    ctx.strokeStyle = `rgba(${edge},${alpha})`; ctx.lineWidth = width;
    ctx.beginPath(); outline(R); ctx.stroke();
  }
  if (hole) {
    ctx.fillStyle = "#04060f"; ctx.beginPath(); ctx.arc(0, 0, hole, 0, 7); ctx.fill();
    for (const [width, alpha] of [[18, 0.12], [5, 0.95]]) {
      ctx.strokeStyle = `rgba(255,95,147,${alpha})`; ctx.lineWidth = width;
      ctx.beginPath(); ctx.arc(0, 0, hole, 0, 7); ctx.stroke();
    }
  }
  for (const post of round.posts) {
    if (Math.hypot(post.x, post.y) > R) continue;
    const r = post.r * (1 + post.flash);
    ctx.fillStyle = "rgba(0,0,0,.3)"; ctx.beginPath(); ctx.arc(post.x, post.y + 8, r, 0, 7); ctx.fill();
    ctx.fillStyle = post.flash > 0 ? "#fff" : "#ff5fa8"; ctx.beginPath(); ctx.arc(post.x, post.y, r, 0, 7); ctx.fill();
    ctx.fillStyle = "#2b0d24"; ctx.beginPath(); ctx.arc(post.x, post.y, r * 0.62, 0, 7); ctx.fill();
    ctx.fillStyle = "#ffd23f"; ctx.beginPath(); ctx.arc(post.x, post.y, r * 0.28, 0, 7); ctx.fill();
  }
  const c = round.crown;
  if (c && c.holder < 0) {
    ctx.strokeStyle = `rgba(255,214,70,${0.5 + 0.3 * Math.sin(t * 5)})`; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(c.x, c.y, 28 + 3 * Math.sin(t * 5), 0, 7); ctx.stroke();
    crownShape(ctx, c.x, c.y + 8, 30);
  }
}

function crownShape(c, x, y, w) {
  const h = w * 0.62;
  c.fillStyle = "#ffd23f"; c.strokeStyle = "#7a4b00"; c.lineWidth = 2;
  c.beginPath(); c.moveTo(x - w / 2, y);
  c.lineTo(x - w / 2, y - h); c.lineTo(x - w / 4, y - h * 0.45); c.lineTo(x, y - h * 1.15);
  c.lineTo(x + w / 4, y - h * 0.45); c.lineTo(x + w / 2, y - h); c.lineTo(x + w / 2, y);
  c.closePath(); c.fill(); c.stroke();
}

const SKINS = { gold: ["#8a6200", "#ffd23f"], magenta: ["#8a1062", "#ff66c4"], night: ["#05070f", "#2b3358"] };
/** The colour a bumper is listed and trailed in. */
const tint = (p) => (p.id === 0 && SKINS[look.color] ? (look.color === "night" ? "#8fa0ff" : SKINS[look.color][1]) : `hsl(${p.hue} 90% 62%)`);

function drawHat(c, hat, r) {
  c.lineWidth = 2.5; c.lineCap = "round";
  if (hat === "party") {
    c.fillStyle = "#ff5fa8"; c.beginPath(); c.moveTo(-r * 0.45, -r * 0.75); c.lineTo(0, -r * 1.75); c.lineTo(r * 0.45, -r * 0.75); c.fill();
    c.fillStyle = "#fff"; c.beginPath(); c.arc(0, -r * 1.75, r * 0.14, 0, 7); c.fill();
  } else if (hat === "horns") {
    c.fillStyle = "#f3ead2";
    for (const k of [-1, 1]) { c.beginPath(); c.moveTo(k * r * 0.35, -r * 0.85); c.quadraticCurveTo(k * r * 1.1, -r * 0.9, k * r * 0.95, -r * 1.55); c.quadraticCurveTo(k * r * 0.7, -r * 1.05, k * r * 0.75, -r * 0.6); c.fill(); }
  } else if (hat === "antenna") {
    c.strokeStyle = "#dfe8ff"; c.beginPath(); c.moveTo(0, -r * 0.9); c.lineTo(r * 0.25, -r * 1.6); c.stroke();
    c.fillStyle = "#7dff9a"; c.beginPath(); c.arc(r * 0.25, -r * 1.6, r * 0.18, 0, 7); c.fill();
  } else if (hat === "leaf") {
    c.strokeStyle = "#3fbf62"; c.beginPath(); c.moveTo(0, -r * 0.9); c.lineTo(0, -r * 1.3); c.stroke();
    c.fillStyle = "#6fe38a";
    for (const k of [-1, 1]) { c.beginPath(); c.ellipse(k * r * 0.3, -r * 1.42, r * 0.34, r * 0.17, -k * 0.5, 0, 7); c.fill(); }
  } else if (hat === "band") {
    c.strokeStyle = "#ff4d5e"; c.lineWidth = r * 0.24; c.beginPath(); c.arc(0, 0, r * 0.82, Math.PI * 1.22, Math.PI * 1.78); c.stroke();
    c.lineWidth = 3; c.beginPath(); c.moveTo(r * 0.62, -r * 0.55); c.lineTo(r * 1.25, -r * 0.45); c.moveTo(r * 0.62, -r * 0.55); c.lineTo(r * 1.15, -r * 0.15); c.stroke();
  } else if (hat === "crown") crownShape(c, 0, -r * 0.78, r * 0.95);
  else if (hat === "halo") {
    c.strokeStyle = "#ffe98a"; c.lineWidth = 4; c.beginPath(); c.ellipse(0, -r * 1.38, r * 0.6, r * 0.2, 0, 0, 7); c.stroke();
  }
  c.lineCap = "butt";
}

/** The bumper itself: body, eyes and, for you, whatever you have unlocked. */
function drawBody(c, p, hit) {
  const speed = Math.hypot(p.vx, p.vy);
  const skin = p.id === 0 ? SKINS[look.color] : null;
  c.fillStyle = skin ? skin[0] : `hsl(${p.hue},85%,38%)`; c.beginPath(); c.arc(0, 0, p.r, 0, 7); c.fill();
  c.fillStyle = skin ? skin[1] : `hsl(${p.hue},95%,63%)`; c.beginPath(); c.arc(0, -2, p.r * 0.76, 0, 7); c.fill();
  c.fillStyle = "rgba(255,255,255,.35)"; c.beginPath(); c.ellipse(-p.r * 0.25, -p.r * 0.42, p.r * 0.28, p.r * 0.15, -0.5, 0, 7); c.fill();
  if (p.id === 0) { c.strokeStyle = "#fff"; c.lineWidth = 3.5; c.beginPath(); c.arc(0, 0, p.r + 3, 0, 7); c.stroke(); }
  // eyes look where the puck is heading
  const lx = speed > 20 ? p.vx / speed : 0, ly = speed > 20 ? p.vy / speed : 0.3;
  for (const side of [-1, 1]) {
    const ex = side * p.r * 0.3 + lx * p.r * 0.18, ey = -2 + ly * p.r * 0.18;
    c.fillStyle = "#fff"; c.beginPath(); c.arc(ex, ey, p.r * 0.23, 0, 7); c.fill();
    c.fillStyle = "#10132a"; c.beginPath(); c.arc(ex + lx * p.r * 0.09, ey + ly * p.r * 0.09, p.r * 0.12, 0, 7); c.fill();
  }
  if (p.boss) {
    // heavy brows, so the big one looks as grumpy as it is
    c.strokeStyle = "#10132a"; c.lineWidth = 4;
    c.beginPath(); c.moveTo(-p.r * 0.55, -p.r * 0.42); c.lineTo(-p.r * 0.1, -p.r * 0.26); c.moveTo(p.r * 0.55, -p.r * 0.42); c.lineTo(p.r * 0.1, -p.r * 0.26); c.stroke();
  }
  if (hit && hit.life < 0.14) {
    c.fillStyle = `rgba(255,255,255,${(1 - hit.life / 0.14) * Math.min(0.85, hit.k * 1.3)})`;
    c.beginPath(); c.arc(0, 0, p.r, 0, 7); c.fill();
  }
  if (p.id === 0) drawHat(c, look.hat, p.r);
}

function sampleTrails() {
  for (const p of round.pucks) {
    const trail = trails.get(p.id) || [];
    if (p.alive && Math.hypot(p.vx, p.vy) > 260) trail.push({ x: p.x, y: p.y });
    else trail.shift();
    if (trail.length > 10) trail.shift();
    trails.set(p.id, trail);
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
  trail.forEach((q, i) => {
    const rainbow = p.id === 0 && look.trail === "rainbow";
    ctx.fillStyle = `hsla(${rainbow ? (i * 36 + t * 200) % 360 : p.hue},95%,65%,${(i / trail.length) * (rainbow ? 0.6 : 0.3)})`;
    ctx.beginPath(); ctx.arc(q.x, q.y, p.r * (0.4 + 0.6 * i / trail.length), 0, 7); ctx.fill();
  });
  if (p.anchor) {
    ctx.strokeStyle = `hsl(${p.hue},100%,80%)`; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(p.anchor.x, p.anchor.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(p.anchor.x, p.anchor.y, 7, 0, 7); ctx.fill();
    ctx.strokeStyle = `hsl(${p.hue},100%,70%)`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(p.anchor.x, p.anchor.y, 13, 0, 7); ctx.stroke();
  }
  // just respawned: blink while nothing can touch you
  if (p.ghost > 0) alpha *= Math.sin(t * 18) > 0 ? 0.75 : 0.3;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(p.x, p.y); ctx.scale(scale, scale);
  ctx.fillStyle = "rgba(0,0,0,.28)"; ctx.beginPath(); ctx.arc(0, 7, p.r, 0, 7); ctx.fill();
  if (round.mode === "teams" && p.alive) {
    ctx.strokeStyle = p.team === 0 ? "rgba(85,230,255,.9)" : "rgba(255,70,90,.9)"; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(0, 0, p.r + 8, 0, 7); ctx.stroke();
  }
  const hit = bumps.get(p.id);
  if (hit) {
    const squash = hit.k * 0.34 * Math.exp(-hit.life * 11) * Math.cos(hit.life * 34);
    ctx.rotate(hit.angle); ctx.scale(1 - squash, 1 + squash); ctx.rotate(-hit.angle);
  }
  drawBody(ctx, p, hit);
  ctx.restore();
  if (p.alive) {
    const wearing = round.crown && round.crown.holder === p.id;
    ctx.textAlign = "center"; ctx.font = `800 ${p.boss ? 18 : 15}px system-ui, sans-serif`;
    ctx.lineWidth = 4; ctx.strokeStyle = "rgba(6,10,28,.8)";
    const label = (leader && !round.crown ? "♛ " : "") + p.name;
    const above = p.r + (wearing ? 34 : p.id === 0 && look.hat !== "none" ? 28 : 10);
    ctx.strokeText(label, p.x, p.y - above);
    ctx.fillStyle = p.id === 0 ? "#fff" : leader || p.boss ? "#ffe27a" : "#cfdcff";
    ctx.fillText(label, p.x, p.y - above);
    if (wearing) crownShape(ctx, p.x, p.y - p.r - 4, 34);
  }
}

function render(t) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(backdrop, 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.save();
  ctx.translate(W / 2 + (Math.random() - 0.5) * shake, H / 2 + (Math.random() - 0.5) * shake);
  ctx.scale(cam.scale * (1 + punch), cam.scale * (1 + punch));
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
  for (const q of rings) {
    const k = q.life / 0.32;
    ctx.strokeStyle = `hsla(${q.hue},100%,75%,${1 - k})`; ctx.lineWidth = q.width * (1 - k) + 1;
    ctx.beginPath(); ctx.arc(q.x, q.y, 8 + q.size * (1 - (1 - k) ** 3), 0, 7); ctx.stroke();
  }
  ctx.lineCap = "round";
  for (const q of particles) {
    const a = 1 - q.life / q.max;
    ctx.strokeStyle = `hsla(${q.hue},100%,65%,${a})`; ctx.lineWidth = q.size * a + 1;
    ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(q.x - q.vx * 0.045, q.y - q.vy * 0.045); ctx.stroke();
  }
  ctx.lineCap = "butt";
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
    const lesson = coachStep();
    // the grapple lesson owns the top of the arena: never print the intro line under it
    if (round.t < 3 && !me().anchor && !lesson) {
      const boss = round.pucks.some((q) => q.boss);
      banner(profile.rounds === 0 ? (touch ? "Drag to roll. Ram them off!" : "Mouse or WASD to roll. Ram them off!")
        : round.mode === "teams" ? "Teams: knock out the red rings" : round.mode === "crown" ? "Grab the crown and keep it" : `${ARENAS[round.arena].label}: ${ARENAS[round.arena].blurb.toLowerCase()}`, H * 0.2, 18);
      if (boss) banner("Big Moss is here!", H * 0.2 + 30, 24);
    }
    if (!me().alive && !round.over) {
      if (round.mode === "teams") banner("Watching your team finish", H * 0.2, 18);
      else if (round.mode === "crown") banner(`Back in ${Math.ceil(me().respawn)}…`, H * 0.3, 30);
    }
    if (lesson === "hold") banner(touch ? "Now try it: HOLD the GRAPPLE button" : "Now try it: HOLD Space or the mouse button", H * 0.2, 18);
    else if (lesson === "swing") { banner("Keep holding…", H * 0.2, 22); banner("wait for the ring to lock on", H * 0.2 + 28, 16); }
    else if (lesson === "release") banner("LET GO!", H * 0.2 + 8, 40);
    else if (lesson === "missed") banner("Close! Let go when the ring appears", H * 0.2, 18);
  }
}

/** Which part of the grapple lesson to show right now, if any. */
function coachStep() {
  const p = me();
  if (learned || state !== "play" || countdown > 0 || !p.alive || round.over) return null;
  if (p.anchor) return flingTarget(round, p) ? "release" : "swing";
  if (coachMiss > 0) return "missed";
  return round.t >= 3 && round.t < 30 && p.cooldown <= 0 ? "hold" : null;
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
      // the first time round, time slows while you swing so there is a moment to react
      const lesson = coachStep();
      // once you are out of a team round, fast-forward to the finish
      const watching = state === "play" && round.mode === "teams" && !me().alive && !round.over && me().fall > 1;
      const speed = lesson === "release" ? 0.3 : lesson === "swing" ? 0.6 : slow > 0 ? 0.45 : watching ? 2.6 : 1;
      acc += dt * speed;
      let n = 0;
      while (acc >= 1 / 60 && n < 5) {
        if (state === "play") readInput();
        for (const q of round.pucks) { q.px = q.x; q.py = q.y; }
        step(round, 1 / 60);
        handleEvents();
        sampleTrails();
        acc -= 1 / 60; n++;
      }
      if (n === 5) acc = 0;
    }
    slow = Math.max(0, slow - dt);
    // knockout ends for you when you fall; teams and crown run to their finish
    if (state === "play" && (round.over || (!me().alive && round.mode === "knockout"))) {
      overDelay += dt;
      if (!recorded && overDelay > 1.1) { overDelay = 0; finish(); }
    }
    // the menu and result screens keep a bot match going behind them
    if (round.over && state !== "play") {
      overDelay += dt;
      if (overDelay > 3) { overDelay = 0; round = demoRound(); trails = new Map(); bumps = new Map(); }
    }
    const drag = 0.94 ** (dt * 60);
    for (const q of particles) { q.life += dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= drag; q.vy *= drag; }
    particles = particles.filter((q) => q.life < q.max);
    for (const f of floaters) f.life += dt;
    floaters = floaters.filter((f) => f.life < 1.1);
    for (const q of rings) q.life += dt;
    rings = rings.filter((q) => q.life < 0.32);
    for (const q of bumps.values()) q.life += dt;
    shake = Math.max(0, shake - dt * 45);
    punch *= Math.exp(-9 * dt);
    coachMiss = Math.max(0, coachMiss - dt);
  }
  // the simulation runs at 60 steps a second; draw in between steps so faster screens stay smooth
  const mix = Math.min(1, acc * 60);
  const actual = round.pucks.map((q) => [q.x, q.y]);
  for (const q of round.pucks) if (q.px !== undefined) { q.x = q.px + (q.x - q.px) * mix; q.y = q.py + (q.y - q.py) * mix; }
  // camera: frame the whole platform when it fits, otherwise follow you
  const want = targetScale();
  cam.scale += (want - cam.scale) * Math.min(1, dt * 3);
  const p = me();
  const fits = (2 * round.R * (ARENAS[round.arena].hex ? 1.1 : 1) + 60) * want <= Math.min(W, H) || !p.human || !p.alive;
  const tx = fits ? 0 : p.x * 0.75, ty = fits ? 0 : p.y * 0.75;
  cam.x += (tx - cam.x) * Math.min(1, dt * 5);
  cam.y += (ty - cam.y) * Math.min(1, dt * 5);
  render(clock);
  round.pucks.forEach((q, i) => { [q.x, q.y] = actual[i]; });
  if (state === "play") updateHud();
  grappleBtn.classList.toggle("teach", coachStep() === "hold");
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
  get profile() { return profile; },
  screen(x, y) { return { x: W / 2 + (x - cam.x) * cam.scale, y: H / 2 + (y - cam.y) * cam.scale }; },
};
