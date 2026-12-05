// Hex City bots: value every plot on every spot and turn by the points (and money) it would make right now,
// buy what fits best, answer choices by hurting the leader and helping themselves.
const { KINDS, CARDS, COLORS } = require("./data");
const C = require("./city");

const MONEY = 0.22;
const lead = (s, p) => C.others(s, p).sort((a, b) => C.points(s, b) - C.points(s, a) || s.money[b] - s.money[a])[0];
const worth = (s, p) => C.points(s, p) + MONEY * s.money[p];

// money a city makes every round
const perRound = (s, p) => C.scope(() => Object.keys(s.cities[p]).reduce((a, cell) => a + C.income(s, p, cell, "start") + C.income(s, p, cell, "end"), 0));
// how close the Starting Plot is to a full ring ($2 a round and a point)
const ring = (s, p) => {
    const cell = Object.keys(s.cities[p]).find((x) => s.cities[p][x].k === "start");
    return cell ? C.near(s.cities[p], cell).length : 0;
};
// the city as it is now, read once per decision
const now = (s, p) => C.scope(() => ({ pts: C.points(s, p), inc: perRound(s, p), rg: ring(s, p) }));
// what a plot adds if put at cell turned rot: points now, money every round from here on, the ring, actions
function gainAt(s, p, k, c, cell, rot, was = now(s, p)) {
    const city = s.cities[p];
    // room to grow: empty spots it opens up, minus the one it fills
    let room = -1;
    for (let d = 0; d < 6; d++) {
        const x = C.step(cell, d);
        if (!city[x] && !C.near(city, x).length) room++;
    }
    city[cell] = { id: -1, k, c, rot, dis: null, b: 0, f: {} };
    const after = now(s, p);
    delete city[cell];
    let v = after.pts - was.pts + (after.inc - was.inc) * 1.1 + (after.rg - was.rg) * 0.35 + 0.04 * room;
    if (KINDS[k].act) v += 0.4 + KINDS[k].$ * 0.05;
    // bought plots usually pay off later, as the city grows around them
    if (KINDS[k].$) v += 0.25 + KINDS[k].$ * 0.03;
    return v;
}
function bestSpot(s, p, k, c, spots) {
    let best = null;
    const was = now(s, p);
    // a plot with no X sides (or X on every side) is the same whichever way it turns
    const turns = KINDS[k].x.length % 6 === 0;
    for (const o of spots) for (const rot of turns ? o.rots.slice(0, 1) : o.rots) {
        const v = gainAt(s, p, k, c, o.cell, rot, was);
        if (!best || v > best.v) best = { cell: o.cell, rot, v };
    }
    return best;
}
// a rough value for shopping: only the busiest dozen spots (where most effects kick in)
const plotValue = (g, s, p, t) => {
    const city = s.cities[p];
    const spots = g.spotsFor(s, p, t.k).map((o) => ({ ...o, n: C.near(city, o.cell).length })).sort((a, b) => b.n - a.n).slice(0, 12);
    const b = bestSpot(s, p, t.k, t.c, spots);
    return b ? b.v : -1;
};

function answer(g, s, p, a, rng) {
    const L = lead(s, p);
    const pts = (o) => C.plotPts(s, o.s, o.cell);
    const own = (o) => o.s === p;
    switch (a.t) {
        case "seat": {
            if (a.k === "crypto") {
                const rich = a.opts.slice().sort((x, y) => s.money[y] - s.money[x])[0];
                return s.money[rich] > s.money[p] ? rich : null;
            }
            if (a.k === "stealFrom" || a.k === "fire") return a.opts.slice().sort((x, y) => s.money[y] - s.money[x])[0];
            if (a.k === "stealCard") return a.opts.slice().sort((x, y) => C.cardsDown(s, y) - C.cardsDown(s, x))[0];
            return a.opts.includes(L) ? L : a.opts[0];
        }
        case "plot": {
            const opts = a.opts.slice();
            if (a.k === "casino") {
                if (s.money[p] < 18) return null;
                return opts.sort((x, y) => (y.s === L) - (x.s === L) || pts(y) - pts(x))[0] || null;
            }
            if (a.k === "wh2" || a.k === "mil1" || a.k === "sell" || a.k === "clear6") return opts.sort((x, y) => pts(x) - pts(y) || (a.k === "sell" ? KINDS[s.cities[y.s][y.cell].k].$ - KINDS[s.cities[x.s][x.cell].k].$ : 0))[0];
            if (a.k === "fore1" || a.k === "nav" || a.k === "move1") return a.skip ? null : opts[Math.floor(rng() * opts.length)];
            if (opts.every(own)) return opts[Math.floor(rng() * opts.length)];
            return opts.sort((x, y) => (y.s === L) - (x.s === L) || pts(y) - pts(x))[0];
        }
        case "spot": {
            const city = a.city === undefined ? p : a.city;
            const k = a.of;
            if (!k || !a.opts.length) return a.skip ? null : { cell: a.opts[0].cell, rot: a.opts[0].rots[0] };
            if (city === p) {
                const b = bestSpot(s, p, k, KINDS[k].c || "R", a.opts);
                return b ? { cell: b.cell, rot: b.rot } : null;
            }
            // somebody else's city: the spot that helps them least
            let worst = null;
            for (const o of a.opts) for (const rot of o.rots) {
                const v = gainAt(s, city, k, "R", o.cell, rot);
                if (!worst || v < worst.v) worst = { cell: o.cell, rot, v };
            }
            return { cell: worst.cell, rot: worst.rot };
        }
        case "color": {
            const mine = COLORS.map((c) => C.count(s, p, c));
            const rest = COLORS.map((c) => Math.max(0, ...C.others(s, p).map((q) => C.count(s, q, c))));
            const order = COLORS.map((c, i) => i);
            if (a.k === "bet" && /Bulk/.test(a.why)) return COLORS[order.sort((x, y) => mine[y] - rest[y] - (mine[x] - rest[x]))[0]];
            if (a.k === "bet") return COLORS[order.sort((x, y) => mine[x] - (mine[y]))[0]];
            return COLORS[order.sort((x, y) => rest[y] - rest[x])[0]];
        }
        case "card": {
            if (a.skip) return null;
            const keep = (i) => ({ point: 5, ringPt: 3, stealPt: 3, many: 2, block: 2 }[s.cards[p][i].k] || 1);
            return a.opts.slice().sort((x, y) => keep(x) - keep(y))[0];
        }
        case "hand": return a.opts.slice().sort((x, y) => plotValue(g, s, p, s.hands[p][x]) - plotValue(g, s, p, s.hands[p][y]))[0];
        case "pick": {
            if (a.k === "windmill") return s.money[p] >= 14 ? 0 : 1;
            if (a.k === "front") return 0;
            if (a.k === "cut") {
                const hi = s.shop[s.shop.length - 1];
                return hi && C.price(s, p, hi.k) > s.money[p] + 3 ? 1 : 0;
            }
            if (a.k === "beach" && a.plots) {
                let bi = 0, bv = -Infinity;
                a.plots.forEach((t, i) => { const v = plotValue(g, s, p, t); if (v > bv) { bv = v; bi = i; } });
                return bi;
            }
            return 0;
        }
        default: return a.opts[0];
    }
}

// one move for seat p, or null
function choose(g, s, p, rng, level) {
    if (s.over) return null;
    if (s.ask) {
        if (s.ask.s !== p) return null;
        const v = answer(g, s, p, s.ask, rng);
        return { a: "ans", v: v === undefined ? null : v };
    }
    // secret points are worth more on the table (hard bots wait if it would only tip the Hoard House)
    const hid = s.cards[p].findIndex((c) => !c.up && c.k === "point");
    if (hid >= 0 && (level !== "hard" || C.points(s, p) >= 6 || rng() < 0.3)) return { a: "reveal", i: hid };
    if (s.cur !== p) return null;
    const noise = level === "hard" ? 0.15 : 0.8;
    if (s.phase === "p1") {
        const ex = s.cards[p].findIndex((c) => !c.up && c.k === "extra");
        if (ex >= 0 && s.money[p] >= 6 && !s.tu.extra) return { a: "play", i: ex };
        const tr = s.cards[p].findIndex((c) => !c.up && c.k === "trap");
        if (tr >= 0 && rng() < 0.5) return { a: "play", i: tr };
        const opts = [];
        // money matters less the more of it you have
        const spend = MONEY * 0.6 * Math.min(1, 15 / Math.max(1, s.money[p]));
        if (g.slot(s, "plot")) {
            s.shop.forEach((t, i) => {
                const cost = C.price(s, p, t.k);
                if (cost > s.money[p]) return;
                const v = plotValue(g, s, p, t) - cost * spend + rng() * noise;
                opts.push({ m: { a: "buy", i }, v });
            });
            if (s.free.length) opts.push({ m: { a: "free" }, v: 0.3 + MONEY + rng() * noise });
            if (s.pile.length && s.money[p] >= 4) opts.push({ m: { a: "blind" }, v: 0.9 - 4 * spend + rng() * noise });
        }
        const cardsLeft = s.deck.length || s.used.length;
        const room = C.cardsDown(s, p) < 4;
        if (g.slot(s, "card") && s.tu.cards === 0 && s.money[p] >= g.cardCost(s) && cardsLeft) opts.push({ m: { a: "card" }, v: 0.8 - g.cardCost(s) * spend + (room ? 0 : -1) + rng() * noise });
        // already buying cards: more at $2 extra each, and a $2 free plot
        if (s.tu.cards > 0) {
            const cost = g.cardCost(s);
            if (cardsLeft && room && s.money[p] >= cost + 4) opts.push({ m: { a: "card" }, v: 0.7 - cost * spend * 1.2 + rng() * noise * 0.5 });
            if (!s.tu.paidFree && s.free.length && s.money[p] >= 2) opts.push({ m: { a: "free" }, v: 0.3 + MONEY - 2 * spend + rng() * noise * 0.5 });
        }
        const fr = s.cards[p].findIndex((c) => !c.up && c.k === "fresh");
        if (fr >= 0 && g.slot(s, "plot") && rng() < 0.4) {
            const best = Math.max(-1, ...opts.filter((o) => o.m.a === "buy").map((o) => o.v));
            if (best < 0.4) return { a: "play", i: fr };
        }
        // a full hand: don't buy more than can be placed
        if (s.hands[p].length >= s.limit[p]) opts.forEach((o) => o.m.a !== "card" && (o.v -= 1.5));
        if (s.tu.cards > 0) opts.push({ m: { a: "done" }, v: 0 });
        opts.sort((a, b) => b.v - a.v);
        return opts.length && opts[0].v > -0.5 ? opts[0].m : { a: "done" };
    }
    // phase 2: use what's on offer, play helpful cards, place the best plot
    const ab = g.abilities(s, p).filter((x) => x.w !== "nav" && (x.w !== "mafia" || s.money[p] > 12) && (x.w !== "gear" || rng() < 0.2) && (x.w !== "silo" || C.points(s, lead(s, p)) >= C.points(s, p)));
    if (ab.length) return { a: "use", cell: ab[0].cell, w: ab[0].w };
    const card = (k) => s.cards[p].findIndex((c) => !c.up && c.k === k);
    if (card("many") >= 0 && !s.tu.many && s.hands[p].length >= 2) return { a: "play", i: card("many") };
    if (card("block") >= 0 && C.oppPlots && rng() < 0.6) {
        const L = lead(s, p);
        if (Object.keys(s.cities[L]).some((cell) => C.plotPts(s, L, cell) >= 2)) return { a: "play", i: card("block") };
    }
    if (card("clear6") >= 0 && Object.keys(s.cities[p]).some((cell) => s.cities[p][cell].k !== "start" && C.near(s.cities[p], cell).length === 6 && C.plotPts(s, p, cell) <= 1)) return { a: "play", i: card("clear6") };
    if (card("freeze") >= 0 && rng() < 0.3) return { a: "play", i: card("freeze") };
    const spots = g.placeSpots(s, p);
    if (spots) {
        let best = null;
        s.hands[p].forEach((h, i) => {
            const b = bestSpot(s, p, h.k, h.c, spots[i]);
            if (b && (!best || b.v + rng() * noise * 0.5 > best.v)) best = { ...b, h: i };
        });
        if (best && best.v > 0.15) return { a: "place", h: best.h, cell: best.cell, rot: best.rot };
    }
    // plots not worth placing are worth $1 thrown away (keep one decent one for later)
    const junk = s.hands[p].map((h, i) => ({ i, v: plotValue(g, s, p, h) })).sort((a, b) => a.v - b.v);
    if (junk.length && junk[0].v < 0.3 && (junk.length > 1 || KINDS[s.hands[p][junk[0].i].k].$ === 0)) return { a: "toss", h: junk[0].i };
    return { a: "done" };
}
module.exports = { choose, worth, CARDS };
