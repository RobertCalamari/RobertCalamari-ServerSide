// Town Rivals offline sims on a fake clock. node dev-tests/townrivals/sim.js [games per test]
// Strategy win rates (one seat vs hard bots, and mixed tables), seat fairness at 2/4/6, the halfway leader's win %,
// game length, coins left over, contests, how much of the score comes from rivals' buildings.
const path = require("path");
const ROOT = path.join(__dirname, "../../games/duels/");
const g = require(ROOT + "games/townrivals");
const { BOTS } = require(ROOT + "bots");
const brain = require(ROOT + "townrivals/brain");
const T = require(ROOT + "townrivals/tiles");
const G = +process.argv[2] || 200;
const range = (n) => Array.from({ length: n }, (_, i) => i);
function mulberry(a) {
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const KIND = Object.keys(T.KINDS);
// a strategy: (state, seat, rng) -> move
const W = (w) => (st, s, rng) => brain.choose(g, st, s, w, rng);
const love = (t) => (st, s, rng) => {
    const o = brain.values(g, st, s, { noise: 0.6 }, rng).map((x) => ({ ...x, val: x.val + (x.t === t ? 4 : 0) })).sort((a, b) => b.val - a.val)[0];
    return o ? { act: "build", t: o.t, cell: o.i, bid: 0 } : { act: "skip" };
};
const bot = (level) => (st, s, rng) => {
    const r = BOTS.townrivals(g.view(st, s), { game: "townrivals", state: st, seat: s, n: st.coins.length, rng, now: () => 0, level, mem: {} });
    return r ? r.move : { act: "skip" };
};
const STRATS = {
    hard: bot("hard"),
    easy: bot("easy"),
    greedy: W({ spite: 0, goal: 0 }), // its own points and coins only
    nogoal: W({ goal: 0, noise: 0.6 }), // ignores the round goals
    spite: W({ spite: 2.5, noise: 0.6 }), // hurts rivals hard
    nobid: W({ noise: 0.6 }), // never bids
    bidder: W({ noise: 0.6, starBid: 3, gap: 1, endAll: true }), // bids a lot
    miser: W({ coin: 1.4, noise: 0.6 }), // hoards coins
    spender: W({ coin: 0.2, noise: 0.6 }), // spends freely
    random: (st, s, rng) => {
        const ok = KIND.filter((t) => T.KINDS[t].cost <= st.coins[s]);
        const lots = st.cells.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
        return { act: "build", t: ok[Math.floor(rng() * ok.length)], cell: lots[Math.floor(rng() * lots.length)], bid: 0 };
    },
};
KIND.forEach((t) => (STRATS["loves-" + t] = love(t)));

function play(strats, seed, rounds) {
    const n = strats.length;
    const rng = mulberry(seed);
    let now = 0;
    const timers = [];
    const ctx = { rng, now: () => now, later: (ms, fn) => timers.push({ t: now + ms, fn }) };
    const st = g.init({ rng, ctx, players: n, options: { rounds } });
    const brng = mulberry(seed * 7 + 1);
    const log = { half: null, fights: 0, picks: 0, skips: 0, kinds: {}, rival: 0, own: 0, bids: 0, plan: 0 };
    let bad = 0;
    while (!st.over) {
        if (st.phase === "plan") {
            const t0 = Date.now();
            const moves = range(n).map((s) => strats[s](st, s, brng));
            log.plan += Date.now() - t0;
            moves.forEach((m, s) => {
                const r = g.move(st, s, m, ctx);
                if (r.error) {
                    bad++;
                    g.move(st, s, { act: "skip" }, ctx);
                }
            });
            const rv = st.reveal;
            log.picks += n;
            log.fights += rv.fights.length;
            log.skips += rv.skipped.length;
            rv.builds.forEach((b) => {
                log.kinds[b.t] = (log.kinds[b.t] || 0) + 1;
                log.bids += b.bid;
                b.gain.forEach((x, s) => (s === b.s ? (log.own += Math.abs(x)) : (log.rival += Math.abs(x))));
            });
            if (st.round === Math.floor(st.rounds / 2)) log.half = range(n).map((s) => T.score(st, s).total);
        }
        timers.sort((a, b) => a.t - b.t);
        const t = timers.shift();
        if (!t) break;
        now = t.t;
        t.fn(now);
    }
    const res = g.result(st);
    // how much of each town's building points hang on rivals' buildings: score it again with only its own buildings
    log.cross = range(n).map((s) => {
        const cells = st.cells;
        const own = { ...st, cells: cells.map((x) => (x && x.o !== s && x.o !== null ? null : x)) };
        let d = 0;
        cells.forEach((x, i) => x && x.o === s && (d += Math.abs(T.cellPts(st, i) - T.cellPts(own, i))));
        return d;
    });
    return { res, fin: range(n).map((s) => T.score(st, s)), coins: st.coins.slice(), log, bad, ms: now };
}
const pct = (x) => (100 * x).toFixed(1) + "%";
const lines = [];
const say = (...a) => {
    console.log(...a);
    lines.push(a.join(" "));
};

// 1. one strategy against hard bots, rotating its seat
function versus(name, n, games, rounds = 10) {
    let w = 0, share = 0;
    for (let k = 0; k < games; k++) {
        const me = k % n;
        const strats = range(n).map((s) => (s === me ? STRATS[name] : STRATS.hard));
        const { res } = play(strats, 1000 + k * 13 + n, rounds);
        if (res.winner === me) w++;
        if (res.places[me] === 1) share += 1 / res.places.filter((p) => p === 1).length;
    }
    return share / games;
}
// 2. seat fairness and everything else from all-hard tables
function table(n, games, strat = "hard", rounds = 10) {
    const wins = range(n).map(() => 0);
    let cross = 0, buildPts = 0, halfWin = 0, halfN = 0, coins = 0, fights = 0, picks = 0, skips = 0, rival = 0, own = 0, bids = 0, bad = 0, ms = 0, plan = 0;
    const kinds = {};
    const parts = { build: 0, stars: 0, district: 0, goals: 0, total: 0 };
    const spread = [];
    for (let k = 0; k < games; k++) {
        const r = play(range(n).map(() => STRATS[strat]), 5000 + k * 31 + n * 7, rounds);
        r.res.places.forEach((p, s) => p === 1 && (wins[s] += 1 / r.res.places.filter((x) => x === 1).length));
        const top = Math.max(...r.log.half);
        const leaders = range(n).filter((s) => r.log.half[s] === top);
        halfN++;
        leaders.forEach((s) => r.res.places[s] === 1 && (halfWin += 1 / leaders.length / r.res.places.filter((x) => x === 1).length));
        coins += r.coins.reduce((a, b) => a + b, 0) / n;
        fights += r.log.fights;
        picks += r.log.picks;
        skips += r.log.skips;
        rival += r.log.rival;
        cross += r.log.cross.reduce((a, b) => a + b, 0);
        buildPts += r.fin.reduce((a, f) => a + f.build, 0);
        own += r.log.own;
        bids += r.log.bids;
        bad += r.bad;
        ms += r.ms;
        plan += r.log.plan;
        Object.entries(r.log.kinds).forEach(([t, c]) => (kinds[t] = (kinds[t] || 0) + c));
        r.fin.forEach((f) => Object.keys(parts).forEach((x) => (parts[x] += f[x] / n / games)));
        const tot = r.fin.map((f) => f.total).sort((a, b) => b - a);
        spread.push(tot[0] - tot[1]);
    }
    const all = Object.values(kinds).reduce((a, b) => a + b, 0);
    say(`\n== ${n} players, ${strat} × ${n}, ${rounds} rounds, ${games} games ==`);
    say("seat wins:", wins.map((w) => pct(w / games)).join(" / "), " (fair = " + pct(1 / n) + ")");
    say("halfway leader wins:", pct(halfWin / halfN));
    say("avg final score:", Object.entries(parts).map(([k, v]) => k + " " + v.toFixed(1)).join(", "), "| winning margin avg", (spread.reduce((a, b) => a + b, 0) / games).toFixed(1));
    say("coins left at the end (avg per player):", (coins / games).toFixed(1), "| bid coins per build", (bids / (picks - fights - skips)).toFixed(2), "| bad moves", bad, "| skips", skips);
    say("lots fought over:", pct(fights / (picks / n) / n), "of picks (", (fights / games).toFixed(1), "fights a game )");
    say("builds by kind:", KIND.map((t) => t + " " + pct((kinds[t] || 0) / all)).join(", "));
    say("rivals' effect: their buildings move", pct(rival / (rival + own)), "of the points each build changes;", pct(cross / buildPts), "of building points hang on a rival's neighbour (", (cross / games / n).toFixed(1), "points a player )");
    say("reveal time per game:", (ms / games / 60000).toFixed(1), "min (+ planning; at ~25 s a round:", ((ms / games + rounds * 25000) / 60000).toFixed(1), "min) | bot think ms/round", (plan / games / rounds).toFixed(0));
}

module.exports = { play, STRATS, versus, table, say };
if (require.main !== module) return;
const t0 = Date.now();
say("Town Rivals sim, " + G + " games per test");
say("\n== one strategy vs hard bots: win share (fair = 50% at 2p, 25% at 4p) ==");
Object.keys(STRATS).filter((x) => x !== "hard").forEach((name) => say(name.padEnd(14), "2p", pct(versus(name, 2, G)), " 4p", pct(versus(name, 4, G))));
table(2, G * 2);
table(4, G * 2);
table(6, G);
table(4, G, "hard", 8);
table(4, G, "hard", 12);
table(4, G, "easy");
say("\n(done in " + ((Date.now() - t0) / 1000).toFixed(0) + "s)");
require("fs").writeFileSync(path.join(__dirname, "sim-out.txt"), lines.join("\n") + "\n");
