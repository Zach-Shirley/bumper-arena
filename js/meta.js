// Achievements and the cosmetics they unlock. Pure data, so it is testable without a browser.
import { ARENAS } from "./sim.js";

export const LOOKS = {
  color: { aqua: "Aqua", gold: "Gold", magenta: "Magenta", night: "Night" },
  hat: { none: "No hat", party: "Party cone", horns: "Horns", antenna: "Antenna", leaf: "Sprout", band: "Headband", crown: "Little crown", halo: "Halo" },
  trail: { plain: "Plain", rainbow: "Rainbow" },
};
export const DEFAULT_LOOK = { color: "aqua", hat: "none", trail: "plain" };

export const ACHIEVEMENTS = [
  { id: "first-ko", label: "Off you go", how: "Knock a rival off", reward: ["hat", "party"], done: (p) => p.kos > 0 },
  { id: "hat-trick", label: "Hat trick", how: "3 knock-outs in one round", reward: ["hat", "horns"], done: (p) => p.best >= 3 },
  { id: "fling", label: "Slingshot", how: "Knock a rival off with a fling", reward: ["hat", "antenna"], done: (p) => p.flingKos > 0 },
  { id: "clean", label: "No strings", how: "Win a Knockout without grappling", reward: ["hat", "leaf"], done: (p) => p.cleanWins > 0 },
  { id: "teams", label: "Team player", how: "Win a Teams round", reward: ["hat", "band"], done: (p) => p.wins.teams > 0 },
  { id: "knockout", label: "Last one standing", how: "Win a Knockout round", reward: ["hat", "crown"], done: (p) => p.wins.knockout > 0 },
  { id: "crown", label: "Long reign", how: "Win a Crown round", reward: ["hat", "halo"], done: (p) => p.wins.crown > 0 },
  { id: "boss", label: "Timber", how: "Knock off Big Moss, the boss", reward: ["color", "gold"], done: (p) => p.bossKos > 0 },
  { id: "regular", label: "Regular", how: "50 knock-outs in total", reward: ["color", "magenta"], done: (p) => p.kos >= 50 },
  { id: "hard", label: "Hard as nails", how: "Win any round on Hard", reward: ["color", "night"], done: (p) => p.hardWins > 0 },
  { id: "tour", label: "World tour", how: "Win on all four arenas", reward: ["trail", "rainbow"], done: (p) => Object.keys(ARENAS).every((a) => p.arenas[a]) },
];

const blank = () => ({ rounds: 0, knockouts: 0, kos: 0, best: 0, flingKos: 0, cleanWins: 0, bossKos: 0, hardWins: 0, wins: { knockout: 0, teams: 0, crown: 0 }, arenas: {}, unlocked: [] });

/** Load a saved profile, or build one from the records an earlier version kept. */
export function loadProfile(saved, oldStats = {}) {
  if (saved && typeof saved === "object") {
    const base = blank();
    return { ...base, ...saved, wins: { ...base.wins, ...saved.wins }, arenas: { ...saved.arenas }, unlocked: [...(saved.unlocked || [])] };
  }
  const p = blank();
  for (const [level, s] of Object.entries(oldStats)) {
    if (!["easy", "normal", "hard"].includes(level)) continue;
    p.rounds += s.played || 0; p.knockouts += s.played || 0;
    p.wins.knockout += s.wins || 0;
    p.best = Math.max(p.best, s.bestKos || 0);
    p.kos += s.bestKos || 0;
    if (level === "hard") p.hardWins += s.wins || 0;
  }
  if (p.wins.knockout) p.arenas.classic = true;
  unlock(p);
  return p;
}

/** Add any newly earned achievements to the profile and return them. */
export function unlock(p) {
  const fresh = ACHIEVEMENTS.filter((a) => !p.unlocked.includes(a.id) && a.done(p));
  p.unlocked.push(...fresh.map((a) => a.id));
  return fresh;
}

export function recordRound(p, r) {
  p.rounds++;
  if (r.mode === "knockout") p.knockouts++;
  p.kos += r.kos; p.best = Math.max(p.best, r.kos);
  p.flingKos += r.flingKos; p.bossKos += r.bossKos;
  if (r.won) {
    p.wins[r.mode]++;
    p.arenas[r.arena] = true;
    if (r.level === "hard") p.hardWins++;
    if (r.mode === "knockout" && !r.grappled) p.cleanWins++;
  }
  return unlock(p);
}

/** Is this cosmetic available? The first choice of each slot is free. */
export function owns(p, slot, item) {
  if (DEFAULT_LOOK[slot] === item) return true;
  return ACHIEVEMENTS.some((a) => a.reward[0] === slot && a.reward[1] === item && p.unlocked.includes(a.id));
}
