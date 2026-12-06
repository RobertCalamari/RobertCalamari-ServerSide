// Odd Bot Out: full bot games (no stalls, no errors), a leak check (no names on answers until the reveal), and how
// the points fall between catching the bot and fooling people.
// node dev-tests/oddbot/sim.js [games] [players]
const G = require("../../games/duels/games/oddbot.js");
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
            if (v.phase === "vote" && /"by"/.test(JSON.stringify(v))) fail("names leaked in the vote");
            const res = BOTS.oddbot(v, { seat: who, n, rng, level: levels[who], mem: mem[who], now: () => now });
            due[who] = now + (res ? res.wait : 500);
            if (res) { const out = G.move(s, who, res.move, ctx); if (out.error) fail("bad move " + JSON.stringify(res.move) + ": " + out.error); }
        } else { q.shift(); now = nx.t; nx.f(now); }
        if (s.phase === "write" || s.phase === "vote") { if (/"by"/.test(JSON.stringify(G.tv(s)))) fail("names leaked on the TV"); }
        if ((s.phase === "reveal" || s.phase === "done") && s.last && s.last.round !== seen) {
            seen = s.last.round; st.rounds++;
            s.last.votes.forEach((k) => { if (k === null) return; st.votes++; if (k === s.last.bot) { st.caught++; st.catchPts += 2; } else st.foolPts++; });
        }
    }
    const r = G.result(s);
    if (!r) fail("never finished");
    else if (r.winner !== null) { st.decided++; if (levels[r.winner] === "hard") st.hardWins++; }
}
console.log(games + " games, " + n + " players: bot caught by " + Math.round((st.caught / st.votes) * 100) + "% of votes; points from catching " + st.catchPts + ", from fooling " + st.foolPts + "; hard bot won " + st.hardWins + "/" + st.decided + " (fair share " + Math.round(st.decided / n) + ")");
console.log(bad ? bad + " failures" : "no failures");
