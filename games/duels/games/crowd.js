// Crowd Control: co-op. Everyone works one part of the same wobbly robot and walks it along an obstacle course on
// the TV. Two players get a leg each; a third leans the body to keep it balanced; a fourth runs the jetpack; more
// players share parts (their inputs are averaged). A leg phone is a pad: drag where you want that foot to go.
// Falls and pits send the robot back to the last flag. Three courses, each on a timer; parts swap every course.
// The robot is a few points held together by sticks (verlet), with motors pulling each knee and foot toward
// where its player wants it. Server ticks ~12 times a second and steps the physics 120 times a second.
const { seats } = require("../rank");
const TICK_MS = 80;
const SUB = 1 / 120;
const COUNT_MS = 3500;
const OVER_MS = 6000;
const FALL_MS = 1400;
const G = 9.8;
const THIGH = 0.5, SHIN = 0.5, TORSO = 0.8;
// points: hip, neck, left knee, left foot, right knee, right foot
const MASS = [3, 2, 0.6, 0.5, 0.6, 0.5];
const RAD = [0.13, 0.13, 0.07, 0.06, 0.07, 0.06];
const STICKS = [[0, 1, TORSO], [0, 2, THIGH], [2, 3, SHIN], [0, 4, THIGH], [4, 5, SHIN]];
const PARTS = ["legL", "legR", "lean", "jet"];
const FUEL = 1.6;
const MOTOR = [0.12, 0.16]; // how hard the knee and foot motors pull each step
const VMAX = 0.035; // top speed per step (about 4 m/s)

const LEVELS = [
    { name: "The warm-up", len: 22, time: 120000, mix: ["flat", "hurdle", "step", "gap", "flat", "down"] },
    { name: "Stairs and holes", len: 30, time: 150000, mix: ["stairs", "gap", "hurdle", "step", "down", "gap", "flat"] },
    { name: "The gauntlet", len: 38, time: 180000, mix: ["stairs", "gap", "hurdle", "hurdle", "step", "gap", "down", "pillar"] },
];

const r2 = (n) => Math.round(n * 100) / 100;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const pick = (rng, a) => a[Math.floor(rng() * a.length)];

// a course is a row of solid boxes [x0, x1, top] that reach far down; holes are just missing ground
function makeCourse(rng, lv) {
    const L = LEVELS[lv];
    const boxes = [];
    let x = -3, y = 0;
    const ground = (w) => { boxes.push([r2(x), r2(x + w), r2(y)]); x += w; };
    ground(6);
    const flags = [0];
    let since = 0;
    while (x < L.len) {
        const k = pick(rng, L.mix);
        if (k === "flat") ground(1.5 + rng() * 1.5);
        else if (k === "hurdle") { ground(1.2 + rng()); boxes.push([r2(x), r2(x + 0.14), r2(y + 0.15 + rng() * 0.08 + lv * 0.02)]); ground(0.14); ground(1.2 + rng()); }
        else if (k === "step") { ground(1); y += 0.14 + rng() * 0.08 + lv * 0.02; ground(1.6 + rng()); }
        else if (k === "down") { ground(1); y -= 0.2 + rng() * 0.15; ground(1.6 + rng()); }
        else if (k === "stairs") { ground(1); for (let i = 0; i < 3; i++) { y += 0.11; ground(0.55); } ground(1.4); }
        else if (k === "gap") { ground(1.2); x += 0.3 + rng() * 0.15 + lv * 0.04; ground(1.5 + rng()); }
        else if (k === "pillar") { ground(1); y += 0.24; ground(0.6); y -= 0.24; ground(1.6); }
        since++;
        if (since >= 3 && x < L.len - 4) { flags.push(r2(x - 1)); since = 0; }
    }
    ground(5);
    return { boxes, flags, finish: r2(L.len + 1.5), name: L.name };
}

// ground height under x (the top of the highest box there), or null over a hole
function groundAt(boxes, x) {
    let h = null;
    for (const b of boxes) if (x >= b[0] && x <= b[1] && (h === null || b[2] > h)) h = b[2];
    return h;
}

// the robot standing at x, feet on the ground
function spawn(boxes, x) {
    const g = groundAt(boxes, x) ?? 0;
    const hy = g + 0.95;
    const p = [[x, hy], [x, hy + TORSO], [x + 0.08, hy - 0.48], [x + 0.02, g + 0.07], [x - 0.04, hy - 0.48], [x - 0.08, g + 0.07]];
    return { p, o: p.map((q) => q.slice()), on: [false, false], fuel: FUEL, jet: false };
}

// where a leg's knee and foot should be (relative to the hip) for a pad input in [-1, 1]
function legGoal(inp) {
    let tx = inp[0] * 0.7, ty = -(0.74 + inp[1] * 0.25);
    let d = Math.hypot(tx, ty);
    if (d > 0.99) { tx *= 0.99 / d; ty *= 0.99 / d; d = 0.99; }
    if (d < 0.3) { tx *= 0.3 / d; ty *= 0.3 / d; d = 0.3; }
    const a = Math.acos(clamp(d / (THIGH + SHIN), -1, 1));
    const ux = tx / d, uy = ty / d;
    // the knee bends forward (towards +x): rotate the hip-to-foot line by +a or -a, whichever puts the knee in front
    const k1 = [THIGH * (ux * Math.cos(a) - uy * Math.sin(a)), THIGH * (ux * Math.sin(a) + uy * Math.cos(a))];
    const k2 = [THIGH * (ux * Math.cos(a) + uy * Math.sin(a)), THIGH * (-ux * Math.sin(a) + uy * Math.cos(a))];
    return { knee: k1[0] > k2[0] ? k1 : k2, foot: [tx, ty] };
}

// one physics step for the robot: gravity, motors, sticks, ground
function physics(bot, boxes, ctl, dt) {
    const { p, o } = bot;
    const iw = MASS.map((m) => 1 / m);
    // move (verlet) with gravity and a little air drag
    for (let i = 0; i < 6; i++) {
        const vx = (p[i][0] - o[i][0]) * 0.998, vy = (p[i][1] - o[i][1]) * 0.998;
        o[i][0] = p[i][0]; o[i][1] = p[i][1];
        let ay = -G, ax = 0;
        if (bot.jet && i < 2) { ay += 17; ax += 2.5; }
        p[i][0] += clamp(vx, -VMAX, VMAX) + ax * dt * dt;
        p[i][1] += clamp(vy, -VMAX * 1.5, bot.jet ? VMAX : VMAX * 0.5) + ay * dt * dt;
    }
    if (bot.jet) { bot.fuel = Math.max(0, bot.fuel - dt); if (!bot.fuel) bot.jet = false; }
    if (ctl) {
        // leg motors: pull knee and foot toward the goal; the body takes the push back (a planted foot doesn't move)
        [[2, 3, ctl.legL], [4, 5, ctl.legR]].forEach(([ki, fi, inp], leg) => {
            const goal = legGoal(inp);
            [[ki, goal.knee, MOTOR[0]], [fi, goal.foot, MOTOR[1]]].forEach(([i, off, s]) => {
                const ex = (p[0][0] + off[0] - p[i][0]) * s, ey = (p[0][1] + off[1] - p[i][1]) * s;
                const wi = i === fi && bot.on[leg] ? 0.15 : iw[i], wt = 1 / (MASS[0] + MASS[1]);
                const fi2 = wi / (wi + wt), ft = wt / (wi + wt);
                p[i][0] += ex * fi2; p[i][1] += ey * fi2;
                for (const t of [0, 1]) { p[t][0] -= ex * ft; p[t][1] -= ey * ft; }
            });
        });
        // keep the body upright, leaning the way the balance player says (capped, so a real stumble still falls)
        const lean = ctl.lean * 0.6;
        const gx = p[0][0] + Math.sin(lean) * TORSO, gy = p[0][1] + Math.cos(lean) * TORSO;
        const ex = clamp((gx - p[1][0]) * 0.25, -0.012, 0.012), ey = clamp((gy - p[1][1]) * 0.25, -0.012, 0.012);
        p[1][0] += ex; p[1][1] += ey;
        p[0][0] -= ex * 0.4; p[0][1] -= ey * 0.4;
    }
    for (let it = 0; it < 6; it++) {
        // sticks
        for (const [a, b, len] of STICKS) {
            const dx = p[b][0] - p[a][0], dy = p[b][1] - p[a][1];
            const d = Math.hypot(dx, dy) || 1e-6;
            const k = (d - len) / d / (iw[a] + iw[b]);
            p[a][0] += dx * k * iw[a]; p[a][1] += dy * k * iw[a];
            p[b][0] -= dx * k * iw[b]; p[b][1] -= dy * k * iw[b];
        }
        // ground
        bot.on = [false, false];
        for (let i = 0; i < 6; i++) {
            const r = RAD[i];
            for (const b of boxes) {
                const [x0, x1, top] = b;
                const q = p[i];
                if (q[0] < x0 - r || q[0] > x1 + r || q[1] > top + r) continue;
                const up = top + r - q[1], left = q[0] - (x0 - r), right = x1 + r - q[0];
                const fr = i === 3 || i === 5 ? 0.85 : 0.4;
                if (up <= left && up <= right) {
                    q[1] = top + r;
                    o[i][0] = q[0] - (q[0] - o[i][0]) * (1 - fr);
                    if (o[i][1] < q[1]) o[i][1] = q[1] - (q[1] - o[i][1]) * 0.2;
                    if (i === 3) bot.on[0] = true;
                    if (i === 5) bot.on[1] = true;
                } else if (left < right) { q[0] = x0 - r; } else { q[0] = x1 + r; }
            }
        }
    }
    if (bot.on[0] || bot.on[1]) bot.fuel = Math.min(FUEL, bot.fuel + dt * 0.7);
}

const tilt = (p) => Math.atan2(p[1][0] - p[0][0], p[1][1] - p[0][1]);

function startLevel(state, ctx) {
    state.level++;
    state.phase = "count";
    state.course = makeCourse(ctx.rng, state.level);
    state.flag = 0;
    state.bot = spawn(state.course.boxes, 0);
    state.falls = 0;
    state.fallAt = null;
    state.best = 0;
    state.input = seats(state.n).map(() => [0, 0]);
    state.lean = seats(state.n).map(() => 0);
    state.jet = seats(state.n).map(() => false);
    // parts swap every course so everyone gets a go at the legs
    const k = Math.min(state.n, 4);
    state.part = seats(state.n).map((s) => PARTS[(s + state.level) % k]);
    const now = ctx.now();
    state.startAt = now + COUNT_MS;
    state.endAt = state.startAt + LEVELS[state.level].time;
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

// everyone on a part pulls together: their inputs are averaged
function controls(state) {
    const avg = (part, f, z) => {
        const s = seats(state.n).filter((i) => state.part[i] === part);
        if (!s.length) return z;
        return s.map(f).reduce((a, b) => (Array.isArray(a) ? [a[0] + b[0], a[1] + b[1]] : a + b), Array.isArray(z) ? [0, 0] : 0);
    };
    const cnt = (part) => Math.max(1, seats(state.n).filter((i) => state.part[i] === part).length);
    const L = avg("legL", (i) => state.input[i], [0, 0]), R = avg("legR", (i) => state.input[i], [0, 0]);
    const jets = seats(state.n).filter((i) => state.part[i] === "jet");
    return {
        legL: [L[0] / cnt("legL"), L[1] / cnt("legL")],
        legR: [R[0] / cnt("legR"), R[1] / cnt("legR")],
        lean: state.part.includes("lean") ? avg("lean", (i) => state.lean[i], 0) / cnt("lean") : 0.15,
        jet: jets.length > 0 && jets.filter((i) => state.jet[i]).length * 2 >= jets.length,
    };
}

function step(state, ctx, dt, now) {
    const bot = state.bot;
    const box = state.course.boxes;
    const fallen = state.fallAt !== null;
    const ctl = fallen ? null : controls(state);
    bot.jet = !!(ctl && ctl.jet && bot.fuel > 0.05);
    const n = Math.max(1, Math.round(dt / SUB));
    for (let i = 0; i < n; i++) physics(bot, box, ctl, SUB);
    const p = bot.p;
    state.best = Math.max(state.best, p[0][0]);
    // checkpoints
    const fl = state.course.flags;
    while (state.flag + 1 < fl.length && p[0][0] > fl[state.flag + 1] + 0.3 && (bot.on[0] || bot.on[1])) state.flag++;
    if (p[0][0] >= state.course.finish) return endLevel(state, ctx, true, now);
    if (now >= state.endAt) return endLevel(state, ctx, false, now);
    if (!fallen) {
        // a fall: the body tips too far, the hip or neck hits the ground, or the robot drops into a hole
        const t = Math.abs(tilt(p));
        const low = [0, 1].some((i) => { const g = groundAt(box, p[i][0]); return g !== null && p[i][1] < g + RAD[i] + 0.04; });
        // a foot slipping down into a hole counts too (otherwise the robot can wedge itself across the gap)
        const hole = [3, 5].some((i) => { if (groundAt(box, p[i][0]) !== null) return false; const e = [-0.7, 0.7].map((d) => groundAt(box, p[i][0] + d)).filter((g) => g !== null); return e.length && p[i][1] < Math.min(...e) - 0.15; });
        if (t > 1.2 || low || hole || p[0][1] < -2) { state.fallAt = now; state.falls++; state.lastFall = now; }
    } else if (now - state.fallAt > FALL_MS) {
        state.bot = spawn(box, state.course.flags[state.flag]);
        state.fallAt = null;
    }
}

function endLevel(state, ctx, made, now) {
    state.results.push({ level: state.level, name: state.course.name, made, falls: state.falls, ms: made ? now - state.startAt : null, far: r2(Math.min(1, Math.max(0, state.best) / state.course.finish)) });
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
    const b = state.bot;
    const c = controls(state);
    return {
        phase: state.phase,
        level: state.level,
        levels: state.levels,
        tickMs: TICK_MS,
        startAt: state.startAt,
        endAt: state.endAt,
        nextAt: state.nextAt,
        name: state.course.name,
        boxes: state.course.boxes,
        flags: state.course.flags,
        flag: state.flag,
        finish: state.course.finish,
        bot: b.p.map((q) => [r2(q[0]), r2(q[1])]),
        on: b.on,
        jet: b.jet,
        fuel: r2(b.fuel / FUEL),
        lean: r2(c.lean),
        fallen: state.fallAt !== null,
        falls: state.falls,
        part: state.part,
        results: state.results,
    };
}

module.exports = {
    id: "crowd",
    name: "Crowd Control",
    kind: "live",
    quick: false,
    players: [2, 10],
    options: {
        levels: { label: "Courses", values: [1, 2, 3], def: 3, icon: "🏁", say: "Each course is longer and trickier" },
    },
    LEVELS,
    legGoal,
    groundAt,
    init({ ctx, options = {}, players = 2 }) {
        const state = { n: players, levels: options.levels || 3, level: -1, run: 0, phase: "count", results: [], course: null };
        startLevel(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.me = { part: state.part[seat], with: seats(state.n).filter((i) => i !== seat && state.part[i] === state.part[seat]) };
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (!p || typeof p !== "object") return { error: "Bad move." };
        if (state.phase === "done") return { ok: true, quiet: true };
        // anyone can send the robot back to the last flag when it's hopelessly stuck (counts as a fall)
        if (p.act === "reset") {
            if (state.phase === "play" && state.fallAt === null) { state.fallAt = ctx.now() - FALL_MS + 400; state.falls++; }
            return { ok: true };
        }
        const part = state.part[seat];
        const num = (x) => typeof x === "number" && Number.isFinite(x);
        if (part === "legL" || part === "legR") {
            if (!num(p.x) || !num(p.y)) return { error: "Bad move." };
            state.input[seat] = [r2(clamp(p.x, -1, 1)), r2(clamp(p.y, -1, 1))];
        } else if (part === "lean") {
            if (!num(p.x)) return { error: "Bad move." };
            state.lean[seat] = r2(clamp(p.x, -1, 1));
        } else if (part === "jet") {
            state.jet[seat] = !!p.on;
        }
        return { ok: true, quiet: true };
    },
    result(state) {
        if (state.phase !== "done") return null;
        const made = state.results.filter((r) => r.made).length;
        const falls = state.results.reduce((t, r) => t + r.falls, 0);
        return { winner: null, places: new Array(state.n).fill(1), text: "Team robot: " + made + "/" + state.levels + " courses cleared · " + falls + " fall" + (falls === 1 ? "" : "s") };
    },
};
