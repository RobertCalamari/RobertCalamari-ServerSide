const fs = require("fs");
// Hex City offline games on a fake clock. node dev-tests/hexcity/sim.js [games] [fuzz]
// Bots play whole games at 2..6 players; "fuzz" mixes in random moves and answers to shake out crashes.
// Reports rounds, winning points, seat win rates, money, which plots got placed, and any errors.
const path = require("path");
const ROOT = path.join(__dirname, "../../games/duels/");
const g = require(ROOT + "games/hexcity");
const brain = require(ROOT + "hexcity/brain");
const C = require(ROOT + "hexcity/city");
const G = +process.argv[2] || 40;
const FUZZ = process.argv[3] === "fuzz";
function mulberry(a) {
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const pick = (rng, l) => l[Math.floor(rng() * l.length)];
function randomMove(st, p, rng) {
    if (st.ask && st.ask.s === p) {
        const a = st.ask;
        if (a.skip && rng() < 0.3) return { a: "ans", v: null };
        if (a.t === "spot") { const o = pick(rng, a.opts); return { a: "ans", v: { cell: o.cell, rot: pick(rng, o.rots) } }; }
        if (a.t === "pick") return { a: "ans", v: Math.floor(rng() * a.opts.length) };
        return { a: "ans", v: pick(rng, a.opts) };
    }
    const r = rng();
    if (r < 0.1 && st.hands[p].length) return { a: "toss", h: 0 };
    if (r < 0.25 && st.cards[p].length) return { a: "play", i: Math.floor(rng() * st.cards[p].length) };
    if (r < 0.35) { const ab = g.abilities(st, p); if (ab.length) { const x = pick(rng, ab); return { a: "use", cell: x.cell, w: x.w }; } }
    if (r < 0.4) return { a: "reveal", i: Math.floor(rng() * Math.max(1, st.cards[p].length)) };
    return null;
}
const bal = {};
const stats = { games: 0, rounds: [], top: [], wins: {}, errs: {}, placed: {}, money: [], stuck: 0, ms: 0, end: { points: 0, pile: 0 } };
for (let n = 2; n <= 6; n++) for (let gi = 0; gi < G; gi++) {
    const seed = n * 1000 + gi;
    const rng = mulberry(seed);
    let now = 0;
    const timers = [];
    const ctx = { rng, now: () => now, later: (ms, fn) => timers.push({ t: now + ms, fn }) };
    const st = g.init({ rng, ctx, players: n, options: { timer: true } });
    const brng = mulberry(seed * 7 + 3);
    const t0 = Date.now();
    let steps = 0, idle = 0;
    while (!st.over && steps < 20000) {
        steps++;
        let moved = false;
        for (let p = 0; p < n && !moved; p++) {
            let m = FUZZ && brng() < 0.3 ? randomMove(st, p, brng) : null;
            if (!m) m = brain.choose(g, st, p, brng, p % 2 ? "hard" : "easy");
            if (!m) continue;
            let res;
            try { res = g.move(st, p, m, ctx); } catch (e) {
                const k = (e.stack || String(e)).split("\n").slice(0, 3).join(" | ");
                stats.errs[k] = (stats.errs[k] || 0) + 1;
                res = { error: "crash" };
            }
            if (res && res.error) {
                if (!FUZZ) { const k = "bot move refused: " + JSON.stringify(m).slice(0, 60) + " -> " + res.error; stats.errs[k] = (stats.errs[k] || 0) + 1; }
                continue;
            }
            moved = true;
        }
        if (!moved) {
            // nobody can move: let the turn timer run out
            idle++;
            timers.sort((a, b) => a.t - b.t);
            const t = timers.shift();
            if (!t) { stats.stuck++; break; }
            now = t.t;
            try { t.fn(now); } catch (e) { const k = "timer: " + (e.stack || e).toString().split("\n").slice(0, 3).join(" | "); stats.errs[k] = (stats.errs[k] || 0) + 1; }
        }
        for (let p = 0; p < n; p++) if (st.money[p] < 0) stats.errs["negative money"] = (stats.errs["negative money"] || 0) + 1;
    }
    stats.ms += Date.now() - t0;
    if (!st.over) { stats.stuck++; continue; }
    stats.games++;
    stats.rounds.push(st.round);
    stats.top.push(Math.max(...st.final));
    st.final.some((v) => v >= 10) ? stats.end.points++ : stats.end.pile++;
    const res = g.result(st);
    const key = n + "p";
    stats.wins[key] = stats.wins[key] || new Array(n).fill(0);
    if (res.winner !== null) stats.wins[key][res.winner]++;
    st.money.forEach((m) => stats.money.push(m));
    st.cities.forEach((c) => Object.values(c).forEach((t) => (stats.placed[t.k] = (stats.placed[t.k] || 0) + 1)));
    st.cities.forEach((c, p) => {
        const mine = {};
        Object.entries(c).forEach(([cell, t]) => { mine[t.k] = (mine[t.k] || 0) + C.scope(() => C.plotPts(st, p, cell)); });
        Object.entries(mine).forEach(([k, pts]) => {
            const b = bal[k] = bal[k] || { own: 0, win: 0, exp: 0, pts: 0 };
            b.own++; b.win += res.winner === p ? 1 : 0; b.exp += 1 / n; b.pts += pts;
        });
    });
    void idle;
}
const avg = (a) => (a.reduce((x, y) => x + y, 0) / Math.max(1, a.length)).toFixed(1);
console.log("games", stats.games, "stuck", stats.stuck, "avg ms/game", (stats.ms / Math.max(1, stats.games)).toFixed(0));
console.log("rounds avg", avg(stats.rounds), "min", Math.min(...stats.rounds), "max", Math.max(...stats.rounds));
console.log("winner points avg", avg(stats.top), "ended by points", stats.end.points, "by pile", stats.end.pile);
console.log("money at end avg", avg(stats.money));
console.log("seat wins (odd seats are hard bots)", JSON.stringify(stats.wins));
const pl = Object.entries(stats.placed).sort((a, b) => b[1] - a[1]);
console.log("placed (top 15)", pl.slice(0, 15).map(([k, v]) => k + ":" + v).join(" "));
console.log("never placed", Object.keys(g.KINDS).filter((k) => !stats.placed[k]).join(" ") || "-");
console.log("errors", Object.keys(stats.errs).length ? "" : "none");
Object.entries(stats.errs).sort((a, b) => b[1] - a[1]).slice(0, 15).forEach(([k, v]) => console.log("  " + v + "x " + k));

// balance: how much more often owners of a plot win than you'd expect by chance (1.0 = normal)
const rows = Object.entries(bal).filter(([, b]) => b.own >= 8).map(([k, b]) => [k, b.win / b.exp, b.pts / b.own, b.own]).sort((a, b) => b[1] - a[1]);
fs.writeFileSync(path.join(__dirname, "balance-out.txt"), rows.map(([k, l, p, o]) => k.padEnd(13) + " win x" + l.toFixed(2) + "  pts " + p.toFixed(2) + "  owners " + o).join("\n") + "\n");
console.log("balance written");
