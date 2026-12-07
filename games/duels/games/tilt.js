// Tilt Relay: co-op. One marble maze on the TV. Each phone holds one way to tilt the board (up, down, left or
// right; with 2 or 3 players some phones get two). Hold your button to tilt your way. Every 10 seconds the directions
// shuffle between players, so the whole room has to keep calling out who has what. Roll the marble to the goal before
// the clock runs out; stars along the way are bonus points, and from the second maze there are holes that drop the
// marble back to the last spot it was on the right path. Three mazes, each bigger.
// The maze is cells with walls; the marble is a circle pushed out of wall segments. Ticks ~12 a second, physics 120.
const { seats } = require("../rank");
const TICK_MS = 80;
const SUB = 1 / 120;
const COUNT_MS = 3500;
const OVER_MS = 6000;
const SWAP_MS = 10000;
const FALL_MS = 1200;
const R = 0.27, ACC = 7, DRAG = 1.6, VMAX = 6, HOLE = 0.3;
const DIRS = ["up", "down", "left", "right"];
const VEC = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
// walls are bits on each cell: 1 north, 2 east, 4 south, 8 west
const N = 1, E = 2, S = 4, W = 8;
const LEVELS = [
    { w: 8, h: 5, time: 60000, stars: 4, holes: 0, name: "Warm-up" },
    { w: 10, h: 6, time: 80000, stars: 6, holes: 3, name: "Twisty" },
    { w: 12, h: 7, time: 100000, stars: 8, holes: 5, name: "The big one" },
];
const r2 = (x) => Math.round(x * 100) / 100;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const shuffle = (rng, a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// a perfect maze (one way between any two cells), carved by a random walk that backs up when stuck
function makeMaze(rng, w, h) {
    const cell = new Array(w * h).fill(N | E | S | W);
    const seen = new Array(w * h).fill(false);
    const stack = [0];
    seen[0] = true;
    const MOVES = [[0, -1, N, S], [1, 0, E, W], [0, 1, S, N], [-1, 0, W, E]];
    while (stack.length) {
        const c = stack[stack.length - 1], x = c % w, y = Math.floor(c / w);
        // lean towards long straight runs now and then so the marble can build speed
        const opts = shuffle(rng, MOVES).filter(([dx, dy]) => { const nx = x + dx, ny = y + dy; return nx >= 0 && ny >= 0 && nx < w && ny < h && !seen[ny * w + nx]; });
        if (!opts.length) { stack.pop(); continue; }
        const [dx, dy, a, b] = opts[0], n = (y + dy) * w + x + dx;
        cell[c] &= ~a; cell[n] &= ~b;
        seen[n] = true;
        stack.push(n);
    }
    return cell;
}

const nbrs = (cell, w, h, c) => {
    const x = c % w, y = Math.floor(c / w), out = [];
    if (!(cell[c] & N)) out.push(c - w);
    if (!(cell[c] & S)) out.push(c + w);
    if (!(cell[c] & W)) out.push(c - 1);
    if (!(cell[c] & E)) out.push(c + 1);
    return out.filter((n) => n >= 0 && n < w * h && Math.abs((n % w) - x) <= 1 && Math.abs(Math.floor(n / w) - y) <= 1);
};

// shortest way from a to b through the maze (cells)
function route(cell, w, h, a, b) {
    const prev = new Array(w * h).fill(-1);
    prev[a] = a;
    const q = [a];
    while (q.length) { const c = q.shift(); if (c === b) break; for (const n of nbrs(cell, w, h, c)) if (prev[n] < 0) { prev[n] = c; q.push(n); } }
    const path = [b];
    while (path[0] !== a) path.unshift(prev[path[0]]);
    return path;
}

// the wall segments, once per maze, for the collisions
function segments(cell, w, h) {
    const seg = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const c = cell[y * w + x];
        if (c & N) seg.push([x, y, x + 1, y]);
        if (c & W) seg.push([x, y, x, y + 1]);
        if (y === h - 1 && c & S) seg.push([x, y + 1, x + 1, y + 1]);
        if (x === w - 1 && c & E) seg.push([x + 1, y, x + 1, y + 1]);
    }
    return seg;
}

function makeLevel(rng, lv) {
    const L = LEVELS[lv];
    const { w, h } = L;
    const cell = makeMaze(rng, w, h);
    const start = 0, goal = w * h - 1;
    const path = route(cell, w, h, start, goal);
    const onPath = new Set(path);
    const ends = shuffle(rng, seats(w * h).filter((c) => c !== start && c !== goal && nbrs(cell, w, h, c).length === 1 && !onPath.has(c)));
    // holes go in dead ends right off the path first, where an overshoot at a turn drops the marble in
    ends.sort((a, b) => onPath.has(nbrs(cell, w, h, b)[0]) - onPath.has(nbrs(cell, w, h, a)[0]));
    const holes = ends.slice(0, L.holes);
    // stars: some down dead ends (worth the detour), the rest along the way
    const offPath = ends.slice(L.holes, L.holes + Math.ceil(L.stars / 2));
    const along = shuffle(rng, path.slice(2, -1)).slice(0, L.stars - offPath.length);
    const stars = [...offPath, ...along].map((c) => [c % w + 0.5, Math.floor(c / w) + 0.5]);
    return { w, h, cell, seg: segments(cell, w, h), start, goal, path, holes: holes.map((c) => [c % w + 0.5, Math.floor(c / w) + 0.5]), stars, name: L.name, time: L.time };
}

// hand out the four directions: everyone has at least one, and each direction goes to as even a share as possible.
// A swap tries a few shuffles and keeps the one that changes the most phones.
function deal(rng, n, old) {
    let best = null, bestScore = -1;
    for (let t = 0; t < 12; t++) {
        const hold = seats(n).map(() => []);
        if (n >= 4) {
            const order = shuffle(rng, seats(n));
            order.forEach((s, i) => hold[s].push(DIRS[i % 4]));
            // more than 4: the extra players double up on directions
        } else {
            const d = shuffle(rng, DIRS);
            d.forEach((x, i) => hold[i % n].push(x));
            const order = shuffle(rng, seats(n));
            const moved = order.map((s) => hold[s]);
            moved.forEach((h, i) => (hold[i] = h));
        }
        const score = old ? seats(n).filter((s) => !hold[s].some((d) => old[s].includes(d))).length : 0;
        if (score > bestScore) { best = hold; bestScore = score; }
        if (!old || score === n) break;
    }
    return best;
}

function startLevel(state, ctx) {
    state.level++;
    state.phase = "count";
    state.maze = makeLevel(ctx.rng, state.level);
    const m = state.maze;
    state.ball = { x: 0.5, y: 0.5, vx: 0, vy: 0 };
    state.safe = m.start;
    state.got = 0;
    state.falls = 0;
    state.fallAt = null;
    state.hold = deal(ctx.rng, state.n, null);
    state.press = seats(state.n).map(() => ({}));
    state.swaps = 0;
    const now = ctx.now();
    state.startAt = now + COUNT_MS;
    state.endAt = state.startAt + m.time;
    state.swapAt = state.startAt + SWAP_MS;
    const run = ++state.run;
    ctx.later(COUNT_MS, (t) => {
        if (state.run !== run || state.phase !== "count") return;
        state.phase = "play";
        state.tickAt = t;
        loop(state, ctx, t, run);
    });
}

function loop(state, ctx, at, run) {
    const next = at + TICK_MS;
    ctx.later(Math.max(0, next - ctx.now()), (now) => {
        if (state.run !== run || state.phase !== "play") return;
        step(state, ctx, Math.min(0.25, (now - state.tickAt) / 1000), now);
        state.tickAt = now;
        if (state.phase === "play") loop(state, ctx, next, run);
    });
}

// how hard the board leans each way: everyone holding a direction counts the same, so the share of them pressing
function tilt(state) {
    const t = [0, 0];
    for (const d of DIRS) {
        const who = seats(state.n).filter((s) => state.hold[s].includes(d));
        if (!who.length) continue;
        const k = who.filter((s) => state.press[s][d]).length / who.length;
        t[0] += VEC[d][0] * k; t[1] += VEC[d][1] * k;
    }
    return t;
}

function physics(state, t, dt) {
    const b = state.ball;
    b.vx += (t[0] * ACC - b.vx * DRAG) * dt;
    b.vy += (t[1] * ACC - b.vy * DRAG) * dt;
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > VMAX) { b.vx *= VMAX / sp; b.vy *= VMAX / sp; }
    b.x += b.vx * dt; b.y += b.vy * dt;
    // only the walls near the marble
    for (const [x1, y1, x2, y2] of state.maze.seg) {
        if (Math.max(x1, x2) < b.x - 1 || Math.min(x1, x2) > b.x + 1 || Math.max(y1, y2) < b.y - 1 || Math.min(y1, y2) > b.y + 1) continue;
        const dx = x2 - x1, dy = y2 - y1;
        const u = clamp(((b.x - x1) * dx + (b.y - y1) * dy) / (dx * dx + dy * dy), 0, 1);
        const px = x1 + dx * u, py = y1 + dy * u;
        let nx = b.x - px, ny = b.y - py;
        const d = Math.hypot(nx, ny);
        if (d >= R || d === 0) continue;
        nx /= d; ny /= d;
        b.x = px + nx * R; b.y = py + ny * R;
        const vn = b.vx * nx + b.vy * ny;
        if (vn < 0) { b.vx -= 1.35 * vn * nx; b.vy -= 1.35 * vn * ny; }
    }
    b.x = clamp(b.x, R, state.maze.w - R); b.y = clamp(b.y, R, state.maze.h - R);
}

function step(state, ctx, dt, now) {
    const m = state.maze, b = state.ball;
    if (now >= state.swapAt) {
        state.hold = deal(ctx.rng, state.n, state.hold);
        state.press = seats(state.n).map(() => ({}));
        state.swapAt += SWAP_MS;
        state.swaps++;
    }
    if (state.fallAt === null) {
        const t = tilt(state);
        const n = Math.max(1, Math.round(dt / SUB));
        for (let i = 0; i < n; i++) physics(state, t, SUB);
        const c = Math.floor(b.y) * m.w + Math.floor(b.x);
        if (m.path.includes(c)) state.safe = c;
        // stars
        const left = m.stars.filter((s) => Math.hypot(s[0] - b.x, s[1] - b.y) > 0.42);
        state.got += m.stars.length - left.length;
        m.stars = left;
        if (m.holes.some((h) => Math.hypot(h[0] - b.x, h[1] - b.y) < HOLE)) { state.fallAt = now; state.falls++; state.lastFall = now; }
        if (c === m.goal && Math.hypot(b.x - (m.goal % m.w + 0.5), b.y - (Math.floor(m.goal / m.w) + 0.5)) < 0.4) return endLevel(state, ctx, true, now);
    } else if (now - state.fallAt > FALL_MS) {
        state.ball = { x: state.safe % m.w + 0.5, y: Math.floor(state.safe / m.w) + 0.5, vx: 0, vy: 0 };
        state.fallAt = null;
    }
    if (now >= state.endAt) return endLevel(state, ctx, false, now);
}

function endLevel(state, ctx, made, now) {
    const left = made ? Math.max(0, Math.ceil((state.endAt - now) / 1000)) : 0;
    // points: 10 for making it, 3 a star, 1 for every 5 seconds left
    const pts = (made ? 10 : 0) + state.got * 3 + Math.floor(left / 5);
    state.results.push({ level: state.level, name: state.maze.name, made, stars: state.got, of: LEVELS[state.level].stars, left, falls: state.falls, pts });
    state.phase = "over";
    state.run++;
    state.nextAt = now + OVER_MS;
    const run = state.run;
    ctx.later(OVER_MS, () => {
        if (state.run !== run || state.phase !== "over") return;
        if (state.level + 1 >= state.levels) state.phase = "done";
        else startLevel(state, ctx);
    });
}

function pub(state) {
    const m = state.maze, b = state.ball;
    const t = tilt(state);
    return {
        phase: state.phase,
        level: state.level,
        levels: state.levels,
        tickMs: TICK_MS,
        startAt: state.startAt,
        endAt: state.endAt,
        swapAt: state.swapAt,
        swaps: state.swaps,
        nextAt: state.nextAt,
        name: m.name,
        w: m.w,
        h: m.h,
        cell: m.cell,
        goal: m.goal,
        holes: m.holes,
        stars: m.stars,
        got: state.got,
        ball: [r2(b.x), r2(b.y)],
        tilt: [r2(t[0]), r2(t[1])],
        fallen: state.fallAt !== null,
        falls: state.falls,
        hold: state.hold,
        press: state.press.map((p) => DIRS.filter((d) => p[d])),
        results: state.results,
    };
}

module.exports = {
    id: "tilt",
    name: "Tilt Relay",
    kind: "live",
    quick: true,
    players: [2, 10],
    options: {
        levels: { label: "Mazes", values: [1, 2, 3], def: 3, icon: "🎱", say: "Each maze is bigger, with more holes" },
    },
    LEVELS,
    DIRS,
    VEC,
    route,
    nbrs,
    init({ ctx, options = {}, players = 2 }) {
        const state = { n: players, levels: options.levels || 3, level: -1, run: 0, phase: "count", results: [], maze: null };
        startLevel(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.me = { hold: state.hold[seat], press: DIRS.filter((d) => state.press[seat][d]) };
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p) {
        if (!p || typeof p !== "object") return { error: "Bad move." };
        if (state.phase !== "play") return { ok: true, quiet: true };
        if (!DIRS.includes(p.d)) return { error: "Bad move." };
        // a press for a direction you no longer hold (it just swapped) is ignored
        if (!state.hold[seat].includes(p.d)) return { ok: true, quiet: true };
        state.press[seat][p.d] = !!p.on;
        return { ok: true, quiet: true };
    },
    result(state) {
        if (state.phase !== "done") return null;
        const made = state.results.filter((r) => r.made).length;
        const pts = state.results.reduce((t, r) => t + r.pts, 0);
        return { winner: null, places: new Array(state.n).fill(1), text: "Team: " + made + "/" + state.levels + " mazes · " + pts + " points" };
    },
};
