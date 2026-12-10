// Blueprint: one player is the architect and sees a secret pixel picture on their phone. They describe it out loud
// while everyone else paints it on their own grid. Each round has a twist card (no colour names, describe it as
// food, yes-or-no answers only, a 10-second peek, build it mirrored...). The TV hides everything until the
// reveal, then lays each build over the blueprint and scores it. In Team mode everyone paints one shared grid but
// each builder only has some of the colours. With the saboteur on, a builder might secretly have a slightly
// different blueprint and try to steer everyone towards it with sneaky questions; after the reveal everyone votes.
const { seats, ranked } = require("../rank");
const COLORS = ["#ff4d4d", "#ff9f1c", "#ffd23f", "#3ddc84", "#3a86ff", "#9b5de5"];
const COLOR_NAMES = ["red", "orange", "yellow", "green", "blue", "purple"];
const MS = { card: 6000, vote: 35000, reveal: 14000, result: 8000 }, PEEK = 10000;
const SAB_CHANCE = 0.6, RIGHT = 2, FOOL = 1, SAB_MAX = 8;
const TWISTS = [
    { id: "plain", name: "No twist", say: "Describe it however you like." },
    { id: "nocolor", name: "No colour names", say: "The architect can't say any colour names. Point at things in the room instead!" },
    { id: "nonumber", name: "No numbers", say: "The architect can't say any numbers." },
    { id: "food", name: "Describe it as food", say: "Describe everything as food: \"a strip of bacon along the top\"." },
    { id: "yesno", name: "Yes or no only", say: "Builders ask questions. The architect can only answer yes or no." },
    { id: "peek", name: "10-second peek", say: "The architect only sees the blueprint for 10 seconds, then has to remember it." },
    { id: "mirror", name: "Mirror world", say: "Builders have to build it flipped left to right. The architect describes it the normal way." },
    { id: "whisper", name: "Whisper", say: "The architect has to whisper the whole time." },
];
// some little pictures for the 8x8 grid (letters are colour indexes, dots are empty)
const ART = [
    ["..0..0..", ".000000.", "00000000", "00000000", ".000000.", "..0000..", "...00...", "........"],
    ["...00...", "..0000..", ".000000.", "00000000", ".444444.", ".441144.", ".441144.", ".444444."],
    ["...33...", "..3333..", ".333333.", "33333333", "...11...", "...11...", "...11...", "........"],
    ["....0...", "....00..", "....000.", "....0...", "11111111", ".111111.", "..4444..", "44444444"],
    ["..2222..", ".222222.", "22522522", "22222222", "22222222", "25222252", ".225522.", "..2222.."],
    ["..0000..", ".000000.", "00200200", "00000000", "..2222..", "..2..2..", "..2..2..", "........"],
    ["...2....", "..222...", "2222222.", ".22222..", "..222...", ".22.22..", "2.....2.", "........"],
    ["1.....1.", "11...11.", "1111111.", "1515151.", "1111111.", ".11111..", "..111...", "........"],
    ["44444444", "44244444", "42224444", "44244443", "44444333", "44443333", "33333333", "33333333"],
    ["5.5.5.5.", ".5.5.5.5", "5.5.5.5.", ".5.5.5.5", "........", "00000000", "........", "33333333"],
];

const shuffle = (rng, a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = (rng, a) => a[Math.floor(rng() * a.length)];
const empty = (z) => new Array(z * z).fill(-1);

// a blueprint: a little picture on 8x8, otherwise a few blocky shapes
function blueprint(rng, z) {
    if (z === 8 && rng() < 0.5) {
        const a = pick(rng, ART), flip = rng() < 0.5, g = empty(z);
        a.forEach((row, y) => row.split("").forEach((ch, x) => { if (ch !== ".") g[y * z + (flip ? z - 1 - x : x)] = +ch; }));
        return g;
    }
    for (;;) {
        const g = empty(z), cols = shuffle(rng, [0, 1, 2, 3, 4, 5]).slice(0, 3 + Math.floor(rng() * 2));
        const shapes = 3 + Math.floor(rng() * 3);
        for (let k = 0; k < shapes; k++) {
            const c = cols[k % cols.length], kind = Math.floor(rng() * 4);
            const x0 = Math.floor(rng() * z), y0 = Math.floor(rng() * z);
            const set = (x, y) => { if (x >= 0 && y >= 0 && x < z && y < z) g[y * z + x] = c; };
            if (kind === 0) { const w = 2 + Math.floor(rng() * (z / 2)), h = 1 + Math.floor(rng() * (z / 3)); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x0 + x, y0 + y); }
            else if (kind === 1) { const len = 3 + Math.floor(rng() * (z - 2)), v = rng() < 0.5; for (let i = 0; i < len; i++) set(v ? x0 : x0 + i, v ? y0 + i : y0); }
            else if (kind === 2) { const len = 3 + Math.floor(rng() * (z / 2)), d = rng() < 0.5 ? 1 : -1; for (let i = 0; i < len; i++) set(x0 + i * d, y0 + i); }
            else { const len = 2 + Math.floor(rng() * (z / 3)); for (let i = 0; i <= len; i++) { set(x0 + i, y0); set(x0, y0 + i); } }
        }
        const fill = g.filter((c) => c >= 0).length / g.length;
        if (fill > 0.22 && fill < 0.6) return g;
    }
}
// the saboteur's version: one colour swapped and a little block added somewhere else
function tweak(rng, g, z) {
    const out = g.slice(), used = [...new Set(g.filter((c) => c >= 0))];
    const from = pick(rng, used), to = pick(rng, [0, 1, 2, 3, 4, 5].filter((c) => c !== from));
    out.forEach((c, i) => { if (c === from) out[i] = to; });
    const x0 = Math.floor(rng() * (z - 2)), y0 = Math.floor(rng() * (z - 2)), c = pick(rng, [0, 1, 2, 3, 4, 5]);
    for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) out[(y0 + y) * z + x0 + x] = c;
    return out;
}
const mirror = (g, z) => g.map((_, i) => g[Math.floor(i / z) * z + (z - 1 - (i % z))]);
// how close a build is: matching cells out of every cell that's filled in either one, 0-100
function accuracy(build, target) {
    let both = 0, same = 0;
    target.forEach((c, i) => { if (c >= 0 || build[i] >= 0) { both++; if (c === build[i]) same++; } });
    return both ? Math.round((100 * same) / both) : 0;
}

const builders = (state) => seats(state.n).filter((s) => s !== state.architect);

function startRound(state, ctx) {
    state.round++;
    const z = state.size;
    state.architect = state.order[(state.round - 1) % state.n];
    state.twist = state.twists ? (state.round === 1 ? pick(ctx.rng, TWISTS.filter((t) => t.id !== "mirror" && t.id !== "peek")) : pick(ctx.rng, TWISTS)) : TWISTS[0];
    state.bp = blueprint(ctx.rng, z);
    state.target = state.twist.id === "mirror" ? mirror(state.bp, z) : state.bp;
    state.grids = seats(state.n).map(() => empty(z));
    state.team = empty(z);
    state.done = seats(state.n).map(() => false);
    state.votes = seats(state.n).map(() => null);
    state.sab = -1;
    state.sabBp = null;
    const bs = builders(state);
    if (state.saboteur && state.mode === "solo" && bs.length >= 3 && ctx.rng() < SAB_CHANCE) {
        state.sab = pick(ctx.rng, bs);
        state.sabBp = tweak(ctx.rng, state.bp, z);
    }
    // team mode: the colours are dealt out among the builders
    state.hues = seats(state.n).map(() => []);
    if (state.mode === "team") shuffle(ctx.rng, [0, 1, 2, 3, 4, 5]).forEach((c, i) => state.hues[bs[i % bs.length]].push(c));
    else bs.forEach((s) => (state.hues[s] = [0, 1, 2, 3, 4, 5]));
    state.phase = "card";
    state.deadline = ctx.now() + MS.card;
    const r = state.round;
    ctx.later(MS.card, () => {
        if (state.round !== r || state.phase !== "card") return;
        state.phase = "build";
        state.deadline = ctx.now() + state.buildMs;
        state.peekUntil = state.twist.id === "peek" ? ctx.now() + PEEK : 0;
        if (state.peekUntil) ctx.later(PEEK, () => { state.peeked = r; });
        ctx.later(state.buildMs, () => { if (state.round === r && state.phase === "build") endBuild(state, ctx); });
    });
}

function endBuild(state, ctx) {
    const bs = builders(state), z = state.size;
    const tgt = (b) => (state.twist.id === "mirror" ? mirror(b, z) : b);
    state.acc = seats(state.n).map((s) => (s === state.architect ? null : accuracy(state.mode === "team" ? state.team : state.grids[s], state.target)));
    state.pts = seats(state.n).map(() => 0);
    const honest = bs.filter((s) => s !== state.sab);
    honest.forEach((s) => (state.pts[s] = Math.round(state.acc[s] / 10)));
    state.pts[state.architect] = honest.length ? Math.round(honest.reduce((a, s) => a + state.pts[s], 0) / honest.length) : 0;
    if (state.sab >= 0) {
        // the saboteur scores for every build that leans towards their version
        const sb = tgt(state.sabBp);
        const lean = honest.reduce((a, s) => a + Math.max(0, accuracy(state.grids[s], sb) - state.acc[s]), 0);
        state.pts[state.sab] = Math.min(SAB_MAX, Math.round(lean / 10));
    }
    if (state.saboteur && state.mode === "solo" && bs.length >= 3) {
        state.phase = "vote";
        state.deadline = ctx.now() + MS.vote;
        const r = state.round;
        ctx.later(MS.vote, () => { if (state.round === r && state.phase === "vote") reveal(state, ctx); });
    } else reveal(state, ctx);
}

function reveal(state, ctx) {
    if (state.phase === "vote") {
        state.votes.forEach((v, s) => {
            if (v === null || s === state.sab) return;
            if (v === state.sab) state.pts[s] += RIGHT;
            else if (state.sab >= 0) state.pts[state.sab] += FOOL;
        });
    }
    state.pts.forEach((p, s) => (state.score[s] += p));
    state.history.push({ round: state.round, architect: state.architect, twist: state.twist.id, acc: state.acc, pts: state.pts, sab: state.sab });
    state.phase = "reveal";
    state.deadline = ctx.now() + MS.reveal;
    const r = state.round;
    ctx.later(MS.reveal, () => {
        if (state.round !== r || state.phase !== "reveal") return;
        if (state.round >= state.rounds) state.phase = "done";
        else startRound(state, ctx);
    });
}

function pub(state) {
    const v = {
        phase: state.phase, round: state.round, rounds: state.rounds, architect: state.architect, deadline: state.deadline, size: state.size, colors: COLORS, colorNames: COLOR_NAMES,
        twist: state.twist, mode: state.mode, saboteur: state.saboteur, done: state.done, score: state.score, history: state.history,
        filled: seats(state.n).map((s) => (state.mode === "team" ? 0 : state.grids[s].filter((c) => c >= 0).length)),
    };
    if (state.mode === "team") v.hues = state.hues;
    if (state.phase === "vote" || state.phase === "reveal" || state.phase === "done") {
        if (state.phase !== "done") {
            v.bp = state.bp;
            v.target = state.target;
            v.builds = seats(state.n).map((s) => (s === state.architect ? null : state.mode === "team" ? state.team : state.grids[s]));
            v.acc = state.acc;
        }
        v.voted = state.votes.map((x) => x !== null);
    }
    if (state.phase === "reveal") { v.pts = state.pts; v.sab = state.sab; v.sabBp = state.sabBp; }
    return v;
}

module.exports = {
    id: "blueprint",
    name: "Blueprint",
    kind: "sim",
    quick: false,
    players: [3, 8],
    options: {
        size: { label: "Grid", values: [6, 8, 10], def: 8, icon: "🔲", say: "How big the blueprint is", names: { 6: "Small", 8: "Medium", 10: "Big" } },
        mode: { label: "Builders", values: ["solo", "team"], def: "solo", icon: "👷", say: "Everyone builds their own, or one shared build with the colours split up", names: { solo: "Each their own", team: "One team build" } },
        twists: { label: "Twist cards", values: [true, false], def: true, icon: "🃏", say: "A twist each round, like no colour names or describe it as food" },
        saboteur: { label: "Saboteur", values: [false, true], def: false, icon: "🕵️", say: "Maybe one builder secretly has a different blueprint" },
        time: { label: "Build time", values: [60, 90, 120], def: 90, icon: "⏱️", say: "Seconds to build" },
    },
    COLORS, TWISTS, accuracy, blueprint, mirror,
    init({ rng, ctx, options = {}, players = 4 }) {
        rng = rng || ctx.rng;
        const n = Math.max(3, players);
        const state = {
            n, round: 0, rounds: n, size: options.size || 8, mode: options.mode || "solo", twists: options.twists !== false, saboteur: !!options.saboteur, buildMs: (options.time || 90) * 1000,
            order: shuffle(rng, seats(n)), score: new Array(n).fill(0), history: [],
        };
        startRound(state, ctx);
        return state;
    },
    view(state, seat, ctx) {
        const v = pub(state);
        v.me = { seat, architect: seat === state.architect, hues: state.hues[seat] };
        if (seat === state.architect && (state.phase === "card" || state.phase === "build")) {
            const now = ctx && ctx.now ? ctx.now() : Date.now();
            if (!(state.twist.id === "peek" && state.phase === "build" && (state.peeked === state.round || now >= state.peekUntil))) v.me.bp = state.bp;
            v.me.peekUntil = state.peekUntil || 0;
        }
        if (seat !== state.architect && state.phase === "build") v.me.grid = state.mode === "team" ? state.team : state.grids[seat];
        if (seat === state.sab && (state.phase === "card" || state.phase === "build")) { v.me.sab = true; v.me.bp = state.sabBp; }
        if (state.phase === "vote") v.me.vote = state.votes[seat];
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (!p || typeof p !== "object") return { error: "Bad move." };
        const z = state.size;
        if (state.phase === "build") {
            if (seat === state.architect) return { error: "You're the architect: describe it out loud!" };
            if (p.act === "paint") {
                if (!Array.isArray(p.cells) || p.cells.length > z * z) return { error: "Bad paint." };
                const g = state.mode === "team" ? state.team : state.grids[seat], mine = state.hues[seat];
                for (const cell of p.cells) {
                    if (!Array.isArray(cell)) return { error: "Bad paint." };
                    const [i, c] = cell;
                    if (!Number.isInteger(i) || i < 0 || i >= z * z || !Number.isInteger(c) || c < -1 || c > 5) return { error: "Bad paint." };
                    if (c >= 0 && !mine.includes(c)) return { error: "That's not one of your colours." };
                    if (state.mode === "team" && c === -1 && g[i] >= 0 && !mine.includes(g[i])) continue;
                    g[i] = c;
                }
                return state.mode === "team" ? { ok: true } : { ok: true, quiet: true };
            }
            if (p.act === "done") {
                state.done[seat] = !state.done[seat];
                if (builders(state).every((s) => state.done[s])) endBuild(state, ctx);
                return { ok: true };
            }
            return { error: "Paint the blueprint." };
        }
        if (state.phase === "vote") {
            if (p.act !== "vote" || !Number.isInteger(p.s) || p.s < -1 || p.s >= state.n || p.s === seat) return { error: "Pick someone, or no saboteur." };
            state.votes[seat] = p.s;
            if (seats(state.n).every((s) => state.votes[s] !== null)) reveal(state, ctx);
            return { ok: true };
        }
        return { error: "Watch the TV." };
    },
    result(state) {
        if (state.phase !== "done") return null;
        return ranked(state.score, "high", "Top score: " + Math.max(...state.score));
    },
};
