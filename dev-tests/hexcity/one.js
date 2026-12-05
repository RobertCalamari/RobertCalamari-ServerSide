const ROOT = process.cwd() + "/games/duels/";
const g = require(ROOT + "games/hexcity");
const brain = require(ROOT + "hexcity/brain");
let now = 0; const timers = [];
const rng = Math.random;
const ctx = { rng, now: () => now, later: (ms, fn) => timers.push({ t: now + ms, fn }) };
const st = g.init({ rng, ctx, players: 2 }); st.base = +process.env.BASE || 1;
for (let i = 0; i < 3000 && !st.over; i++) {
  let moved = false;
  for (let p = 0; p < 2 && !moved; p++) {
    const t0 = Date.now();
    const m = brain.choose(g, st, p, rng, "hard");
    const t1 = Date.now();
    if (!m) continue;
    const r = g.move(st, p, m, ctx);
    if (0) console.log(i, "r" + st.round, st.phase, "p" + p, JSON.stringify(m), r.error || "ok", (t1 - t0) + "ms", Date.now() - t1 + "ms");
    if (!r.error) moved = true;
  }
  if (!moved) { console.log("nobody moves; cur", st.cur, "ask", st.ask && st.ask.k, "q", st.q.length); break; }
}
const C = require(ROOT + "hexcity/city");
console.log("over", st.over, "round", st.round, "pts", [0,1].map(p=>C.points(st,p)), "money", st.money, "plots", st.cities.map(c=>Object.keys(c).length), "pile", st.pile.length, "free", st.free.length);
console.log(st.cities.map(c=>Object.values(c).map(t=>t.k).join(",")).join("\n"));
