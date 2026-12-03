// engine-only checks: fast games with bots and a fake clock
const g = require("../../games/duels/games/hitstay");
const { BOTS } = require("../../games/duels/bots");
const T = { fails: 0 };
const check = (l, ok, x = "") => { console.log((ok ? "PASS " : "FAIL ") + l + (x ? "  " + x : "")); if (!ok) T.fails++; };
function mulberry(a) { return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function game(n, seed, options = {}) {
  let now = 0; const q = [];
  const rng = mulberry(seed);
  const ctx = { now: () => now, rng, later: (ms, fn) => q.push({ at: now + ms, fn }) };
  const st = g.init({ rng, ctx, players: n, options });
  return { st, ctx, q, tick(ms) { now += ms; q.sort((a, b) => a.at - b.at); while (q.length && q[0].at <= now) q.shift().fn(now); }, get now() { return now; } };
}
function play(n, seed, options, level = "hard", maxSteps = 200000) {
  const G = game(n, seed, options);
  const mem = Array.from({ length: n }, () => ({}));
  let steps = 0, chipsOk = true;
  const total = n * G.st.start;
  while (!G.st.over && steps++ < maxSteps) {
    let moved = false;
    for (let s = 0; s < n; s++) {
      if (G.st.out[s] !== null) continue;
      const a = BOTS.hitstay(g.view(G.st, s), { state: G.st, seat: s, n, rng: Math.random, level, mem: mem[s] });
      if (!a) continue;
      for (const p of a.moves || [a.move]) { const r = g.move(G.st, s, p, G.ctx); if (!r.error) { moved = true; break; } }
    }
    const sum = G.st.chips.reduce((x, y) => x + y, 0) + G.st.pot;
    if (sum !== total) chipsOk = false;
    if (!moved) G.tick(1000);
  }
  return { G, chipsOk, steps };
}
module.exports = { g, check, T, game, play };
if (require.main === module) {
  for (const n of [2, 4, 8]) for (const length of ["full", "short"]) {
    let hands = 0, games = 0, chips = true;
    for (let i = 0; i < 20; i++) { const { G, chipsOk } = play(n, 1000 * n + i, { length, chips: [20, 30, 50, 100][i % 4] }, i % 2 ? "hard" : "easy"); if (G.st.over) games++; hands += G.st.hand; chips = chips && chipsOk; const res = g.result(G.st); if (!res || res.places.length !== n) chips = false; if (length === "short" && G.st.hand > 10) chips = false; }
    check(n + "p " + length + ": 20 games finish, chips conserved, places sane", games === 20 && chips, "avg hands " + (hands / 20).toFixed(1));
  }
  console.log(T.fails ? T.fails + " FAILED" : "ALL PASS");
}
