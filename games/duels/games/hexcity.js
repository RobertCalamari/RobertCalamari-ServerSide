// Hex City (Robbie's board game): everyone builds their own city of hex plots. Phase 1 (fewest points first): buy a plot
// from the shop, the top of the pile blind ($4) or a card ($4), or take a free plot. Phase 2 (most points first): place a
// plot from your hand (turn it to fit) and play cards. Plots score, pay and mess with each other by their text
// (hexcity/data.js). First to 10 points after a phase 2 wins; if the pile runs out, most points wins.
const { ranked, seats } = require("../rank");
const { KINDS, CARDS, COLORS, CNAME, CARD_COPIES } = require("../hexcity/data");
const C = require("../hexcity/city");
const { step, xCell, near, kinds, active, adj, cols, points, income, fits, price, safe, rim, count, others, most, cardsDown } = C;

const WIN = 10, HAND = 3, START = 3, SHOP = 6, BLIND = 4, CARD = 5, CARD_UP = 2, FREE$ = 2, CARDS_MAX = 4;
const TURN_MS = 75000, ASK_MS = 35000;
const shuffle = (a, rng) => {
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
};
const CITY0 = "0,0";
const say = (s, t) => {
    s.log.push(t);
    if (s.log.length > 40) s.log.shift();
};
const kn = (k) => KINDS[k].n;
const nameOf = (t) => kn(t.k);
const gain = (s, p, v) => (s.money[p] = Math.max(0, s.money[p] + v));
const plots = (s, p) => Object.keys(s.cities[p]).length;
const sortShop = (s) => s.shop.sort((a, b) => KINDS[a.k].$ - KINDS[b.k].$ || kn(a.k).localeCompare(kn(b.k)));
const newId = (s) => ++s.ids;
const mk = (s, k, c) => ({ id: newId(s), k, c: c === undefined ? KINDS[k].c : c });

// ---------- money, cards, removing ----------
function steal(s, from, to, amt) {
    const take = Math.min(amt, s.money[from]);
    if (take <= 0) return 0;
    s.money[from] -= take;
    const thorny = Object.keys(s.cities[from]).some((cell) => s.cities[from][cell].k === "thorny" && active(s, from, cell) && near(s.cities[from], cell).length >= 3);
    const keep = thorny ? take - 1 : take;
    s.money[to] += keep;
    s.stolen[to] += take;
    say(s, "@" + to + " stole $" + take + " from @" + from + (thorny ? " (the Thorny Bushes kept $1)" : ""));
    done(s, to, "stealPt");
    done(s, to, "steal5");
    return take;
}
// a played card that earned points stays face up in front of you, holding them
function keepUp(s, p, k, pts) {
    const i = s.used.lastIndexOf(k);
    if (i >= 0) s.used.splice(i, 1);
    s.cards[p].push({ k, up: true, pts });
}
// points that can't be taken go on your Starting Plot
function toStart(s, p, n) {
    const t = Object.values(s.cities[p]).find((x) => x.k === "start");
    if (t) t.b = (t.b || 0) + n;
    else s.perm[p] += n;
}
// a face-down "reveal when completed" card pays out once
function done(s, p, k) {
    const c = s.cards[p].find((x) => x.k === k && !x.up);
    if (!c) return;
    c.up = true;
    if (k === "stealPt" || k === "ringPt") c.pts = 1;
    else gain(s, p, 5);
    say(s, "@" + p + " revealed " + CARDS[k].n + (k.endsWith("Pt") ? ": +1 point" : ": +$5"));
}
function draw(s, p, n, ctx) {
    for (let i = 0; i < n; i++) {
        if (!s.deck.length) return;
        const k = s.deck.pop();
        s.drew[p]++;
        const startups = Object.keys(s.cities[p]).filter((cell) => s.cities[p][cell].k === "startup" && active(s, p, cell) && adj(s, p, cell, "B") >= 2).length;
        if (startups) gain(s, p, startups);
        done(s, p, "draw5");
        if (CARDS[k].t === "drawn") {
            s.used.push(k);
            s.q.unshift({ k: "drawn", s: p, c: k });
        } else s.cards[p].push({ k, up: false });
    }
}
function remove(s, p, cell, why) {
    const t = s.cities[p][cell];
    if (!t || t.k === "start") return null;
    delete s.cities[p][cell];
    const stocks = Object.keys(s.cities[p]).filter((c) => s.cities[p][c].k === "stock" && active(s, p, c) && C.sec(s, p, c)).length;
    if (stocks) gain(s, p, -stocks);
    if (why) say(s, why.replace("#", nameOf(t)));
    return t;
}
// ---------- placing ----------
// best turn for a plot forced into a spot (keeps the most points), or null if it can't fit
function bestRot(s, p, cell, k, o) {
    let best = null;
    for (let rot = 0; rot < 6; rot++) {
        if (!fits(s, p, cell, k, rot, o)) continue;
        s.cities[p][cell] = { id: 0, k, c: KINDS[k].c, rot };
        const v = points(s, p);
        delete s.cities[p][cell];
        if (best === null || v > best.v) best = { rot, v };
    }
    return best && best.rot;
}
// put a plot down in p's city and queue everything that comes with it
function put(s, p, cell, plot, rot, ctx, how) {
    const t = { id: plot.id || newId(s), k: plot.k, c: plot.c, rot, dis: null, b: plot.b || 0, f: {} };
    s.cities[p][cell] = t;
    s.placed[p]++;
    say(s, "@" + p + " " + (how || "placed") + " " + nameOf(t));
    const city = s.cities[p];
    const ns = near(city, cell);
    const mine = cols(s, p, cell);
    for (const m of ns) {
        if (m.t.k === "mines" && active(s, p, m.cell) && C.sec(s, p, m.cell)) {
            gain(s, p, -1);
            say(s, "@" + p + " built on the Mine Field: -$1");
        }
    }
    for (const tr of s.traps) if (ns.some((m) => cols(s, p, m.cell).includes(tr.c))) {
        gain(s, p, -1);
        say(s, "@" + p + " hit the " + CNAME[tr.c] + " Toll Road: -$1");
    }
    for (const m of ns) {
        if (!active(s, p, m.cell)) continue;
        const k = m.t.k;
        if (k === "alley" && mine.includes("Y")) s.q.push({ k: "stealFrom", s: p, amt: 1, why: "Sketchy Alley: steal $1 from" });
        if (k === "gang" && mine.includes("R")) s.q.push({ k: "stealCard", s: p });
        if (k === "garden" && mine.includes("G")) { gain(s, p, 2); say(s, "@" + p + "'s Garden of Plenty: +$2"); }
        if (k === "recycle" && mine.includes("G")) s.q.push({ k: "recycle", s: p, cell: m.cell });
        if (k === "gas") s.q.push({ k: "gas", s: p });
        if (k === "sky") {
            const nn = near(city, m.cell).length;
            const sc = C.sec(s, p, m.cell);
            if (nn === 3 && !m.t.f.s3) { m.t.f.s3 = 1; gain(s, p, 4); say(s, "@" + p + "'s Skyscraper: +$4"); }
            if (nn === 6 && sc && !m.t.f.s6) { m.t.f.s6 = 1; gain(s, p, 4); say(s, "@" + p + "'s Skyscraper: +$4"); }
        }
    }
    if (t.k === "recycle") s.q.push({ k: "recycle", s: p, cell });
    if (KINDS[t.k].act) s.q.push({ k: "act", s: p, cell, id: t.id });
    return t;
}
// a plot pushed into a spot by an effect: it has to go there if it can, otherwise it's thrown away
function force(s, p, cell, plot, ctx, o, how) {
    if (s.cities[p][cell]) return false;
    const rot = plot.rot !== undefined && fits(s, p, cell, plot.k, plot.rot, o) ? plot.rot : bestRot(s, p, cell, plot.k, o);
    if (rot === null) {
        say(s, kn(plot.k) + " didn't fit and was thrown away");
        return false;
    }
    put(s, p, cell, plot, rot, ctx, how);
    return true;
}
function swapCells(s, a, ca, b, cb) {
    const x = s.cities[a][ca], y = s.cities[b][cb];
    s.cities[a][ca] = y;
    s.cities[b][cb] = x;
}
// ---------- choices ----------
const downIdx = (s, p) => s.cards[p].map((c, i) => (c.up ? -1 : i)).filter((i) => i >= 0);
const ownPlots = (s, p, ok = () => true) => Object.keys(s.cities[p]).filter((cell) => s.cities[p][cell].k !== "start" && ok(cell)).map((cell) => ({ s: p, cell }));
const oppPlots = (s, p, ok = () => true) => others(s, p).flatMap((q) => Object.keys(s.cities[q]).filter((cell) => s.cities[q][cell].k !== "start" && !safe(s, q, cell) && ok(q, cell)).map((cell) => ({ s: q, cell })));
function ask(s, a) {
    if (a.t !== "pick" && a.t !== "color" && !a.opts.length) return false;
    s.ask = a;
    return true;
}
// spots and turns a plot could go into in p's city
function spotsFor(s, p, k, o = {}) {
    const out = [];
    for (const cell of o.cells || rim(s.cities[p])) {
        const rots = [0, 1, 2, 3, 4, 5].filter((r) => fits(s, p, cell, k, r, o));
        if (rots.length) out.push({ cell, rots });
    }
    return out;
}

// actions (top text "Action:"), run once when placed
function action(s, p, cell, ctx) {
    const city = s.cities[p];
    const t = city[cell];
    if (!t || !active(s, p, cell)) return;
    const ns = near(city, cell);
    const sc = C.sec(s, p, cell);
    const xc = xCell(t, cell);
    const nm = nameOf(t);
    switch (t.k) {
        case "glue":
            if (s.free.length) force(s, p, xc, s.free.pop(), ctx, { okX: cell }, "got a free plot from the Glue Factory:");
            break;
        case "grocery":
            if (kinds(ns) >= 5 && s.pile.length) force(s, p, xc, s.pile.pop(), ctx, { okX: cell }, "got a plot from the Grocery Store:");
            break;
        case "saboteur":
            if (kinds(ns) >= 5) ask(s, { s: p, k: "sab", t: "plot", why: "Saboteur: pick an opponent's plot to disable for good", opts: oppPlots(s, p, (q, c) => s.cities[q][c].dis !== "perm") });
            break;
        case "military":
            if (C.groupOf(s, p, cell, "R").length >= 6) ask(s, { s: p, k: "mil1", t: "plot", why: "Military Base: pick one of your plots to swap", opts: ownPlots(s, p), d: { cell } });
            break;
        case "wildfire": {
            const g = adj(s, p, cell, "G");
            if (g) ask(s, { s: p, k: "fire", t: "seat", why: "Wild Fire: who loses $" + g + "?", opts: others(s, p), d: { g } });
            break;
        }
        case "whitehouse":
            if (kinds(ns) >= 5 && !city[xc]) ask(s, { s: p, k: "wh1", t: "seat", why: "White House: pick an opponent to give you a plot", opts: others(s, p).filter((q) => ownPlots(s, q).length), d: { xc } });
            break;
        case "crypto":
            if (adj(s, p, cell, "Y") === 4) ask(s, { s: p, k: "crypto", t: "seat", why: "Crypto Coin Reserve: swap money with", opts: others(s, p), skip: true });
            break;
        case "casino":
            if (s.money[p] >= 12) ask(s, { s: p, k: "casino", t: "plot", why: "Casino: pay $12 to steal a point from an opponent's plot?", opts: oppPlots(s, p, (q, c) => C.plotPts(s, q, c) > 0), skip: true, d: { id: t.id } });
            break;
        case "slums": {
            const k = Math.floor(count(s, p, "R") / 2);
            if (k) others(s, p).forEach((q) => steal(s, q, p, k));
            break;
        }
        case "club": {
            const k = Math.floor(cardsDown(s, p) / 3);
            if (k) others(s, p).forEach((q) => steal(s, q, p, k));
            break;
        }
        case "research": {
            const keep = sc && adj(s, p, cell, "G") >= 2;
            const before = s.cards[p].length;
            draw(s, p, 2, ctx);
            if (!keep) s.q.unshift({ k: "toss1", s: p, why: "Research Center: discard 1 card", from: before });
            break;
        }
        case "windmill":
            if (s.money[p] >= 7) ask(s, { s: p, k: "windmill", t: "pick", why: "Windmill: pay $7 to hold 1 more plot?", opts: ["Pay $7", "No thanks"] });
            break;
        case "pentagon":
            if (adj(s, p, cell, "R") >= 6) ask(s, { s: p, k: "pent1", t: "plot", why: "Pentagon: pick an opponent's plot to swap with one next to it", opts: oppPlots(s, p, (q, c) => near(s.cities[q], c).some((m) => m.t.k !== "start" && !safe(s, q, m.cell))) });
            break;
        case "foreman":
            if (adj(s, p, cell, "G") >= 4) ask(s, { s: p, k: "fore1", t: "plot", why: "Foreman's Office: pick a plot to swap with one next to it", opts: ownPlots(s, p, (c) => near(city, c).some((m) => m.t.k !== "start")), skip: true });
            break;
        case "bulk":
            ask(s, { s: p, k: "bet", t: "color", why: "Bulk Warehouse: name a color. Most of it after next round: +2 points, otherwise -1", opts: COLORS, d: { kind: "bulk", id: t.id } });
            break;
        case "hotdog":
            ask(s, { s: p, k: "bet", t: "color", why: "Hot Dog Stand: name a color. Least of it after next round: +1 point, otherwise it's destroyed", opts: COLORS, d: { kind: "hotdog", id: t.id } });
            break;
        case "vineyard": {
            const g = adj(s, p, cell, "G");
            gain(s, p, 2 + g); say(s, "@" + p + "'s Vineyard: +$" + (2 + g));
            break;
        }
        case "market": {
            const u = new Set(ns.flatMap((m) => cols(s, p, m.cell))).size;
            if (u) { gain(s, p, u); say(s, "@" + p + "'s Marketplace: +$" + u); }
            break;
        }
        case "stock": {
            const g = Math.floor(plots(s, p) / 2);
            gain(s, p, g);
            say(s, "@" + p + "'s Stock Market: +$" + g);
            break;
        }
        case "wallst": {
            const g = C.groupOf(s, p, cell, "Y").length;
            gain(s, p, g);
            say(s, "@" + p + "'s Wall Street: +$" + g);
            break;
        }
        default:
            return;
    }
    void nm;
}

// answers to choices: (state, ask, value, ctx)
const ANS = {
    stealFrom: (s, a, q) => steal(s, q, a.s, a.d.amt),
    // a face-up card can be taken too, with any points on it
    stealCard(s, a, q, ctx) {
        const list = s.cards[q];
        if (!list.length) return;
        const up = list.filter((c) => c.up);
        const pick = up.length && ctx.rng() < 0.5 ? up[Math.floor(ctx.rng() * up.length)] : null;
        const i = pick ? list.indexOf(pick) : Math.floor(ctx.rng() * list.length);
        const [c] = list.splice(i, 1);
        s.cards[a.s].push(c);
        say(s, "@" + a.s + " took " + (c.up ? "a face-up " + CARDS[c.k].n + (c.pts ? " (" + c.pts + " pt)" : "") : "a card") + " from @" + q);
    },
    gas1(s, a, i) {
        const [c] = s.cards[a.s].splice(i, 1);
        s.used.push(c.k);
        ask(s, { s: a.s, k: "gas2", t: "plot", why: "Gas Station: pick an Action plot to use again", opts: ownPlots(s, a.s, (cell) => KINDS[s.cities[a.s][cell].k].act && active(s, a.s, cell)) });
    },
    gas2: (s, a, v) => s.q.unshift({ k: "act", s: a.s, cell: v.cell, id: s.cities[a.s][v.cell].id }),
    sab(s, a, v) {
        s.cities[v.s][v.cell].dis = "perm";
        say(s, "@" + a.s + " disabled @" + v.s + "'s " + nameOf(s.cities[v.s][v.cell]) + " for good");
    },
    mil1: (s, a, v) => ask(s, { s: a.s, k: "mil2", t: "plot", why: "Military Base: swap it with which opponent's plot?", opts: oppPlots(s, a.s), d: { mine: v.cell } }),
    mil2(s, a, v) {
        swapCells(s, a.s, a.d.mine, v.s, v.cell);
        say(s, "@" + a.s + " swapped a plot with @" + v.s);
    },
    fire(s, a, q) {
        const lose = Math.min(s.money[q], a.d.g);
        gain(s, q, -lose);
        say(s, "@" + a.s + "'s Wild Fire cost @" + q + " $" + lose);
    },
    wh1: (s, a, q) => ask(s, { s: q, k: "wh2", t: "plot", why: "White House: pick one of your plots to give away", opts: ownPlots(s, q), d: { to: a.s, xc: a.d.xc } }),
    wh2(s, a, v, ctx) {
        const t = remove(s, a.s, v.cell);
        if (t) force(s, a.d.to, a.d.xc, t, ctx, { ign: true }, "got " + kn(t.k) + " from @" + a.s + ":");
    },
    crypto(s, a, q) {
        [s.money[a.s], s.money[q]] = [s.money[q], s.money[a.s]];
        say(s, "@" + a.s + " swapped money with @" + q);
    },
    casino(s, a, v) {
        const me = Object.values(s.cities[a.s]).find((t) => t.id === a.d.id);
        if (!me || s.money[a.s] < 12) return;
        gain(s, a.s, -12);
        s.cities[v.s][v.cell].b = (s.cities[v.s][v.cell].b || 0) - 1;
        me.b = (me.b || 0) + 1;
        say(s, "@" + a.s + "'s Casino took a point from @" + v.s);
    },
    toss1(s, a, i) {
        const [c] = s.cards[a.s].splice(i, 1);
        s.used.push(c.k);
    },
    windmill(s, a, i) {
        if (i !== 0 || s.money[a.s] < 7) return;
        gain(s, a.s, -7);
        s.limit[a.s]++;
        say(s, "@" + a.s + " can hold " + s.limit[a.s] + " plots now");
    },
    pent1: (s, a, v) => ask(s, { s: a.s, k: "pent2", t: "plot", why: "Pentagon: swap it with which plot next to it?", opts: near(s.cities[v.s], v.cell).filter((m) => m.t.k !== "start" && !safe(s, v.s, m.cell)).map((m) => ({ s: v.s, cell: m.cell })), d: { a: v } }),
    pent2(s, a, v) {
        swapCells(s, v.s, a.d.a.cell, v.s, v.cell);
        say(s, "@" + a.s + " swapped two of @" + v.s + "'s plots");
    },
    fore1: (s, a, v) => ask(s, { s: a.s, k: "fore2", t: "plot", why: "Foreman's Office: swap it with which plot next to it?", opts: near(s.cities[a.s], v.cell).filter((m) => m.t.k !== "start").map((m) => ({ s: a.s, cell: m.cell })), d: { a: v.cell } }),
    fore2(s, a, v) {
        swapCells(s, a.s, a.d.a, a.s, v.cell);
        say(s, "@" + a.s + " swapped two of their plots");
    },
    bet(s, a, c) {
        s.bets.push({ s: a.s, kind: a.d.kind, c, r: s.round + 1, id: a.d.id });
        say(s, "@" + a.s + " named " + CNAME[c] + " for the " + (a.d.kind === "bulk" ? "Bulk Warehouse" : "Hot Dog Stand"));
    },
    hand(s, a, i) {
        const [t] = s.hands[a.s].splice(i, 1);
        s.trash.push(t);
        gain(s, a.s, 1);
        say(s, "@" + a.s + " threw away " + kn(t.k) + ": +$1");
    },
    cut(s, a, i) {
        if (!s.shop.length) return;
        const t = i === 0 ? s.shop.shift() : s.shop.pop();
        s.trash.push(t);
        say(s, "@" + a.s + " cleared " + kn(t.k) + " from the shop");
        refill(s);
    },
    front(s, a, i, ctx) {
        if (i === 0) gain(s, a.s, 10);
        else draw(s, a.s, 2, ctx);
    },
    trap(s, a, c) {
        s.traps.push({ c, by: a.s });
        say(s, "@" + a.s + " put up a " + CNAME[c] + " Toll Road");
    },
    clear6(s, a, v) {
        remove(s, a.s, v.cell, "@" + a.s + " cleared their # for 2 points");
        toStart(s, a.s, 2);
        keepUp(s, a.s, "clear6", 0);
    },
    block(s, a, v) {
        s.cities[v.s][v.cell].dis = { pay: a.s };
        say(s, "@" + a.s + " put Red Tape on @" + v.s + "'s " + nameOf(s.cities[v.s][v.cell]));
    },
    sell(s, a, v) {
        const t = s.cities[a.s][v.cell];
        const g = 2 * KINDS[t.k].$;
        remove(s, a.s, v.cell, "@" + a.s + " sold their # for $" + g);
        gain(s, a.s, g);
    },
    move1(s, a, v) {
        const t = s.cities[a.s][v.cell];
        delete s.cities[a.s][v.cell];
        const opts = spotsFor(s, a.s, t.k).filter((o) => o.cell !== v.cell);
        s.cities[a.s][v.cell] = t;
        ask(s, { s: a.s, k: "move2", t: "spot", why: "Relocate: where does your " + nameOf(t) + " go?", opts, d: { from: v.cell, k: t.k }, of: t.k });
    },
    move2(s, a, v, ctx) {
        const t = s.cities[a.s][a.d.from];
        delete s.cities[a.s][a.d.from];
        s.placed[a.s]--;
        put(s, a.s, v.cell, t, v.rot, ctx, "moved");
    },
    mafia(s, a, v) {
        gain(s, a.s, -5);
        s.cities[v.s][v.cell].dis = { r: s.round };
        say(s, "@" + a.s + "'s Mafia Hideout shut down @" + v.s + "'s " + nameOf(s.cities[v.s][v.cell]) + " this round");
    },
    silo(s, a, v) {
        remove(s, v.s, v.cell, "@" + a.s + "'s Nuclear Silo destroyed @" + v.s + "'s #");
        const cell = a.d.cell;
        near(s.cities[a.s], cell).forEach((m) => remove(s, a.s, m.cell));
        remove(s, a.s, cell, "…and @" + a.s + "'s # went with it");
    },
    lab: (s, a, i) => ANS.toss1(s, a, i),
    nav(s, a, v, ctx) {
        swapCells(s, a.s, a.d.cell, a.s, v.cell);
        say(s, "@" + a.s + " switched the Navigation Center with their " + nameOf(s.cities[a.s][a.d.cell]));
        const t = s.cities[a.s][a.d.cell];
        if (KINDS[t.k].act) s.q.unshift({ k: "act", s: a.s, cell: a.d.cell, id: t.id });
    },
    carto1: (s, a, q) => {
        const top = s.free[s.free.length - 1];
        ask(s, { s: a.s, k: "carto2", t: "spot", why: "Cartographer: where in @" + q + "'s city does the " + kn(top.k) + " go?", opts: spotsFor(s, q, top.k), d: { q }, city: q, of: top.k });
    },
    carto2(s, a, v, ctx) {
        put(s, a.d.q, v.cell, s.free.pop(), v.rot, ctx, "got a plot from @" + a.s + "'s Cartographer:");
    },
    hunt(s, a, v) {
        const t = remove(s, v.s, v.cell, "@" + a.s + "'s Hunter's Stand sent @" + v.s + "'s # back to their hand");
        if (t) s.hands[v.s].push({ id: t.id, k: t.k, c: t.c });
    },
    beach(s, a, i) {
        const top = s.pile.splice(-3).reverse();
        const [got] = top.splice(i, 1);
        s.hands[a.s].push(got);
        s.pile.unshift(...top);
        say(s, "@" + a.s + "'s Beach found a plot");
    },
    wild(s, a, v, ctx) {
        put(s, a.s, v.cell, s.free.pop(), v.rot, ctx, "put a free plot on the Wildlife Reserve:");
    },
};
const ANSWER_TYPE = { stealFrom: "seat", stealCard: "seat" };
void ANSWER_TYPE;

// queued effects
const EFF = {
    act: (s, e, ctx) => {
        const t = s.cities[e.s][e.cell];
        if (t && t.id === e.id) action(s, e.s, e.cell, ctx);
    },
    stealFrom: (s, e) => ask(s, { s: e.s, k: "stealFrom", t: "seat", why: e.why, opts: others(s, e.s).filter((q) => s.money[q] > 0), d: { amt: e.amt } }),
    stealCard: (s, e) => ask(s, { s: e.s, k: "stealCard", t: "seat", why: "Gang Hideout: take a card from", opts: others(s, e.s).filter((q) => s.cards[q].length) }),
    recycle(s, e) {
        const t = s.cities[e.s][e.cell];
        if (!t || !active(s, e.s, e.cell)) return;
        const g = Math.floor(C.groupOf(s, e.s, e.cell, "G").filter((c) => c !== e.cell).length / 2);
        if (g) { gain(s, e.s, g); say(s, "@" + e.s + "'s Recycling Center: +$" + g); }
    },
    gas(s, e) {
        if (!cardsDown(s, e.s) || !ownPlots(s, e.s, (cell) => KINDS[s.cities[e.s][cell].k].act && active(s, e.s, cell)).length) return;
        ask(s, { s: e.s, k: "gas1", t: "card", why: "Gas Station: discard a card to use an Action plot again?", opts: downIdx(s, e.s), skip: true });
    },
    toss1: (s, e) => cardsDown(s, e.s) && ask(s, { s: e.s, k: "toss1", t: "card", why: e.why, opts: downIdx(s, e.s) }),
    drawn(s, e, ctx) {
        const p = e.s;
        const all = seats(s.money.length);
        const k = e.c;
        let ok = false;
        if (k === "mostY") { ok = most(all.map((q) => count(s, q, "Y")), p); if (ok) gain(s, p, 10); }
        if (k === "mostPlots") { ok = most(all.map((q) => plots(s, q)), p); if (ok) { toStart(s, p, 1); keepUp(s, p, k, 0); } }
        if (k === "mostMoney") { ok = most(s.money, p); if (ok) { toStart(s, p, 1); keepUp(s, p, k, 0); } }
        if (k === "mostR") { ok = most(all.map((q) => count(s, q, "R")), p); if (ok) others(s, p).forEach((q) => steal(s, q, p, 2)); }
        if (k === "mostB") { ok = most(all.map((q) => count(s, q, "B")), p); if (ok) draw(s, p, 2, ctx); }
        if (k === "under") { const v = all.map((q) => points(s, q)); ok = v.every((x) => x >= v[p]); if (ok) gain(s, p, 6); }
        if (k === "fair") { ok = most(all.map((q) => points(s, q)), p); if (ok) others(s, p).forEach((q) => gain(s, q, 3)); }
        if (k === "mostPts") { ok = most(all.map((q) => points(s, q)), p); if (ok) ask(s, { s: p, k: "front", t: "pick", why: "Front Runner: $10 or 2 more cards?", opts: ["Gain $10", "Draw 2 cards"] }); }
        say(s, "@" + p + " drew " + CARDS[k].n + (ok ? " and it paid off" : ", no luck"));
    },
    limit(s, e) {
        if (s.hands[e.s].length > s.limit[e.s]) {
            s.q.unshift({ k: "limit", s: e.s });
            ask(s, { s: e.s, k: "hand", t: "hand", why: "You can only hold " + s.limit[e.s] + " plots. Throw one away (+$1)", opts: s.hands[e.s].map((_, i) => i) });
        }
    },
    climit(s, e) {
        if (cardsDown(s, e.s) > CARDS_MAX) {
            s.q.unshift({ k: "climit", s: e.s });
            ask(s, { s: e.s, k: "toss1", t: "card", why: "You can only keep " + CARDS_MAX + " face-down cards. Discard one", opts: downIdx(s, e.s) });
        }
    },
    endInc(s, e) {
        let tot = 0;
        for (const cell of Object.keys(s.cities[e.s])) tot += income(s, e.s, cell, "end");
        if (tot) { gain(s, e.s, tot); say(s, "@" + e.s + " " + (tot > 0 ? "earned $" + tot : "paid $" + -tot) + " at the end of the turn"); }
    },
    next: (s, e, ctx) => next(s, ctx),
    cut(s) {
        const order = rankOrder(s, "low");
        if (s.shop.length) ask(s, { s: order[0], k: "cut", t: "pick", why: "Fewest points: clear the cheapest or priciest plot from the shop", opts: ["Cheapest: " + kn(s.shop[0].k), "Priciest: " + kn(s.shop[s.shop.length - 1].k)] });
    },
    phase2: (s, e, ctx) => startPhase(s, "p2", ctx),
    tally: (s, e, ctx) => tally(s, ctx),
};

// after anything changes: Bomb Factories go off, Casinos fall, Trade Hubs pay, full rings reveal cards
function settle(s) {
    for (let loop = 0; loop < 6; loop++) {
        let again = false;
        for (const p of seats(s.money.length)) {
            const city = s.cities[p];
            for (const cell of Object.keys(city)) {
                const t = city[cell];
                if (!t) continue;
                const ns = near(city, cell);
                if (t.k === "bomb" && ns.length === 6 && active(s, p, cell)) {
                    const keep = xCell(t, cell);
                    ns.forEach((m) => m.cell !== keep && remove(s, p, m.cell));
                    t.b = (t.b || 0) + 1;
                    say(s, "@" + p + "'s Bomb Factory went off and gained a point");
                    again = true;
                }
                if (t.k === "casino" && C.base(s, p, cell) && C.sec(s, p, cell) && ns.some((m) => m.t.c && m.t.c !== "R")) {
                    remove(s, p, cell, "@" + p + "'s Casino was next to another color and got shut down");
                    again = true;
                }
                if (t.k === "tradehub" && !t.f.paid && active(s, p, cell) && adj(s, p, cell, "B") >= 2 && adj(s, p, cell, "R") >= 2 && adj(s, p, cell, "P") >= 2) {
                    t.f.paid = 1;
                    const g = 2 * count(s, p, "G");
                    gain(s, p, g);
                    say(s, "@" + p + "'s Trade Hub paid $" + g);
                }
                if (ns.length === 6 && COLORS.some((c) => ns.every((m) => cols(s, p, m.cell).includes(c)))) {
                    done(s, p, "ringPt");
                    done(s, p, "ring5");
                }
            }
        }
        if (!again) return;
    }
}
function pump(s, ctx) {
    for (let guard = 0; guard < 500 && !s.ask && s.q.length && !s.over; guard++) {
        const e = s.q.shift();
        EFF[e.k](s, e, ctx);
        settle(s);
    }
}

// ---------- rounds ----------
function refill(s) {
    if (s.frozen) return;
    while (s.shop.length < SHOP && s.pile.length) s.shop.push(s.pile.pop());
    sortShop(s);
}
// seats from fewest points (ties: less money, then fewer plots placed, then the starting order)
function rankOrder(s, dir) {
    const all = seats(s.money.length).map((p) => ({ p, v: points(s, p), m: s.money[p], n: s.placed[p], o: s.first.indexOf(p) }));
    all.sort((a, b) => a.v - b.v || a.m - b.m || a.n - b.n || a.o - b.o);
    const o = all.map((x) => x.p);
    return dir === "low" ? o : o.reverse();
}
function startRound(s, ctx) {
    s.round++;
    s.traps = [];
    s.frozen = s.freezeAt === s.round;
    for (const p of seats(s.money.length)) {
        let tot = 0;
        for (const cell of Object.keys(s.cities[p])) tot += income(s, p, cell, "start");
        // Tax Offices: opponents with more Reds pay $1
        for (const cell of Object.keys(s.cities[p])) {
            if (s.cities[p][cell].k !== "tax" || !active(s, p, cell) || adj(s, p, cell, "R") < 3) continue;
            others(s, p).forEach((q) => {
                if (count(s, q, "R") > count(s, p, "R") && s.money[q] > 0) { s.money[q]--; tot++; }
            });
        }
        gain(s, p, tot);
        if (tot) say(s, "@" + p + " " + (tot > 0 ? "earned $" + tot : "paid $" + -tot) + " to start the round");
    }
    startPhase(s, "p1", ctx);
}
function startPhase(s, ph, ctx) {
    s.phase = ph;
    s.order = rankOrder(s, ph === "p1" ? "low" : "high");
    s.ti = 0;
    beginTurn(s, ctx);
}
function beginTurn(s, ctx) {
    const p = s.order[s.ti];
    s.cur = p;
    s.tu = { any: 1, plot: 0, card: 0, dam: 0, took: false, placed: 0, many: false, ab: {}, extra: false, cards: 0, paidFree: false };
    if (s.phase === "p1") {
        const has = (k, ok) => Object.keys(s.cities[p]).some((cell) => s.cities[p][cell].k === k && active(s, p, cell) && ok(cell));
        if (has("greenhouse", (c) => near(s.cities[p], c).length === 6)) s.tu.plot++;
        if (has("lake", (c) => adj(s, p, c, "G") >= 6)) s.tu.card++;
        if (has("dam", (c) => adj(s, p, c, "B") >= 6)) s.tu.dam = 1;
    }
    s.turnId++;
}
// p's turn ends: end-of-turn money (phase 2), hand limit, then the next player
function endTurn(s, ctx) {
    const p = s.cur;
    if (s.phase === "p1" && !s.tu.took && s.free.length) {
        s.hands[p].push(s.free.pop());
        say(s, "@" + p + " picked up a free plot");
    }
    if (s.phase === "p2") s.q.push({ k: "endInc", s: p });
    s.q.push({ k: "limit", s: p }, { k: "climit", s: p }, { k: "next" });
    s.cur = null;
    pump(s, ctx);
}
function next(s, ctx) {
    s.ti++;
    if (s.ti < s.order.length) return beginTurn(s, ctx);
    s.cur = null;
    if (s.phase === "p1") {
        s.q.push({ k: "cut" });
        if (s.frozen) { s.frozen = false; refill(s); }
        s.q.push({ k: "phase2" });
    } else s.q.push({ k: "tally" });
}
function tally(s, ctx) {
    const all = seats(s.money.length);
    for (const b of s.bets.filter((x) => x.r === s.round)) {
        const n = all.map((q) => count(s, q, b.c));
        if (b.kind === "bulk") {
            const ok = most(n, b.s) || (n[b.s] > 0 && n.every((v) => v <= n[b.s]));
            const t = Object.values(s.cities[b.s]).find((x) => x.id === b.id);
            if (t) t.b = (t.b || 0) + (ok ? 2 : -1);
            say(s, "@" + b.s + "'s Bulk Warehouse: " + (ok ? "+2 points" : "-1 point"));
        } else {
            const ok = n.every((v) => v >= n[b.s]);
            for (const cell of Object.keys(s.cities[b.s])) {
                const t = s.cities[b.s][cell];
                if (t.id !== b.id) continue;
                if (ok) { t.b = (t.b || 0) + 1; say(s, "@" + b.s + "'s Hot Dog Stand: +1 point"); } else remove(s, b.s, cell, "@" + b.s + "'s # closed down");
            }
        }
    }
    s.bets = s.bets.filter((x) => x.r > s.round);
    settle(s);
    const pts = all.map((p) => points(s, p));
    if (Math.max(...pts) >= WIN || (!s.pile.length && !s.shop.length)) {
        s.over = true;
        s.phase = "over";
        s.final = pts;
        return;
    }
    startRound(s, ctx);
}

// ---------- abilities: plots you can use on your phase 2 turn ----------
function abilities(s, p) {
    if (s.over || s.ask || s.cur !== p || s.phase !== "p2") return [];
    const out = [];
    const city = s.cities[p];
    for (const cell of Object.keys(city)) {
        const t = city[cell];
        if (t.dis && t.dis.pay !== undefined && s.money[p] >= 5) out.push({ cell, w: "pay", label: "Pay @" + t.dis.pay + " $5 to clear the Red Tape" });
        if (!active(s, p, cell)) continue;
        const ns = near(city, cell);
        const used = s.tu.ab[t.id];
        const xc = xCell(t, cell);
        const x = xc && city[xc];
        const add = (label) => out.push({ cell, w: t.k, label });
        switch (t.k) {
            case "mafia": if (ns.length === 1 && s.money[p] >= 5 && !used && oppPlots(s, p).length) add("Pay $5: disable an opponent's plot this round"); break;
            case "silo": if (!t.f.once && adj(s, p, cell, "Y") >= 4 && adj(s, p, cell, "P") >= 2 && oppPlots(s, p).length) add("Launch: destroy an opponent's plot (and this and its neighbours)"); break;
            case "lab": if (!used && adj(s, p, cell, "G") === 3 && s.money[p] >= 5) add("Pay $5: draw 2 cards, discard 1"); break;
            case "gear": if (!used && ns.length >= 3 && x && x.k !== "start") add("Turn the " + kn(x.k) + " one step"); break;
            case "tower": if (!used && x && KINDS[x.k].act && x.c && C.biggest(s, p, x.c) > 0 && others(s, p).every((q) => C.biggest(s, q, x.c) <= C.biggest(s, p, x.c))) add("Use the " + kn(x.k) + "'s Action"); break;
            case "nav": if (!t.f.once && ns.length === 6) add("Switch it with one of your plots"); break;
            case "carto": if (!t.f.once && adj(s, p, cell, "R") === 4 && s.free.length) add("Put the top free plot in an opponent's city"); break;
            case "hunters": if (!t.f.once && adj(s, p, cell, "G") >= 6 && oppPlots(s, p).length) add("Send an opponent's plot back to their hand"); break;
            case "beach": if (!t.f.once && adj(s, p, cell, "B") >= 3 && s.pile.length) add("Look at the top 3 plots and take 1"); break;
            case "exchange": if (!used && adj(s, p, cell, "Y") === 3 && s.money[p] >= 4) add("Pay $4: draw a card"); break;
            case "wildlife": if (!used && s.free.length && C.xOn && [0, 1, 2, 3, 4, 5].some((d) => C.xOn(t, d) && !city[step(cell, d)])) add("Put the top free plot on an X spot"); break;
            default:
        }
    }
    return out;
}
function useAbility(s, p, cell, w, ctx) {
    const city = s.cities[p];
    const t = city[cell];
    if (w === "pay") {
        const by = t.dis.pay;
        gain(s, p, -5);
        s.money[by] += 5;
        t.dis = null;
        say(s, "@" + p + " paid @" + by + " $5 to clear the Red Tape");
        return;
    }
    s.tu.ab[t.id] = 1;
    const xc = xCell(t, cell);
    switch (w) {
        case "mafia": ask(s, { s: p, k: "mafia", t: "plot", why: "Mafia Hideout: pick a plot to shut down this round", opts: oppPlots(s, p), skip: true }); break;
        case "silo": t.f.once = 1; ask(s, { s: p, k: "silo", t: "plot", why: "Nuclear Silo: pick an opponent's plot to destroy", opts: oppPlots(s, p), d: { cell } }); break;
        case "lab": gain(s, p, -5); draw(s, p, 2, ctx); s.q.push({ k: "toss1", s: p, why: "Laboratory: discard 1 card" }); break;
        case "gear": city[xc].rot = (city[xc].rot + 1) % 6; say(s, "@" + p + " turned their " + nameOf(city[xc])); break;
        case "tower": s.q.push({ k: "act", s: p, cell: xc, id: city[xc].id }); break;
        case "nav": t.f.once = 1; ask(s, { s: p, k: "nav", t: "plot", why: "Navigation Center: switch with which plot?", opts: ownPlots(s, p, (c) => c !== cell), d: { cell } }); break;
        case "carto": t.f.once = 1; ask(s, { s: p, k: "carto1", t: "seat", why: "Cartographer: whose city gets the free plot?", opts: others(s, p).filter((q) => spotsFor(s, q, s.free[s.free.length - 1].k).length) }); break;
        case "hunters": t.f.once = 1; ask(s, { s: p, k: "hunt", t: "plot", why: "Hunter's Stand: pick an opponent's plot to send back to their hand", opts: oppPlots(s, p) }); break;
        case "beach": t.f.once = 1; ask(s, { s: p, k: "beach", t: "pick", why: "Beach: take one of the top 3 plots (the rest go to the bottom)", opts: s.pile.slice(-3).reverse().map((x) => kn(x.k) + " · $" + KINDS[x.k].$), plots: s.pile.slice(-3).reverse() }); break;
        case "exchange": gain(s, p, -4); draw(s, p, 1, ctx); break;
        case "wildlife": {
            const cells = [0, 1, 2, 3, 4, 5].filter((d) => C.xOn(t, d) && !city[step(cell, d)]).map((d) => step(cell, d));
            const top = s.free[s.free.length - 1];
            ask(s, { s: p, k: "wild", t: "spot", why: "Wildlife Reserve: where does the " + kn(top.k) + " go?", opts: spotsFor(s, p, top.k, { ign: true, cells }), skip: true, of: top.k });
            break;
        }
        default:
    }
}
// action cards
function playCard(s, p, i, ctx) {
    const c = s.cards[p][i];
    const d = CARDS[c.k];
    const mineTargets = { clear6: ownPlots(s, p, (cell) => near(s.cities[p], cell).length === 6), sell: ownPlots(s, p), move: ownPlots(s, p), block: oppPlots(s, p, (q, cell) => !s.cities[q][cell].dis) };
    if (c.k in mineTargets && !mineTargets[c.k].length) return { error: "Nothing to use it on." };
    s.cards[p].splice(i, 1);
    s.used.push(c.k);
    say(s, "@" + p + " played " + d.n);
    switch (c.k) {
        case "trap": ask(s, { s: p, k: "trap", t: "color", why: "Toll Road: pick a color", opts: COLORS }); break;
        case "freeze": s.freezeAt = s.round + 1; break;
        case "extra": s.tu.plot++; s.tu.extra = true; break;
        case "clear6": ask(s, { s: p, k: "clear6", t: "plot", why: "Urban Renewal: remove which plot for 2 points?", opts: mineTargets.clear6 }); break;
        case "block": ask(s, { s: p, k: "block", t: "plot", why: "Red Tape: pick an opponent's plot", opts: mineTargets.block }); break;
        case "sell": ask(s, { s: p, k: "sell", t: "plot", why: "Sell Off: sell which plot for double its cost?", opts: mineTargets.sell }); break;
        case "move": ask(s, { s: p, k: "move1", t: "plot", why: "Relocate: move which plot?", opts: mineTargets.move }); break;
        case "many": s.tu.many = true; break;
        case "fresh":
            s.trash.push(...s.shop.splice(0));
            s.shop = [];
            while (s.shop.length < SHOP && s.pile.length) s.shop.push(s.pile.pop());
            sortShop(s);
            say(s, "@" + p + " cleared the whole shop");
            break;
        default:
    }
    return { ok: true };
}

const cardCost = (s) => CARD + CARD_UP * s.tu.cards;
// what a seat may do right now
function slot(s, type) {
    const tu = s.tu;
    if (tu[type] > 0) return type;
    if (tu.any > 0) return "any";
    if (tu.dam > 0 && tu.usedAny && tu.usedAny !== type) return "dam";
    return null;
}
function use(s, type) {
    const k = slot(s, type);
    s.tu[k]--;
    if (k === "any") s.tu.usedAny = type;
    s.tu.took = true;
}
function canPlace(s, p) {
    return s.phase === "p2" && s.cur === p && !s.ask && (s.tu.many || s.tu.placed < 1);
}
function placeSpots(s, p) {
    if (!canPlace(s, p)) return null;
    return s.hands[p].map((h) => spotsFor(s, p, h.k));
}

function setup(players, rng) {
    const pile = [];
    const free = [];
    const s0 = { ids: 0 };
    for (const [k, d] of Object.entries(KINDS)) {
        if (d.c) for (let i = 0; i < 2; i++) pile.push(mk(s0, k, d.c));
        else if (d.free) for (const c of ["R", "B", "G", "Y"]) free.push(mk(s0, k, c));
    }
    const deck = [];
    Object.keys(CARDS).forEach((k) => { for (let i = 0; i < CARD_COPIES; i++) deck.push(k); });
    const first = shuffle(seats(players), rng);
    const s = {
        ids: s0.ids, round: 0, phase: "p1", order: [], ti: 0, cur: null, tu: null, turnId: 0, ask: null, q: [], log: [],
        money: new Array(players).fill(START), perm: new Array(players).fill(0), stolen: new Array(players).fill(0), placed: new Array(players).fill(0), drew: new Array(players).fill(0),
        limit: new Array(players).fill(HAND), hands: seats(players).map(() => []), cards: seats(players).map(() => []),
        cities: seats(players).map(() => ({})), pile: shuffle(pile, rng), free: shuffle(free, rng), deck: shuffle(deck, rng), used: [], trash: [], shop: [],
        bets: [], traps: [], freezeAt: 0, frozen: false, first, over: false, final: null, deadline: null, timed: true,
    };
    for (const p of seats(players)) s.cities[p][CITY0] = { id: newId(s), k: "start", c: null, rot: 0, dis: null, b: 0, f: {} };
    refill(s);
    return s;
}

// who the game is waiting on, and a timer that moves things along if they stall
function waitingOn(s) {
    if (s.over) return null;
    if (s.ask) return s.ask.s;
    return s.cur;
}
function arm(s, ctx) {
    if (!s.timed || s.over) { s.deadline = null; return; }
    const w = waitingOn(s);
    const tag = w + ":" + s.turnId + ":" + (s.ask ? s.ask.k + s.askId : "");
    if (tag === s.armed) return;
    s.armed = tag;
    const turn = s.turnMs || TURN_MS;
    const ms = s.ask ? Math.round((ASK_MS * turn) / TURN_MS) : turn;
    s.deadline = ctx.now() + ms;
    ctx.later(ms, () => {
        if (s.armed !== tag || s.over) return;
        auto(s, ctx);
        arm(s, ctx);
    });
}
// out of time: the simplest safe move
function auto(s, ctx) {
    if (s.ask) {
        const a = s.ask;
        let v = null;
        if (!a.skip) v = a.t === "spot" ? { cell: a.opts[0].cell, rot: a.opts[0].rots[0] } : a.t === "pick" ? 0 : a.opts[0];
        answer(s, a.s, v, ctx);
        return;
    }
    if (s.cur !== null) endTurn(s, ctx);
}
function answer(s, p, v, ctx) {
    const a = s.ask;
    s.ask = null;
    s.askId++;
    if (v !== null) ANS[a.k](s, { ...a, d: a.d || {} }, v, ctx);
    settle(s);
    pump(s, ctx);
}
function okAnswer(a, v) {
    if (v === null) return a.skip;
    if (a.t === "seat" || a.t === "color" || a.t === "card" || a.t === "hand") return a.opts.includes(v);
    if (a.t === "pick") return Number.isInteger(v) && v >= 0 && v < a.opts.length;
    if (a.t === "plot") return !!v && a.opts.some((o) => o.s === v.s && o.cell === v.cell);
    if (a.t === "spot") return !!v && a.opts.some((o) => o.cell === v.cell && o.rots.includes(v.rot));
    return false;
}

function pub(s) {
    const n = s.money.length;
    return {
        round: s.round, phase: s.phase, order: s.order, cur: s.cur, over: s.over, deadline: s.deadline,
        money: s.money, perm: s.perm, limit: s.limit,
        pts: seats(n).map((p) => points(s, p)),
        plotPts: seats(n).map((p) => Object.fromEntries(Object.keys(s.cities[p]).map((cell) => [cell, C.plotPts(s, p, cell)]))),
        on: seats(n).map((p) => Object.fromEntries(Object.keys(s.cities[p]).map((cell) => [cell, active(s, p, cell)]))),
        cities: s.cities.map((city) => Object.fromEntries(Object.entries(city).map(([cell, t]) => [cell, { k: t.k, c: t.c, rot: t.rot, dis: t.dis ? (t.dis === "perm" ? "perm" : t.dis.pay !== undefined ? "pay" : t.dis.r === s.round ? "round" : null) : null, b: t.b || 0 }]))),
        handN: s.hands.map((h) => h.length), cardsN: s.cards.map((c) => c.filter((x) => !x.up).length), up: s.cards.map((c) => c.filter((x) => x.up).map((x) => ({ k: x.k, pts: x.pts || 0 }))),
        shop: s.shop.map((t) => ({ k: t.k, c: t.c })), pileN: s.pile.length, freeN: s.free.length, deckN: s.deck.length,
        waiting: s.ask ? { s: s.ask.s, why: s.ask.why } : null, traps: s.traps.map((t) => t.c), log: s.log.slice(-14), win: WIN,
        bets: s.bets.map((b) => ({ s: b.s, kind: b.kind, c: b.c })),
    };
}

module.exports = {
    id: "hexcity",
    name: "Hex City",
    kind: "turn",
    quick: false,
    players: [2, 6],
    options: {
        timer: [true, false],
        turn: { label: "Turn time", values: [45, 75, 120], def: 75, unit: "seconds", icon: "⏱️", say: "How long each turn lasts before it moves on (choices get about half)" },
    },
    KINDS, CARDS, C, abilities, placeSpots, spotsFor, slot, cardCost, price,
    init({ rng, ctx, players = 2, options = {} }) {
        const s = setup(players, rng);
        s.timed = options.timer !== false;
        s.turnMs = (options.turn || 75) * 1000;
        s.askId = 0;
        startRound(s, ctx);
        pump(s, ctx);
        arm(s, ctx);
        return s;
    },
    view(s, seat) {
        const v = pub(s);
        v.kinds = KINDS;
        v.cardInfo = CARDS;
        const me = seat !== undefined && seat !== null && s.hands[seat] ? seat : null;
        if (me === null) return v;
        v.me = {
            hand: s.hands[me].map((h) => ({ k: h.k, c: h.c })),
            cards: s.cards[me].map((c) => ({ k: c.k, up: c.up, pts: c.pts || 0 })),
            spots: placeSpots(s, me),
            abil: abilities(s, me),
            ask: s.ask && s.ask.s === me ? { k: s.ask.k, t: s.ask.t, why: s.ask.why, opts: s.ask.opts, skip: !!s.ask.skip, city: s.ask.city, of: s.ask.of, plots: s.ask.plots && s.ask.plots.map((x) => ({ k: x.k, c: x.c })) } : null,
            prices: s.shop.map((t) => price(s, me, t.k)),
            turn: s.cur === me && !s.ask ? { p1: s.phase === "p1", plot: !!slot(s, "plot"), card: !!slot(s, "card") || s.tu.cards > 0, cardCost: cardCost(s), freeCost: slot(s, "plot") ? 0 : s.tu.cards && !s.tu.paidFree ? FREE$ : null, took: s.tu.took, placed: s.tu.placed, many: s.tu.many } : null,
        };
        return v;
    },
    tv(s) {
        const v = pub(s);
        v.kinds = KINDS;
        v.cardInfo = CARDS;
        return v;
    },
    move(s, seat, p, ctx) {
        if (s.over) return { error: "The game is over." };
        if (!p || typeof p !== "object") return { error: "Bad move." };
        const res = doMove(s, seat, p, ctx);
        if (res.error) return res;
        settle(s);
        pump(s, ctx);
        arm(s, ctx);
        return { ok: true };
    },
    result(s) {
        if (!s.over) return null;
        const n = s.money.length;
        const pts = s.final;
        const res = ranked(seats(n).map((p) => pts[p] + s.money[p] / 1000 + s.placed[p] / 1e6), "high", "");
        res.text = "Top city: " + Math.max(...pts) + " points after " + s.round + " rounds";
        return res;
    },
};

function doMove(s, seat, p, ctx) {
    const a = p.a;
    if (a === "ans") {
        if (!s.ask || s.ask.s !== seat) return { error: "Nothing to answer." };
        if (!okAnswer(s.ask, p.v === undefined ? null : p.v)) return { error: "Pick one of the choices." };
        answer(s, seat, p.v === undefined ? null : p.v, ctx);
        return { ok: true };
    }
    // reveal a hidden point card or throw away a plot for $1: any time
    if (a === "reveal") {
        const c = s.cards[seat][p.i];
        if (!c || c.up || CARDS[c.k].t !== "hide") return { error: "You can't reveal that." };
        c.up = true;
        c.pts = 1;
        say(s, "@" + seat + " revealed a Secret Point");
        return { ok: true };
    }
    if (a === "toss") {
        if (!Number.isInteger(p.h) || !s.hands[seat][p.h]) return { error: "Pick a plot." };
        if (s.ask && s.ask.s === seat && s.ask.k === "hand") return { error: "Answer the question first." };
        const [t] = s.hands[seat].splice(p.h, 1);
        s.trash.push(t);
        gain(s, seat, 1);
        say(s, "@" + seat + " threw away " + kn(t.k) + ": +$1");
        return { ok: true };
    }
    if (s.ask) return { error: "Waiting on a choice." };
    if (s.cur !== seat) return { error: "It's not your turn." };
    if (a === "play") {
        const c = s.cards[seat][p.i];
        if (!Number.isInteger(p.i) || !c || c.up || CARDS[c.k].t !== "act") return { error: "Pick an action card." };
        const d = CARDS[c.k];
        if (s.phase === "p1" && !d.p1) return { error: "Play that in phase 2." };
        if (s.phase === "p2" && d.only1) return { error: "Play that in phase 1." };
        if (c.k === "trap" && s.phase !== "p1") return { error: "Toll Road goes down before phase 2." };
        return playCard(s, seat, p.i, ctx);
    }
    if (a === "done") {
        endTurn(s, ctx);
        return { ok: true };
    }
    if (s.phase === "p1") {
        if (a === "buy") {
            const t = s.shop[p.i];
            if (!Number.isInteger(p.i) || !t) return { error: "Pick a plot in the shop." };
            if (!slot(s, "plot")) return { error: "You've already bought this turn." };
            const cost = price(s, seat, t.k);
            if (s.money[seat] < cost) return { error: "That costs $" + cost + "." };
            gain(s, seat, -cost);
            s.shop.splice(p.i, 1);
            s.hands[seat].push(t);
            use(s, "plot");
            say(s, "@" + seat + " bought " + kn(t.k) + " for $" + cost);
            refill(s);
        } else if (a === "blind") {
            if (!s.pile.length) return { error: "The pile is empty." };
            if (!slot(s, "plot")) return { error: "You've already bought this turn." };
            if (s.money[seat] < BLIND) return { error: "That costs $" + BLIND + "." };
            gain(s, seat, -BLIND);
            s.hands[seat].push(s.pile.pop());
            use(s, "plot");
            say(s, "@" + seat + " bought the top plot of the pile blind");
        } else if (a === "card") {
            // the first card takes your buy; once you're buying cards, each extra one costs $2 more
            const more = s.tu.cards > 0;
            if (!more && !slot(s, "card")) return { error: "You've already bought this turn." };
            const cost = cardCost(s);
            if (s.money[seat] < cost) return { error: "That card costs $" + cost + "." };
            if (!s.deck.length) return { error: "No cards left." };
            gain(s, seat, -cost);
            if (!more) use(s, "card");
            s.tu.cards++;
            say(s, "@" + seat + " bought a card for $" + cost);
            draw(s, seat, 1, ctx);
        } else if (a === "free") {
            if (!s.free.length) return { error: "No free plots left." };
            if (slot(s, "plot")) {
                s.hands[seat].push(s.free.pop());
                use(s, "plot");
                say(s, "@" + seat + " picked up a free plot");
            } else {
                // after buying cards, a free plot costs $2 (once a turn)
                if (!s.tu.cards || s.tu.paidFree) return { error: "You've already taken a plot." };
                if (s.money[seat] < FREE$) return { error: "That costs $" + FREE$ + "." };
                gain(s, seat, -FREE$);
                s.hands[seat].push(s.free.pop());
                s.tu.paidFree = true;
                say(s, "@" + seat + " paid $" + FREE$ + " for a free plot");
            }
        } else return { error: "Bad move." };
        // nothing left to take: the turn ends by itself (a card buyer may still want more)
        if (!slot(s, "plot") && !slot(s, "card") && !s.tu.cards && !s.ask && !s.q.length) endTurn(s, ctx);
        return { ok: true };
    }
    if (a === "place") {
        if (!canPlace(s, seat)) return { error: "You've placed your plot this turn." };
        const h = s.hands[seat][p.h];
        if (!Number.isInteger(p.h) || !h) return { error: "Pick a plot from your hand." };
        if (typeof p.cell !== "string" || !Number.isInteger(p.rot) || p.rot < 0 || p.rot > 5) return { error: "Pick a spot." };
        if (!rim(s.cities[seat]).includes(p.cell) || !fits(s, seat, p.cell, h.k, p.rot)) return { error: "It doesn't fit there." };
        s.hands[seat].splice(p.h, 1);
        s.tu.placed++;
        put(s, seat, p.cell, h, p.rot, ctx);
        return { ok: true };
    }
    if (a === "use") {
        const ab = abilities(s, seat).find((x) => x.cell === p.cell && x.w === p.w);
        if (!ab) return { error: "You can't use that now." };
        useAbility(s, seat, p.cell, p.w, ctx);
        return { ok: true };
    }
    return { error: "Bad move." };
}
