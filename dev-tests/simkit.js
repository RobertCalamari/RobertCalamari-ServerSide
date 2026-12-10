// Shared fake-clock runner for party-game sims: bots play whole games, every view goes through check(view, seat,
// state) so each game's test can look for leaks. play(id, {games, players, check, after}) prints failures.
const path = require("path");
const { BOTS } = require("../games/duels/bots.js");
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

function play(id, { games = 100, players = 5, options = {}, check, after, tick } = {}) {
    const G = require(path.join(__dirname, "../games/duels/games", id));
    let bad = 0;
    const fail = (why) => { bad++; if (bad < 6) console.log("FAIL", why); };
    const results = [];
    for (let g = 0; g < games; g++) {
        const rng = mulberry(g + 11), n = typeof players === "function" ? players(g) : players;
        let now = 1e12;
        const q = [];
        const ctx = { rng, now: () => now, later: (ms, f) => q.push({ t: now + Math.max(0, ms), f }) };
        const s = G.init({ rng, ctx, players: n, options });
        const levels = Array.from({ length: n }, (_, i) => (i === g % n ? "hard" : "easy"));
        const mem = levels.map(() => ({})), due = levels.map(() => now);
        let guard = 0;
        while (!G.result(s) && guard++ < 200000) {
            q.sort((a, b) => a.t - b.t);
            const nx = q[0] || { t: Infinity };
            let who = -1;
            for (let seat = 0; seat < n; seat++) if (due[seat] <= nx.t && (who < 0 || due[seat] < due[who])) who = seat;
            if (who < 0 && nx.t === Infinity) { fail(id + " stalled in " + s.phase); break; }
            if (who >= 0) {
                now = Math.max(now, due[who]);
                const v = JSON.parse(JSON.stringify(G.view(s, who)));
                if (check) { const why = check(v, who, s); if (why) fail(why); }
                const res = BOTS[id](v, { seat: who, n, rng, level: levels[who], mem: mem[who], now: () => now, state: s });
                due[who] = now + (res ? res.wait || 300 : tick || 500);
                const list = res ? res.moves || [res.move] : [];
                for (const mv of list) { const out = G.move(s, who, mv, ctx); if (!out.error) break; if (!res.moves) fail("bad move " + JSON.stringify(mv).slice(0, 120) + ": " + out.error); }
            } else { q.shift(); now = nx.t; nx.f(now); }
        }
        const r = G.result(s);
        if (!r) fail(id + " never finished (" + s.phase + ")");
        else results.push({ r, s, levels });
        if (after && r) after(s, r, levels);
        JSON.stringify(G.tv(s));
    }
    console.log(id + ": " + games + " games, " + (bad ? bad + " failures" : "no failures"));
    return results;
}
module.exports = { play };
