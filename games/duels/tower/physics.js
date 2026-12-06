// Wobble Tower physics: stiff convex blocks on a small floating platform, y up, units of one small square. Blocks touch
// along their edges (separating axes, the incident edge clipped against the reference face), and a few rounds of
// impulses a step push them apart and hold them up with friction. Impulses carry over from step to step so a stack
// settles instead of shivering, and a drop is over once the whole tower has been still for a moment.
// The game server runs every drop once and sends the recording; nothing here runs on phones or the TV.
const G = 22, DT = 1 / 120, ITER = 12, SLOP = 0.01, BETA = 0.2, FRICTION = 0.4, SLEEP_V = 0.02, SLEEP_W = 0.03, SLEEP_T = 0.8;
const PLATFORM = { w: 6, h: 1 };
const { TRAITS } = require("./pieces");

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const rot = (p, c, s) => [p[0] * c - p[1] * s, p[0] * s + p[1] * c];

// a body from its corners (counter-clockwise, any order of start), recentred on its middle. m 0: fixed in place
function makeBody(id, pts, x, y, a, fixed, trait) {
    const T = TRAITS[trait] || TRAITS.plain;
    let A = 0, cx = 0, cy = 0;
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length], c = cross(p, q); A += c; cx += (p[0] + q[0]) * c; cy += (p[1] + q[1]) * c; }
    A /= 2; cx /= 6 * A; cy /= 6 * A;
    // lopsided: the weight sits off to one side of the middle
    const lop = fixed ? 0 : (T.lop || 0) * (Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0]))) / 2;
    cx += lop;
    const v = pts.map((p) => [p[0] - cx, p[1] - cy]);
    let I = 0;
    for (let i = 0; i < v.length; i++) { const p = v[i], q = v[(i + 1) % v.length], c = cross(p, q); I += c * (dot(p, p) + dot(p, q) + dot(q, q)); }
    const m = fixed ? 0 : A * T.rho, inertia = fixed ? 0 : (I / 12) * T.rho;
    return { id, v, n: v.map((p, i) => { const q = v[(i + 1) % v.length], e = sub(q, p), l = Math.hypot(e[0], e[1]); return [e[1] / l, -e[0] / l]; }), x: x + cx, y: y + cy, a, vx: 0, vy: 0, w: 0, im: fixed ? 0 : 1 / m, iI: fixed ? 0 : 1 / inertia, fixed: !!fixed, still: 0, asleep: false, area: A, lop, gs: T.gs || 1, mag: !!T.mag, mu: fixed ? 1 : T.mu, e: T.e, glue: !!T.glue, air: !!T.air, m, stuck: null };
}
// blocks are placed by their shape's middle; a lopsided one's body sits at its weight, off to one side
const putAt = (B, x, y, a) => { B.x = x + Math.cos(a) * B.lop; B.y = y + Math.sin(a) * B.lop; B.a = a; };
const midOf = (b) => [b.x - Math.cos(b.a) * b.lop, b.y - Math.sin(b.a) * b.lop];
// a sticky block melds with the first thing it touches: from then on it keeps the same spot and angle on it, as if
// they were one block. weld remembers that spot in the other block's frame
const weldTo = (g, T) => { g.wP = [0, 0, 0]; const c = Math.cos(T.a), s = Math.sin(T.a), dx = g.x - T.x, dy = g.y - T.y; g.stuck = T.id; g.weld = [dx * c + dy * s, -dx * s + dy * c, g.a - T.a]; };
const welded = (a, b) => (a.weld && a.stuck === b.id) || (b.weld && b.stuck === a.id);
const worldOf = (b) => { const c = Math.cos(b.a), s = Math.sin(b.a); return { v: b.v.map((p) => { const r = rot(p, c, s); return [r[0] + b.x, r[1] + b.y]; }), n: b.n.map((p) => rot(p, c, s)) }; };

// the deepest-penetrating face of A against B: [separation, edge index]
function maxSep(A, B) {
    let best = -Infinity, bi = 0;
    for (let i = 0; i < A.n.length; i++) {
        const n = A.n[i], p = A.v[i];
        let s = Infinity;
        for (const q of B.v) s = Math.min(s, dot(n, sub(q, p)));
        if (s > best) { best = s; bi = i; }
    }
    return [best, bi];
}

// contacts between two touching blocks: up to two points, normal from a to b
function collide(a, b, Wa, Wb) {
    const [sa, ea] = maxSep(Wa, Wb);
    if (sa > 0) return null;
    const [sb, eb] = maxSep(Wb, Wa);
    if (sb > 0) return null;
    let R = Wa, I = Wb, e = ea, flip = false;
    if (sb > sa + 0.005) { R = Wb; I = Wa; e = eb; flip = true; }
    const n = R.n[e], v1 = R.v[e], v2 = R.v[(e + 1) % R.v.length];
    // the incident edge: the one on the other block facing most against the reference face
    let ie = 0, lo = Infinity;
    for (let i = 0; i < I.n.length; i++) { const d = dot(I.n[i], n); if (d < lo) { lo = d; ie = i; } }
    let pts = [I.v[ie], I.v[(ie + 1) % I.v.length]];
    const t = sub(v2, v1), len = Math.hypot(t[0], t[1]), tn = [t[0] / len, t[1] / len];
    const clip = (ps, nn, off) => {
        const out = [], d0 = dot(nn, ps[0]) - off, d1 = dot(nn, ps[1]) - off;
        if (d0 <= 0) out.push(ps[0]);
        if (d1 <= 0) out.push(ps[1]);
        if (d0 * d1 < 0) { const k = d0 / (d0 - d1); out.push([ps[0][0] + (ps[1][0] - ps[0][0]) * k, ps[0][1] + (ps[1][1] - ps[0][1]) * k]); }
        return out;
    };
    pts = clip(pts, [-tn[0], -tn[1]], -dot(tn, v1));
    if (pts.length < 2) return null;
    pts = clip(pts, tn, dot(tn, v2));
    if (pts.length < 2) return null;
    const out = [];
    pts.forEach((p, k) => {
        const sep = dot(n, sub(p, v1));
        if (sep <= 0.02) out.push({ p, depth: -sep, key: (flip ? "f" : "") + e + ":" + ie + ":" + k });
    });
    return out.length ? { n: flip ? [-n[0], -n[1]] : n, pts: out } : null;
}

// a world: the platform and every block. shapes: { id, pts, x, y, a }
function makeWorld(blocks) {
    const w = PLATFORM.w / 2, h = PLATFORM.h;
    const bodies = [makeBody("base", [[-w, -h], [w, -h], [w, 0], [-w, 0]], 0, 0, 0, true)];
    // an anchor block that has landed is as solid as the platform
    for (const b of blocks) { const B = makeBody(b.id, b.pts, 0, 0, 0, !!(TRAITS[b.trait] || {}).anchor, b.trait); putAt(B, b.x, b.y, b.a); B.asleep = !!b.asleep; B.stuck = b.stuck || null; bodies.push(B); }
    // melded blocks stay melded, at the spot they came to rest
    for (const g of bodies) { const T = g.stuck && bodies.find((x) => x.id === g.stuck); if (T) weldTo(g, T); else g.stuck = null; }
    return { bodies, cache: new Map() };
}

function step(W) {
    const B = W.bodies.filter((b) => !b.gone);
    for (const b of B) if (!b.fixed && !b.asleep) { const k = b.air ? 0.985 : 0.9998; b.vy -= G * b.gs * DT; if (b.mag) b.vx -= 2.5 * Math.sign(b.x) * Math.min(1, Math.abs(b.x)) * DT; b.vx *= k; b.vy *= k; b.w *= b.air ? 0.98 : 0.9995; b.touch = 0; }
    const Ws = B.map(worldOf), box = Ws.map((w) => { let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const p of w.v) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); } return [x0, x1, y0, y1]; });
    const cs = [], seen = new Map();
    for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) {
        const a = B[i], b = B[j];
        if ((a.fixed || a.asleep) && (b.fixed || b.asleep)) continue;
        if (welded(a, b)) continue;
        const p = box[i], q = box[j];
        if (p[1] < q[0] - 0.05 || q[1] < p[0] - 0.05 || p[3] < q[2] - 0.05 || q[3] < p[2] - 0.05) continue;
        const c = collide(a, b, Ws[i], Ws[j]);
        if (!c) continue;
        // something awake touching a sleeper wakes it
        if (a.asleep) { a.asleep = false; a.still = 0; }
        if (b.asleep) { b.asleep = false; b.still = 0; }
        // a sticky block melds with the first thing it touches, right away and for good
        if (a.glue && !a.stuck) weldTo(a, b);
        if (b.glue && !b.stuck) weldTo(b, a);
        if (welded(a, b)) continue;
        // how firmly each block is held: two points (a face down) or two things touching it can hold it still; one corner can't
        a.touch = (a.touch || 0) + c.pts.length; b.touch = (b.touch || 0) + c.pts.length;
        for (const pt of c.pts) {
            const key = a.id + "|" + b.id + "|" + pt.key, old = W.cache.get(key);
            const ra = sub(pt.p, [a.x, a.y]), rb = sub(pt.p, [b.x, b.y]), n = c.n, t = [-n[1], n[0]];
            const kn = a.im + b.im + a.iI * cross(ra, n) ** 2 + b.iI * cross(rb, n) ** 2;
            const kt = a.im + b.im + a.iI * cross(ra, t) ** 2 + b.iI * cross(rb, t) ** 2;
            const vn = dot([b.vx - b.w * rb[1] - a.vx + a.w * ra[1], b.vy + b.w * rb[0] - a.vy - a.w * ra[0]], n), e = Math.max(a.e, b.e);
            // bouncy: a hard landing comes back up (a soft one just settles)
            const bounce = !old && vn < -1.5 ? -e * vn : 0;
            const C = { a, b, ra, rb, n, t, mn: 1 / kn, mt: 1 / kt, bias: Math.max((BETA / DT) * Math.max(0, pt.depth - SLOP), bounce), Pn: old ? old.Pn : 0, Pt: old ? old.Pt : 0, key, mu: FRICTION * Math.min(a.mu, b.mu) };
            cs.push(C);
            seen.set(key, C);
        }
    }
    const apply = (C, Px, Py) => {
        const { a, b, ra, rb } = C;
        a.vx -= Px * a.im; a.vy -= Py * a.im; a.w -= a.iI * cross(ra, [Px, Py]);
        b.vx += Px * b.im; b.vy += Py * b.im; b.w += b.iI * cross(rb, [Px, Py]);
    };
    for (const C of cs) apply(C, C.n[0] * C.Pn + C.t[0] * C.Pt, C.n[1] * C.Pn + C.t[1] * C.Pt);
    const rel = (C) => { const { a, b, ra, rb } = C; return [b.vx - b.w * rb[1] - a.vx + a.w * ra[1], b.vy + b.w * rb[0] - a.vy - a.w * ra[0]]; };
    // welds: each melded block and what it's melded to move as one (a sleeping pair wakes together)
    const ws = [];
    for (const g of B) {
        const T = g.weld && B.find((x) => x.id === g.stuck);
        if (!T) continue;
        if (g.asleep !== T.asleep && !T.fixed) { g.asleep = T.asleep = false; g.still = T.still = 0; }
        if (g.asleep) continue;
        g.touch = (g.touch || 0) + 2; T.touch = (T.touch || 0) + 2;
        ws.push([g, T]);
    }
    // the pull back to the melded spot only for a real gap, like the contacts' slop, so a resting pair settles
    const gap = (e) => (Math.abs(e) > SLOP / 4 ? (BETA / DT) * (e - Math.sign(e) * SLOP / 4) : 0);
    const push = (g, T, r, Px, Py, L) => {
        g.w += g.iI * L; T.w -= T.iI * L;
        g.vx += Px * g.im; g.vy += Py * g.im;
        T.vx -= Px * T.im; T.vy -= Py * T.im; T.w -= T.iI * cross(r, [Px, Py]);
    };
    const weld = (g, T) => {
        const c = Math.cos(T.a), s = Math.sin(T.a), r = [g.x - T.x, g.y - T.y];
        const ex = g.x - (T.x + g.weld[0] * c - g.weld[1] * s), ey = g.y - (T.y + g.weld[0] * s + g.weld[1] * c), ea = g.a - T.a - g.weld[2];
        const L = -(g.w - T.w + gap(ea)) / (g.iI + T.iI);
        push(g, T, r, 0, 0, L);
        const vx = g.vx - (T.vx - T.w * r[1]) + gap(ex), vy = g.vy - (T.vy + T.w * r[0]) + gap(ey);
        const m = g.im + T.im, k11 = m + T.iI * r[1] * r[1], k22 = m + T.iI * r[0] * r[0], k12 = -T.iI * r[0] * r[1], det = k11 * k22 - k12 * k12;
        const Px = -(k22 * vx - k12 * vy) / det, Py = -(k11 * vy - k12 * vx) / det;
        push(g, T, r, Px, Py, 0);
        g.wP[0] += Px; g.wP[1] += Py; g.wP[2] += L;
    };
    // what each weld pushed last step, pushed again first (as the contacts do) so a weld holding weight doesn't sag
    for (const [g, T] of ws) { g.wP = g.wP || [0, 0, 0]; push(g, T, [g.x - T.x, g.y - T.y], g.wP[0], g.wP[1], g.wP[2]); }
    for (let k = 0; k < ITER; k++) for (const C of [...ws, ...cs]) {
        if (Array.isArray(C)) { weld(C[0], C[1]); continue; }
        let dv = rel(C);
        const pn = Math.max(C.Pn + C.mn * (-dot(dv, C.n) + C.bias), 0), dn = pn - C.Pn;
        C.Pn = pn;
        apply(C, C.n[0] * dn, C.n[1] * dn);
        dv = rel(C);
        const lim = C.mu * C.Pn, pt = Math.max(-lim, Math.min(lim, C.Pt - C.mt * dot(dv, C.t))), dt = pt - C.Pt;
        C.Pt = pt;
        apply(C, C.t[0] * dt, C.t[1] * dt);
    }
    W.cache = seen;
    for (const b of B) {
        if (b.fixed || b.asleep) continue;
        b.x += b.vx * DT; b.y += b.vy * DT; b.a += b.w * DT;
        const calm = Math.hypot(b.vx, b.vy) < SLEEP_V && Math.abs(b.w) < SLEEP_W && b.touch >= 2;
        b.still = calm ? b.still + DT : 0;
        // off the platform and dropping: gone for good
        if (b.y < -PLATFORM.h - 2) b.fell = true;
        if (b.y < -14) b.gone = true;
    }
}

// the top of the tower: the highest corner of anything still on it
function height(W) {
    let top = 0;
    for (const b of W.bodies) if (b.id !== "base" && !b.fell) for (const p of worldOf(b).v) top = Math.max(top, p[1]);
    return top;
}

// drop one block and run until everything is still (or MAX seconds). Gives the blocks after, which fell, the recording
// (FPS frames of [x, y, angle] for each block that moved) and the new height
const FPS = 30, MAX = 12;
function drop(blocks, piece) {
    const W = makeWorld(blocks);
    // the tower wakes for a new block, so a lopsided one can tip it
    for (const b of W.bodies) if (!b.fixed) b.asleep = false;
    const P = makeBody(piece.id, piece.pts, 0, 0, 0, false, piece.trait);
    // nothing balances perfectly on a point: every drop starts a hair off true
    putAt(P, piece.x, piece.y, piece.a + 0.002);
    // spinny drops turning, drifty gets a shove outwards
    const T = TRAITS[piece.trait] || {};
    if (T.spin) P.w = T.spin;
    if (T.drift) P.vx = T.drift * (piece.x < 0 ? -1 : 1);
    W.bodies.push(P);
    const frames = [], ids = W.bodies.filter((b) => !b.fixed).map((b) => b.id);
    let t = 0, next = 0;
    const snap = () => frames.push(W.bodies.filter((b) => !b.fixed).map((b) => { const m = midOf(b); return [m[0], m[1], b.a]; }));
    while (t < MAX) {
        if (t >= next) { snap(); next += 1 / FPS; }
        step(W);
        t += DT;
        // done once everything left on the tower has been still a moment (the whole tower sleeps together, so nothing
        // is ever left hanging in the air when what held it up moves away)
        if (t > 0.5 && W.bodies.every((b) => b.fixed || b.fell || b.still > SLEEP_T)) break;
    }
    snap();
    // keep only the blocks that moved, to keep the recording small
    const moved = ids.map((id, k) => frames.some((f) => Math.abs(f[k][0] - frames[0][k][0]) > 0.01 || Math.abs(f[k][1] - frames[0][k][1]) > 0.01 || Math.abs(f[k][2] - frames[0][k][2]) > 0.01));
    const fell = W.bodies.filter((b) => !b.fixed && b.fell).map((b) => b.id);
    const after = W.bodies.filter((b) => b.id !== "base" && !b.fell).map((b) => { const m = midOf(b); return { id: b.id, x: m[0], y: m[1], a: b.a, asleep: true, stuck: b.stuck }; });
    return { after, fell, height: height(W), rec: { fps: FPS, ids: ids.filter((_, k) => moved[k]), frames: frames.map((f) => f.filter((_, k) => moved[k])) }, time: t };
}

module.exports = { drop, makeWorld, step, height, worldOf, PLATFORM, FPS };
