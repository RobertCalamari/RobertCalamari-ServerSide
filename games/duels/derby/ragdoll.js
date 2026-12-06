// Made by robertcalamari/scripts/derby-physics-export.js from the site's derby drawing and physics files. Don't edit here.
/* eslint-disable */
// ---- artKit.js
// Patchwork Derby drawing kit: tiny SVG string helpers. Shapes get the ink outline from the creature's group; lines carry
// their own outline (ink under, colour on top) so legs and necks read as solid limbs.
const INK = "#2b1d16";
const f = (n) => Math.round(n * 10) / 10;
const el = (cx, cy, rx, ry, c, x = "") => `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rx)}" ry="${f(ry)}" fill="${c}"${x}/>`;
const ci = (cx, cy, r, c, x = "") => `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="${c}"${x}/>`;
const pa = (d, c, x = "") => `<path d="${d}" fill="${c}"${x}/>`;
const re = (x, y, w, h, r, c, more = "") => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${f(r)}" fill="${c}"${more}/>`;
const ln = (d, w, c) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${f(w + 3)}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${c}" stroke-width="${f(w)}" stroke-linecap="round" stroke-linejoin="round"/>`;
// a plain ink stroke, no fill
const ink = (d, w = 1.4, c = INK) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const NO = ' stroke="none"';
const eye = (x, y, r = 2.2) => ci(x, y, r, "#fff") + ci(x + r * 0.3, y, r * 0.55, INK, NO);
const sadEye = (x, y, r = 2.2) => ci(x, y, r, "#fff") + ci(x + r * 0.2, y + r * 0.3, r * 0.5, INK, NO) + ink(`M${f(x - r)} ${f(y - r * 0.4)}L${f(x + r)} ${f(y - r * 0.9)}`, 1.2);
const g = (inner, tr = "") => `<g${tr ? ` transform="${tr}"` : ""}>${inner}</g>`;
const P = (pts) => "M" + pts.map((p) => f(p[0]) + " " + f(p[1])).join("L") + "Z";
// darker or lighter versions of a colour, for spots and shading
function shade(hex, k) {
    const n = parseInt(hex.slice(1), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k));
    return "#" + ch.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0")).join("");
}
// two-bone leg: hip at 0,0, foot at fx,fy, knee bends forward (dir 1) or back (dir -1)
function knee(l1, l2, fx, fy, dir) {
    const d = Math.min(l1 + l2 - 0.01, Math.hypot(fx, fy));
    const a = Math.atan2(fy, fx);
    const b = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
    return [l1 * Math.cos(a - dir * b), l1 * Math.sin(a - dir * b)];
}

const C = {
    horse: "#a8743f", nag: "#9b8a74", pony: "#c9955a", chicken: "#f2c94c", metal: "#9aa3ad", wood: "#b9814a", frog: "#6cbf4f",
    duck: "#f39c34", cat: "#e8b04b", camel: "#d4a86a", goat: "#e9e2d0", octopus: "#c96bc0", spider: "#4a3f52", ostrich: "#e7a4a0",
    kangaroo: "#c98a55", elephant: "#9aa0a8", deer: "#b5774a", lizard: "#7ac36a", crab: "#e0573f", rabbit: "#eadfd2", robot: "#8fa3b8",
    bone: "#efe9dc", dog: "#c08a52", snail: "#d9a066", cow: "#f4f1ea", pig: "#f4a6b0", seal: "#7f8c99", dragon: "#4fae6a",
    sloth: "#9a8268", armadillo: "#b39a7a", wolf: "#8d8f94", gator: "#5f8f4a", giraffe: "#e9b949", snake: "#7cb342", owl: "#a7835a",
    fish: "#f08a3c", shark: "#8aa0b2", sheep: "#f2efe8", lion: "#d9a441", peacock: "#2e86ab", beaver: "#8b5a2b", squirrel: "#b56a2f",
    bug: "#4a3530", monkey: "#8a5a3a", ghost: "#eef2ff", turtle: "#6a9f4a", red: "#e04a3f", gold: "#f2b631", rubber: "#3a3a3a",
};

// ---- artLegs.js
// Patchwork Derby legs. Each leg is drawn from its hip (0,0) down to the ground at about y = L, posed by its own step phase
// ph, so a front and back leg with different strides drift in and out of step and the body rocks between them.
// Each returns { s: svg, foot: [x, y] or null (where shoes go), h: hip height this moment }.

const S = Math.sin, Co = Math.cos;
// hip height: steady, the physics gives the bounce (a drawn bob would pump the body into hops)
const hipH = (L) => L * 0.93;
// a step: the foot is down sweeping back steadily for 65% of it (so the other leg is often down too), then lifts and swings
// forward. Gives [x from 1 front to -1 back, lift 0 to 1].
const DUTY = 0.8;
const footStep = (ph) => {
    const p = (((ph / (Math.PI * 2)) % 1) + 1) % 1;
    if (p < DUTY) return [1 - (2 * p) / DUTY, 0];
    const q = (p - DUTY) / (1 - DUTY);
    return [-Co(Math.PI * q), S(Math.PI * q)];
};

// feet, drawn at the foot point
const FEET = {
    hoof: (x, y, c) => pa(`M${f(x - 3.5)} ${f(y - 4)}L${f(x + 3.5)} ${f(y - 4)}L${f(x + 4.5)} ${f(y + 0.5)}L${f(x - 4)} ${f(y + 0.5)}Z`, "#3b2a20"),
    paw: (x, y, c) => el(x + 1.5, y - 1.8, 4.5, 2.6, c),
    pad: (x, y, c) => el(x + 1, y - 1.6, 6, 2.4, shade(c, -0.1)),
    toes: (x, y, c) => ink(`M${f(x)} ${f(y - 2)}l6 2M${f(x)} ${f(y - 2)}l1 2.4M${f(x)} ${f(y - 2)}l-4 2`, 2.2, c) + ink(`M${f(x)} ${f(y - 2)}l6 2M${f(x)} ${f(y - 2)}l1 2.4M${f(x)} ${f(y - 2)}l-4 2`, 0.8),
    big: (x, y, c) => pa(`M${f(x - 3)} ${f(y - 3)}Q${f(x + 2)} ${f(y - 4)} ${f(x + 11)} ${f(y - 1)}L${f(x + 11)} ${f(y + 0.5)}L${f(x - 3)} ${f(y + 0.5)}Z`, c),
    flipper: (x, y, c) => pa(`M${f(x - 2)} ${f(y - 3)}L${f(x + 11)} ${f(y - 1)}Q${f(x + 12)} ${f(y + 1)} ${f(x + 9)} ${f(y + 1)}L${f(x - 4)} ${f(y + 0.5)}Z`, c) + ink(`M${f(x + 1)} ${f(y - 2)}l3 2.6M${f(x + 5)} ${f(y - 1.6)}l2 2.4`, 0.9),
    robot: (x, y, c) => re(x - 4, y - 3.5, 10, 4, 1, shade(c, -0.2)),
    knob: (x, y, c) => ci(x, y - 2, 2.8, c),
    nails: (x, y, c) => re(x - 6.5, y - 4, 13, 4.5, 2, c) + [-4, 0, 4].map((d) => el(x + d, y - 1, 1.4, 1.2, "#f3ead8")).join(""),
    sucker: (x, y, c) => ci(x, y, 2.4, shade(c, 0.3)),
    point: (x, y, c) => pa(`M${f(x - 2.5)} ${f(y - 4)}L${f(x + 2.5)} ${f(y - 4)}L${f(x + 0.5)} ${f(y + 0.5)}Z`, c),
    web: (x, y, c) => pa(`M${f(x)} ${f(y - 2.5)}L${f(x + 8)} ${f(y)}L${f(x + 2)} ${f(y + 0.6)}L${f(x - 4)} ${f(y)}Z`, c),
};

// an ordinary leg with j joints (0 stiff, 1 a knee, 2 or 3 folding every which way)
function stepper(L, ph, c, o) {
    const h = hipH(L, ph, o.bob ?? 0.05);
    const [sx, sl] = footStep(ph);
    const lift = sl * L * (o.lift ?? 0.22);
    const fx = sx * L * (o.stride ?? 0.45);
    const fy = h - lift;
    const u = o.u ?? 0.5;
    const j = o.j ?? 1;
    let pts;
    if (j === 0) pts = [[0, 0], [fx, fy - 1]];
    else if (j === 1) pts = [[0, 0], knee(L * u * 1.05, L * (1 - u) * 1.05, fx, fy, o.dir ?? 1), [fx, fy - 1]];
    else {
        const d = Math.max(1, Math.hypot(fx, fy)), nx = -fy / d, ny = fx / d, slack = Math.max(0, L * 1.1 - d);
        pts = [[0, 0]];
        for (let i = 1; i <= j; i++) { const k = i / (j + 1), off = (i % 2 ? 1 : -1) * (o.dir ?? 1) * (2.5 + Math.sqrt(slack * L) * 0.4 + S(ph * (1.3 + i * 0.8) + i * 2.1) * (2 + i * 1.2)); pts.push([fx * k + nx * off, fy * k + ny * off]); }
        pts.push([fx, fy - 1]);
    }
    const w1 = o.w1 ?? 6, w2 = o.w2 ?? 4;
    let s = "";
    for (let i = 0; i < pts.length - 1; i++) { const w = w1 + ((w2 - w1) * i) / Math.max(1, pts.length - 2); s += ln(`M${f(pts[i][0])} ${f(pts[i][1])}L${f(pts[i + 1][0])} ${f(pts[i + 1][1])}`, w, c); }
    for (let i = 1; i < pts.length - 1; i++) if (o.knob || j > 1) s += ci(pts[i][0], pts[i][1], w2 * 0.7, shade(c, -0.12));
    const k = pts[1];
    if (o.spots && j > 0) s += ci((k[0] * 2) / 3, (k[1] * 2) / 3, 1.3, shade(c, -0.45), NO) + ci(k[0] / 3, k[1] / 3 + 1, 1.1, shade(c, -0.45), NO);
    if (o.top) s += o.top(k);
    s += (FEET[o.foot] || FEET.hoof)(fx, fy, o.fc || c);
    return { s, foot: [fx, fy], h };
}
// a straight pole that swings from the hip
function pole(L, ph, c, o) {
    const h = hipH(L, ph, 0.03), [sx, sl] = footStep(ph);
    const fx = sx * L * (o.stride ?? 0.4);
    const fy = h - sl * L * 0.12;
    let s = ln(`M0 0L${f(fx)} ${f(fy)}`, o.w ?? 4, c);
    if (o.beads) for (let i = 1; i <= 3; i++) s += el((fx * i) / 4, (fy * i) / 4, (o.w ?? 4) * 0.75, 2.2, shade(c, 0.1));
    if (o.rest) s += ln(`M${f(fx * 0.55)} ${f(fy * 0.55)}l5 0`, 2.5, c);
    s += (FEET[o.foot] || FEET.knob)(fx, fy + 1.5, shade(c, -0.15));
    return { s, foot: o.footed ? [fx, fy] : null, tip: [fx, fy + 1.5], h };
}
// a wavy floppy limb (tentacle, pool noodle)
function wiggle(L, ph, c, o) {
    const h = L * 0.9, [sx, sl] = footStep(ph);
    const pts = [];
    for (let i = 0; i <= 8; i++) { const k = i / 8; pts.push([S(ph + k * 3) * 6 * k + sx * L * 0.3 * k, k * (h - sl * L * 0.15)]); }
    const d = "M" + pts.map((p) => f(p[0]) + " " + f(p[1])).join("L");
    let s = ln(d, o.w ?? 6, c);
    if (o.dots) for (let i = 3; i <= 7; i += 2) s += ci(pts[i][0] + 2, pts[i][1], 1.2, shade(c, 0.35), NO);
    const e = pts[8];
    s += (FEET[o.foot] || FEET.sucker)(e[0], e[1], c);
    return { s, foot: null, tip: e, h };
}
// a wheel on a fork: spins with distance
function wheel(L, ph, c, o) {
    const r = L * (o.r ?? 0.42);
    const hub = L - r;
    let s = ln(`M0 0L${f(-2)} ${f(hub)}`, 3, o.fork || C.metal) + ln(`M0 0L${f(2)} ${f(hub)}`, 3, o.fork || C.metal);
    s += ci(0, hub, r, o.tyre || C.rubber) + ci(0, hub, r - (o.thick ?? 2.5), o.rim || "#d9dee3");
    const sp = o.spokes ?? 6;
    for (let i = 0; i < sp; i++) { const a = ph * 1.6 + (i * Math.PI * 2) / sp; s += ink(`M0 ${f(hub)}l${f(Co(a) * (r - 2.5))} ${f(S(a) * (r - 2.5))}`, 1, "#6b7480"); }
    s += ci(0, hub, 1.8, INK, NO);
    return { s, foot: null, h: L };
}

const LEGS = {
    nag: (L, ph, c = C.nag, j) => stepper(L, ph, c, { j, w1: 6, w2: 3.6, knob: 1, bob: 0.08 }),
    race: (L, ph, c = C.horse, j) => stepper(L, ph, c, { j, w1: 7.5, w2: 4.2, stride: 0.55 }),
    pony: (L, ph, c = C.pony, j) => stepper(L, ph, c, { j, w1: 7.5, w2: 6, stride: 0.4, top: (k) => "" }),
    bow: (L, ph, c = C.horse) => {
        const h = hipH(L, ph, 0.08), [sx, sl] = footStep(ph), fx = sx * L * 0.4, fy = h - sl * L * 0.15;
        return { s: ln(`M0 0Q${f(fx * 0.5 + L * 0.42)} ${f(fy * 0.5)} ${f(fx)} ${f(fy - 1)}`, 5.5, c) + FEET.hoof(fx, fy, c), foot: [fx, fy], h };
    },
    arc: (L, ph, c = C.wood) => {
        // a half-circle from hip to ground that rolls forward on its curve
        const a = S(ph) * 24, r = L / 2;
        return { s: g(ln(`M0 0A${f(r)} ${f(r)} 0 0 1 0 ${f(L)}`, 5.5, c) + ci(0, L, 2.2, shade(c, -0.25)), `rotate(${f(a)} 0 ${f(r)})`), foot: null, h: L * (0.95 + 0.05 * Math.abs(Co(ph))) };
    },
    chicken: (L, ph, c = C.duck, j) => stepper(L, ph, c, { j, w1: 3, w2: 2.6, dir: -1, foot: "toes", lift: 0.32, stride: 0.5, top: () => el(0, 2, 6, 5, "#fff6dc") }),
    pogo: (L, ph) => {
        const sq = L * (0.72 + 0.28 * Math.abs(S(ph)));
        let z = `M0 ${f(sq * 0.35)}`;
        for (let i = 1; i <= 6; i++) z += `L${i % 2 ? 4 : -4} ${f(sq * 0.35 + ((sq * 0.55) / 6) * i)}`;
        return { s: ln(`M0 0L0 ${f(sq * 0.35)}`, 3.5, C.metal) + ln(z, 2.2, "#e04a3f") + re(-3.5, sq * 0.9, 7, sq * 0.1 + 0.5, 2, C.rubber), foot: null, h: sq };
    },
    wheel: (L, ph) => wheel(L, ph, C.metal, { r: 0.45, spokes: 8 }),
    tread: (L, ph) => {
        const w = L * 1.0, hh = L * 0.42, y = L - hh;
        let s = ln(`M0 0L0 ${f(y + hh / 2)}`, 4, C.metal) + re(-w / 2, y, w, hh, hh / 2, "#3c3f44");
        for (let i = 0; i < 3; i++) s += ci(-w / 3 + (i * w) / 3, y + hh / 2, hh * 0.3, "#7d848c");
        for (let i = 0; i < 7; i++) { const x = ((((i / 7) * w + ph * 4) % w) + w) % w - w / 2; s += re(x - 0.8, L - 1.6, 1.6, 1.6, 0, "#20232a", NO); }
        return { s, foot: null, h: L };
    },
    frog: (L, ph, c = C.frog, j) => stepper(L, ph, c, { j, w1: 8, w2: 4.5, dir: -1, foot: "web", lift: 0.38, stride: 0.55, bob: 0.12 }),
    flipper: (L, ph, c = C.duck, j) => stepper(L, ph, c, { j, w1: 4.5, w2: 3.5, foot: "flipper", stride: 0.35, lift: 0.18 }),
    stilt: (L, ph) => pole(L, ph, C.wood, { w: 3.5, stride: 0.42, rest: 1 }),
    cart: (L, ph) => {
        const a = S(ph * 3) * 14;
        return { s: ln(`M0 0L0 ${f(L * 0.5)}`, 3, C.metal) + g(wheel(L * 0.5, ph * 2, C.metal, { r: 0.48, spokes: 3, thick: 2 }).s, `translate(0 ${f(L * 0.5)}) rotate(${f(a)})`), foot: null, h: L };
    },
    cheetah: (L, ph, c = C.cat, j) => stepper(L, ph, c, { j, w1: 7, w2: 4, foot: "paw", stride: 0.6, spots: 1 }),
    camel: (L, ph, c = C.camel, j) => stepper(L, ph, c, { j, w1: 5.5, w2: 3.6, foot: "pad", knob: 1, stride: 0.42 }),
    goat: (L, ph, c = C.goat, j) => stepper(L, ph, c, { j, w1: 5.5, w2: 3.6, foot: "hoof", stride: 0.38, lift: 0.3 }),
    tentacle: (L, ph, c = C.octopus) => wiggle(L, ph, c, { w: 7, dots: 1 }),
    skate: (L, ph, c = "#e8c3a0", j) => {
        const r = stepper(L, ph * 0.6, c, { j, w1: 5, w2: 4, stride: 0.3, lift: 0.08, foot: "none" });
        const [x, y] = r.foot;
        r.s += re(x - 4, y - 6, 9, 5, 1.5, "#e04a3f") + ci(x - 2, y - 0.2, 1.6, "#ffe066") + ci(x + 3.5, y - 0.2, 1.6, "#ffe066");
        r.foot = null;
        return r;
    },
    peg: (L, ph) => pole(L, ph, C.wood, { w: 5, stride: 0.3, foot: "knob" }),
    spider: (L, ph, c = C.spider) => {
        let s = "";
        for (let i = 0; i < 3; i++) {
            const p = ph + i * 2.1, fx = S(p) * L * 0.45 + (i - 1) * 6, fy = L * 0.95 - Math.max(0, Co(p)) * L * 0.25;
            const k = knee(L * 0.55, L * 0.55, fx, fy, 1);
            s += ln(`M0 0L${f(k[0])} ${f(k[1] - 4)}L${f(fx)} ${f(fy)}`, 2.2, i === 1 ? c : shade(c, -0.2));
        }
        return { s, foot: null, h: L * 0.95 };
    },
    ostrich: (L, ph, c = C.ostrich, j) => stepper(L, ph, c, { j, w1: 4, w2: 3, dir: -1, foot: "big", stride: 0.6, top: () => el(0, 3, 6, 6, "#3b3030") }),
    roo: (L, ph, c = C.kangaroo, j) => stepper(L, ph, c, { j, w1: 9.5, w2: 4.5, dir: -1, foot: "big", lift: 0.35, stride: 0.5, bob: 0.12 }),
    chair: (L, ph) => pole(L, ph, "#8a5a32", { w: 4.5, stride: 0.22, beads: 1, foot: "knob" }),
    elephant: (L, ph, c = C.elephant) => { const r = pole(L, ph, c, { w: 12, stride: 0.22, foot: "nails", footed: 1 }); r.foot = [r.foot[0], r.foot[1] + 1.5]; return r; },
    noodle: (L, ph) => wiggle(L, ph * 1.3, "#3fd0c9", { w: 7, foot: "none" }),
    deer: (L, ph, c = C.deer, j) => stepper(L, ph, c, { j, w1: 5, w2: 3, stride: 0.55, lift: 0.3 }),
    gecko: (L, ph, c = C.lizard, j) => stepper(L, ph, c, { j, w1: 5, w2: 4, foot: "web", stride: 0.5, u: 0.45 }),
    crab: (L, ph, c = C.crab, j) => stepper(L, ph, c, { j, w1: 5.5, w2: 4, foot: "point", knob: 1, stride: 0.35, u: 0.45 }),
    unicycle: (L, ph) => {
        const r = L * 0.36, w = S(ph * 0.7) * 8;
        return { s: g(ln(`M0 0L0 ${f(L - r)}`, 3, C.metal) + g(wheel(r * 2, ph * 1.3, C.metal, { r: 0.5, spokes: 8 }).s, `translate(0 ${f(L - 2 * r)})`), `rotate(${f(w)} 0 ${f(L)})`), foot: null, h: L };
    },
    bunny: (L, ph, c = C.rabbit, j) => stepper(L, ph, c, { j, w1: 7.5, w2: 5, dir: -1, foot: "big", fc: shade(C.rabbit, -0.08), lift: 0.35, bob: 0.12 }),
    mech: (L, ph, c = C.robot, j) => stepper(L, ph, c, { j, w1: 7, w2: 6, foot: "robot", knob: 1, stride: 0.45 }),
    bone: (L, ph, c = C.bone, j) => stepper(L, ph, c, { j, w1: 3, w2: 3, foot: "knob", knob: 1, top: (k) => ci(0, 0, 2.6, c) }),
};
FEET.none = () => "";

// ---- artParts.js
// Patchwork Derby body parts. Everything faces right. Bodies are centred on 0,0 and say where the hips (fh front, bh back),
// neck (nk), tail (tl) and gear (top) attach. Necks start at 0,0 and say where the head goes (e). Heads, tails, gear and
// shoes are drawn at their attach point. t is time in seconds, for spinning and flapping bits.

const D = { fh: [18, 7], bh: [-18, 7], nk: [24, -5], tl: [-28, -4], top: [0, -11] };
const B = (s, a = {}) => ({ ...D, ...a, s });
const spots = (pts, c, r = 2.6) => pts.map(([x, y, k = 1]) => el(x, y, r * k, r * 0.8 * k, c, NO)).join("");

const BODY = {
    nag: B(() => pa("M-27 -6Q-20 -12 0 -10Q22 -12 27 -4Q30 6 20 9Q0 16 -20 9Q-30 4 -27 -6Z", C.nag) + ink("M-8 -2q2 6 0 10M-2 -2q2 6 0 10M4 -2q2 6 0 9", 1, shade(C.nag, -0.3)) + spots([[14, -5]], shade(C.nag, -0.2), 3)),
    race: B(() => el(0, 0, 28, 11, C.horse) + el(-3, -5, 16, 3.5, shade(C.horse, 0.25), NO) + pa("M8 -10Q18 -12 26 -4L20 -9Z", shade(C.horse, -0.25), NO)),
    barrel: B(() => re(-26, -12, 52, 24, 10, C.wood) + ink("M-14 -11.5v23M14 -11.5v23", 3, "#6b6f75") + ink("M-24 -4h48M-24 4h48", 0.8, shade(C.wood, -0.3)) + el(-26, 0, 3, 11, shade(C.wood, -0.2))),
    sausage: B(() => re(-35, -9, 70, 18, 9, C.dog) + el(0, -4, 26, 3, shade(C.dog, 0.2), NO), { fh: [26, 5], bh: [-26, 5], nk: [32, -4], tl: [-34, -3], top: [0, -9] }),
    shell: B(() => el(0, 6, 28, 6, "#c7b29a") + ci(-4, -6, 15, C.snail) + ink("M-4 -6m-11 0a11 11 0 1 1 11 11a7 7 0 1 1 -7 -7a3.5 3.5 0 1 1 3.5 3.5", 1.6, shade(C.snail, -0.35)), { nk: [24, 2], top: [-4, -21], tl: [-27, 6] }),
    balloon: B((t) => el(0, -4, 22, 18, "#ff6b8b") + el(-8, -12, 6, 4, "#ffd0da", NO) + pa("M-2 14l2 -3l2 3z", "#ff6b8b"), { fh: [10, 12], bh: [-10, 12], nk: [18, -8], tl: [-21, -2], top: [0, -22] }),
    cow: B(() => el(0, 0, 28, 12, C.cow) + spots([[-12, -3, 2.2], [6, 2, 1.8], [16, -6, 1.2]], "#2b2b2b", 3.2) + el(4, 11, 5, 3, "#f4a6b0")),
    pig: B(() => el(0, 0, 27, 14, C.pig) + el(-4, -6, 14, 4, shade(C.pig, 0.3), NO), { fh: [17, 9], bh: [-17, 9] }),
    seal: B(() => pa("M-30 2Q-24 -12 4 -12Q26 -12 28 0Q26 10 4 11Q-20 12 -30 2Z", C.seal) + el(2, -6, 14, 3, shade(C.seal, 0.25), NO)),
    cheetah: B(() => el(0, 0, 28, 10, C.cat) + spots([[-16, -3], [-8, 2], [-2, -5], [6, 1], [12, -4], [18, 2], [-20, 3]], "#5a3a1a", 1.6) + el(2, 7, 18, 3, "#fbe7b7", NO)),
    tub: B(() => pa("M-28 -8H28Q28 12 14 12H-14Q-28 12 -28 -8Z", "#f4f6f8") + re(-30, -11, 60, 4, 2, "#dfe5ea") + ln("M22 -11v-6h-5", 2, C.metal) + el(-6, -10, 18, 2, "#7fd8ff", NO), { top: [0, -12] }),
    bin: B(() => re(-22, -14, 44, 26, 4, C.metal) + ink("M-14 -12v22M-5 -12v22M4 -12v22M13 -12v22", 1, shade(C.metal, -0.25)) + re(-24, -17, 48, 5, 2, shade(C.metal, -0.1)) + re(-4, -20, 8, 3, 1, shade(C.metal, -0.2)), { fh: [14, 10], bh: [-14, 10], nk: [20, -8], tl: [-22, -4], top: [0, -20] }),
    hump: B(() => pa("M-27 2Q-28 -10 -14 -10Q-8 -26 2 -14Q12 -14 24 -7Q30 2 20 9Q0 15 -20 9Q-28 6 -27 2Z", C.camel) + el(-6, -14, 6, 3, shade(C.camel, 0.25), NO), { top: [-6, -19] }),
    armadillo: B(() => pa("M-27 8Q-27 -14 0 -14Q27 -14 27 8Z", C.armadillo) + ink("M-15 7Q-16 -9 -8 -12.5M-5 7Q-5 -11 0 -14M5 7Q5 -11 0 -14M15 7Q16 -9 8 -12.5", 1.3, shade(C.armadillo, -0.35)), { top: [0, -14] }),
    sloth: B(() => el(0, 0, 27, 12, C.sloth) + ink("M-20 -6l3 3M-12 -9l3 3M-4 -10l3 3M4 -10l3 3M12 -8l3 3M18 -4l3 3", 1.2, shade(C.sloth, -0.3)) + el(6, 6, 10, 4, shade(C.sloth, 0.25), NO)),
    dragon: B((t) => el(0, 0, 28, 12, C.dragon) + pa("M-20 6Q0 16 20 6Q0 10 -20 6Z", "#f2d16b") + pa(`M-6 -10Q-14 ${f(-28 - 4 * Math.sin(t * 6))} -22 -20Q-14 -18 -10 -12Z`, shade(C.dragon, -0.2)) + ink("M-12 3v4M-4 4v5M4 4v5M12 3v4", 0.8, "#c9a240"), { top: [6, -12] }),
    sofa: B(() => re(-28, -6, 56, 16, 4, "#c0504d") + re(-30, -16, 10, 26, 4, shade("#c0504d", -0.12)) + re(20, -16, 10, 26, 4, shade("#c0504d", -0.12)) + re(-22, -18, 44, 13, 4, shade("#c0504d", 0.1)) + ink("M0 -17v11", 1.2, shade("#c0504d", -0.35)), { nk: [28, -10], top: [0, -18], tl: [-30, -6] }),
    bread: B(() => pa("M-26 8Q-30 -10 -16 -12Q-8 -18 0 -12Q8 -18 16 -12Q30 -10 26 8Z", "#d9a05b") + ink("M-12 -8l4 -3M-2 -9l4 -3M8 -8l4 -3", 1.4, "#b3743a") + el(0, 3, 20, 5, "#f3d7a5", NO)),
    robot: B((t) => re(-26, -12, 52, 22, 3, C.robot) + [-20, 20].map((x) => ci(x, -7, 1.3, shade(C.robot, -0.35), NO) + ci(x, 5, 1.3, shade(C.robot, -0.35), NO)).join("") + re(-10, -7, 20, 8, 2, "#2c3e50") + ci(-5, -3, 2, Math.sin(t * 4) > 0 ? "#ff5d5d" : "#5d1f1f", NO) + ci(1, -3, 2, "#7bd389", NO) + ci(7, -3, 2, "#ffe066", NO)),
    wolf: B(() => el(0, 0, 28, 11, C.wolf) + el(2, 6, 18, 4, shade(C.wolf, 0.35), NO) + ink("M-22 -8l-2 -3M-14 -10l-1 -3M-6 -11l0 -3", 1.4, shade(C.wolf, -0.3))),
    gator: B(() => re(-32, -9, 64, 18, 8, C.gator) + [-22, -14, -6, 2, 10, 18].map((x) => pa(`M${x} -9l3 -4l3 4z`, shade(C.gator, -0.2))).join("") + el(0, 6, 24, 3, "#c8d98a", NO), { fh: [22, 6], bh: [-22, 6], nk: [30, -3], tl: [-32, -2] }),
};

const N = (e, s) => ({ e, s });
const NECK = {
    nag: N([12, -8], () => ln("M0 0Q6 -10 12 -8", 9, C.nag)),
    race: N([10, -18], () => ln("M0 0L10 -18", 10, C.horse) + ink("M-2 -4L5 -19", 2.5, "#3b2a20")),
    giraffe: N([12, -40], () => ln("M0 0Q4 -22 12 -40", 7, C.giraffe) + [[2, -8], [5, -18], [8, -28], [11, -36]].map(([x, y]) => el(x, y, 2, 1.6, "#9a5b26", NO)).join("")),
    swan: N([10, -26], () => ln("M0 0C14 -6 -8 -18 10 -26", 5, "#fbfbfb")),
    spring: N([6, -20], () => { let d = "M0 0"; for (let i = 1; i <= 7; i++) d += `L${i % 2 ? 5 : -3} ${f((-20 * i) / 7)}`; return ln(d + "L6 -20", 2.2, C.metal); }),
    stub: N([5, -6], () => ln("M0 0L5 -6", 11, C.pig)),
    snake: N([12, -22], () => ln("M0 0C10 -4 -4 -12 6 -16S10 -20 12 -22", 6, C.snake) + ink("M3 -3l2 1M3 -11l2 1M8 -18l2 1", 1, "#4e7a1f")),
    periscope: N([8, -30], () => ln("M0 0L0 -30L8 -30", 5, "#7d848c") + re(4, -34, 7, 8, 1, "#5f666e") + ci(10, -30, 2, "#9fe3ff")),
    ostrich: N([8, -28], () => ln("M0 0Q-2 -16 8 -28", 4, "#e7b7b0")),
    hose: N([14, -14], () => ln("M0 0C-8 -16 18 -24 14 -14", 4.5, "#3fae4f")),
    slinky: N([8, -22], () => { let s = ""; for (let i = 0; i < 8; i++) s += el((i * 8) / 7, -3 - (i * 19) / 7, 5, 2, "none", ` stroke="${["#ff5d5d", "#ffb627", "#7bd389", "#60a5fa"][i % 4]}" stroke-width="1.8"`); return s; }),
    turtle: N([7, -10], () => ln("M0 0L7 -10", 9, C.turtle) + ink("M1 -4h5M3 -7h4", 1, shade(C.turtle, -0.3))),
    accordion: N([10, -16], () => pa("M-4 2L4 -4L2 -8L10 -12L8 -16L14 -18L12 -12L8 -10L10 -6L4 -2L6 2Z", "#c0392b") + ink("M0 -1l6 -2M3 -7l6 -2M7 -12l5 -2", 0.8, "#f3d27a")),
};

// heads: the neck meets them around 0,0
const HEAD = {
    nag: () => pa("M-4 -4Q2 -10 10 -6L20 2Q22 6 18 7L6 6Q-2 6 -4 0Z", C.nag) + sadEye(6, -3) + pa("M2 -8l-1 -6l4 4z", C.nag) + ci(18, 4, 0.8, INK, NO),
    horse: () => pa("M-4 -5Q2 -12 10 -8L21 0Q24 5 19 7L6 6Q-3 6 -4 0Z", C.horse) + eye(6, -4) + pa("M1 -9l0 -7l5 5z", C.horse) + ci(19, 3, 0.9, INK, NO) + pa("M-5 -6Q-2 -12 4 -10L0 -4Z", "#3b2a20"),
    donkey: () => pa("M-4 -4Q2 -10 10 -6L19 1Q21 6 17 7L5 6Q-3 6 -4 0Z", "#8f8a86") + el(16, 4, 5, 3.5, "#d8d2cc") + eye(6, -3) + pa("M0 -8Q-4 -22 2 -22Q5 -16 4 -8Z", "#8f8a86") + pa("M4 -8Q6 -22 11 -20Q10 -13 7 -7Z", "#8f8a86"),
    goldfish: (t) => ci(6, -4, 10, "#bfe9ff", ' fill-opacity="0.75"') + pa(`M${f(2 + Math.sin(t * 3) * 2)} -4q4 -4 8 0q-4 4 -8 0zl-3 -3v6z`, C.fish) + ci(8 + Math.sin(t * 3) * 2, -5, 0.8, INK, NO) + el(6, 5, 7, 1.5, "#9fd6f0", NO),
    owl: () => el(6, -4, 10, 9, C.owl) + ci(2, -5, 3.5, "#fff") + ci(10, -5, 3.5, "#fff") + ci(2.5, -5, 1.6, INK, NO) + ci(10.5, -5, 1.6, INK, NO) + pa("M5 -2l1.5 3l1.5 -3z", "#f2b631") + pa("M-2 -11l2 -4l3 3zM14 -11l-2 -4l-3 3z", C.owl),
    dog: () => el(6, -3, 9, 8, C.dog) + el(15, 0, 6, 4, shade(C.dog, 0.25)) + ci(20, -1, 1.6, INK, NO) + eye(8, -5) + pa("M-2 -8Q-6 0 -1 4Q1 -2 2 -8Z", shade(C.dog, -0.3)) + pa("M14 4q2 5 4 0z", "#ff8fa0"),
    cat: () => el(6, -3, 9, 8, C.cat) + pa("M0 -9l1 -7l5 5zM9 -10l4 -6l1 7z", C.cat) + eye(4, -4, 1.8) + eye(10, -4, 1.8) + pa("M8 0l1.5 1.5l1.5 -1.5z", "#ff8fa0") + ink("M10 1l8 -1M10 2l8 2", 0.7),
    shark: () => pa("M-4 -6Q8 -12 24 0Q12 6 -4 4Z", C.shark) + pa("M2 -9L6 -18L10 -9Z", C.shark) + eye(10, -3, 1.8) + pa("M8 2l2 2l2 -2l2 2l2 -2", "none", ` stroke="#fff" stroke-width="1"`) + el(8, 3, 9, 1.6, "#e6edf2", NO),
    rooster: () => el(5, -4, 8, 8, "#f6efe2") + pa("M0 -11q2 -6 4 -1q2 -6 4 -1q3 -5 4 1z", C.red) + pa("M12 -4l7 2l-7 2z", "#f2b631") + pa("M10 1q2 6 4 1z", C.red) + eye(7, -5, 1.8),
    bull: () => pa("M-4 -6Q4 -12 12 -7L20 0Q22 6 16 7L4 6Q-3 5 -4 0Z", "#5a3a2a") + el(17, 3, 5, 4, "#c99a86") + eye(7, -4) + pa("M2 -9Q-4 -18 -8 -16Q-4 -12 0 -7Z", "#f3ead8") + pa("M9 -9Q12 -18 17 -17Q14 -12 11 -7Z", "#f3ead8") + ci(17, 6, 2, "none", ` stroke="#f2b631" stroke-width="1.2"`),
    duck: () => ci(5, -4, 8, "#fbfbfb") + pa("M11 -3Q20 -4 22 0Q18 3 11 1Z", C.duck) + eye(6, -6, 1.8),
    unicorn: () => pa("M-4 -5Q2 -12 10 -8L21 0Q24 5 19 7L6 6Q-3 6 -4 0Z", "#fbf7ff") + eye(6, -4) + pa("M7 -9L14 -24L10 -8Z", "#ffd34d") + ink("M8 -11l4 -1M9 -15l3 -1M10 -19l2 -1", 0.8, "#c9952a") + pa("M-6 -6Q-4 -14 4 -11L0 -3Z", "#c39bff") + pa("M-8 -1Q-8 -8 -2 -7L-2 2Z", "#7fd8ff"),
    bucket: () => pa("M-4 -12H16L13 6H-1Z", "#9aa3ad") + ink("M-3 -6h18", 1.2, "#6b7480") + ink("M-4 -12Q6 -22 16 -12", 1.2) + pa("M14 -2q4 1 6 4", "none", ` stroke="${INK}" stroke-width="1"`),
    sheep: () => [[0, -8], [6, -11], [12, -8], [2, -2], [12, -2]].map(([x, y]) => ci(x, y, 5, "#fbf9f4")).join("") + el(12, -2, 6, 5, "#3a3330") + eye(12, -4, 1.6) + el(4, -2, 4, 2, "#3a3330"),
    frog: () => el(8, -1, 12, 7, C.frog) + ci(3, -7, 4, C.frog) + ci(13, -7, 4, C.frog) + eye(3, -8, 2.4) + eye(13, -8, 2.4) + ink("M2 1Q9 5 18 1", 1.2),
    lion: () => ci(5, -3, 13, "#a8622a") + ci(7, -3, 9, C.lion) + eye(5, -5, 1.8) + eye(11, -5, 1.8) + el(12, 1, 3, 2, "#5a3a1a") + ink("M10 4q2 2 4 0", 1),
    robot: (t) => re(-2, -14, 20, 16, 3, C.robot) + re(1, -10, 14, 6, 2, "#2c3e50") + re(3 + (Math.sin(t * 2) + 1) * 4, -9, 3, 4, 1, "#ff5d5d", NO) + ink("M8 -14v-5", 1.4) + ci(8, -20, 1.8, "#ffe066"),
    skull: () => pa("M-2 -6Q-2 -16 8 -16Q18 -16 18 -6Q18 0 14 1V5H2V1Q-2 0 -2 -6Z", C.bone) + ci(4, -7, 2.8, INK, NO) + ci(12, -7, 2.8, INK, NO) + ink("M6 2v3M10 2v3", 1),
    pumpkin: () => el(7, -5, 11, 9, "#f08a2c") + ink("M7 -14v18M1 -13q-3 8 0 17M13 -13q3 8 0 17", 1, "#b85c14") + ln("M7 -14l2 -4", 2.5, "#5a7a2a") + pa("M2 -7l2 -3l2 3zM9 -7l2 -3l2 3zM3 -1q4 3 9 0l-2 2l-2 -1.5l-2 1.5z", "#ffe066"),
    dragon: (t) => pa("M-4 -6Q4 -13 12 -8L24 -2Q26 4 20 5L4 6Q-4 5 -4 0Z", C.dragon) + eye(8, -5) + pa("M2 -10l-4 -8l7 4zM8 -11l1 -8l4 6z", "#f2d16b") + ci(22, 1, 0.9, INK, NO) + (Math.sin(t * 2) > 0.7 ? pa("M25 2q8 -4 12 2q-6 0 -12 2z", "#ffb627") : ""),
};

// tails point left from 0,0
const TAIL = {
    nag: () => ln("M0 0Q-6 4 -8 14", 3, shade(C.nag, -0.2)),
    horse: (t) => pa(`M0 -2Q-12 -4 ${f(-14 + Math.sin(t * 5) * 2)} 16Q-8 10 -6 4Q-3 2 0 2Z`, "#3b2a20"),
    prop: (t) => { const k = Math.cos(t * 30); return ln("M0 0L-8 0", 3, C.metal) + el(-9, -11 * 0, 2.2, 13 * Math.abs(k) + 1.5, "#e04a3f") + ci(-9, 0, 2, "#ffe066"); },
    rocket: (t) => pa(`M-18 -3L${f(-26 - Math.abs(Math.sin(t * 25)) * 5)} 0L-18 3Z`, "#ffb627") + re(-18, -5, 16, 10, 4, "#f4f6f8") + pa("M-2 -5Q5 0 -2 5Z", C.red) + pa("M-16 -5l-4 -5l6 2zM-16 5l-4 5l6 -2z", C.red) + ci(-8, 0, 2, "#7fd8ff"),
    roo: () => pa("M0 -3Q-18 0 -26 10Q-14 8 0 4Z", C.kangaroo),
    peacock: (t) => { let s = ""; for (let i = 0; i < 7; i++) { const a = (-160 + i * 22 + Math.sin(t * 2) * 3) * (Math.PI / 180), x = Math.cos(a) * 26, y = Math.sin(a) * 26 - 2; s += ln(`M0 0L${f(x)} ${f(y)}`, 2.5, "#3fbf9b") + ci(x, y, 4, C.peacock) + ci(x, y, 1.8, "#ffd34d", NO); } return s; },
    rudder: () => ln("M0 0L-6 0", 3, C.wood) + pa("M-6 -6H-14Q-20 4 -10 14H-6Z", C.wood),
    fish: (t) => pa(`M0 -3Q-10 -2 -12 0L${f(-20)} ${f(-8 + Math.sin(t * 6) * 2)}L-18 0L${f(-20)} ${f(8 + Math.sin(t * 6) * 2)}L-12 1Q-10 3 0 3Z`, C.fish),
    beaver: () => el(-12, 4, 11, 5, "#5a3a20") + ink("M-18 2l12 0M-18 6l12 0M-14 -1v10M-10 -1v10", 0.6, "#3a2410"),
    lizard: (t) => ln(`M0 0Q-10 4 -16 2T${f(-26)} ${f(Math.sin(t * 4) * 3)}`, 4, C.lizard),
    squirrel: () => pa("M0 0Q-16 2 -16 -14Q-16 -26 -4 -24Q-12 -16 -6 -10Q-2 -6 0 -3Z", C.squirrel),
    cat: (t) => ln(`M0 0Q-10 0 -12 -10T${f(-10 + Math.sin(t * 3) * 3)} -22`, 3.5, C.cat),
    motor: (t) => re(-14, -10, 12, 10, 2, "#2c3e50") + ln("M-8 0v14", 3, C.metal) + el(-8, 16, 5 * Math.abs(Math.cos(t * 30)) + 1, 2, C.metal),
    pig: () => ink("M0 0c-4 0 -5 -4 -2 -5c3 -1 3 4 -1 5c-4 1 -6 -2 -5 -4", 2.4, shade(C.pig, -0.1)),
    dragon: () => pa("M0 -3Q-14 -2 -24 6L-30 4L-26 12L-20 9Q-10 4 0 3Z", C.dragon) + pa("M-6 -3l-2 -4l-2 4zM-13 -1l-2 -4l-2 4z", "#f2d16b"),
    scorpion: () => ln("M0 0Q-10 -2 -12 -12Q-12 -22 -2 -22", 4, C.bug) + pa("M-2 -25l6 3l-6 2z", "#c0392b"),
    broom: () => ln("M0 0L-12 2", 2.5, C.wood) + pa("M-12 -3L-26 -6L-26 12L-12 6Z", "#e3c06a") + ink("M-14 -2l-10 -2M-14 2l-11 1M-14 5l-10 4", 0.7, "#b38f3a"),
    fan: (t) => ln("M0 0L-8 0", 3, "#5f666e") + ci(-14, 0, 7, "none", ` stroke="${INK}" stroke-width="1.2"`) + el(-14, 0, 6 * Math.abs(Math.cos(t * 20)) + 0.5, 6, "#bfe9ff"),
};

// gear sits on the back at 0,0
const GEAR = {
    none: () => "",
    saddle: () => pa("M-12 0Q-12 -6 -6 -5Q0 -2 6 -5Q12 -6 12 0Z", "#6b3f1f") + ln("M0 0v8", 1.6, "#3b2a20"),
    wings: (t) => { const a = Math.sin(t * 10) * 18; return g(pa("M0 0Q-6 -22 -24 -24Q-20 -16 -22 -12Q-16 -12 -18 -6Q-10 -6 0 0Z", "#fbfbfb") + ink("M-6 -6l-10 -10M-4 -3l-12 -3", 0.8, "#c9ccd6"), `rotate(${f(a)})`); },
    monkey: (t) => el(0, -8, 5, 7, C.monkey) + ci(2, -18, 5, C.monkey) + el(3, -17, 3.5, 3, "#d9b48f") + ci(4, -19, 0.8, INK, NO) + ci(-3, -21, 1.8, C.monkey) + re(-4, -26, 10, 4, 1, "#e04a3f") + ln(`M4 -10L${f(14 + Math.sin(t * 8) * 4)} -18`, 1.4, "#3b2a20"),
    sail: (t) => ln("M0 0V-30", 2, C.wood) + pa(`M1 -29Q${f(16 + Math.sin(t * 2) * 2)} -16 1 -3Z`, "#fbf6e8"),
    anvil: () => pa("M-10 0H10L6 -4H12Q12 -10 6 -10H-14Q-10 -8 -6 -4H-6Z", "#5f666e"),
    umbrella: () => ln("M0 0V-24", 1.6, INK) + pa("M-16 -22Q0 -38 16 -22Q12 -25 8 -22Q4 -25 0 -22Q-4 -25 -8 -22Q-12 -25 -16 -22Z", "#e04a3f"),
    jetpack: (t) => re(-12, -14, 9, 14, 3, C.metal) + re(-2, -14, 9, 14, 3, C.metal) + pa(`M-11 0l3.5 ${f(5 + Math.sin(t * 20) * 2)}l3.5 -5zM-1 0l3.5 ${f(5 + Math.cos(t * 20) * 2)}l3.5 -5z`, "#ffb627"),
    snacks: () => re(-9, -14, 18, 14, 4, "#3f88c5") + re(-6, -8, 12, 6, 2, shade("#3f88c5", -0.15)) + el(4, -15, 3, 2, "#f2b631"),
    hive: (t) => pa("M-8 0Q-12 -10 0 -18Q12 -10 8 0Z", "#f2c94c") + ink("M-9 -5h18M-7 -10h14", 0.9, "#b38f3a") + ci(0, -3, 1.6, INK, NO) + ci(6 + Math.sin(t * 9) * 4, -20 + Math.cos(t * 7) * 3, 1.4, "#ffe066"),
    wrap: () => re(-14, -5, 28, 6, 2, "#e8f6ff", ' fill-opacity="0.85"') + [-10, -5, 0, 5, 10].map((x) => ci(x, -2, 1.6, "#ffffff", ` stroke="#9fc9e0" stroke-width="0.7"`)).join(""),
    duck: () => el(0, -5, 7, 5, "#ffe066") + ci(4, -11, 4, "#ffe066") + pa("M7 -11l4 1l-4 1z", C.duck) + ci(5, -12, 0.8, INK, NO),
    disco: (t) => ln("M0 0V-6", 1.2, INK) + ci(0, -12, 7, "#c9d2dc") + ink("M-7 -12h14M0 -19v14M-5 -17l10 10M5 -17l-10 10", 0.5, "#8a96a3") + ci(-2 + Math.sin(t * 5) * 2, -14, 1.5, "#fff", NO),
    chute: () => re(-8, -12, 16, 12, 3, "#5a7a3a") + pa("M-8 -12q8 -6 16 0", "#e04a3f") + ink("M-4 -6h8", 1, "#3a5226"),
    magnet: () => pa("M-10 0V-10Q-10 -20 0 -20Q10 -20 10 -10V0H5V-10Q5 -15 0 -15Q-5 -15 -5 -10V0Z", C.red) + re(-10, -3, 5, 3, 0, "#d9dee3") + re(5, -3, 5, 3, 0, "#d9dee3"),
    radio: (t) => re(-12, -12, 24, 12, 2, "#2c3e50") + ci(-6, -6, 3.5 + Math.sin(t * 12) * 0.5, "#7d848c") + ci(6, -6, 3.5 + Math.sin(t * 12) * 0.5, "#7d848c") + ink("M-8 -12q8 -6 16 0", 1.4) + ink(`M14 -14q3 3 0 6M17 -16q4 5 0 10`, 0.9, "#ffd34d"),
    ghost: (t) => pa(`M-8 0V-14Q-8 -24 0 -24Q8 -24 8 -14V0L5 ${f(-3 + Math.sin(t * 6))}L2 0L-1 -3L-4 0L-7 -3Z`, C.ghost, ' fill-opacity="0.85"') + ci(-3, -15, 1.4, INK, NO) + ci(3, -15, 1.4, INK, NO),
    balloons: (t) => [["#ff6b8b", -6, -32], ["#60a5fa", 4, -36], ["#ffe066", 10, -28]].map(([c, x, y]) => ink(`M0 0Q${x / 2} ${y / 2} ${x} ${y + 7}`, 0.7) + el(x + Math.sin(t * 2 + x) * 1.5, y, 5, 6.5, c)).join(""),
};

// shoes go on the foot point of legs that have feet
const SHOE = {
    none: () => "",
    shoe: (x, y) => ink(`M${f(x - 3.5)} ${f(y + 0.5)}Q${f(x + 0.5)} ${f(y + 3)} ${f(x + 4.5)} ${f(y + 0.5)}`, 2, "#9aa3ad"),
    cleats: (x, y) => re(x - 4, y - 4.5, 10, 5, 2, "#1f2a36") + [-2, 1.5, 4.5].map((d) => re(x + d - 0.6, y + 0.4, 1.2, 1.4, 0, "#1f2a36", NO)).join(""),
    sneakers: (x, y) => pa(`M${f(x - 4)} ${f(y - 5)}Q${f(x + 2)} ${f(y - 6)} ${f(x + 7)} ${f(y - 1)}V${f(y + 0.6)}H${f(x - 4)}Z`, "#fbfbfb") + ink(`M${f(x - 4)} ${f(y - 0.6)}H${f(x + 7)}`, 1.6, C.red),
    snowshoe: (x, y) => el(x + 1, y, 8, 2, "none", ` stroke="${C.wood}" stroke-width="1.6"`) + ink(`M${f(x - 5)} ${f(y)}h12`, 0.6),
    flipflop: (x, y) => re(x - 4, y - 0.4, 11, 1.8, 1, "#ff9fd0") + ink(`M${f(x - 1)} ${f(y - 4)}l2 4l2 -4`, 1, "#ffe066"),
    lucky: (x, y, t) => ink(`M${f(x - 3.5)} ${f(y + 0.5)}Q${f(x + 0.5)} ${f(y + 3)} ${f(x + 4.5)} ${f(y + 0.5)}`, 2.2, C.gold) + (Math.sin((t || 0) * 3) > 0.6 ? ink(`M${f(x + 6)} ${f(y - 4)}l2 -2M${f(x + 7)} ${f(y - 6)}v4`, 0.8, "#ffe066") : ""),
    iceskate: (x, y) => re(x - 4, y - 6, 9, 5, 1.5, "#f4f6f8") + ink(`M${f(x - 5)} ${f(y + 0.8)}H${f(x + 7)}l1 -1.5`, 1.2, "#7d848c"),
    boots: (x, y) => re(x - 4.5, y - 7, 10, 7.5, 2, "#7a4a24") + ink(`M${f(x - 3)} ${f(y - 4)}h6M${f(x - 3)} ${f(y - 2)}h6`, 0.6, "#e3c06a"),
    slippers: (x, y) => el(x + 1.5, y - 2, 6, 3, "#ffb3cf") + ci(x + 6, y - 3, 1.5, "#fff"),
    springs: (x, y) => ink(`M${f(x)} ${f(y - 1)}l3 1.5l-6 1.5l6 1.5l-3 1`, 1.2, C.metal),
    lead: (x, y) => re(x - 5, y - 6, 11, 7, 1, "#6b7480") + ink(`M${f(x - 3)} ${f(y - 3)}h7`, 0.8, "#4a5058"),
    flippers: (x, y) => pa(`M${f(x - 3)} ${f(y - 2)}L${f(x + 12)} ${f(y - 1)}L${f(x + 12)} ${f(y + 1)}L${f(x - 4)} ${f(y + 0.6)}Z`, "#2fa8d8"),
    heels: (x, y) => pa(`M${f(x - 3)} ${f(y - 5)}Q${f(x + 2)} ${f(y - 3)} ${f(x + 6)} ${f(y + 0.5)}H${f(x)}L${f(x - 3)} ${f(y + 0.5)}Z`, C.red) + ink(`M${f(x - 3)} ${f(y - 1)}V${f(y + 2.5)}`, 1.2, C.red),
    rocketboots: (x, y, t) => re(x - 4.5, y - 7, 10, 7, 2, "#c9d2dc") + pa(`M${f(x - 3)} ${f(y + 0.5)}l3 ${f(4 + Math.sin((t || 0) * 20) * 1.5)}l3 -${f(4 + Math.sin((t || 0) * 20) * 1.5)}z`, "#ffb627"),
};

// ---- assemble.js
// Patchwork Derby: one creature as an SVG string, from its parts and the two legs' step phases. The body hangs between the
// two hips, so when the legs are different lengths or out of step it tips and rocks.

// leg lengths, the same as the game server's parts
const LEG_LEN = { nag: 3, race: 4, pony: 2, bow: 3, arc: 3, chicken: 2, pogo: 4, wheel: 3, tread: 2, frog: 3, flipper: 1, stilt: 5, cart: 1, cheetah: 4, camel: 5, goat: 2, tentacle: 3, skate: 3, peg: 3, spider: 2, ostrich: 5, roo: 4, chair: 2, elephant: 3, noodle: 4, deer: 4, gecko: 2, crab: 2, unicycle: 4, bunny: 2, mech: 4, bone: 4 };
const FOOTLESS = ["arc", "pogo", "wheel", "tread", "flipper", "stilt", "cart", "tentacle", "skate", "peg", "spider", "chair", "noodle", "crab", "unicycle", "mech"];
// z: the part's rolled size (stubby 0.65 to extra long 1.5)
const legLen = (id, z = 1) => (14 + 5 * (LEG_LEN[id] || 3)) * z;
const stride = (id, z = 1) => 6 + (LEG_LEN[id] || 3) * z * 2.5;
const zOf = (build, s) => (build[s] && build[s].z) || 1;

const id = (build, s, d) => (build[s] && build[s].id) || d;

// each leg has a mind of its own: its own pace, an uneven step, drifting in and out of time with the other leg, and now and
// then a sudden flail. Rolled from the part and a seed so the same creature always moves the same way.
const hash = (s) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return ((h >>> 0) % 10000) / 10000; };
const mind = (p, slot, seed) => { const r = (k) => hash(slot + (p && p.id) + (p && p.j) + seed + k); return { rate: 0.92 + r(1) * 0.25, w: 0.15 + r(2) * 0.3, k: 0.4 + r(3) * 0.4, s: r(4) * 6.3, tw: 0.5 + r(5) * 0.9, ta: 0.15 + r(6) * 0.35, fl: 0.2 + r(7) * 0.25, fs: r(8) * 6.3, off: r(9) * 6.3 }; };
// MIND.k scales how much of a mind of its own each leg has (0: plain even steps)
const MIND = { k: 1 };
const legPh = (m, x, st, t) => {
    const b = (x / st) * Math.PI * 2 * m.rate + m.off;
    const flail = Math.pow(Math.max(0, Math.sin(t * m.fl + m.fs)), 6) * Math.sin(t * 7) * 1.1;
    return b + MIND.k * (m.w * Math.sin(b * m.k + m.s) + m.ta * Math.sin(t * m.tw + m.s) + flail);
};
// a leg's own wobble around the beat b (radians) at t seconds: the race physics keeps both legs on one beat, half a step
// apart, and adds this so each still has a mind of its own
const wobble = (build, slot, seed, b, t) => legPh({ ...mind(build[slot], slot[0], seed), rate: 1, off: b }, 0, 1, t) - b;
// x distance walked, t seconds, seed tells apart two creatures built the same; gives creature()'s options
function gait(build, x, t, seed = 0) {
    const mf = mind(build.front, "f", seed), mb = mind(build.back, "b", seed), r = hash("lean" + seed + id(build, "body", ""));
    return { phF: legPh(mf, x, stride(id(build, "front", "nag"), zOf(build, "front")), t), phB: legPh(mb, x, stride(id(build, "back", "nag"), zOf(build, "back")), t), t, lean: 5 * Math.sin(t * (0.5 + r) + r * 9) + 3 * Math.pow(Math.max(0, Math.sin(t * 0.37 + r * 20)), 6) * Math.sin(t * 4.5) };
}

// opts: phF, phB step phases (radians), t seconds for spinning bits
function creature(build, { phF = 0, phB = 2.2, t = 0, lean = 0, X, Y, th, nr = 0, tr = 0 } = {}) {
    const fid = id(build, "front", "nag"), bid = id(build, "back", "nag");
    const Bd = BODY[id(build, "body", "nag")] || BODY.nag;
    const jf = build.front && build.front.j, jb = build.back && build.back.j;
    const lf = (LEGS[fid] || LEGS.nag)(legLen(fid, zOf(build, "front")), phF, undefined, jf);
    const lb = (LEGS[bid] || LEGS.nag)(legLen(bid, zOf(build, "back")), phB, undefined, jb);
    const dx = Bd.fh[0] - Bd.bh[0];
    // sway: legs out of step rock the body, more for mismatched lengths and stiff or floppy legs
    const odd = (j) => (j === 0 || j === 3 ? 3 : j === 2 ? 1.5 : 0);
    const sway = (4 + 3 * Math.abs((LEG_LEN[fid] || 3) - (LEG_LEN[bid] || 3)) + odd(jf) + odd(jb)) * 0.5 * (Math.sin(phF) - Math.sin(phB + 0.6));
    // X, Y, th: placed by the ragdoll (physics.js), legs fixed to the body's hips and tipping with it
    const phys = th !== undefined;
    const a = -Math.atan2(lf.h - lb.h, dx) + ((sway + lean) * Math.PI) / 180;
    const hipB = [Bd.bh[0], -lb.h];
    const hipF = [hipB[0] + dx * Math.cos(a), hipB[1] + dx * Math.sin(a)];
    const shoe = SHOE[id(build, "shoes", "none")] || SHOE.none;
    const shod = (L, fid2) => (L.foot && !FOOTLESS.includes(fid2) ? g(shoe(L.foot[0], L.foot[1], t), `translate(${f(L.foot[0])} ${f(L.foot[1])}) scale(1.4) translate(${f(-L.foot[0])} ${f(-L.foot[1])})`) : "");
    const leg = (L, hip, fid2, back) => g(L.s + shod(L, fid2), `translate(${f(hip[0])} ${f(hip[1])})`).replace(/^<g/, back ? '<g style="filter:brightness(0.8)"' : "<g");
    const neck = NECK[id(build, "neck", "nag")] || NECK.nag;
    const head = HEAD[id(build, "head", "nag")] || HEAD.nag;
    const tail = TAIL[id(build, "tail", "nag")] || TAIL.nag;
    const gear = GEAR[id(build, "gear", "none")] || GEAR.none;
    // nr, tr: the neck and tail swinging on their joints (degrees), the head riding on the end of the neck
    const zn = zOf(build, "neck"), zt = zOf(build, "tail");
    const nk = Bd.nk, n0 = [neck.e[0] * zn, neck.e[1] * zn], rn = (nr * Math.PI) / 180;
    const e = [n0[0] * Math.cos(rn) - n0[1] * Math.sin(rn), n0[0] * Math.sin(rn) + n0[1] * Math.cos(rn)];
    const body =
        g(tail(t), `translate(${Bd.tl[0]} ${Bd.tl[1]}) rotate(${f(tr)}) scale(${zt})`) +
        g(neck.s(t), `translate(${nk[0]} ${nk[1]}) rotate(${f(nr)}) scale(${zn})`) +
        Bd.s(t) +
        g(head(t), `translate(${f(nk[0] + e[0])} ${f(nk[1] + e[1])}) rotate(${f(Math.sin(phF * 2) * 5 + nr * 0.6)})`) +
        g(gear(t), `translate(${Bd.top[0]} ${Bd.top[1]})`);
    if (phys) {
        const c = hips(Bd);
        return `<g stroke="${INK}" stroke-width="1.4" stroke-linejoin="round" transform="translate(${f(X)} ${f(Y)}) rotate(${f(th)}) translate(${f(-c[0])} ${f(-c[1])})">${leg(lb, Bd.bh, bid, true) + leg(lf, Bd.fh, fid, false) + body}</g>`;
    }
    const inner = leg(lb, hipB, bid, true) + leg(lf, hipF, fid, false) + g(body, `translate(${f(hipB[0])} ${f(hipB[1])}) rotate(${f((a * 180) / Math.PI)}) translate(${-Bd.bh[0]} ${-Bd.bh[1]})`);
    return `<g stroke="${INK}" stroke-width="1.4" stroke-linejoin="round">${inner}</g>`;
}

// where the body's weight sits, in its own drawing: between the hips, nearer the front ones like a real horse's.
// The ragdoll turns about it
const COM = { k: 0.7 };
const hips = (Bd) => [Bd.bh[0] + (Bd.fh[0] - Bd.bh[0]) * COM.k, Bd.bh[1] + (Bd.fh[1] - Bd.bh[1]) * COM.k];
const bodyOf = (build) => BODY[id(build, "body", "nag")] || BODY.nag;
const neckOf = (build) => NECK[id(build, "neck", "nag")] || NECK.nag;

// the box a creature fits in, ground at y = 0
const VIEW = "-62 -112 132 116";

// ---- physics.js
// Patchwork Derby ragdolls. Each creature is a stiff body that can tip any way, with a head on a springy neck and a tail on a
// springy root, each with its own weight, and two legs swinging from the hips. Nothing pushes the body but the legs: a foot
// on the ground grips it while the leg sweeps back, so the body goes where its feet carry it. Pushing below the middle tips
// the nose up, a heavy head pulls it down, and it can go right over and lie there kicking until its legs catch the ground.
// Feet, hips, back, head and tail all hit the ground, and hurdles get in the way until something knocks them flat.
// raceSim runs a whole race and records it; the game server runs it and every screen plays the recording.

const G = 420;
const ROLL = ["wheel", "tread", "cart", "unicycle", "skate", "arc", "pogo", "spider"]; // driven where they touch, not by stepping
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wt = (p) => (p && p.s && p.s.wt) || 0;
const power = (p) => (p && p.s ? ["spd", "acc", "jump"].reduce((n, k) => n + Math.max(0, p.s[k] || 0), 0) : 5);
const rot = (x, y, a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const KNOBS = { grip: 1, strength: 1, inertia: 3, cf: 50, k: 600, damp: 35, legK: 380, swing: 1, legMass: 0.3, headMass: 1, jolt: 0.4, hold: 1, minStep: 1.1, scuff: 0.15, kick: 8, kickStep: 3, skid: 0.15, fret: 1, lean0: 0.9, lean1: 1.4, bal: 1.5, balK: 18, balD: 6, balCap: 30, balAir: 0.5, drive: 8, balIce: 1 };

const legOf = (B, L, ph) => {
    const p = B.build[L.slot] || {}, id = p.id || "nag";
    return (LEGS[id] || LEGS.nag)(legLen(id, p.z || 1), ph, undefined, p.j);
};
const footAt = (B, L, ph) => { const r = legOf(B, L, ph), ft = r.tip || r.foot || [0, r.h]; return [L.hip[0] + ft[0], L.hip[1] + ft[1]]; };

function makeBody(build, seed = 0) {
    const Bd = bodyOf(build), c = hips(Bd), nk = neckOf(build).e, zn = (build.neck && build.neck.z) || 1, zt = (build.tail && build.tail.z) || 1;
    const rest = ["body", "gear", "shoes", "front", "back"].reduce((n, k) => n + wt(build[k]), 0);
    const Mb = clamp(1 + 0.07 * rest, 0.6, 2.2);
    const mh = clamp(0.3 + 0.05 * (wt(build.head) + wt(build.neck)), 0.1, 0.9) * KNOBS.headMass + 1e-4, mt = clamp(0.15 + 0.05 * wt(build.tail), 0.05, 0.6) * KNOBS.headMass + 1e-4;
    const sub = (p) => [p[0] - c[0], p[1] - c[1]];
    const pend = (at, arm, m, w) => ({ at: sub(at), arm, m, I: m * (arm[0] * arm[0] + arm[1] * arm[1]), w, a: 0, v: 0 });
    const B = {
        build, seed, Mb, M: Mb + mh + mt, I: Mb * 570 * KNOBS.inertia,
        legs: ["front", "back"].map((slot) => {
            const p = build[slot] || {}, id = p.id || "nag";
            return { slot, id, roll: ROLL.includes(id), hip: sub(slot === "front" ? Bd.fh : Bd.bh), pw: power(p), m: clamp(0.12 + 0.03 * wt(p), 0.05, 0.4) * (p.z || 1), a: 0, v: 0, prev: null, pv: [0, 0], st: stride(id, p.z || 1), sweep: 0 };
        }),
        head: pend(Bd.nk, [nk[0] * zn + 6, nk[1] * zn], mh * zn, 16 / Math.sqrt(zn)),
        tail: pend(Bd.tl, [-7 * zt, 7 * zt], mt * zt, 12 / Math.sqrt(zt)),
        // belly, a rounded back (so on its back it rocks) and the neck root
        pts: [Bd.bh, Bd.fh, Bd.top, [(Bd.bh[0] + Bd.top[0]) / 2, Bd.top[1] + 2], [(Bd.fh[0] + Bd.top[0]) / 2, Bd.top[1] + 2], Bd.tl, [Bd.nk[0], Bd.nk[1] - 4]].map(sub),
        X: 0, Y: 0, vx: 0, vy: 0, th: 0, om: 0, ax: 0, ay: 0, al: 0, t: null, x: 0,
    };
    // how far each foot sweeps in one step, so a leg can be swung fast enough to carry the body at a given speed
    for (const L of B.legs) { let lo = 1e9, hi = -1e9; for (let i = 0; i < 24; i++) { const ft = footAt(B, L, (i / 24) * Math.PI * 2); lo = Math.min(lo, ft[0]); hi = Math.max(hi, ft[0]); } L.sweep = L.roll ? 24 : Math.max(8, hi - lo); }
    return B;
}

// stand it on the ground at x, legs at phases phF, phB
function place(B, X, phF, phB, ground = () => 0) {
    B.legs[0].a = phF; B.legs[1].a = phB;
    let low = 0;
    for (const L of B.legs) { L.v = 0; L.pv = [0, 0]; L.prev = footAt(B, L, L.a); low = Math.max(low, L.prev[1]); }
    B.X = X; B.Y = -low - ground(X); B.vx = B.vy = B.om = B.th = 0; B.head.a = B.head.v = B.tail.a = B.tail.v = 0;
}

// one physics step. env: ground(x) height, grip(x) multiplier, drag(x) per second, posts (hurdles), roll (ground speed of
// wheels and other footless legs), tread: feet slide (the stable's walk on the spot), tether: hold X here (stable only)
function step(B, dt, env) {
    let fx = 0, fy = B.M * G, tq = 0;
    const push = (r, Fx, Fy) => { fx += Fx; fy += Fy; tq += r[0] * Fy - r[1] * Fx; };
    const hit = [];
    const touch = (p, rv, mu, cap) => {
        const r = rot(p[0], p[1], B.th), wx = B.X + r[0], wy = B.Y + r[1];
        const vx = B.vx - B.om * r[1], vy = B.vy + B.om * r[0];
        // hurdles: a post in the way pushes back until it's hit hard enough to fall flat
        if (env.posts) for (const h of env.posts) if (h.up && Math.abs(wx - h.x) < 2.5 && wy > -h.H && wy < -env.ground(wx) + 0.5) {
            const F = clamp(1600 * B.M * (2.5 - Math.abs(wx - h.x)) + 30 * B.M * Math.max(0, vx), 0, 6 * B.M * G);
            push(r, wx < h.x ? -F : F, 0);
            h.J += F * dt;
            if (h.J > h.need) { h.up = false; h.at = env.t; hit.push(h); }
        }
        const gy = -env.ground(wx);
        if (wy <= gy) return 0;
        const N = clamp(KNOBS.k * B.M * (wy - gy) + KNOBS.damp * B.M * vy, 0, 3 * B.M * G);
        const slip = vx + rv[0], m = mu * env.grip(wx);
        push(r, clamp(-KNOBS.cf * B.M * slip, -Math.min(m * N, cap), Math.min(m * N, cap)), -N);
        return N;
    };
    let feet = 0;
    for (const L of B.legs) {
        const ft = footAt(B, L, L.a);
        let rv;
        if (L.roll) rv = [-env.roll, 0]; // a wheel's rim runs along the ground whichever way the body tips
        else rv = env.tread ? [0, 0] : rot((ft[0] - L.prev[0]) / dt, (ft[1] - L.prev[1]) / dt, B.th);
        // a swinging leg has weight: flailing jerks the body the other way
        if (!env.tread) {
            const lv = [(ft[0] - L.prev[0]) / dt, (ft[1] - L.prev[1]) / dt], la = rot((lv[0] - L.pv[0]) / dt, (lv[1] - L.pv[1]) / dt, B.th);
            L.pv = lv;
            const lm = L.m * KNOBS.legMass, r = rot(ft[0], ft[1], B.th), cl = 60 * B.M * G * lm;
            const Fx = clamp(-lm * la[0], -cl, cl), Fy = clamp(-lm * la[1], -cl, cl), k = (B.kick || 1) - 1;
            push(r, Fx, Fy);
            // a panicking creature's thrashing rocks it about without rowing it along the ground
            tq += k * (r[0] * Fy - r[1] * Fx);
        }
        L.prev = ft;
        // a leg can only shove as hard as it is strong
        // and only while it's more or less upright: sat on its rump or nose in the dirt, its legs can't get a shove in
        const tl = Math.abs(wrap(B.th)), cap = B.M * G * (0.04 + 0.03 * L.pw) * KNOBS.strength * clamp((KNOBS.lean1 - tl) / (KNOBS.lean1 - KNOBS.lean0), 0.05, 1);
        // a foot on its way forward is lifting, so if it brushes the ground it slides
        const mu = (L.roll ? 0.5 : swingOf(L.a) > 0 ? 0.75 * KNOBS.scuff : 0.75) * KNOBS.grip;
        if (touch(ft, rv, mu, env.tread ? 0 : cap) > 0) feet++;
    }
    for (const p of B.pts) touch(p, [0, 0], KNOBS.skid, 1e9);
    // balance: like any animal it keeps itself level with the ground under it, hardest with a foot down. A big enough knock
    // still tips it over, and on its side or back it heaves itself the right way up
    if (KNOBS.bal) {
        const sl = env.ground ? (env.ground(B.X + 6) - env.ground(B.X - 6)) / 12 : 0, err = wrap(B.th + Math.atan(sl)), on = feet ? Math.min(1, env.grip(B.X)) ** KNOBS.balIce : KNOBS.balAir, cap = KNOBS.bal * B.M * G * KNOBS.balCap * on;
        tq += clamp(-KNOBS.bal * B.I * (KNOBS.balK * err + KNOBS.balD * B.om) * on, -cap, cap);
    }
    // head and tail: weights on springy joints, swung by the body's lurches, pulling back on it; they hit the ground too
    for (const P of [B.head, B.tail]) {
        const j = rot(P.at[0], P.at[1], B.th), arm = rot(P.arm[0], P.arm[1], B.th + P.a);
        const gx = -B.ax, gy = G - B.ay;
        const spring = -P.I * P.w * P.w * P.a - P.I * P.w * 1.1 * P.v;
        const lvl = rot(P.arm[0], P.arm[1], P.a);
        P.v += ((arm[0] * gy - arm[1] * gx - lvl[0] * G) * P.m + spring) / P.I * dt - B.al * dt;
        P.a = clamp(P.a + P.v * dt, -1.4, 1.4);
        tq += j[0] * P.m * G - spring;
        const tip = rot(P.at[0], P.at[1], 0);
        touch([tip[0] + rot(P.arm[0], P.arm[1], P.a)[0], tip[1] + rot(P.arm[0], P.arm[1], P.a)[1]], [0, 0], KNOBS.skid, 1e9);
    }
    // its stride carries it at the pace it means to go: with a foot down and the right way up it settles to that speed
    if (KNOBS.drive && env.want !== undefined) fx += KNOBS.drive * B.M * (env.want - B.vx) * (feet ? 1 : 0.2) * clamp((KNOBS.lean1 - Math.abs(wrap(B.th))) / (KNOBS.lean1 - KNOBS.lean0), 0, 1);
    fx -= env.drag(B.X) * B.M * B.vx;
    if (env.tether !== undefined) fx += B.M * (22 * (env.tether - B.X) - 8 * B.vx);
    tq -= B.I * 0.6 * B.om; // air and joints soak up a little spin
    B.ax = fx / B.M; B.ay = fy / B.M; B.al = tq / B.I;
    B.vx = clamp(B.vx + B.ax * dt, -400, 400); B.vy = clamp(B.vy + B.ay * dt, -400, 400); B.om = clamp(B.om + B.al * dt, -25, 25);
    B.X += B.vx * dt; B.Y += B.vy * dt; B.th += B.om * dt;
    return { feet, hit };
}

// the loose leg motors chase where the stride says they should be, flopping when the body lurches
function swingLegs(B, phF, phB, dt) {
    [phF, phB].forEach((w, i) => { const L = B.legs[i]; L.v += (KNOBS.legK * (w - L.a) - 26 * L.v - B.al * KNOBS.jolt) * dt; L.a += L.v * dt; });
}

// the creature's points in the world (to judge the finish): feet, hips, back, head
function front(B) {
    let x = -1e9;
    const at = (p) => { const r = rot(p[0], p[1], B.th); x = Math.max(x, B.X + r[0]); };
    for (const L of B.legs) at(footAt(B, L, L.a));
    for (const p of B.pts) at(p);
    const h = B.head, a = rot(h.arm[0], h.arm[1], h.a);
    at([h.at[0] + a[0], h.at[1] + a[1]]);
    return x;
}

// how far into its swing (foot in the air) a leg is at this phase: 0 while the foot is down
const STANCE = 0.8; // the same as DUTY in artLegs
const swingOf = (ph) => { const p = (((ph / (Math.PI * 2)) % 1) + 1) % 1; return p < STANCE ? 0 : (p - STANCE) / (1 - STANCE) + 1e-6; };
const pose = (B, t) => { const deg = 180 / Math.PI; return { phF: B.legs[0].a, phB: B.legs[1].a, t, X: B.X, Y: B.Y, th: B.th * deg, nr: B.head.a * deg, tr: B.tail.a * deg }; };

// the stable and the review sheet: walking on the spot, feet sliding, held in place
function stepBody(B, x, t, to = 0) {
    if (B.t === null || t < B.t || t - B.t > 0.5) { const g0 = gait(B.build, x, t, B.seed); B.t = t; B.x = x; place(B, to, g0.phF, g0.phB); }
    const span = t - B.t, n = Math.min(16, Math.round(span * 240)), dt = n ? span / n : 0;
    const env = { ground: () => 0, grip: () => 1, drag: () => 0, roll: 0, tread: true, tether: to };
    for (let k = 1; k <= n; k++) {
        const g = gait(B.build, B.x + ((x - B.x) * k) / n, B.t + dt * k, B.seed);
        swingLegs(B, g.phF, g.phB, dt);
        step(B, dt, env);
    }
    B.t = t; B.x = x;
    return pose(B, t);
}

// a whole race. builds: each runner's parts (with stats); plan: from the game server's race sim, each runner's top speed,
// acceleration and how its legs keep up on each kind of ground, plus its moods over time (pace: 0 stopped, 1 normal,
// more when boosted); track: { len, segs, hurdles } in race units. Creatures are drawn at 0.62, so physics runs in drawing
// units. Gives finish order, times, falls, and a recording every 1/15 s: [X, Y, tilt, front leg, back leg, neck, tail] each.
const SCALE = 0.62, FPS = 15, CAP = 60, GRACE = 12;
function raceSim(builds, plan, track, { dt = 1 / 120, trace } = {}) {
    const U = 1 / SCALE, len = track.len * U;
    const segAt = (xc) => { const x = xc * SCALE; for (let i = track.segs.length - 1; i >= 0; i--) if (x >= track.segs[i].x) return track.segs[i]; return track.segs[0]; };
    const ground = (xc) => { const s = segAt(xc); if (s.type !== "hill") return 0; const k = (xc * SCALE - s.x) / s.len; return 7 * U * (1 - Math.abs(2 * k - 1)); };
    const R = builds.map((b, i) => {
        const B = makeBody(b, i), P = plan.runners[i];
        const off = Math.PI * 0.2, g0 = [off + wobble(b, "front", i, 0, 0), off + Math.PI + wobble(b, "back", i, 0, 0)];
        place(B, -20, g0[0], g0[1], ground);
        const env = {
            posts: null, ground,
            grip: (xc) => { const s = segAt(xc).type; return s === "ice" ? (P.tf.ice > 1 ? 1 : 0.3) : s === "mud" ? 0.7 : 1; },
            drag: (xc) => { const s = segAt(xc).type; return 0.4 + (s === "water" ? 2.5 * clamp(1.2 - P.tf.water, 0, 1) : 0) + (s === "wind" ? 1.5 * clamp(1.1 - P.tf.wind, 0, 1) : 0); },
        };
        return { B, P, env, x: 0, off, v: P.top * U * 0.5, mark: [1, -20], fret: 0, hold: [0, 0], last: g0, done: null, falls: 0, down: false, posts: track.hurdles.map((h) => ({ x: h * U, H: 14 * U, up: true, J: 0, need: 260 + 40 * i * 0, at: null })) };
    });
    const rec = [], ev = [], knocks = [];
    let t = 0, lead = -1, next = 0, said = 0;
    const paceAt = (i, t) => { const k = Math.min(plan.pace.length - 1, Math.floor(t / plan.frame)); return plan.pace.length ? plan.pace[k][i] : 1; };
    const tick = (r, i, t) => {
            const { B, P } = r;
            const seg = segAt(B.X).type;
            // the legs swing to carry it at the speed it wants on this ground; on the gate they wait for the off
            const want = r.done !== null ? 0 : P.top * U * (P.tf[seg] || 1) * paceAt(i, t); // past the line it pulls up
            r.v = r.v < want ? Math.min(want, r.v + P.acc * U * dt) : Math.max(want, r.v - 3 * P.acc * U * dt);
            // knocked over, or getting nowhere for a couple of seconds (sat on its tail, nose in the dirt), it panics: kicks
            // hard and fast, and the kicking legs' weight rocks it about until a foot catches. Once up it starts from a walk
            if (t - r.mark[0] > 2) { r.fret = B.X - r.mark[1] < 12 * KNOBS.fret ? t + 1.5 : r.fret; r.mark = [t, B.X]; }
            const stuck = r.down || (r.done === null && t < r.fret);
            B.kick = stuck ? KNOBS.kick : 1;
            if (stuck) r.v = Math.min(r.v, want * 0.3);
            // both legs keep one beat, half a step apart, each wobbling around it in its own way. The beat is quick enough
            // for each foot to sweep back at about the speed it wants, and never slower than about a step a second while it
            // means to move: slow steps leave a foot up long enough to topple. Upside down it still means to go forward, so
            // it kicks the other way round
            const sp = r.v * KNOBS.swing, sw = (B.legs[0].sweep + B.legs[1].sweep) / 2;
            const flip = Math.abs(wrap(B.th)) > Math.PI / 2 ? -1 : 1;
            r.x += flip * (sp > 0.5 ? Math.max(stuck ? KNOBS.kickStep : KNOBS.minStep, sp / sw) : 0) * Math.PI * 2 * dt;
            const g = [r.x + r.off + wobble(B.build, "front", i, r.x, t), r.x + r.off + Math.PI + wobble(B.build, "back", i, r.x, t)];
            // a leg waits to lift until the other foot is down, like any animal; whichever started its swing last holds
            const ph = [g[0] - r.hold[0], g[1] - r.hold[1]], q = ph.map(swingOf);
            if (KNOBS.hold && q[0] > 0 && q[1] > 0) { const k = q[0] < q[1] ? 0 : 1; r.hold[k] += ph[k] - r.last[k]; ph[k] = r.last[k]; }
            r.last = ph;
            swingLegs(B, ph[0], ph[1], dt);
            Object.assign(r.env, { t, posts: r.posts, roll: sp, want: r.v });
            const out = step(B, dt, r.env);
            if (trace) trace(i, t, B, out, ph);
            for (const h of out.hit) { knocks.push({ r: i, x: Math.round(h.x * SCALE), t: Math.round(t * 10) / 10 }); ev.push({ t: Math.round(t * 10) / 10, r: i, e: "hurdle" }); }
            const tilt = Math.abs(wrap(B.th));
            if (!r.down && tilt > 1.75) { r.down = true; r.falls++; ev.push({ t: Math.round(t * 10) / 10, r: i, e: "fall" }); }
            else if (r.down && tilt < 0.6 && out.feet) { r.down = false; ev.push({ t: Math.round(t * 10) / 10, r: i, e: "up" }); }
            if (r.done === null && front(B) >= len) { r.done = t; ev.push({ t: Math.round(t * 100) / 100, r: i, e: "finish" }); }
    };
    const snap = (r) => { const p = pose(r.B, 0); return [p.X, p.Y, wrap(r.B.th) * (180 / Math.PI), p.phF % (Math.PI * 2), p.phB % (Math.PI * 2), p.nr, p.tr]; };
    const ahead = (a, b) => front(R[b].B) - front(R[a].B);
    const done = (r) => (r.done === null ? 1e9 : r.done), inAt = (r) => (r.done === null ? -1e9 : r.done);
    while (t < CAP) {
        for (let i = 0; i < R.length; i++) tick(R[i], i, t);
        t += dt;
        if (t >= next) {
            next += 1 / FPS;
            rec.push(R.map(snap));
            const l = R.map((r, i) => i).sort(ahead)[0];
            // a new leader gets a shout if it's clearly ahead and nobody's had one for a few seconds
            if (l !== lead && t > 1.5 && R.every((r) => r.done === null) && (lead < 0 || front(R[l].B) > front(R[lead].B) + 8)) { if (lead >= 0 && t - said > 4) { ev.push({ t: Math.round(t * 10) / 10, r: l, e: "lead" }); said = t; } lead = l; }
        }
        // it's over a moment after everyone's in, or once the winner has been in a while (the rest place by how far they got)
        const first = Math.min(...R.map(done)), last = Math.max(...R.map(inAt));
        if (first < 1e9 && (R.every((r) => r.done !== null) ? t - last > 1.5 : t - first > GRACE)) break;
    }
    const reach = R.map((r) => front(r.B) * SCALE);
    const time = R.map((r, i) => (r.done !== null ? Math.round(r.done * 100) / 100 : CAP + (track.len - reach[i]) / 10));
    const finish = R.map((r, i) => i).sort((a, b) => time[a] - time[b]);
    return { time, finish, falls: R.map((r) => r.falls), rec, fps: FPS, ev, knocks };
}

module.exports = { raceSim, makeBody, KNOBS, SCALE, FPS };
