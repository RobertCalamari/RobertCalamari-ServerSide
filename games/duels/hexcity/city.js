// Hex City: reading a city. Hex sides 0 top, 1 top right, 2 bottom right, 3 bottom, 4 bottom left, 5 top left
// (flat-topped hexes, axial "q,r" cells). A placed plot is { id, k, c, rot, dis, b, f }: rot turns it clockwise
// one side per step, dis = "perm" | { r: round } | { pay: seat }, b = points it gained or lost, f = one-time flags.
const { KINDS, COLORS } = require("./data");
const DIR = [[0, -1], [1, -1], [1, 0], [0, 1], [-1, 1], [-1, 0]];
const key = (q, r) => q + "," + r;
const qr = (k) => k.split(",").map(Number);
const step = (cell, d) => {
    const [q, r] = qr(cell);
    return key(q + DIR[d][0], r + DIR[d][1]);
};
const opp = (d) => (d + 3) % 6;
// does kind k turned rot have an X on world side d
const xAt = (k, rot, d) => KINDS[k].x.some((e) => (e + rot) % 6 === d);
const xOn = (t, d) => xAt(t.k, t.rot, d);
// the cell on a plot's (first) X side
const xCell = (t, cell) => (KINDS[t.k].x.length ? step(cell, (KINDS[t.k].x[0] + t.rot) % 6) : null);
const near = (city, cell) => {
    const out = [];
    for (let d = 0; d < 6; d++) {
        const c = step(cell, d);
        if (city[c]) out.push({ d, cell: c, t: city[c] });
    }
    return out;
};
const kinds = (ns) => new Set(ns.map((n) => n.t.k)).size;
const off = (s, t) => !!t.dis && (t.dis === "perm" || t.dis.pay !== undefined || t.dis.r === s.round);
const wild = (t) => t.k === "bus" || t.k === "bridge";
// while a city is being read nothing changes, so each answer is worked out once per read
let M = null;
const memo = (key, f) => {
    if (!M) return f();
    if (M.has(key)) return M.get(key);
    const v = f();
    M.set(key, v);
    return v;
};
function scope(f) {
    if (M) return f();
    M = new Map();
    try { return f(); } finally { M = null; }
}

// switched on: not disabled and not stuck next to an unfinished DMV
const base = (s, p, cell) => memo("b" + p + cell, () => base0(s, p, cell));
function base0(s, p, cell) {
    const city = s.cities[p];
    const t = city[cell];
    if (!t || off(s, t)) return false;
    for (const n of near(city, cell)) if (n.t.k === "dmv" && !off(s, n.t) && near(city, n.cell).length < 6) return false;
    return true;
}
// the text under the line works, unless an Urgent Care points at it
const sec = (s, p, cell) => memo("s" + p + cell, () => sec0(s, p, cell));
function sec0(s, p, cell) {
    const city = s.cities[p];
    for (const n of near(city, cell)) {
        if (n.t.k !== "urgent" || xCell(n.t, n.cell) !== cell || !base(s, p, n.cell)) continue;
        const ns = near(city, n.cell);
        if (COLORS.some((c) => ns.filter((m) => m.t.c === c || wild(m.t)).length >= 5)) return false;
    }
    return true;
}
// the colors a plot counts as
const cols = (s, p, cell) => memo("c" + p + cell, () => cols0(s, p, cell));
function cols0(s, p, cell) {
    const city = s.cities[p];
    const t = city[cell];
    if (!t) return [];
    if (t.k === "bus" && base(s, p, cell) && sec(s, p, cell)) return COLORS;
    if (t.k === "bridge" && base(s, p, cell) && near(city, cell).filter((n) => n.t.c === "G").length >= 2) return COLORS;
    return t.c ? [t.c] : [];
}
const adj = (s, p, cell, c) => near(s.cities[p], cell).filter((n) => cols(s, p, n.cell).includes(c)).length;
const plain = (s, p, cell, list) => near(s.cities[p], cell).some((n) => list.includes(n.t.c));
// effects on: switched on, and not shut off by its own rule
const active = (s, p, cell) => memo("a" + p + cell, () => active0(s, p, cell));
function active0(s, p, cell) {
    if (!base(s, p, cell)) return false;
    const t = s.cities[p][cell];
    if (!sec(s, p, cell)) return true;
    if (t.k === "bakery") return !plain(s, p, cell, ["Y"]);
    if (t.k === "natpark" || t.k === "island") return !plain(s, p, cell, ["R", "Y"]);
    if (t.k === "hell" || t.k === "evdealer") return !plain(s, p, cell, ["G", "B"]);
    if (t.k === "peace") return near(s.cities[p], cell).every((n) => ["B", "G", "P"].includes(n.t.c));
    return true;
}
// groups of one color (wild plots join any)
const groups = (s, p, c) => memo("g" + p + c, () => groups0(s, p, c));
function groups0(s, p, c) {
    const city = s.cities[p];
    const seen = new Set();
    const out = [];
    for (const cell of Object.keys(city)) {
        if (seen.has(cell) || !cols(s, p, cell).includes(c)) continue;
        const g = [];
        const stack = [cell];
        seen.add(cell);
        while (stack.length) {
            const x = stack.pop();
            g.push(x);
            for (const n of near(city, x)) if (!seen.has(n.cell) && cols(s, p, n.cell).includes(c)) { seen.add(n.cell); stack.push(n.cell); }
        }
        out.push(g);
    }
    return out;
}
const groupOf = (s, p, cell, c) => groups(s, p, c).find((g) => g.includes(cell)) || [];
const biggest = (s, p, c) => Math.max(0, ...groups(s, p, c).map((g) => g.length));
const biggestAny = (s, p) => Math.max(...COLORS.map((c) => biggest(s, p, c)));
const count = (s, p, c) => Object.values(s.cities[p]).filter((t) => t.c === c).length;
const n = (s) => s.money.length;
const others = (s, p) => Array.from({ length: n(s) }, (_, i) => i).filter((i) => i !== p);
const most = (vals, p) => vals[p] > 0 && vals.every((v) => v <= vals[p]);
const cardsDown = (s, p) => s.cards[p].filter((c) => !c.up).length;

// what a plot of kind k at cell is worth (k differs from the plot when a Street Magician copies)
function worth(s, p, cell, k) {
    const city = s.cities[p];
    const ns = near(city, cell);
    const sc = sec(s, p, cell);
    switch (k) {
        case "start": return sc && ns.length === 6 ? 1 : 0;
        case "wall": return sc && ns.length >= 2 ? -1 : 0;
        case "park": return kinds(ns) >= 5 ? 2 : 0;
        case "bus": return COLORS.some((c) => groupOf(s, p, cell, c).length - 1 >= 4) ? 1 : 0;
        case "butterfly": {
            if (ns.length < 6) return 0;
            const all = s.money.map((_, q) => q);
            return COLORS.some((c) => ns.every((m) => cols(s, p, m.cell).includes(c)) && most(all.map((q) => count(s, q, c)), p)) ? 3 : 0;
        }
        case "school": return Math.max(0, 3 - (sc ? ns.length : 0));
        case "laundry": case "construction": case "baseball": return 1;
        case "powergrid": {
            const b = biggestAny(s, p);
            return b >= 10 && sc ? 3 : b >= 5 ? 1 : 0;
        }
        case "museum": return kinds(ns) === 3 ? 1 : 0;
        case "playground": return kinds(ns) >= 3 ? 1 : 0;
        case "bakery": return Math.min(5, Math.floor(s.money[p] / 12));
        case "riverbank": {
            const blue = new Set();
            ns.forEach((m) => cols(s, p, m.cell).includes("B") && groupOf(s, p, m.cell, "B").forEach((x) => x !== cell && blue.add(x)));
            return Math.floor(blue.size / 4);
        }
        case "dispensary": return Math.floor(adj(s, p, cell, "G") / 2);
        case "waterpark": return Math.floor(adj(s, p, cell, "B") / 2);
        case "natpark": return 1 + Math.floor(adj(s, p, cell, "G") / 2);
        case "island": return 1 + Math.floor(adj(s, p, cell, "B") / 2);
        case "hell": return 1 + Math.floor(adj(s, p, cell, "R") / 2);
        case "evdealer": return 1 + Math.floor(adj(s, p, cell, "Y") / 2);
        case "road": {
            const all = s.money.map((_, q) => biggestAny(s, q));
            return most(all, p) ? 2 : 0;
        }
        case "hoard": return most(s.money.map((_, q) => cardsDown(s, q)), p) ? 1 : 0;
        case "shark": return (s.stolen[p] >= 6 ? 1 : 0) + (sc && s.stolen[p] >= 12 ? 1 : 0);
        case "whitehouse": return sc && ns.length === 6 ? 2 : 0;
        case "silo": return sc ? 1 : 0;
        case "peace": return ns.length === 6 ? (sc ? 2 : 3) : 0;
        case "library": return cardsDown(s, p) >= 4 ? 1 : 0;
        case "meadow": return ns.length === 6 ? 1 : 0;
        case "blackmkt": {
            if (!sc) return 0;
            const g = groups(s, p, "Y");
            if (g.length < 2) return 0;
            const small = Math.min(...g.map((x) => x.length));
            return g.some((x) => x.length === small && x.includes(cell)) ? -2 : 0;
        }
        default: return 0;
    }
}
// a Street Magician copying its X side plot (6 around it, all one color)
function copied(s, p, cell) {
    const city = s.cities[p];
    const t = city[cell];
    if (t.k !== "magician") return null;
    const ns = near(city, cell);
    if (ns.length < 6 || !COLORS.some((c) => ns.every((m) => cols(s, p, m.cell).includes(c)))) return null;
    const x = city[xCell(t, cell)];
    return x && x.k !== "magician" ? x.k : null;
}
// another plot pointing its X side at this cell, and switched on with its condition met
function pointedBy(s, p, cell, kind, ok) {
    return near(s.cities[p], cell).some((n) => n.t.k === kind && xCell(n.t, n.cell) === cell && active(s, p, n.cell) && ok(n.cell));
}
function plotPts(s, p, cell) {
    if (!active(s, p, cell)) return 0;
    const t = s.cities[p][cell];
    let v = worth(s, p, cell, copied(s, p, cell) || t.k) + (t.b || 0);
    if (pointedBy(s, p, cell, "cdc", (c) => adj(s, p, c, "P") >= 4)) v *= 2;
    return v;
}
const cardPts = (s, p) => s.cards[p].reduce((a, c) => a + (c.up && c.pts ? c.pts : 0), 0);
const points = (s, p) => scope(() => Object.keys(s.cities[p]).reduce((a, cell) => a + plotPts(s, p, cell), 0) + cardPts(s, p) + s.perm[p]);

// money from a plot at the start ("start") or end ("end") of your turn
function income(s, p, cell, when) {
    if (!active(s, p, cell)) return 0;
    const t = s.cities[p][cell];
    const k = copied(s, p, cell) || t.k;
    const ns = near(s.cities[p], cell);
    const sc = sec(s, p, cell);
    let v = 0;
    if (when === "start") {
        if (k === "start") v = (s.base || 1) + (sc && ns.length === 6 ? 1 : 0);
        else if (k === "oldmine") v = 1 + (sc && ns.length >= 3 ? 1 : 0);
        else if (k === "bank") v = sc ? Math.floor(s.money[p] / 6) : 0;
        else if (k === "eco") v = count(s, p, "G") >= 4 ? 2 : 0;
        else if (k === "silo") v = sc ? -1 : 0;
        else if (k === "meadow") v = sc ? -adj(s, p, cell, "Y") : 0;
    } else {
        if (k === "gold") v = Math.min(4, 1 + (sc ? ns.filter((m) => cols(s, p, m.cell).includes("Y")).length : 0));
        else if (k === "pizza") v = Math.max(0, 4 - (sc ? ns.length : 0));
        else if (k === "payday") v = sc ? -1 : 0;
    }
    if (v > 0 && pointedBy(s, p, cell, "franchise", (c) => COLORS.some((x) => adj(s, p, c, x) >= 5))) v *= 2;
    if (v > 0 && blackBoost(s, p)) v += 1;
    return v;
}
// a Black Market in your biggest Yellow group
function blackBoost(s, p) {
    const g = groups(s, p, "Y");
    if (!g.length) return false;
    const big = Math.max(...g.map((x) => x.length));
    return Object.keys(s.cities[p]).some((cell) => s.cities[p][cell].k === "blackmkt" && active(s, p, cell) && g.some((x) => x.length === big && x.includes(cell)));
}
// your plots next to a Security Hub are safe from opponents
const safe = (s, p, cell) => near(s.cities[p], cell).some((n) => n.t.k === "security" && active(s, p, n.cell));
// empty cells touching the city
function rim(city) {
    const out = new Set();
    for (const cell of Object.keys(city)) for (let d = 0; d < 6; d++) {
        const c = step(cell, d);
        if (!city[c]) out.add(c);
    }
    return [...out];
}
// can kind k go at cell turned rot. o.ign: X spots ignored, o.okX: this neighbour's X side doesn't count
function fits(s, p, cell, k, rot, o = {}) {
    const city = s.cities[p];
    if (city[cell]) return false;
    const ns = near(city, cell);
    if (!ns.length) return false;
    const d = KINDS[k];
    const ign = o.ign || k === "abandoned";
    for (const m of ns) {
        if (!ign) {
            if (d.block && xAt(k, rot, m.d)) return false;
            if (m.cell !== o.okX && KINDS[m.t.k].block && xOn(m.t, opp(m.d))) return false;
        }
        if ((k === "baseball" && m.t.c === "P") || (m.t.k === "baseball" && d.c === "P")) return false;
    }
    return true;
}
// a plot's price after Academies
function price(s, p, k) {
    const base$ = KINDS[k].$;
    if (!base$) return 0;
    let cut = 0;
    for (const cell of Object.keys(s.cities[p])) {
        const t = s.cities[p][cell];
        if (t.k !== "academy" || !active(s, p, cell)) continue;
        const ns = near(s.cities[p], cell);
        const u = kinds(ns);
        cut += u - (sec(s, p, cell) ? 2 * (ns.length - u) : 0);
    }
    return Math.max(1, base$ - cut);
}
module.exports = { scope, DIR, key, qr, step, opp, xAt, xOn, xCell, near, kinds, off, base, sec, cols, adj, active, groups, groupOf, biggest, biggestAny, count, others, most, cardsDown, worth, plotPts, points, income, safe, rim, fits, price, copied };
