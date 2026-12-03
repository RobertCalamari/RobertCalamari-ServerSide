// Ripple Market bot sim: whole games on a fake clock with the server's own bot. node dev-tests/ripple/sim.js [games]
const g = require("../../games/duels/games/ripple");
const { BOTS } = require("../../games/duels/bots");
const N = Number(process.argv[2] || 400);
function mulberry(a) { return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const STYLES = {
  hard: { level: "hard" },
  easy: { level: "easy" },
  random: { level: "easy", style: { random: true } },
  chaser: { level: "easy", style: { chase: true } },
  idle: { level: "easy", style: { idle: true } },
  pumper: { level: "easy", style: { pump: true } },
};
["deal", "smear", "audit", "insider"].forEach((t) => (STYLES["no-" + t] = { level: "hard", style: { no: [t] } }));
STYLES["no-moves"] = { level: "hard", style: { no: ["deal", "smear", "audit", "insider"] } };

function game(names, seed) {
  const n = names.length;
  let now = 0;
  const q = [];
  const rng = mulberry(seed);
  const brng = mulberry(seed * 7 + 3);
  const ctx = { now: () => now, rng, later: (ms, fn) => q.push({ at: now + ms, fn }) };
  const st = g.init({ rng, ctx, players: n });
  const mem = names.map(() => ({}));
  const busy = names.map(() => 0);
  const uses = names.map(() => ({}));
  while (st.phase !== "done") {
    for (let s = 0; s < n; s++) {
      const S = STYLES[names[s]];
      if (S.style && S.style.idle) { if (st.phase === "trade" && !st.ready[s]) g.move(st, s, { act: "ready" }, ctx); continue; }
      if (now < busy[s]) continue;
      const a = BOTS.ripple(g.view(st, s), { state: st, seat: s, n, rng: brng, now: () => now, level: S.level, style: S.style, mem: mem[s] });
      if (!a) continue;
      busy[s] = now + (a.wait || 0);
      const r = g.move(st, s, a.move, ctx);
      if (r.error && a.move.act !== "ready") uses[s].err = (uses[s].err || 0) + 1;
    }
    now += 100;
    q.sort((a, b) => a.at - b.at);
    while (q.length && q[0].at <= now) q.shift().fn(now);
  }
  st.log.forEach((l) => l.plays.forEach((p) => (uses[p.seat][p.type] = (uses[p.seat][p.type] || 0) + 1)));
  const res = g.result(st);
  return { st, res, ms: now, uses };
}
const pct = (x) => (100 * x).toFixed(0) + "%";
// a table: each style's share of wins (ties split), shuffled seats
function table(label, names, games = N) {
  const wins = {}, seen = {}, worth = {};
  let half = 0, halfN = 0, ms = 0;
  for (let i = 0; i < games; i++) {
    const seat = names.slice().sort(() => Math.random() - 0.5);
    const { st, res, ms: t } = game(seat, 1000 + i * 17);
    ms += t;
    const firsts = res.places.map((p, s) => (p === 1 ? s : -1)).filter((s) => s >= 0);
    seat.forEach((nm, s) => {
      seen[nm] = (seen[nm] || 0) + 1;
      worth[nm] = (worth[nm] || 0) + st.worthHist[s][st.worthHist[s].length - 1];
      if (firsts.includes(s)) wins[nm] = (wins[nm] || 0) + 1 / firsts.length;
    });
    const mid = st.worthHist.map((h) => h[5]);
    const lead = mid.indexOf(Math.max(...mid));
    halfN++;
    if (firsts.includes(lead)) half += 1 / firsts.length;
  }
  const kinds = [...new Set(names)];
  console.log(label.padEnd(52) + kinds.map((k) => k + " " + pct((wins[k] || 0) / seen[k] * (seen[k] / games)) + " (avg $" + Math.round(worth[k] / seen[k]) + ")").join(" · ") + " · halfway leader wins " + pct(half / halfN) + " · bot game " + (ms / games / 60000).toFixed(1) + " min");
  return { wins, seen, half: half / halfN };
}

console.log("Ripple Market sim, " + N + " games per table (win share per style; fair share = count/players)\n");
table("4p: hard vs 3 random", ["hard", "random", "random", "random"]);
table("4p: easy vs 3 random", ["easy", "random", "random", "random"]);
table("4p: hard vs 3 chasers", ["hard", "chaser", "chaser", "chaser"]);
table("4p: chaser vs 3 random", ["chaser", "random", "random", "random"]);
table("4p: hard vs 3 idle (never trade)", ["hard", "idle", "idle", "idle"]);
table("4p: pumper (buys one stock every round) vs 3 idle", ["pumper", "idle", "idle", "idle"]);
table("4p: hard, easy, chaser, random", ["hard", "easy", "chaser", "random"]);
table("4p: hard vs 3 easy", ["hard", "easy", "easy", "easy"]);
table("2p: hard vs random", ["hard", "random"]);
table("2p: hard vs chaser", ["hard", "chaser"]);
table("8p: 2 hard, 2 easy, 2 chaser, 2 random", ["hard", "hard", "easy", "easy", "chaser", "chaser", "random", "random"], Math.round(N / 2));
console.log("\nHalfway leader (after round 5 of 10) in even tables:");
table("2p: hard vs hard", ["hard", "hard"]);
table("4p: 4 hard", ["hard", "hard", "hard", "hard"]);
table("4p: 2 hard, 2 easy", ["hard", "hard", "easy", "easy"]);
table("6p: 6 hard", ["hard", "hard", "hard", "hard", "hard", "hard"], Math.round(N / 2));
console.log("\nIs each move worth it? 2 full hard bots vs 2 hard bots that never use it (4p):");
["deal", "smear", "audit", "insider", "moves"].forEach((t) => table("4p: 2 hard vs 2 no-" + t, ["hard", "hard", "no-" + t, "no-" + t]));
// how often each move gets used, and what it did for its player
const tally = {};
for (let i = 0; i < Math.round(N / 2); i++) {
  const { uses } = game(["hard", "hard", "hard", "hard"], 5000 + i);
  uses.forEach((u) => Object.keys(u).forEach((t) => (tally[t] = (tally[t] || 0) + u[t])));
}
console.log("\nMoves per hard bot per game (4 hard):", Object.keys(tally).map((t) => t + " " + (tally[t] / Math.round(N / 2) / 4).toFixed(2)).join(", "));
