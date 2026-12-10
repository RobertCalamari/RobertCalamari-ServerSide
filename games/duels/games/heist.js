// Heist Crew: one player is the thief, moving square by square through a dark museum on the TV. Every move is 10
// minutes on the museum clock (from 9:00 PM). The TV never shows the guards or cameras: each crew phone holds
// part of the security schedule (a guard's patrol with times, a camera's sweep), so the crew has to talk the thief
// through it, and can flash squares red or green on the TV. Grab loot and get back out the door before dawn. Being
// seen raises the alarm; at 3 the museum locks down and that heist is lost. With Pace on, the clock also ticks by
// itself every few seconds. After each heist the TV replays the night with the guards showing.
// Mole mode: one crew member is secretly the mole and wants the heists to fail; at the end everyone votes.
const { seats } = require("../rank");
const STEP_MIN = 10, ALARM = 3, SMOKE = 3;
const MS = { brief: 30000, vote: 40000 };
const DIRS = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
const FLOOR = 0, WALL = 1, LOCK = 2;

const LEVELS = [
    { name: "The Little Gallery", rx: 3, ry: 2, rw: 4, rh: 3, guards: 2, cams: 2, loot: 3, locks: 0, ticks: 42, start: 21 },
    { name: "Hall of Kings", rx: 4, ry: 2, rw: 4, rh: 3, guards: 3, cams: 3, loot: 4, locks: 1, ticks: 48, start: 21 },
    { name: "The Grand Museum", rx: 4, ry: 3, rw: 4, rh: 3, guards: 4, cams: 4, loot: 5, locks: 2, ticks: 60, start: 20 },
];
const LOOT = [
    { name: "Gold coins", icon: "💰", v: 100 }, { name: "Old map", icon: "🗺️", v: 150 }, { name: "Ruby", icon: "💎", v: 200 },
    { name: "Royal vase", icon: "🏺", v: 250 }, { name: "Crown", icon: "👑", v: 300 },
];
const STATUE = { name: "Golden statue", icon: "🗿", v: 500, heavy: true };
const GUARDS = [["Red", "#ff5d5d"], ["Blue", "#5d9bff"], ["Green", "#3ddc84"], ["Purple", "#c77dff"]];

const shuffle = (rng, a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const ri = (rng, n) => Math.floor(rng() * n);

// ---------- where everything is at a given tick (the site has the same few lines) ----------
const guardAt = (g, t) => g.route[(t + g.off) % g.route.length];
function guardFace(m, g, t) {
    const a = guardAt(g, t), b = guardAt(g, t + 1);
    return b === a ? null : b - a;
}
const camDir = (c, t) => c.dirs[Math.floor((t + c.off) / c.p) % c.dirs.length];
function beam(m, from, d, range) {
    const out = [from], [dx, dy] = DIRS[d];
    let x = from % m.w, y = Math.floor(from / m.w);
    for (let k = 0; k < range; k++) {
        x += dx; y += dy;
        if (x < 0 || y < 0 || x >= m.w || y >= m.h || m.cell[y * m.w + x] !== FLOOR) break;
        out.push(y * m.w + x);
    }
    return out;
}
// every square watched at tick t, with who's watching it
function watched(m, t) {
    const seen = new Map();
    m.guards.forEach((g, i) => {
        const at = guardAt(g, t), f = guardFace(m, g, t);
        seen.set(at, { kind: "guard", i });
        if (f !== null && m.cell[at + f] === FLOOR) seen.set(at + f, { kind: "guard", i });
    });
    m.cams.forEach((c, i) => beam(m, c.at, camDir(c, t), c.range).forEach((x) => { if (!seen.has(x)) seen.set(x, { kind: "cam", i }); }));
    return seen;
}

// ---------- building a museum ----------
function bfs(m, from, open) {
    const dist = new Array(m.w * m.h).fill(-1), prev = new Array(m.w * m.h).fill(-1), q = [from];
    dist[from] = 0;
    while (q.length) {
        const c = q.shift();
        for (const [dx, dy] of Object.values(DIRS)) {
            const x = (c % m.w) + dx, y = Math.floor(c / m.w) + dy, nx = y * m.w + x;
            if (x < 0 || y < 0 || x >= m.w || y >= m.h || dist[nx] >= 0 || !open(m.cell[nx])) continue;
            dist[nx] = dist[c] + 1; prev[nx] = c; q.push(nx);
        }
    }
    return { dist, prev };
}
const pathTo = (prev, to) => { const p = []; for (let c = to; c >= 0; c = prev[c]) p.unshift(c); return p; };

// can the thief reach `goal` from the door and get back out before dawn, without being seen?
function solvable(m, goal, heavy) {
    const W = m.w * m.h, T = m.ticks, at = (c, t) => t * W + c;
    const watch = []; for (let t = 0; t <= T + 2; t++) watch.push(watched(m, t));
    const step = (from, t0, target, cost) => {
        const seen = new Uint8Array((T + 3) * W), q = [[from, t0]];
        seen[at(from, t0)] = 1;
        while (q.length) {
            const [c, t] = q.shift();
            if (c === target) return t;
            for (const d of [null, ...Object.values(DIRS)]) {
                const nx = d ? c + d[1] * m.w + d[0] : c, nt = t + (d ? cost : 1);
                if (nt > T || (d && m.cell[nx] !== FLOOR) || seen[at(nx, nt)]) continue;
                let safe = true;
                for (let k = t + 1; k <= nt; k++) if (watch[k].has(nx)) safe = false;
                if (!safe) continue;
                seen[at(nx, nt)] = 1;
                q.push([nx, nt]);
            }
        }
        return -1;
    };
    const t1 = step(m.door, 0, goal, 1);
    return t1 >= 0 && step(goal, t1, m.door, heavy ? 2 : 1) >= 0;
}

function makeMuseum(rng, L) {
    const w = L.rx * (L.rw + 1) + 1, h = L.ry * (L.rh + 1) + 1;
    const m = { w, h, ticks: L.ticks, start: L.start, name: L.name, cell: new Array(w * h).fill(WALL) };
    const room = (i, j) => ({ x0: 1 + i * (L.rw + 1), y0: 1 + j * (L.rh + 1) });
    for (let i = 0; i < L.rx; i++) for (let j = 0; j < L.ry; j++) {
        const { x0, y0 } = room(i, j);
        for (let x = 0; x < L.rw; x++) for (let y = 0; y < L.rh; y++) m.cell[(y0 + y) * w + x0 + x] = FLOOR;
    }
    // doors: a spanning tree of rooms so every room is reachable, then a few extra (some of those locked)
    const id = (i, j) => j * L.rx + i, seen = new Set([0]), stack = [[0, 0]], edges = [], extra = [];
    const door = (a, b) => {
        const [i, j] = a, [k, l] = b, { x0, y0 } = room(Math.min(i, k), Math.min(j, l));
        return i !== k ? (y0 + ri(rng, L.rh)) * w + x0 + L.rw : (y0 + L.rh) * w + x0 + ri(rng, L.rw);
    };
    while (stack.length) {
        const [i, j] = stack[stack.length - 1];
        const next = shuffle(rng, [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]).find(([k, l]) => k >= 0 && l >= 0 && k < L.rx && l < L.ry && !seen.has(id(k, l)));
        if (!next) { stack.pop(); continue; }
        seen.add(id(...next)); edges.push(door([i, j], next)); stack.push(next);
    }
    for (let i = 0; i < L.rx; i++) for (let j = 0; j < L.ry; j++) for (const [k, l] of [[i + 1, j], [i, j + 1]]) if (k < L.rx && l < L.ry && rng() < 0.4) extra.push(door([i, j], [k, l]));
    edges.forEach((c) => (m.cell[c] = FLOOR));
    shuffle(rng, extra).forEach((c, k) => { if (m.cell[c] === WALL) m.cell[c] = k < L.locks ? LOCK : FLOOR; });
    const exitRoom = room(Math.floor(L.rx / 2), L.ry - 1);
    m.door = (h - 1) * w + exitRoom.x0 + Math.floor(L.rw / 2);
    m.cell[m.door] = FLOOR;
    // guards: half walk the edge of a room, the rest pace between two rooms
    const rooms = shuffle(rng, seats(L.rx * L.ry).map((k) => [k % L.rx, Math.floor(k / L.rx)]));
    m.guards = [];
    for (let g = 0; g < L.guards; g++) {
        const [i, j] = rooms[g % rooms.length], { x0, y0 } = room(i, j);
        let route;
        if (g % 2 === 0) {
            route = [];
            for (let x = 0; x < L.rw; x++) route.push(y0 * w + x0 + x);
            for (let y = 1; y < L.rh; y++) route.push((y0 + y) * w + x0 + L.rw - 1);
            for (let x = L.rw - 2; x >= 0; x--) route.push((y0 + L.rh - 1) * w + x0 + x);
            for (let y = L.rh - 2; y > 0; y--) route.push((y0 + y) * w + x0);
            if (rng() < 0.5) route.reverse();
        } else {
            const [k, l] = rooms[(g + L.guards) % rooms.length], b = room(k, l);
            const a = (y0 + 1) * w + x0 + 1, z = (b.y0 + 1) * w + b.x0 + L.rw - 2;
            const p = pathTo(bfs(m, a, (v) => v === FLOOR).prev, z);
            route = p.concat(p.slice(1, -1).reverse());
        }
        m.guards.push({ name: GUARDS[g][0], color: GUARDS[g][1], route, off: ri(rng, route.length) });
    }
    // cameras sit in a room corner and swing between the two walls
    m.cams = [];
    for (let c = 0; c < L.cams; c++) {
        const [i, j] = rooms[(c + 1) % rooms.length], { x0, y0 } = room(i, j), right = rng() < 0.5, down = rng() < 0.5;
        const at = (down ? y0 + L.rh - 1 : y0) * w + (right ? x0 + L.rw - 1 : x0);
        m.cams.push({ name: "Camera " + (c + 1), at, dirs: [right ? "w" : "e", down ? "n" : "s"], p: 2 + ri(rng, 3), off: ri(rng, 6), range: 4 });
    }
    // loot in different rooms
    const dist = bfs(m, m.door, (v) => v === FLOOR).dist;
    const spots = shuffle(rng, rooms).map(([i, j]) => { const { x0, y0 } = room(i, j); return (y0 + ri(rng, L.rh)) * w + x0 + ri(rng, L.rw); }).filter((c) => c !== m.door && dist[c] > 2);
    // the statue goes in a room partway in (carrying it is slow); the rest go anywhere
    spots.sort((a, b) => dist[b] - dist[a]);
    const mid = spots.splice(Math.floor(spots.length * 0.55), 1)[0];
    const kinds = shuffle(rng, LOOT).slice(0, L.loot - 1);
    m.loot = [{ ...STATUE, at: mid }].concat(kinds.map((k, i) => ({ ...k, at: spots[i] }))).filter((x) => x.at !== undefined);
    return m;
}

// a museum where the statue and most of the loot can really be stolen
function museum(rng, L) {
    for (let k = 0; k < 300; k++) {
        const m = makeMuseum(rng, L);
        if (watched(m, 0).has(m.door) || watched(m, 1).has(m.door)) continue;
        const ok = m.loot.map((x) => solvable(m, x.at, x.heavy));
        if (ok[0] && ok.filter(Boolean).length >= Math.ceil(m.loot.length * 0.75)) return m;
    }
    return makeMuseum(rng, L);
}

// ---------- the game ----------
const clock = (t, start = 21) => { const mins = start * 60 + t * STEP_MIN, hh = Math.floor(mins / 60) % 24, mm = mins % 60; return (hh % 12 || 12) + ":" + String(mm).padStart(2, "0") + (hh >= 12 && hh < 24 ? " PM" : " AM"); };

function startLevel(state, ctx) {
    const L = LEVELS[state.levelIds[state.level]];
    state.map = museum(ctx.rng, L);
    state.thief = state.thiefOrder[state.level % state.n];
    state.phase = "brief";
    state.t = 0; state.pos = state.map.door; state.got = []; state.carry = false; state.alarm = 0; state.smoke = 0;
    state.tools = { smoke: 1, pick: 1 }; state.path = [state.pos]; state.pings = []; state.flash = null; state.ready = seats(state.n).map(() => false);
    // deal the guards and cameras out to the crew
    const crew = shuffle(ctx.rng, seats(state.n).filter((s) => s !== state.thief));
    const items = shuffle(ctx.rng, state.map.guards.map((_, i) => ["guard", i]).concat(state.map.cams.map((_, i) => ["cam", i])));
    state.hold = seats(state.n).map(() => []);
    items.forEach((it, k) => state.hold[crew[k % crew.length]].push(it));
    state.deadline = ctx.now() + MS.brief;
    const lv = state.level;
    ctx.later(MS.brief, () => { if (state.level === lv && state.phase === "brief") go(state, ctx); });
}

function go(state, ctx) {
    state.phase = "heist";
    state.deadline = null;
    pace(state, ctx);
}

// with Pace on the clock ticks by itself when the thief stands still too long
function pace(state, ctx) {
    if (!state.pace) return;
    const t = state.t, lv = state.level;
    state.deadline = ctx.now() + state.pace * 1000;
    ctx.later(state.pace * 1000, () => { if (state.level === lv && state.phase === "heist" && state.t === t) tick(state, ctx, state.pos, 1); });
}

// time passes after the thief's move: check every tick for guards and cameras
function tick(state, ctx, from, cost) {
    const m = state.map;
    for (let k = 0; k < cost && state.phase === "heist"; k++) {
        state.t++;
        if (state.smoke > 0) state.smoke--;
        const w = watched(m, state.t), hit = w.get(state.pos);
        const swap = m.guards.findIndex((g) => guardAt(g, state.t) === from && guardAt(g, state.t - 1) === state.pos && from !== state.pos);
        const by = hit && !(hit.kind === "cam" && state.smoke > 0) ? hit : swap >= 0 ? { kind: "guard", i: swap } : null;
        if (by) {
            state.alarm++;
            const at = by.kind === "guard" ? guardAt(m.guards[by.i], state.t) : m.cams[by.i].at;
            state.flash = { t: state.t, kind: by.kind, i: by.i, at, name: by.kind === "guard" ? m.guards[by.i].name + " guard" : m.cams[by.i].name };
            if (state.alarm >= ALARM) return end(state, ctx, false, "Lockdown! The alarm went off.");
        }
        state.path.push(state.pos);
        if (state.t >= m.ticks) return end(state, ctx, false, "The sun came up before you got out.");
    }
    state.pings = state.pings.filter((p) => p.t >= state.t - 1);
    pace(state, ctx);
}

function end(state, ctx, made, why) {
    const m = state.map, pts = made ? state.got.reduce((t, i) => t + m.loot[i].v, 0) : 0;
    state.total += pts;
    state.results.push({ name: m.name, made, why, pts, loot: state.got.map((i) => m.loot[i].name), thief: state.thief, at: clock(state.t, m.start) });
    state.phase = "replay";
    state.deadline = ctx.now() + 6000 + state.path.length * 260;
    const lv = state.level;
    ctx.later(state.deadline - ctx.now(), () => {
        if (state.level !== lv || state.phase !== "replay") return;
        state.level++;
        if (state.level < state.levelIds.length) startLevel(state, ctx);
        else if (state.mole !== null) { state.phase = "vote"; state.votes = seats(state.n).map(() => null); state.deadline = ctx.now() + MS.vote; ctx.later(MS.vote, () => { if (state.phase === "vote") finish(state); }); }
        else finish(state);
    });
}

function finish(state) {
    state.phase = "done";
    if (state.mole === null) return;
    const count = seats(state.n).map((s) => state.votes.filter((v) => v === s).length), top = Math.max(...count);
    state.caught = count[state.mole] === top && count.filter((c) => c === top).length === 1;
}

// what everyone can see: the museum, the thief, the clock (never the guards or cameras until the replay)
function pub(state) {
    const m = state.map;
    const v = {
        phase: state.phase, level: state.level, levels: state.levelIds.length, deadline: state.deadline, total: state.total, results: state.results, pace: state.pace, moleMode: state.mole !== null,
        map: { w: m.w, h: m.h, name: m.name, cell: m.cell, door: m.door, ticks: m.ticks, loot: m.loot.map((x, i) => ({ name: x.name, icon: x.icon, v: x.v, heavy: !!x.heavy, at: x.at, got: state.got.includes(i) })) },
        t: state.t, time: clock(state.t, m.start), dawn: clock(m.ticks, m.start), start: m.start, pos: state.pos, thief: state.thief, carry: state.carry, alarm: state.alarm, tools: state.tools, smoke: state.smoke,
        pings: state.pings.filter((p) => p.t >= state.t - 1), flash: state.flash && state.flash.t === state.t ? state.flash : null, ready: state.ready,
        holds: state.hold.map((h) => h.length), step: STEP_MIN,
    };
    if (state.phase === "replay" || state.phase === "vote" || state.phase === "done") { v.reveal = { guards: m.guards, cams: m.cams, path: state.path }; }
    if (state.phase === "vote") v.voted = state.votes.map((x) => x !== null);
    if (state.phase === "done" && state.mole !== null) { v.mole = state.mole; v.caught = state.caught; v.votes = state.votes; }
    return v;
}

module.exports = {
    id: "heist",
    name: "Heist Crew",
    kind: "sim",
    quick: false,
    players: [2, 8],
    options: {
        levels: { label: "Heists", values: [1, 2, 3], def: 3, icon: "🏛️", say: "How many museums, each one bigger" },
        pace: { label: "Clock", values: [0, 12, 8], names: { 0: "Calm", 12: "12s", 8: "8s" }, def: 12, icon: "⏱️", say: "Calm waits for the thief; otherwise the clock ticks by itself if the thief stands still" },
        mole: { label: "Mole", values: [false, true], names: { false: "Off", true: "On" }, def: false, icon: "🐀", say: "One crew member secretly wants the heist to fail (4+ players)" },
    },
    LEVELS, makeMuseum, guardAt, camDir, beam, watched, museum, solvable, clock, DIRS,
    init({ rng, ctx, options = {}, players = 4 }) {
        rng = rng || ctx.rng;
        const n = Math.max(2, players), lv = Math.max(1, Math.min(3, options.levels || 3));
        const state = { n, levelIds: LEVELS.slice(3 - lv).map((_, i) => 3 - lv + i), level: 0, total: 0, results: [], pace: options.pace === undefined ? 12 : options.pace, thiefOrder: shuffle(rng, seats(n)), mole: null, votes: [] };
        if (options.mole && n >= 4) state.mole = ri(rng, n);
        startLevel(state, ctx);
        // the mole is never the thief
        if (state.mole === state.thief) state.mole = (state.thief + 1) % n;
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        const m = state.map;
        // your own part of the schedule: whole patrols and sweeps for the guards and cameras you hold
        v.me = {
            seat, thief: seat === state.thief, mole: seat === state.mole,
            guards: state.hold[seat].filter((x) => x[0] === "guard").map((x) => ({ i: x[1], ...m.guards[x[1]] })),
            cams: state.hold[seat].filter((x) => x[0] === "cam").map((x) => ({ i: x[1], ...m.cams[x[1]] })),
            vote: state.phase === "vote" ? state.votes[seat] : null,
        };
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (!p || typeof p !== "object") return { error: "Bad move." };
        const m = state.map;
        if (state.phase === "brief") {
            if (p.act !== "ready") return { error: "Get ready first." };
            state.ready[seat] = true;
            if (state.ready.every(Boolean)) go(state, ctx);
            return { ok: true };
        }
        if (state.phase === "vote") {
            if (p.act !== "vote" || !Number.isInteger(p.s) || p.s < 0 || p.s >= state.n || p.s === seat) return { error: "Pick someone else." };
            state.votes[seat] = p.s;
            if (state.votes.every((x) => x !== null)) finish(state);
            return { ok: true };
        }
        if (state.phase !== "heist") return { error: "Hang on." };
        if (p.act === "ping") {
            if (seat === state.thief) return { error: "The crew does the pointing." };
            if (!Number.isInteger(p.c) || p.c < 0 || p.c >= m.w * m.h) return { error: "Pick a square." };
            state.pings = state.pings.filter((x) => x.t >= state.t - 1 && !(x.c === p.c && x.s === seat)).concat({ c: p.c, k: p.k === "g" ? "g" : "r", s: seat, t: state.t }).slice(-16);
            return { ok: true };
        }
        if (seat !== state.thief) return { error: "Only the thief moves." };
        if (p.act === "wait") { tick(state, ctx, state.pos, 1); return { ok: true }; }
        if (p.act === "smoke") {
            if (!state.tools.smoke) return { error: "No smoke left." };
            state.tools.smoke--; state.smoke = SMOKE + 1;
            return { ok: true };
        }
        if (p.act === "escape") {
            if (state.pos !== m.door || state.t === 0) return { error: "Get back to the door first." };
            end(state, ctx, true, state.got.length ? "Clean getaway!" : "Out safe, but empty-handed.");
            return { ok: true };
        }
        if (p.act !== "move" || !DIRS[p.d]) return { error: "Pick a way to go." };
        const [dx, dy] = DIRS[p.d], x = (state.pos % m.w) + dx, y = Math.floor(state.pos / m.w) + dy, to = y * m.w + x;
        if (x < 0 || y < 0 || x >= m.w || y >= m.h || m.cell[to] === WALL) return { error: "That's a wall." };
        if (m.cell[to] === LOCK) {
            if (!state.tools.pick) return { error: "Locked, and no lockpick left." };
            state.tools.pick--; m.cell[to] = FLOOR;
        }
        const from = state.pos;
        state.pos = to;
        const li = m.loot.findIndex((l) => l.at === to);
        if (li >= 0 && !state.got.includes(li)) { state.got.push(li); if (m.loot[li].heavy) state.carry = true; }
        tick(state, ctx, from, state.carry ? 2 : 1);
        return { ok: true };
    },
    result(state) {
        if (state.phase !== "done") return null;
        const made = state.results.filter((r) => r.made).length;
        if (state.mole === null) return { winner: null, places: new Array(state.n).fill(1), text: "Crew stole $" + state.total + " · " + made + "/" + state.results.length + " heists" };
        // mole mode: the crew wins by escaping with loot at least once and voting out the mole
        const crewWin = state.caught && made > 0;
        const places = seats(state.n).map((s) => ((s === state.mole) !== crewWin ? 1 : 2));
        return { winner: crewWin ? null : state.mole, places, text: crewWin ? "The crew caught the mole" : "The mole got away with it" };
    },
};
