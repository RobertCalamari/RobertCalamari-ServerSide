// Town Rivals: everyone builds one shared town, for themselves, all at the same time. Each round everyone secretly
// picks a building, an open lot and a bid. Then every pick is shown at once. Two or more on the same lot fight for it:
// the top bid builds and pays, the others pay nothing and get 2 coins. Buildings react to their neighbours whoever owns
// them (townrivals/tiles.js). Then the round's goal pays 3 points and everyone earns coins. Most points at the end wins.
const { ranked, seats } = require("../rank");
const T = require("../townrivals/tiles");
const { KINDS, GOALS } = T;
const ROUNDS = [10, 6, 8, 12];
const PLAN_MS = 45000;
const revealMs = (n) => 5500 + 500 * n;
const sizeFor = (n, rounds) => {
    let s = 6;
    while (s * s - 1 < n * rounds * 1.5) s++;
    return s;
};
const goalInfo = Object.fromEntries(Object.entries(GOALS).map(([k, g]) => [k, { icon: g.icon, name: g.name }]));

// what every kind of building would do on every open lot: [kind][cell] = null | change to each seat's points
const cache = new WeakMap();
function gainsAll(state) {
    const c = cache.get(state);
    if (c && c.ver === state.ver) return c.g;
    const n = state.coins.length;
    const now = seats(n).map((s) => mapPts(state, s));
    const g = {};
    // [kind][cell][owner][seat]
    Object.keys(KINDS).forEach((t) => (g[t] = state.cells.map((x, i) => {
        if (x) return null;
        return seats(n).map((own) => {
            state.cells[i] = { t, o: own };
            const d = seats(n).map((s) => mapPts(state, s) - now[s]);
            state.cells[i] = null;
            return d;
        });
    })));
    cache.set(state, { ver: state.ver, g });
    return g;
}
const mapPts = (state, s) => {
    const x = T.score(state, s);
    return x.total - x.goals;
};

function startRound(state, ctx) {
    state.round++;
    state.phase = "plan";
    state.picks = state.coins.map(() => null);
    const id = ++state.tick;
    state.deadline = state.timed ? ctx.now() + PLAN_MS : null;
    if (state.timed) ctx.later(PLAN_MS, () => state.tick === id && state.phase === "plan" && resolve(state, ctx));
}
function resolve(state, ctx) {
    const n = state.coins.length;
    const before = seats(n).map((s) => T.score(state, s).total);
    const mapBefore = seats(n).map((s) => mapPts(state, s));
    const byCell = {};
    state.picks.forEach((p, s) => p && !p.skip && (byCell[p.cell] = byCell[p.cell] || []).push(s));
    const builds = [];
    const fights = [];
    const coins0 = state.coins.slice();
    Object.entries(byCell).forEach(([cell, list]) => {
        cell = +cell;
        // top bid wins; a tie goes to whoever has fewer points, then to a coin toss
        const order = list.map((s) => ({ s, b: state.picks[s].bid, p: before[s], r: ctx.rng() })).sort((a, b) => b.b - a.b || a.p - b.p || a.r - b.r);
        const w = order[0].s;
        const p = state.picks[w];
        state.coins[w] -= KINDS[p.t].cost + p.bid;
        state.cells[cell] = { t: p.t, o: w };
        builds.push({ s: w, t: p.t, cell, bid: p.bid, fight: list.length > 1 });
        if (list.length > 1) {
            fights.push({ cell, w, rows: order.map((x) => ({ s: x.s, t: state.picks[x.s].t, bid: x.b })) });
            order.slice(1).forEach((x) => (state.coins[x.s] += T.CFG.loser));
        }
    });
    state.ver++;
    // what each new building did to everyone: points with it, minus points without it
    const mapAfter = seats(n).map((s) => mapPts(state, s));
    builds.forEach((b) => {
        const x = state.cells[b.cell];
        state.cells[b.cell] = null;
        b.gain = seats(n).map((s) => mapAfter[s] - mapPts(state, s));
        state.cells[b.cell] = x;
    });
    builds.sort((a, b) => a.cell - b.cell);
    // the round goal
    const key = state.goals[state.round - 1];
    const vals = seats(n).map((s) => GOALS[key].f(state, s));
    const top = Math.max(...vals);
    const winners = top > 0 ? seats(n).filter((s) => vals[s] === top) : [];
    winners.forEach((s) => (state.goalPts[s] += T.CFG.goal));
    // coins for the next round
    const last = state.round >= state.rounds;
    const earn = seats(n).map((s) => (last ? 0 : T.income(state, s)));
    earn.forEach((c, s) => (state.coins[s] += c));
    state.reveal = {
        round: state.round,
        builds,
        fights,
        skipped: seats(n).filter((s) => !state.picks[s] || state.picks[s].skip),
        goal: { k: key, vals, winners },
        earn,
        spent: seats(n).map((s) => Math.max(0, coins0[s] - state.coins[s] + earn[s])),
        map: seats(n).map((s) => mapAfter[s] - mapBefore[s]),
        delta: seats(n).map((s) => T.score(state, s).total - before[s]),
    };
    state.phase = "reveal";
    state.picks = state.coins.map(() => null);
    const id = ++state.tick;
    const ms = revealMs(n);
    state.deadline = ctx.now() + ms;
    ctx.later(ms, () => {
        if (state.tick !== id) return;
        if (last) {
            state.over = true;
            state.phase = "over";
            state.deadline = null;
            state.tick++;
        } else startRound(state, ctx);
    });
}

function pub(state) {
    const n = state.coins.length;
    return {
        size: state.size,
        cells: state.cells,
        star: state.star,
        kinds: KINDS,
        goalInfo,
        goals: state.goals,
        round: state.round,
        rounds: state.rounds,
        phase: state.phase,
        deadline: state.deadline,
        coins: state.coins,
        scores: seats(n).map((s) => T.score(state, s)),
        income: seats(n).map((s) => T.income(state, s)),
        districts: seats(n).map((s) => T.district(state, s)),
        locked: state.picks.map(Boolean),
        reveal: state.reveal,
        over: !!state.over,
        rule: { star: T.CFG.star, goal: T.CFG.goal, loser: T.CFG.loser, base: T.CFG.base },
    };
}

module.exports = {
    id: "townrivals",
    name: "Town Rivals",
    kind: "sim",
    quick: false,
    players: [2, 6],
    options: { timer: [true, false], rounds: ROUNDS },
    T,
    gainsAll,
    init({ rng, ctx, players = 2, options = {} }) {
        const rounds = ROUNDS.includes(options.rounds) ? options.rounds : ROUNDS[0];
        const size = sizeFor(players, rounds);
        const cells = new Array(size * size).fill(null);
        const m = Math.floor(size / 2);
        const mid = m * size + m;
        cells[mid] = { t: "square", o: null };
        // ⭐ lots: one more than there are players, never next to the square or to each other
        const star = new Array(size * size).fill(false);
        const st0 = { size };
        for (let k = 0, tries = 0; k < players + 1 && tries < 500; tries++) {
            const i = Math.floor(rng() * cells.length);
            const r = Math.floor(i / size), c = i % size;
            if (Math.abs(r - m) + Math.abs(c - m) < 2 || star[i] || T.around(st0, i).some((j) => star[j] || T.around(st0, j).some((q) => star[q]))) continue;
            star[i] = true;
            k++;
        }
        // a shuffled goal for every round (towers and touching rivals never come first)
        const keys = Object.keys(GOALS);
        const goals = [];
        while (goals.length < rounds) {
            const bag = keys.slice();
            for (let i = bag.length - 1; i > 0; i--) {
                const j = Math.floor(rng() * (i + 1));
                [bag[i], bag[j]] = [bag[j], bag[i]];
            }
            goals.push(...bag);
        }
        goals.length = rounds;
        [0, 1].forEach((k) => {
            if (goals[k] !== "towers" && goals[k] !== "friends") return;
            const j = goals.findIndex((g, i) => i > 1 && g !== "towers" && g !== "friends");
            if (j > 0) [goals[k], goals[j]] = [goals[j], goals[k]];
        });
        const state = { size, cells, star, rounds, goals, timed: options.timer !== false, round: 0, phase: "plan", ver: 0, tick: 0, deadline: null, coins: new Array(players).fill(T.CFG.start), goalPts: new Array(players).fill(0), picks: [], reveal: null, over: false };
        startRound(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.pick = state.picks[seat] || null;
        if (state.phase === "plan") {
            const g = gainsAll(state);
            v.gains = {};
            Object.keys(g).forEach((t) => (v.gains[t] = g[t].map((d) => (d ? [d[seat][seat], d[seat].reduce((a, x, s) => a + (s === seat ? 0 : x), 0)] : null))));
        }
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (state.over) return { error: "The town is finished." };
        if (!p || typeof p !== "object") return { error: "Bad move." };
        if (state.phase !== "plan") return { error: "Wait for the next round." };
        if (p.act === "undo") {
            state.picks[seat] = null;
            return { ok: true };
        }
        if (p.act === "skip") state.picks[seat] = { skip: true };
        else {
            if (p.act !== "build") return { error: "Bad move." };
            const d = KINDS[p.t];
            if (!d || !Object.prototype.hasOwnProperty.call(KINDS, p.t)) return { error: "Pick a building." };
            if (!Number.isInteger(p.cell) || p.cell < 0 || p.cell >= state.cells.length) return { error: "Pick a lot on the map." };
            if (state.cells[p.cell]) return { error: "That lot is taken." };
            const bid = p.bid === undefined ? 0 : p.bid;
            if (!Number.isInteger(bid) || bid < 0) return { error: "Bad bid." };
            if (d.cost + bid > state.coins[seat]) return { error: "You only have " + state.coins[seat] + " coins." };
            state.picks[seat] = { t: p.t, cell: p.cell, bid };
        }
        if (state.picks.every(Boolean)) resolve(state, ctx);
        return { ok: true };
    },
    result(state) {
        if (!state.over) return null;
        const totals = seats(state.coins.length).map((s) => T.score(state, s).total);
        // a tie on points goes to whoever has more coins left
        const res = ranked(totals.map((t, s) => t + state.coins[s] / 1000), "high", "");
        res.text = "Top town: " + Math.max(...totals) + " points after " + state.rounds + " rounds";
        return res;
    },
};
