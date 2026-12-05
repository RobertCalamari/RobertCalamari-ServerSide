// how long a bot takes to decide, as cities grow: node dev-tests/hexcity/speed.js [players]
const ROOT = process.cwd() + "/games/duels/";
const g = require(ROOT + "games/hexcity");
const brain = require(ROOT + "hexcity/brain");
const n = +process.argv[2] || 6;
let now = 0;
const rng = Math.random;
const ctx = { rng, now: () => now, later: () => {} };
const st = g.init({ rng, ctx, players: n });
let worst = 0, total = 0, calls = 0;
for (let i = 0; i < 2500 && !st.over; i++) {
    let moved = false;
    for (let p = 0; p < n && !moved; p++) {
        const t0 = process.hrtime.bigint();
        const m = brain.choose(g, st, p, rng, "hard");
        const ms = Number(process.hrtime.bigint() - t0) / 1e6;
        if (m) { if (ms > 150) console.log("slow", ms.toFixed(0), st.phase, JSON.stringify(m).slice(0, 50), st.ask ? st.ask.k : "", "hand", st.hands[p].length, "rim", require(ROOT + "hexcity/city").rim(st.cities[p]).length); worst = Math.max(worst, ms); total += ms; calls++; }
        if (m && !g.move(st, p, m, ctx).error) moved = true;
    }
    if (!moved) break;
    if (i % 300 === 0) console.log("round", st.round, "plots", st.cities.map((c) => Object.keys(c).length).join("/"), "worst ms", worst.toFixed(0), "avg", (total / calls).toFixed(1));
}
console.log("done round", st.round, "over", st.over, "worst ms", worst.toFixed(0), "avg", (total / calls).toFixed(1));
