// Patchwork Derby: full bot championships (no stalls, no errors), a leak check, and the balance numbers.
// node dev-tests/derby/sim.js [games] [players]
const G = require("../../games/duels/games/derby.js");
const { BOTS } = require("../../games/duels/bots.js");
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

const games = +process.argv[2] || 40, n = +process.argv[3] || 2;
let bad = 0;
const fail = (why) => { bad++; if (bad < 6) console.log("FAIL", why); };
const st = { races: 0, secs: 0, acts: {}, hardWins: 0, decided: 0, rivalCup: 0, rivalWins: 0, playerWins: 0, falls: 0, events: {}, parts: {}, coinsEnd: 0, longest: 0 };

for (let g = 0; g < games; g++) {
    const rng = mulberry(g + 1);
    let now = 0;
    const q = [];
    const ctx = { rng, now: () => now, later: (ms, f) => q.push({ t: now + ms, f }) };
    const s = G.init({ rng, ctx, players: n, options: { races: 8 } });
    const levels = Array.from({ length: n }, (_, i) => (i === g % n ? "hard" : "easy"));
    const mem = levels.map(() => ({}));
    let steps = 0;
    while (!G.result(s) && steps < 5000) {
        steps++;
        if (s.phase === "stable") {
            let moved = false;
            for (let seat = 0; seat < n; seat++) {
                const v = G.view(s, seat);
                // leak check: no seat sees another seat's shop, and the race result never shows before the race
                if (seat > 0 && JSON.stringify(v.me.offers) === JSON.stringify(G.view(s, 0).me.offers) && v.me.offers.length) fail("offers shared?");
                if (v.run) fail("race leaked in the stable");
                const res = BOTS.derby(v, { seat, n, rng, level: levels[seat], mem: mem[seat], now: () => now });
                if (!res) continue;
                const out = G.move(s, seat, res.move, ctx);
                if (out.error) { fail("bad move " + JSON.stringify(res.move) + ": " + out.error); s.ready[seat] = true; continue; }
                if (["buy", "train", "rest", "newhorse"].includes(res.move.act)) st.acts[res.move.act] = (st.acts[res.move.act] || 0) + 1;
                moved = true;
                if (s.phase !== "stable") break;
            }
            if (moved) continue;
        }
        q.sort((a, b) => a.t - b.t);
        const e = q.shift();
        if (!e) { fail("stuck in " + s.phase); break; }
        now = Math.max(now, e.t);
        const was = s.phase;
        e.f();
        if (was === "race" && s.phase === "results") {
            const o = s.result.out;
            st.races++;
            const secs = o.frames.length * o.frame;
            st.secs += secs;
            st.longest = Math.max(st.longest, secs);
            st.falls += o.falls.reduce((a, b) => a + b, 0);
            for (const ev of o.ev) st.events[ev.e] = (st.events[ev.e] || 0) + 1;
            if (s.runners[o.finish[0]].seat === null) st.rivalWins++; else st.playerWins++;
        }
    }
    const r = G.result(s);
    if (!r) { fail("game " + g + " never ended (" + s.phase + ")"); continue; }
    for (const ru of s.runners) if (ru.seat !== null) for (const sl of Object.keys(ru.build)) st.parts[ru.build[sl].id + ":" + sl] = (st.parts[ru.build[sl].id + ":" + sl] || 0) + 1;
    st.coinsEnd += s.coins.reduce((a, b) => a + b, 0) / n;
    const champ = s.runners.slice().sort((a, b) => b.points - a.points)[0];
    if (champ.seat === null) st.rivalCup++;
    if (r.winner !== null) { st.decided++; if (levels[r.winner] === "hard") st.hardWins++; }
}
const per = (x) => (x / games).toFixed(1);
console.log(games + " championships, " + n + " players");
console.log("race length avg " + (st.secs / st.races).toFixed(1) + "s, longest " + st.longest.toFixed(1) + "s, falls per race " + (st.falls / st.races).toFixed(1));
console.log("actions per game: " + Object.entries(st.acts).map(([k, v]) => k + " " + per(v)).join(", "));
console.log("races won by rivals " + Math.round((100 * st.rivalWins) / st.races) + "% (fair " + Math.round((100 * (4 - n)) / 4) + "%), rival took the cup " + Math.round((100 * st.rivalCup) / games) + "%");
console.log("hard bot wins " + Math.round((100 * st.hardWins) / Math.max(1, st.decided)) + "% of decided (fair " + Math.round(100 / n) + "%), coins left avg " + per(st.coinsEnd * 1));
console.log("events: " + Object.entries(st.events).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + " " + v).join(", "));
console.log("most common final parts: " + Object.entries(st.parts).sort((a, b) => b[1] - a[1]).filter(([k]) => !/^(nag|none):/.test(k)).slice(0, 14).map(([k, v]) => k + " " + v).join(", "));
console.log(bad ? bad + " failures" : "all good");
process.exit(bad ? 1 : 0);
