// Split the Loot: full bot games (no stalls, no errors), a leak check, and how the coins tend to fall.
// node dev-tests/loot/sim.js [games] [players]
const G = require("../../games/duels/games/loot.js");
const { BOTS } = require("../../games/duels/bots.js");
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

const games = +process.argv[2] || 200, n = +process.argv[3] || 4;
let bad = 0;
const fail = (why) => { bad++; if (bad < 6) console.log("FAIL", why); };
const st = { hardWins: 0, decided: 0, coins: 0, burst: 0, chests: 0, empty: 0, ties: 0, winBy: 0 };
for (let g = 0; g < games; g++) {
    const rng = mulberry(g + 7);
    let now = 0;
    const q = [];
    const ctx = { rng, now: () => now, later: (ms, f) => q.push({ t: now + ms, f }) };
    const s = G.init({ rng, ctx, players: n, options: {} });
    const levels = Array.from({ length: n }, (_, i) => (i === g % n ? "hard" : "easy"));
    const mem = levels.map(() => ({}));
    const waits = [];
    let steps = 0;
    while (!G.result(s) && steps < 5000) {
        steps++;
        let moved = false;
        if (s.phase === "pick") for (let seat = 0; seat < n; seat++) {
            const v = G.view(s, seat);
            // leak check: while picking, nobody's screen shows what anyone else picked
            const other = (seat + 1) % n;
            if (s.picks[other] && JSON.stringify(v).includes('"chest":' + s.picks[other].chest + ',"amt":' + s.picks[other].amt) && !(s.picks[seat] && s.picks[seat].chest === s.picks[other].chest && s.picks[seat].amt === s.picks[other].amt)) fail("a pick leaked");
            if (v.last && v.phase === "pick") fail("last round shown while picking");
            const res = BOTS.loot(v, { seat, n, rng, level: levels[seat], mem: mem[seat], now: () => now });
            if (!res) continue;
            const out = G.move(s, seat, res.move, ctx);
            if (out.error) { fail("bad move " + JSON.stringify(res.move) + ": " + out.error); break; }
            moved = true;
            if (s.phase !== "pick") break;
        }
        if (moved) continue;
        q.sort((a, b) => a.t - b.t);
        const e = q.shift();
        if (!e) { fail("stuck in " + s.phase); break; }
        now = Math.max(now, e.t);
        e.f();
    }
    const r = G.result(s);
    if (!r) { fail("game " + g + " never ended"); continue; }
    if (s.coins.some((c) => c < 0)) fail("negative coins");
    for (const h of s.history) for (const c of h.chests) { st.chests++; if (c.bust) st.burst++; if (!c.who.length) st.empty++; }
    st.coins += s.coins.reduce((a, b) => a + b, 0) / n;
    if (r.winner !== null) { st.decided++; if (levels[r.winner] === "hard") st.hardWins++; const so = s.coins.slice().sort((a, b) => b - a); st.winBy += so[0] - so[1]; } else st.ties++;
}
console.log(games + " games, " + n + " players: avg coins " + (st.coins / games).toFixed(1) + ", chests burst " + Math.round((100 * st.burst) / st.chests) + "%, untouched " + Math.round((100 * st.empty) / st.chests) + "%, tied games " + st.ties + ", avg winning margin " + (st.winBy / Math.max(1, st.decided)).toFixed(1));
console.log("hard bot wins " + Math.round((100 * st.hardWins) / Math.max(1, st.decided)) + "% (fair " + Math.round(100 / n) + "%)");
console.log(bad ? bad + " failures" : "all good");
process.exit(bad ? 1 : 0);
