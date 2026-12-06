// Wobble Tower: full bot games (no stalls, no errors), a leak check, and how games tend to go.
// node dev-tests/wobble/sim.js [games] [players]
const G = require("../../games/duels/games/wobble.js");
const { BOTS } = require("../../games/duels/bots.js");
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

const games = +process.argv[2] || 10, n = +process.argv[3] || 3;
let bad = 0;
const fail = (why) => { bad++; if (bad < 6) console.log("FAIL", why); };
const tiers = { 1: [0, 0], 2: [0, 0], 3: [0, 0] }, traitFell = {};
const st = { drops: 0, lost: 0, best: 0, hardWins: 0, decided: 0, ms: 0, sims: 0, longest: 0, recKB: 0 };

for (let g = 0; g < games; g++) {
    const rng = mulberry(g + 1);
    let now = 0;
    const q = [];
    const ctx = { rng, now: () => now, later: (ms, f) => q.push({ t: now + ms, f }) };
    const s = G.init({ rng, ctx, players: n, options: { mode: process.env.MODE || "classic", hard: !!process.env.HARD } });
    const levels = Array.from({ length: n }, (_, i) => (i === g % n ? "hard" : "easy"));
    const mem = levels.map(() => ({}));
    let steps = 0;
    while (!G.result(s) && steps < 3000) {
        steps++;
        if (s.phase === "aim") {
            const seat = s.turn;
            const v = G.view(s, seat);
            // leak check: only the player whose turn it is may drop, and no screen sees blocks still to come
            for (let o = 0; o < n; o++) if (o !== seat && G.view(s, o).me.turn) fail("two turns at once");
            if (v.offers.length !== 3 || Object.keys(s).some((k) => /bag|next/i.test(k))) fail("next blocks leaked");
            if (s.mode === "party" && v.offers.map((o) => o.pts).join() !== "1,2,3") fail("party offers not 1,2,3");
            const t0 = Date.now();
            const res = BOTS.wobble(v, { seat, n, rng, level: levels[seat], mem: mem[seat], now: () => now });
            if (res) {
                const lives = s.lives[seat];
                const out = G.move(s, seat, res.move, ctx);
                st.ms += Date.now() - t0; st.sims++;
                if (out.error) { fail("bad move " + JSON.stringify(res.move) + ": " + out.error); break; }
                st.drops++; st.lost += lives - s.lives[seat];
                if (s.mode === "party") { const t = tiers[s.last.pts]; t[0]++; if (s.last.fell) t[1]++; const tf = (traitFell[s.last.trait] = traitFell[s.last.trait] || [0, 0]); tf[0]++; if (s.last.fell) tf[1]++; }
                st.recKB += s.last.rec.length / 1024;
                st.longest = Math.max(st.longest, s.last.frames / s.last.fps);
                if (s.lives[seat] < 0) fail("lives below zero");
                if (G.view(s, 0).offers !== null) fail("blocks on offer while the tower falls");
                continue;
            }
        }
        q.sort((a, b) => a.t - b.t);
        const e = q.shift();
        if (!e) { fail("stuck in " + s.phase); break; }
        now = Math.max(now, e.t);
        e.f();
    }
    const r = G.result(s);
    if (!r) { fail("game " + g + " never ended (" + s.phase + ")"); continue; }
    st.best += s.best;
    if (r.winner !== null) { st.decided++; if (levels[r.winner] === "hard") st.hardWins++; }
}
console.log(games + " games, " + n + " players");
console.log("blocks dropped per game " + (st.drops / games).toFixed(1) + ", lives lost per drop " + (st.lost / st.drops).toFixed(2) + ", tallest tower avg " + (st.best / games).toFixed(1) + " m");
console.log("hard bot wins " + Math.round((100 * st.hardWins) / Math.max(1, st.decided)) + "% (fair " + Math.round(100 / n) + "%), bot+drop " + Math.round(st.ms / st.sims) + " ms, longest drop " + st.longest.toFixed(1) + " s, recording " + (st.recKB / st.drops).toFixed(1) + " KB a drop");
if (tiers[1][0] + tiers[2][0] + tiers[3][0]) console.log("party: picks / fell by tier " + [1, 2, 3].map((k) => k + ": " + tiers[k][0] + "/" + tiers[k][1]).join(", ") + "; by trait " + Object.entries(traitFell).map(([k, v]) => k + " " + v[0] + "/" + v[1]).join(", "));
console.log(bad ? bad + " failures" : "all good");
process.exit(bad ? 1 : 0);
