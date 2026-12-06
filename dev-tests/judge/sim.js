// Judge's Taste: full bot games (no stalls, no errors), a leak check, and how the points tend to fall.
// node dev-tests/judge/sim.js [games] [players]
const G = require("../../games/duels/games/judge.js");
const { BOTS } = require("../../games/duels/bots.js");
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

const games = +process.argv[2] || 200, n = +process.argv[3] || 4;
let bad = 0;
const fail = (why) => { bad++; if (bad < 6) console.log("FAIL", why); };
const st = { hardWins: 0, decided: 0, hits: 0, guesses: 0, perfect: 0, judgePts: 0, guessPts: 0, rounds: 0 };
for (let g = 0; g < games; g++) {
    const rng = mulberry(g + 11);
    let now = 0;
    const q = [];
    const ctx = { rng, now: () => now, later: (ms, f) => q.push({ t: now + ms, f }) };
    const s = G.init({ rng, ctx, players: n, options: { laps: g % 3 === 0 ? 2 : 1 } });
    const levels = Array.from({ length: n }, (_, i) => (i === g % n ? "hard" : "easy"));
    const mem = levels.map(() => ({}));
    let steps = 0, seen = 0;
    const count = () => {
        if (s.phase !== "reveal" || s.last.round === seen) return;
        seen = s.last.round; st.rounds++;
        s.last.hits.forEach((h, i) => { if (h !== null) { st.guesses++; st.hits += h; if (h === 5) st.perfect++; st.guessPts += s.last.gain[i]; } });
        st.judgePts += s.last.gain[s.last.judge];
    };
    while (!G.result(s) && steps < 5000) {
        steps++;
        let moved = false;
        if (s.phase === "rank") for (let seat = 0; seat < n; seat++) {
            const v = G.view(s, seat);
            // leak check: while ranking, nobody sees anyone's order (the judge's least of all)
            if (v.last) fail("last round shown while ranking");
            for (let o = 0; o < n; o++) if (o !== seat && s.picks[o] && JSON.stringify(v).includes(JSON.stringify(s.picks[o])) && !(s.picks[seat] && JSON.stringify(s.picks[seat]) === JSON.stringify(s.picks[o]))) fail("an order leaked");
            if (/pop/.test(JSON.stringify(v))) fail("popular order leaked");
            const res = BOTS.judge(v, { seat, n, rng, level: levels[seat], mem: mem[seat], now: () => now });
            if (!res) continue;
            const out = G.move(s, seat, res.move, ctx);
            if (out.error) { fail("bad move " + JSON.stringify(res.move) + ": " + out.error); break; }
            moved = true;
            count();
            if (s.phase !== "rank") break;
        }
        if (moved) continue;
        q.sort((a, b) => a.t - b.t);
        const e = q.shift();
        if (!e) { fail("stuck in " + s.phase); break; }
        now = Math.max(now, e.t);
        e.f();
        count();
    }
    const r = G.result(s);
    if (!r) { fail("game " + g + " never ended"); continue; }
    if (s.round !== s.rounds) fail("played " + s.round + " of " + s.rounds);
    if (r.winner !== null) { st.decided++; if (levels[r.winner] === "hard") st.hardWins++; }
}
console.log(games + " games, " + n + " players: right spots per guess " + (st.hits / st.guesses).toFixed(2) + " of 5, perfect orders " + ((100 * st.perfect) / st.guesses).toFixed(1) + "%, points a guess " + (st.guessPts / st.guesses).toFixed(2) + ", judge points a round " + (st.judgePts / st.rounds).toFixed(2));
console.log("hard bot wins " + Math.round((100 * st.hardWins) / Math.max(1, st.decided)) + "% (fair " + Math.round(100 / n) + "%)");
console.log(bad ? bad + " failures" : "all good");
process.exit(bad ? 1 : 0);
