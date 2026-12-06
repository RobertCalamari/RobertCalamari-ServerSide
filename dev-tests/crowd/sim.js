// Crowd Control: full bot games (no stalls, no errors) and how far the bots get on each course.
// node dev-tests/crowd/sim.js [games] [players] [level easy|hard|mix]
const G = require("../../games/duels/games/crowd.js");
const { BOTS } = require("../../games/duels/bots.js");
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

const games = +process.argv[2] || 10, n = +process.argv[3] || 3, lvl = process.argv[4] || "hard";
let bad = 0;
const fail = (why) => { bad++; if (bad < 6) console.log("FAIL", why); };
const per = G.LEVELS.map(() => ({ made: 0, far: 0, falls: 0, ms: 0, tries: 0 }));
for (let g = 0; g < games; g++) {
    const rng = mulberry(g + 3);
    let now = 0;
    const q = [];
    const ctx = { rng, now: () => now, later: (ms, f) => q.push({ t: now + ms, f }) };
    const s = G.init({ rng, ctx, players: n, options: {} });
    const levels = Array.from({ length: n }, (_, i) => (lvl === "mix" ? (i % 2 ? "hard" : "easy") : lvl));
    const mem = levels.map(() => ({}));
    const due = levels.map(() => 0);
    let guard = 0;
    while (!G.result(s) && guard++ < 200000) {
        q.sort((a, b) => a.t - b.t);
        const nx = q.shift();
        if (!nx) { fail("stalled in " + s.phase); break; }
        // bots act between timer events
        for (let seat = 0; seat < n; seat++) {
            if (due[seat] > nx.t) continue;
            now = Math.max(now, due[seat]);
            const v = G.view(s, seat);
            const res = BOTS.crowd(v, { seat, n, rng, level: levels[seat], mem: mem[seat], now: () => now });
            due[seat] = now + (res ? res.wait : 100);
            if (!res) continue;
            const out = G.move(s, seat, res.move, ctx);
            if (out.error) fail("bad move " + JSON.stringify(res.move) + " " + out.error);
        }
        now = nx.t;
        nx.f(now);
        if (s.bot.p.some((p) => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) { fail("NaN"); break; }
    }
    if (!G.result(s)) fail("never finished");
    for (const r of s.results) { const p = per[r.level]; p.tries++; p.made += r.made; p.far += r.far; p.falls += r.falls; if (r.made) p.ms += r.ms; }
}
per.forEach((p, i) => console.log(G.LEVELS[i].name + ": made " + p.made + "/" + p.tries + ", got " + Math.round((p.far / p.tries) * 100) + "% of the way, " + (p.falls / p.tries).toFixed(1) + " falls, " + (p.made ? Math.round(p.ms / p.made / 1000) + "s" : "-")));
console.log(bad ? bad + " failures" : "no failures");
