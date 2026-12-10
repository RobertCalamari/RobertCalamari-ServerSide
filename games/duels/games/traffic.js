// Traffic Jam: everyone works together to keep a little city moving through rush hour. The TV shows a grid of
// intersections with cars queued up at each one, coloured by the edge of town they're headed for. Each phone owns
// one or more traffic lights: tap to switch it between north-south and east-west. A car that reaches its edge is
// delivered. If a queue stays full for too long it's a gridlock (a tow truck clears half of it); 3 gridlocks and the
// city shuts down. Traffic builds as rush hour goes on, and events shake things up: rush waves, ambulances that need
// a clear run, and broken lights that flip on their own.
const { seats } = require("../rank");
const TICK = 600, CAP = 6, JAM = 9, STRIKES = 3, AMB_BONUS = 10;
const SIDES = ["n", "e", "s", "w"], OPP = { n: "s", s: "n", e: "w", w: "e" }, D = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };

const gridFor = (n) => (n <= 2 ? [2, 2] : n <= 4 ? [3, 2] : n <= 6 ? [3, 3] : [4, 3]);
const shuffle = (rng, a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// where a car at intersection (x,y) heads next to reach its exit {side, k}
function heading(x, y, t) {
    if (t.side === "e" || t.side === "w") return y !== t.k ? (y < t.k ? "s" : "n") : t.side;
    return x !== t.k ? (x < t.k ? "e" : "w") : t.side;
}
// every way into town: a side and a row/column
function edges(W, H) {
    const out = [];
    for (let x = 0; x < W; x++) out.push({ side: "n", k: x }, { side: "s", k: x });
    for (let y = 0; y < H; y++) out.push({ side: "w", k: y }, { side: "e", k: y });
    return out;
}
const entryCell = (e, W, H) => (e.side === "n" ? [e.k, 0] : e.side === "s" ? [e.k, H - 1] : e.side === "w" ? [0, e.k] : [W - 1, e.k]);

function spawn(state, ctx, amb) {
    const ins = state.edges, e = ins[Math.floor(ctx.rng() * ins.length)];
    const outs = ins.filter((x) => !(x.side === e.side && x.k === e.k));
    const to = outs[Math.floor(ctx.rng() * outs.length)];
    const [x, y] = entryCell(e, state.W, state.H), q = state.q[y * state.W + x][e.side];
    if (q.length >= CAP) { state.blocked[y * state.W + x][e.side] = true; return false; }
    q.push({ id: state.nextId++, to, amb: !!amb, born: state.t });
    return true;
}

function step(state, ctx) {
    if (state.phase !== "play") return;
    state.t++;
    const W = state.W, H = state.H, N = W * H;
    state.blocked = seats(N).map(() => ({ n: false, e: false, s: false, w: false }));
    // broken lights flip on their own
    state.lights.forEach((L, i) => {
        if (L.broken > state.t && state.t % 5 === 0) { L.go = L.go === "ns" ? "ew" : "ns"; L.yellow = 1; }
        else if (L.broken && L.broken <= state.t) L.broken = 0;
    });
    // each green approach lets one car through (two for the first tick after a long wait)
    const moves = [];
    state.lights.forEach((L, i) => {
        if (L.yellow) { L.yellow--; return; }
        const open = L.go === "ns" ? ["n", "s"] : ["e", "w"];
        open.forEach((side) => { if (state.q[i][side].length) moves.push([i, side]); });
    });
    // cars leaving town first so space frees up
    shuffle(ctx.rng, moves).forEach(([i, side]) => {
        const q = state.q[i][side], car = q[0];
        if (!car) return;
        const x = i % W, y = Math.floor(i / W), h = heading(x, y, car.to), nx = x + D[h][0], ny = y + D[h][1];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) {
            q.shift();
            state.delivered++;
            state.score++;
            if (car.amb) { const fast = state.t - car.born <= 25; if (fast) { state.score += AMB_BONUS; state.ambOk++; } state.last = { k: fast ? "amb" : "ambLate", t: state.t }; }
            return;
        }
        const tq = state.q[ny * W + nx][OPP[h]];
        if (tq.length >= CAP) { state.blocked[i][side] = true; return; }
        q.shift();
        tq.push(car);
    });
    // new traffic: builds up as rush hour goes on
    const p = state.t / state.ticks, rate = (0.4 + p * 1.2) * state.base * (state.rush > state.t ? 2 : 1);
    let n = Math.floor(rate) + (ctx.rng() < rate % 1 ? 1 : 0);
    while (n-- > 0) spawn(state, ctx, false);
    // events every so often
    if (state.t >= state.nextEvent) {
        const k = ["rush", "amb", "broken"][Math.floor(ctx.rng() * 3)];
        if (k === "rush") state.rush = state.t + 14;
        if (k === "amb") spawn(state, ctx, true);
        if (k === "broken") { const i = Math.floor(ctx.rng() * N); state.lights[i].broken = state.t + 25; }
        state.event = { k, t: state.t, at: k === "broken" ? state.lights.findIndex((L) => L.broken > state.t) : null };
        state.nextEvent = state.t + 30 + Math.floor(ctx.rng() * 15);
    }
    // gridlock: a queue that stays full
    for (let i = 0; i < N; i++) for (const s of SIDES) {
        const full = state.q[i][s].length >= CAP;
        state.full[i][s] = full ? state.full[i][s] + 1 : 0;
        if (state.full[i][s] >= JAM) {
            state.strikes++;
            state.q[i][s].splice(0, Math.ceil(CAP / 2));
            state.full[i][s] = 0;
            state.last = { k: "jam", t: state.t, at: i, side: s };
        }
    }
    if (state.strikes >= STRIKES) { state.phase = "done"; state.why = "Gridlock! The city shut down."; return; }
    if (state.t >= state.ticks) { state.phase = "done"; state.why = "Rush hour is over. You made it!"; state.survived = true; return; }
    ctx.later(TICK, () => step(state, ctx));
}

function pub(state) {
    return {
        phase: state.phase, W: state.W, H: state.H, t: state.t, ticks: state.ticks, tickMs: TICK, cap: CAP, startAt: state.startAt,
        lights: state.lights.map((L) => ({ go: L.go, yellow: L.yellow, broken: L.broken > state.t, owner: L.owner })),
        q: state.q.map((o) => ({ n: o.n.map(c), e: o.e.map(c), s: o.s.map(c), w: o.w.map(c) })),
        full: state.full, delivered: state.delivered, score: state.score, strikes: state.strikes, maxStrikes: STRIKES,
        rush: state.rush > state.t, event: state.event, last: state.last, why: state.why, survived: !!state.survived, ambOk: state.ambOk,
    };
}
const c = (car) => (car.amb ? "a" : car.to.side);

module.exports = {
    id: "traffic",
    name: "Traffic Jam",
    kind: "sim",
    quick: true,
    players: [1, 8],
    options: {
        mins: { label: "Rush hour", values: [2, 3, 5], def: 3, icon: "⏱️", say: "How many minutes you have to survive" },
        busy: { label: "Traffic", values: [0.8, 1, 1.25], names: { 0.8: "Light", 1: "Normal", 1.25: "Heavy" }, def: 1, icon: "🚗", say: "How many cars pour into town" },
    },
    heading, gridFor, CAP, JAM,
    init({ rng, ctx, options = {}, players = 2 }) {
        const n = Math.max(1, players), [W, H] = gridFor(n), N = W * H;
        const owners = shuffle(rng || ctx.rng, seats(N).map((i) => i % n));
        const state = {
            n, W, H, t: 0, ticks: Math.round(((options.mins || 3) * 60000) / TICK), base: (options.busy || 1) * (1.05 + N * 0.145),
            lights: seats(N).map((i) => ({ go: i % 2 ? "ew" : "ns", yellow: 0, broken: 0, owner: owners[i] })),
            q: seats(N).map(() => ({ n: [], e: [], s: [], w: [] })), full: seats(N).map(() => ({ n: 0, e: 0, s: 0, w: 0 })), blocked: seats(N).map(() => ({ n: false, e: false, s: false, w: false })),
            edges: edges(W, H), nextId: 1, delivered: 0, score: 0, strikes: 0, rush: 0, nextEvent: 35, event: null, last: null, ambOk: 0, phase: "count",
        };
        state.startAt = ctx.now() + 3500;
        ctx.later(3500, () => { state.phase = "play"; ctx.later(TICK, () => step(state, ctx)); });
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.me = { seat, mine: state.lights.map((L, i) => (L.owner === seat ? i : -1)).filter((i) => i >= 0) };
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p) {
        if (state.phase !== "play") return { error: "Not yet." };
        if (!p || p.act !== "flip" || !Number.isInteger(p.i)) return { error: "Bad move." };
        const L = state.lights[p.i];
        if (!L || L.owner !== seat) return { error: "That's not your light." };
        if (L.broken > state.t) return { error: "This light is broken! It flips on its own for a bit." };
        if (L.yellow) return { error: "Changing…" };
        L.go = L.go === "ns" ? "ew" : "ns";
        L.yellow = 1;
        return { ok: true };
    },
    result(state) {
        if (state.phase !== "done") return null;
        return { winner: null, places: new Array(state.n).fill(1), text: (state.survived ? "Survived rush hour! " : "Gridlock. ") + state.delivered + " cars home" + (state.ambOk ? " · " + state.ambOk + " ambulance" + (state.ambOk > 1 ? "s" : "") + " on time" : "") };
    },
};
