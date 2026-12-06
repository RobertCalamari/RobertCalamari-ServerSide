// Last Round Mixology: full bot games (no stalls, no errors), a leak check, and the scoring spread.
// node dev-tests/mixology/sim.js [games] [players]
const G = require("../../games/duels/games/mixology.js");
const { BOTS } = require("../../games/duels/bots.js");
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

const games = +process.argv[2] || 300, n = +process.argv[3] || 2;
let bad = 0;
const fail = (why) => { bad++; if (bad < 6) console.log("FAIL", why); };
const stat = { turns: 0, serves: 0, spikes: 0, sweeps: 0, sips: 0, pts: 0, hardWins: 0, decided: 0, roundSips: [] };

for (let g = 0; g < games; g++) {
    const rng = mulberry(g + 1);
    let now = 0;
    const q = [];
    const ctx = { rng, now: () => now, later: (ms, f) => q.push({ t: now + ms, f }) };
    const st = G.init({ rng, ctx, players: n, options: { rounds: 3 } });
    const levels = Array.from({ length: n }, (_, s) => (s === g % n ? "hard" : "easy"));
    const mem = levels.map(() => ({}));
    let steps = 0;
    while (!G.result(st) && steps < 4000) {
        steps++;
        if (st.phase === "round") { q.sort((a, b) => a.t - b.t); const e = q.shift(); if (!e) { fail("stuck between rounds"); break; } now = e.t; e.f(); continue; }
        const s = st.turn;
        const v = G.view(st, s);
        // leak check: no seat's view says anything about the deck beyond its size
        if (JSON.stringify(v).includes('"deck":[')) fail("deck leaked");
        const res = BOTS.mixology(v, { seat: s, n, rng, level: levels[s], mem: mem[s], now: () => now });
        if (!res) { fail("bot had nothing to do in game " + g); break; }
        const before = st.last;
        const out = G.move(st, s, res.move, ctx);
        if (out.error) { fail("bad move " + JSON.stringify(res.move) + ": " + out.error); break; }
        if (st.last !== before && st.last) {
            if (st.last.act === "serve") stat.serves++;
            if (st.last.act === "spike") stat.spikes++;
            if (st.last.act === "sweep") stat.sweeps++;
            if (st.last.act === "take" || st.last.act === "sweep") stat.turns++;
            if (st.last.act === "round") stat.roundSips.push(...st.last.sips);
        }
    }
    const r = G.result(st);
    if (!r) { fail("game " + g + " never ended"); continue; }
    stat.sips += st.sips.reduce((a, b) => a + b, 0);
    stat.pts += st.score.reduce((a, b) => a + b, 0);
    if (r.winner !== null) { stat.decided++; if (levels[r.winner] === "hard") stat.hardWins++; }
}
const per = (x) => (x / games).toFixed(1);
console.log(games + " games, " + n + " players");
console.log("per game: draft turns " + per(stat.turns) + ", drinks served " + per(stat.serves) + ", sweeps " + per(stat.sweeps) + ", spikes " + per(stat.spikes) + ", points " + per(stat.pts) + ", sips " + per(stat.sips));
const rs = stat.roundSips.filter((x) => x > 0);
console.log("end-of-round sips when behind: avg " + (rs.reduce((a, b) => a + b, 0) / Math.max(1, rs.length)).toFixed(1) + ", spread " + [1, 2, 3, 4, 5].map((x) => x + ":" + rs.filter((y) => y === x).length).join(" "));
console.log("hard bot wins " + Math.round((100 * stat.hardWins) / Math.max(1, stat.decided)) + "% of decided games (fair " + Math.round(100 / n) + "%)");
console.log(bad ? bad + " failures" : "all good");
process.exit(bad ? 1 : 0);
