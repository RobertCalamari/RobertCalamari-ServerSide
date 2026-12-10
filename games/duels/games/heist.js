// Heist Crew: one player is the thief. Before the clock runs out they draw their whole route through a dark museum,
// square by square (every step, or a wait, is 10 minutes on the museum clock); then the route plays out on the TV.
// Nobody sees the guards or cameras on the map. Their schedules are torn into scraps of paper and scattered across
// everyone's phones (the thief gets a few too): "Red guard, 9:00–10:00 PM: 9:00 C4, 9:10 C5…", mixed in with junk.
// Only the thief touches anything; the crew reads their notes out and argues. Coloured floor buttons flip the doors
// of the same colour every time anyone steps on one, guards included. Seen 3 times and the museum locks down. Get the
// loot and end the route back on the exit. Each museum is bigger and better guarded than the last.
// Mole mode (off by default): before each heist there may or may not be a mole on the crew. The mole scores if the
// heist fails and for every wrong guess; after each heist everyone votes for the mole, or "no mole".
const { seats, ranked } = require("../rank");
const STEP_MIN = 10, ALARM = 3, WINDOW = 6, PLAY_MS = 420;
const MS = { vote: 35000, result: 7000 };
const DIRS = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
const FLOOR = 0, WALL = 1, DOOR = 2;

const LEVELS = [
    { name: "The Little Gallery", rx: 3, ry: 2, rw: 4, rh: 3, guards: 1, cams: 1, switches: 0, loot: 3, ticks: 36, start: 21, plan: 120, slack: 1.25 },
    { name: "Hall of Kings", rx: 4, ry: 2, rw: 4, rh: 3, guards: 2, cams: 2, switches: 1, loot: 4, ticks: 42, start: 21, plan: 150, slack: 1.2 },
    { name: "The Grand Museum", rx: 4, ry: 3, rw: 4, rh: 3, guards: 3, cams: 3, switches: 2, loot: 5, ticks: 54, start: 20, plan: 180, slack: 1.15 },
];
const LOOT = [
    { name: "Gold coins", icon: "💰", v: 100 }, { name: "Old map", icon: "🗺️", v: 150 }, { name: "Ruby", icon: "💎", v: 200 },
    { name: "Royal vase", icon: "🏺", v: 250 }, { name: "Crown", icon: "👑", v: 300 },
];
const STATUE = { name: "Golden statue", icon: "🗿", v: 500, heavy: true };
const CAMS = [["Orange", "#ff9f43"], ["Teal", "#2ed6c4"], ["White", "#dfe4ea"]];
const GUARDS = [["Red", "#ff5d5d"], ["Blue", "#5d9bff"], ["Green", "#3ddc84"], ["Purple", "#c77dff"]];
const JUNK = ["Gift shop closes at 6. NO exceptions.", "Whoever keeps eating my yogurt: I know.", "Remember Steve's birthday card!!", "Night shift: please stop moving the mummy.",
    "Lost & found: one shoe, three umbrellas, a live goose.", "Coffee machine is broken AGAIN.", "Do NOT feed the security cat.", "Bingo night Thursday, bring snacks.",
    "Painting in hall 3 is crooked. Leave it, it's art.", "Who parked in the director's spot??", "Note to self: buy more flashlight batteries.", "Wi-Fi password is on the fridge."];

const shuffle = (rng, a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const ri = (rng, n) => Math.floor(rng() * n);
const clock = (t, start = 21) => { const mins = start * 60 + t * STEP_MIN, hh = Math.floor(mins / 60) % 24, mm = mins % 60; return (hh % 12 || 12) + ":" + String(mm).padStart(2, "0") + (hh >= 12 ? " PM" : " AM"); };
const label = (m, c) => String.fromCharCode(65 + (c % m.w)) + (Math.floor(c / m.w) + 1);

// ---------- where everything is at a given tick ----------
const guardAt = (g, t) => g.route[(t + g.off) % g.route.length];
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
// every square watched at tick t: a guard sees its square and the one it's walking into; a camera sees a straight line
function watched(m, t) {
    const seen = new Map();
    m.guards.forEach((g, i) => {
        const a = guardAt(g, t), b = guardAt(g, t + 1);
        seen.set(a, { kind: "guard", i });
        if (b !== a) seen.set(b, { kind: "guard", i });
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
            if (x < 0 || y < 0 || x >= m.w || y >= m.h || dist[nx] >= 0 || !open(m.cell[nx], nx)) continue;
            dist[nx] = dist[c] + 1; prev[nx] = c; q.push(nx);
        }
    }
    return { dist, prev };
}
const pathTo = (prev, to) => { const p = []; for (let c = to; c >= 0; c = prev[c]) p.unshift(c); return p; };

// the quickest unseen route from `from` (at tick t0) to `goal`, treating coloured doors as walls. Returns the steps
// (cells; a repeat is a wait) and the tick it arrives, or null.
function sneak(m, from, t0, goal, cost) {
    const W = m.w * m.h, T = m.ticks, key = (c, t) => t * W + c;
    const watch = []; for (let t = 0; t <= T + 2; t++) watch.push(watched(m, t));
    const prev = new Map(), q = [[from, t0]];
    prev.set(key(from, t0), null);
    while (q.length) {
        const [c, t] = q.shift();
        if (c === goal) { const out = []; for (let k = key(c, t); prev.get(k) !== null; k = prev.get(k)) out.unshift(k % W); return { steps: out, t }; }
        for (const d of [null, ...Object.values(DIRS)]) {
            const nx = d ? c + d[1] * m.w + d[0] : c, nt = t + (d ? cost : 1);
            if (nt > T || (d && m.cell[nx] !== FLOOR) || prev.has(key(nx, nt))) continue;
            let safe = true;
            for (let k = t + 1; k <= nt; k++) if (watch[k].has(nx)) safe = false;
            // a guard walking through you
            if (d && m.guards.some((g) => guardAt(g, nt) === c && guardAt(g, t) === nx)) safe = false;
            if (!safe) continue;
            prev.set(key(nx, nt), key(c, t));
            q.push([nx, nt]);
        }
    }
    return null;
}
// a whole plan: loot (in the given order) and back out
function planFor(m, order) {
    let pos = m.door, t = 0, carry = false;
    const steps = [];
    for (const i of order.concat(-1)) {
        const goal = i < 0 ? m.door : m.loot[i].at, r = sneak(m, pos, t, goal, carry ? 2 : 1);
        if (!r) return null;
        steps.push(...r.steps); pos = goal; t = r.t;
        if (i >= 0 && m.loot[i].heavy) carry = true;
    }
    return steps.length ? { steps, t } : null;
}

function makeMuseum(rng, L) {
    const w = L.rx * (L.rw + 1) + 1, h = L.ry * (L.rh + 1) + 1;
    const m = { w, h, ticks: L.ticks, start: L.start, name: L.name, cell: new Array(w * h).fill(WALL) };
    const room = (i, j) => ({ x0: 1 + i * (L.rw + 1), y0: 1 + j * (L.rh + 1) });
    for (let i = 0; i < L.rx; i++) for (let j = 0; j < L.ry; j++) {
        const { x0, y0 } = room(i, j);
        for (let x = 0; x < L.rw; x++) for (let y = 0; y < L.rh; y++) m.cell[(y0 + y) * w + x0 + x] = FLOOR;
    }
    // doorways: a spanning tree of rooms so every room is reachable, then a few shortcuts (some behind coloured doors)
    const id = (i, j) => j * L.rx + i, seen = new Set([0]), stack = [[0, 0]], tree = [], extra = [];
    const gap = (a, b) => {
        const [i, j] = a, [k, l] = b, { x0, y0 } = room(Math.min(i, k), Math.min(j, l));
        return i !== k ? (y0 + ri(rng, L.rh)) * w + x0 + L.rw : (y0 + L.rh) * w + x0 + ri(rng, L.rw);
    };
    while (stack.length) {
        const [i, j] = stack[stack.length - 1];
        const next = shuffle(rng, [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]).find(([k, l]) => k >= 0 && l >= 0 && k < L.rx && l < L.ry && !seen.has(id(k, l)));
        if (!next) { stack.pop(); continue; }
        seen.add(id(...next)); tree.push(gap([i, j], next)); stack.push(next);
    }
    for (let i = 0; i < L.rx; i++) for (let j = 0; j < L.ry; j++) for (const [k, l] of [[i + 1, j], [i, j + 1]]) if (k < L.rx && l < L.ry && rng() < 0.35) extra.push(gap([i, j], [k, l]));
    tree.forEach((c) => (m.cell[c] = FLOOR));
    m.doors = [];
    shuffle(rng, extra).forEach((c) => {
        if (m.cell[c] !== WALL) return;
        if (m.doors.length < L.switches) { m.cell[c] = DOOR; m.doors.push({ at: c, color: m.doors.length }); } else m.cell[c] = FLOOR;
    });
    const exitRoom = room(Math.floor(L.rx / 2), L.ry - 1);
    m.door = (h - 1) * w + exitRoom.x0 + Math.floor(L.rw / 2);
    m.cell[m.door] = FLOOR;
    // guards: room patrols and walks between two rooms (never through coloured doors). Never in the exit room.
    const exitIdx = Math.floor(L.rx / 2) + (L.ry - 1) * L.rx;
    const rooms = shuffle(rng, seats(L.rx * L.ry).filter((k) => k !== exitIdx)).map((k) => [k % L.rx, Math.floor(k / L.rx)]);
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
            const p = pathTo(bfs(m, (y0 + 1) * w + x0 + 1, (v) => v === FLOOR).prev, (b.y0 + 1) * w + b.x0 + L.rw - 2);
            route = p.concat(p.slice(1, -1).reverse());
        }
        m.guards.push({ name: GUARDS[g][0], color: GUARDS[g][1], route, off: ri(rng, route.length) });
    }
    // cameras sit in a room corner and swing between the two walls
    m.cams = [];
    for (let c = 0; c < L.cams; c++) {
        const [i, j] = rooms[(c + 1) % rooms.length], { x0, y0 } = room(i, j), right = rng() < 0.5, down = rng() < 0.5;
        m.cams.push({ name: CAMS[c][0], color: CAMS[c][1], at: (down ? y0 + L.rh - 1 : y0) * w + (right ? x0 + L.rw - 1 : x0), dirs: [right ? "w" : "e", down ? "n" : "s"], p: 2 + ri(rng, 3), off: ri(rng, 6), range: 4 });
    }
    // a floor button for each coloured door: half the time on a guard's walk, so guards flip it too
    m.switches = m.doors.map((d, k) => {
        const g = m.guards[k % Math.max(1, m.guards.length)];
        if (g && rng() < 0.5) return { at: shuffle(rng, g.route)[0], color: k };
        const [i, j] = rooms[ri(rng, rooms.length)], { x0, y0 } = room(i, j);
        return { at: (y0 + ri(rng, L.rh)) * w + x0 + ri(rng, L.rw), color: k };
    });
    // loot in different rooms: the statue partway in, the rest anywhere
    const dist = bfs(m, m.door, (v) => v === FLOOR).dist;
    const used = new Set(m.switches.map((s) => s.at));
    const spots = shuffle(rng, rooms).map(([i, j]) => { const { x0, y0 } = room(i, j); return (y0 + ri(rng, L.rh)) * w + x0 + ri(rng, L.rw); }).filter((c) => dist[c] > 2 && !used.has(c));
    spots.sort((a, b) => dist[b] - dist[a]);
    const mid = spots.splice(Math.floor(spots.length * 0.55), 1)[0];
    m.loot = [{ ...STATUE, at: mid }].concat(shuffle(rng, LOOT).slice(0, L.loot - 1).map((x, i) => ({ ...x, at: spots[i] }))).filter((x) => x.at !== undefined);
    return m;
}

// a museum where the statue and most of the loot can really be stolen (without even using the coloured doors)
function museum(rng, L) {
    for (let k = 0; k < 300; k++) {
        const m = makeMuseum(rng, L);
        if (watched(m, 0).has(m.door)) continue;
        const ok = m.loot.map((x, i) => !!planFor(m, [i]));
        if (!ok[0] || ok.filter(Boolean).length < Math.ceil(m.loot.length * 0.75)) continue;
        // a tight night: dawn comes a little after the quickest clean statue run, so stalling costs you
        const need = planFor(m, [0]).t;
        m.ticks = Math.min(L.ticks, Math.ceil(need * L.slack) + 2);
        return m;
    }
    return makeMuseum(rng, L);
}

// ---------- the scraps of paper ----------
const ARROW = { n: "↑ up", e: "→ right", s: "↓ down", w: "← left" };
function notesFor(rng, m) {
    const notes = [], T = m.ticks, at = (c) => label(m, c);
    m.guards.forEach((g, gi) => {
        for (let t0 = 0; t0 < T; t0 += WINDOW) {
            const lines = [];
            for (let t = t0; t < Math.min(T, t0 + WINDOW); t++) lines.push(clock(t, m.start) + "  " + at(guardAt(g, t)));
            notes.push({ kind: "guard", color: g.color, title: g.name + " guard", sub: clock(t0, m.start) + " – " + clock(Math.min(T, t0 + WINDOW), m.start), lines, t0, g: gi });
        }
    });
    m.cams.forEach((c, ci) => {
        for (let t0 = 0; t0 < T; t0 += WINDOW * 2) {
            const lines = ["On " + at(c.at)];
            let last = null;
            for (let t = t0; t < Math.min(T, t0 + WINDOW * 2); t++) { const d = camDir(c, t); if (d !== last) lines.push(clock(t, m.start) + "  points " + ARROW[d]); last = d; }
            notes.push({ kind: "cam", color: c.color, title: c.name + " camera", sub: clock(t0, m.start) + " – " + clock(Math.min(T, t0 + WINDOW * 2), m.start), lines, t0, c: ci, at: c.at });
        }
    });
    return shuffle(rng, notes);
}

// ---------- playing a route out ----------
// returns every tick of the night: where the thief is, which doors are open, sightings and loot
function simulate(m, steps) {
    const open = m.doors.map(() => false), frames = [], got = [];
    let pos = m.door, t = 0, carry = false, alarm = 0, why = null;
    const press = (c, from) => m.switches.forEach((s) => { if (s.at === c && from !== c) open[s.color] = !open[s.color]; });
    const frame = (extra = {}) => frames.push({ t, pos, open: open.slice(), alarm, got: got.slice(), carry, ...extra });
    frame();
    for (let k = 0; k < steps.length && !why; k++) {
        const to = steps[k], from = pos, moved = to !== pos;
        if (moved) {
            const d = m.doors.find((x) => x.at === to);
            if (d && !open[d.color]) { why = "A locked door stopped the thief at " + label(m, to) + "."; frame({ bump: to }); break; }
        }
        const cost = moved && carry ? 2 : 1;
        if (moved) {
            pos = to;
            press(pos, from);
            const li = m.loot.findIndex((l) => l.at === pos);
            if (li >= 0 && !got.includes(li)) { got.push(li); if (m.loot[li].heavy) carry = true; }
        }
        for (let c = 0; c < cost && !why; c++) {
            t++;
            m.guards.forEach((g) => press(guardAt(g, t), guardAt(g, t - 1)));
            const hit = watched(m, t).get(pos);
            const swap = moved && c === 0 ? m.guards.findIndex((g) => guardAt(g, t) === from && guardAt(g, t - 1) === pos) : -1;
            const by = hit || (swap >= 0 ? { kind: "guard", i: swap } : null);
            let seen = null;
            if (by) {
                alarm++;
                seen = { kind: by.kind, i: by.i, name: by.kind === "guard" ? m.guards[by.i].name + " guard" : m.cams[by.i].name + " camera" };
                if (alarm >= ALARM) why = "Lockdown! The alarm went off at " + clock(t, m.start) + ".";
            }
            if (!why && t >= m.ticks && !(k === steps.length - 1 && pos === m.door)) why = "Time ran out before the thief got out.";
            frame(seen ? { seen } : {});
        }
    }
    const made = !why && pos === m.door && steps.length > 0;
    if (!why && !made) why = steps.length ? "The route ended inside the museum. The thief was found at dawn." : "The thief never left the van.";
    return { frames, made, why: made ? (got.length ? "Clean getaway!" : "Out safe, but empty-handed.") : why, got: made ? got : [], pts: made ? got.reduce((s, i) => s + m.loot[i].v, 0) : 0 };
}

// a route is a list of squares: each one next to the last (or the same, for a wait)
function validPath(m, steps) {
    if (!Array.isArray(steps) || steps.length > m.ticks) return false;
    let pos = m.door;
    for (const c of steps) {
        if (!Number.isInteger(c) || c < 0 || c >= m.w * m.h || m.cell[c] === WALL) return false;
        if (Math.abs((c % m.w) - (pos % m.w)) + Math.abs(Math.floor(c / m.w) - Math.floor(pos / m.w)) > 1) return false;
        pos = c;
    }
    return true;
}
// how long a route takes (carrying the statue makes steps cost double)
function pathTime(m, steps) {
    let pos = m.door, t = 0, carry = false;
    for (const c of steps) {
        t += c !== pos && carry ? 2 : 1;
        pos = c;
        if (m.loot.some((l) => l.at === c && l.heavy)) carry = true;
    }
    return t;
}

// ---------- the game ----------
function startLevel(state, ctx) {
    const L = LEVELS[state.levelIds[state.level]];
    const m = museum(ctx.rng, L);
    state.map = m;
    state.thief = state.thiefOrder[state.level % state.n];
    state.steps = [];
    state.sim = null;
    // maybe a mole, maybe not: nobody knows
    const crew = seats(state.n).filter((s) => s !== state.thief);
    state.mole = state.moleMode && crew.length >= 2 && ctx.rng() < 0.6 ? crew[ri(ctx.rng, crew.length)] : null;
    // deal the scraps: each crew member gets two for every one the thief gets, plus a junk note each
    const notes = notesFor(ctx.rng, m), deal = crew.length ? crew.concat(crew, [state.thief]) : [state.thief];
    const hands = seats(state.n).map(() => []);
    notes.forEach((x, k) => hands[deal[k % deal.length]].push(x));
    const junk = shuffle(ctx.rng, JUNK);
    seats(state.n).forEach((s, k) => hands[s].push({ kind: "junk", title: "Note", sub: "", lines: [junk[k % junk.length]] }));
    state.notes = hands.map((list) => shuffle(ctx.rng, list).map((x, i) => ({ ...x, id: i, x: ri(ctx.rng, 60), y: ri(ctx.rng, 50), r: ri(ctx.rng, 17) - 8 })));
    state.phase = "plan";
    state.deadline = ctx.now() + Math.round(L.plan * state.mult) * 1000;
    const lv = state.level;
    ctx.later(state.deadline - ctx.now(), () => { if (state.level === lv && state.phase === "plan") run(state, ctx); });
}

function run(state, ctx) {
    state.sim = simulate(state.map, state.steps);
    state.phase = "run";
    state.runAt = ctx.now() + 1200;
    state.deadline = state.runAt + state.sim.frames.length * PLAY_MS + 2500;
    const lv = state.level;
    ctx.later(state.deadline - ctx.now(), () => {
        if (state.level !== lv || state.phase !== "run") return;
        const s = state.sim, m = state.map;
        state.total += s.pts;
        state.results.push({ name: m.name, made: s.made, why: s.why, pts: s.pts, loot: s.got.map((i) => m.loot[i].name), thief: state.thief, mole: null });
        if (state.moleMode) {
            state.phase = "vote";
            state.votes = seats(state.n).map(() => undefined);
            state.deadline = ctx.now() + MS.vote;
            ctx.later(MS.vote, () => { if (state.level === lv && state.phase === "vote") score(state, ctx); });
        } else next(state, ctx);
    });
}

// mole mode: 1 point per $100 for the crew, 2 for a right vote ("no mole" counts), the mole gets 1 per wrong vote
// and 4 if the heist failed
function score(state, ctx) {
    const r = state.results[state.results.length - 1], mole = state.mole, pts = seats(state.n).map(() => 0);
    seats(state.n).forEach((s) => {
        if (s === mole) return;
        pts[s] += Math.round(r.pts / 100);
        const v = state.votes[s];
        if ((mole === null && v === -1) || (mole !== null && v === mole)) pts[s] += 2;
        else if (mole !== null) pts[mole] += 1;
    });
    if (mole !== null && !r.made) pts[mole] += 4;
    pts.forEach((p, s) => (state.score[s] += p));
    r.mole = mole; r.votes = state.votes.slice(); r.gain = pts;
    state.phase = "result";
    state.deadline = ctx.now() + MS.result;
    const lv = state.level;
    ctx.later(MS.result, () => { if (state.level === lv && state.phase === "result") next(state, ctx); });
}

function next(state, ctx) {
    state.level++;
    if (state.level < state.levelIds.length) startLevel(state, ctx);
    else state.phase = "done";
}

function pub(state) {
    const m = state.map;
    const v = {
        phase: state.phase, level: state.level, levels: state.levelIds.length, deadline: state.deadline, total: state.total, results: state.results, moleMode: state.moleMode, score: state.score,
        map: { w: m.w, h: m.h, name: m.name, cell: m.cell, door: m.door, ticks: m.ticks, start: m.start, doors: m.doors, switches: m.switches, loot: m.loot.map((x) => ({ name: x.name, icon: x.icon, v: x.v, heavy: !!x.heavy, at: x.at })), spots: m.cams.map((c) => ({ at: c.at, color: c.color, name: c.name })) },
        thief: state.thief, steps: state.steps, used: pathTime(m, state.steps), counts: state.notes.map((x) => x.length),
    };
    if (state.sim && state.phase !== "plan") v.reveal = { guards: m.guards, cams: m.cams, frames: state.sim.frames, made: state.sim.made, why: state.sim.why, runAt: state.runAt, playMs: PLAY_MS };
    if (state.phase === "vote") v.voted = state.votes.map((x) => x !== undefined);
    return v;
}

module.exports = {
    id: "heist",
    name: "Heist Crew",
    kind: "sim",
    quick: false,
    players: [2, 8],
    options: {
        levels: { label: "Heists", values: [1, 2, 3], def: 3, icon: "🏛️", say: "How many museums: each one is bigger and better guarded" },
        plan: { label: "Planning time", values: [0.75, 1, 1.5], names: { 0.75: "Short", 1: "Normal", 1.5: "Long" }, def: 1, icon: "⏱️", say: "How long the thief has to draw the route" },
        mole: { label: "Mole", values: [false, true], names: { false: "Off", true: "On" }, def: false, icon: "🐀", say: { false: "Everyone's on the same side", true: "Each heist there might be a mole on the crew, or might not (4+ players)" } },
    },
    LEVELS, makeMuseum, museum, guardAt, camDir, beam, watched, simulate, planFor, sneak, validPath, pathTime, clock, label, DIRS,
    init({ rng, ctx, options = {}, players = 4 }) {
        rng = rng || ctx.rng;
        const n = Math.max(2, players), lv = Math.max(1, Math.min(3, options.levels || 3));
        const state = { n, levelIds: Array.from({ length: lv }, (_, i) => i), level: 0, total: 0, results: [], thiefOrder: shuffle(rng, seats(n)), moleMode: !!options.mole && n >= 4, mult: options.plan || 1, score: new Array(n).fill(0), notes: [], votes: [] };
        startLevel(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.me = { seat, thief: seat === state.thief, mole: seat === state.mole, notes: state.notes[seat] || [], vote: state.phase === "vote" ? state.votes[seat] : undefined };
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (!p || typeof p !== "object") return { error: "Bad move." };
        if (state.phase === "vote") {
            if (p.act !== "vote" || !Number.isInteger(p.s) || p.s < -1 || p.s >= state.n || p.s === seat) return { error: "Pick someone, or No mole." };
            state.votes[seat] = p.s;
            if (state.votes.every((x) => x !== undefined)) score(state, ctx);
            return { ok: true };
        }
        if (state.phase !== "plan") return { error: "Watch the TV." };
        if (seat !== state.thief) return { error: "Only the thief draws the route. Read them your notes!" };
        if (p.act === "path") {
            if (!validPath(state.map, p.steps)) return { error: "Each step has to be next to the last one." };
            if (pathTime(state.map, p.steps) > state.map.ticks) return { error: "That goes past dawn." };
            state.steps = p.steps.slice();
            return { ok: true };
        }
        if (p.act === "go") { run(state, ctx); return { ok: true }; }
        return { error: "Draw your route." };
    },
    result(state) {
        if (state.phase !== "done") return null;
        const made = state.results.filter((r) => r.made).length;
        if (!state.moleMode) return { winner: null, places: new Array(state.n).fill(1), text: "Crew stole $" + state.total + " · " + made + "/" + state.results.length + " heists" };
        return ranked(state.score, "high", "Top score: " + Math.max(...state.score));
    },
};
