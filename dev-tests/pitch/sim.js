// Pitch Meeting: full bot games (no stalls, no errors), leak checks, and how the money tends to fall.
// node dev-tests/pitch/sim.js [games] [players]
const G = require("../../games/duels/games/pitch.js");
const { BOTS } = require("../../games/duels/bots.js");
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

const games = +process.argv[2] || 100, n = +process.argv[3] || 4;
let bad = 0;
const fail = (why) => { bad++; if (bad < 6) console.log("FAIL", why); };
const st = { hardWins: 0, decided: 0, money: 0, kb: 0, views: 0 };
for (let g = 0; g < games; g++) {
    const rng = mulberry(g + 3);
    let now = 0;
    const q = [];
    const ctx = { rng, now: () => now, later: (ms, f) => q.push({ t: now + ms, f }) };
    const s = G.init({ rng, ctx, players: n, options: { rounds: 1 + (g % 3) } });
    const levels = Array.from({ length: n }, (_, i) => (i === g % n ? "hard" : "easy"));
    const mem = levels.map(() => ({}));
    let steps = 0;
    while (!G.result(s) && steps < 5000) {
        steps++;
        let moved = false;
        for (let seat = 0; seat < n; seat++) {
            const v = G.view(s, seat);
            const js = JSON.stringify(v);
            st.kb += js.length / 1024; st.views++;
            // leak checks: while making, nobody sees anyone else's work; until the results, no pitch says who made it
            if (s.phase === "make") for (let o = 0; o < n; o++) if (o !== seat && s.work[o].name && js.includes(JSON.stringify(s.work[o].name)) && s.work[o].name !== s.work[seat].name) fail("someone else's pitch leaked while making");
            if ((s.phase === "show" || s.phase === "invest") && (v.makers || /"by"/.test(js))) fail("makers leaked before the results");
            if (s.phase === "invest" && v.in && js.includes('"chips":[') && JSON.stringify(v.me.chips) !== JSON.stringify(s.chips[seat])) fail("chips leaked");
            const res = BOTS.pitch(v, { seat, n, rng, level: levels[seat], mem: mem[seat], now: () => now });
            if (!res) continue;
            const out = G.move(s, seat, res.move, ctx);
            if (out.error) { fail("bad move " + res.move.act + ": " + out.error); break; }
            moved = true;
        }
        if (moved) continue;
        q.sort((a, b) => a.t - b.t);
        const e = q.shift();
        if (!e) { fail("stuck in " + s.phase); break; }
        now = Math.max(now, e.t);
        e.f();
    }
    const r = G.result(s);
    if (!r) { fail("game " + g + " never ended (" + s.phase + ")"); continue; }
    const want = s.rounds * n * 3;
    const spent = s.history.reduce((t, h) => t + h.raised.reduce((a, b) => a + b, 0), 0);
    if (spent !== want) fail("chips placed " + spent + " of " + want);
    st.money += s.money.reduce((a, b) => a + b, 0) / n / s.rounds;
    if (r.winner !== null) { st.decided++; if (levels[r.winner] === "hard") st.hardWins++; }
}
console.log(games + " games, " + n + " players: $" + (st.money / games).toFixed(1) + "M a player a round, view " + (st.kb / st.views).toFixed(1) + " KB");
console.log("hard bot wins " + Math.round((100 * st.hardWins) / Math.max(1, st.decided)) + "% (fair " + Math.round(100 / n) + "%)");
console.log(bad ? bad + " failures" : "all good");
process.exit(bad ? 1 : 0);
