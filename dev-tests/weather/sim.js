// Weather Makers: full bot games (no stalls, no errors), a leak check (nobody sees anyone else's goal or the scores
// before the end), and where the points come from.
// node dev-tests/weather/sim.js [games] [players]
const G = require("../../games/duels/games/weather.js");
const { BOTS } = require("../../games/duels/bots.js");
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

const games = +process.argv[2] || 200, n = +process.argv[3] || 5;
let bad = 0;
const fail = (why) => { bad++; if (bad < 6) console.log("FAIL", why); };
const st = { rounds: 0, votes: 0, caught: 0, catchPts: 0, foolPts: 0, hardWins: 0, decided: 0 };
for (let g = 0; g < games; g++) {
    const rng = mulberry(g + 7);
    let now = 0;
    const q = [];
    const ctx = { rng, now: () => now, later: (ms, f) => q.push({ t: now + ms, f }) };
    const s = G.init({ rng, ctx, players: n, options: {} });
    const levels = Array.from({ length: n }, (_, i) => (i === g % n ? "hard" : "easy"));
    const mem = levels.map(() => ({}));
    const due = levels.map(() => 0);
    let seen = 0, guard = 0;
    while (!G.result(s) && guard++ < 20000) {
        q.sort((a, b) => a.t - b.t);
        const nx = q[0];
        if (!nx) { fail("stalled in " + s.phase); break; }
        // the next bot to act before the next timer goes first
        let who = -1;
        for (let seat = 0; seat < n; seat++) if (due[seat] <= nx.t && (who < 0 || due[seat] < due[who])) who = seat;
        if (who >= 0) {
            now = Math.max(now, due[who]);
            const v = G.view(s, who);
            if (v.phase !== "done") { if (v.score) fail("scores shown early"); const j = JSON.stringify(v); for (let o = 0; o < n; o++) if (o !== who && v.phase !== "guess" && j.includes('"' + G.ROLES[s.goal[o]][0] + '"') && s.goal[o] !== s.goal[who]) fail("someone's goal leaked"); }
            const res = BOTS.weather(v, { seat: who, n, rng, level: levels[who], mem: mem[who], now: () => now });
            due[who] = now + (res ? res.wait : 500);
            if (res) { const out = G.move(s, who, res.move, ctx); if (out.error) fail("bad move " + JSON.stringify(res.move) + ": " + out.error); }
        } else { q.shift(); now = nx.t; nx.f(now); }
        if (s.phase === "done" && !seen) { seen = 1; s.end.metDays.forEach((m) => (st.catchPts += m * 3)); s.end.right.forEach((r) => (st.foolPts += r * 2)); s.end.hid.forEach((h) => (st.votes += Math.min(4, h))); }
    }
    const r = G.result(s);
    if (!r) fail("never finished");
    else if (r.winner !== null) { st.decided++; if (levels[r.winner] === "hard") st.hardWins++; }
}
console.log(games + " games, " + n + " players: points from goals met " + st.catchPts + ", right guesses " + st.foolPts + ", staying hidden " + st.votes + "; hard bot won " + st.hardWins + "/" + st.decided + " (fair share " + Math.round(st.decided / n) + ")");
console.log(bad ? bad + " failures" : "no failures");
