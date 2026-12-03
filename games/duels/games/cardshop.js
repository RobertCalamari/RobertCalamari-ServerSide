// Totally Real Vending Simulator: everyone runs a booth on the same convention floor for 5 days. Morning: read the
// news and the Wanted board, buy packs from the distributor (shared, limited stock) and rip them, hand cards in to
// collectors' requests, set your table and prices. Broke? Go fishing. Doors open: one crowd walks the whole floor and
// picks the booth with the card they want at the best price; most of them haggle, each in their own way. Night:
// tomorrow's news. Richest wins, and anything unsold only counts at the dealer's half price, so sell!
const { ranked, seats } = require("../rank");
const M = require("../cardshop/market");
const { D, CARDS, idxOf, isFoil, r2, pick, shuffle, openPack, initMarket, value, makeNews, applyNews } = M;
const { SETS, TYPES, RARITIES } = D;

const CFG = {
    name: "Totally Real Vending Simulator",
    days: 5,
    activeSets: ["ember", "tidebound", "neon", "crystal", "hollow", "sands"],
    cash: 150,
    priceScale: 2.5,
    packSize: 5,
    packEV: 1.15, // a pack's cards at market, x its price
    rarShape: [0.12, 0.22, 0.55, 0.95, 1.6, 2.8],
    deck: [22, 10, 5, 2, 1], // everyone's rarity stack: Common, Uncommon, Rare, Holo, Ultra (some Ultras are Secrets)
    secretP: 0.15,
    foil: { every: 12, mult: 1.75 },
    packsPerDay: 3,
    onSale: 4,
    spots: 4,
    tiers: { fair: 1, high: 1.25, steep: 1.5 },
    stretch: 1, // x each personality's stretch: how far over what they'd pay a sticker can be before they skip it
    bargain: 0.3, // more likely to pay a sticker at or under market outright
    dealer: 0.5, // unsold cards and packs are worth this much of market at the end, and the dealer pays it any morning
    crowd: { base: 4, per: 3, grow: 0.1 },
    kidCap: 30,
    queue: 2,
    counters: 2,
    retry: 0.5, // a customer you turn away tries another booth
    wanted: { mult: 1.25, bonus: 0.2 }, // reward = what the cheapest cards that fit are worth x mult, + bonus x a pack
    fish: { ms: 15000, minMs: 3000, golden: 10, pack: 50, boot: 3 },
    ms: { prep: [120000, 90000], rush: 50000, night: 20000, offer: 9000, counter: 5000 },
};
// personalities: f = what they'll pay vs market, payP = pays a fair sticker outright, open = first offer vs the
// sticker, yes = takes your counter, meet = how far they come up when they counter back, walk = walks off instead
const KINDS = {
    kid: { icon: "🧒", name: "Kid", tag: "Pocket money, says yes a lot", f: [0.95, 1.3], payP: 0.55, open: 0.8, yes: 0.75, meet: 0.5, walk: 0.2, stretch: 1.2, w: 2 },
    fan: { icon: "🙂", name: "Fan", tag: "Loves the hot stuff", f: [0.95, 1.25], payP: 0.4, open: 0.8, yes: 0.6, meet: 0.55, walk: 0.2, stretch: 1.25, w: 4 },
    bargain: { icon: "👵", name: "Bargain hunter", tag: "Always haggles, comes up slowly", f: [0.85, 1.1], payP: 0.05, open: 0.62, yes: 0.4, meet: 0.45, walk: 0.15, stretch: 1.35, w: 3 },
    collector: { icon: "🧐", name: "Collector", tag: "Wants one set, pays for Rares", f: [1.05, 1.4], payP: 0.3, open: 0.82, yes: 0.55, meet: 0.65, walk: 0.15, stretch: 1.3, w: 2.5 },
    flipper: { icon: "😎", name: "Flipper", tag: "Lowballs, walks if you push", f: [0.75, 0.95], payP: 0, open: 0.7, yes: 0.3, meet: 0.35, walk: 0.45, stretch: 1.25, w: 1.5 },
    whale: { icon: "🤑", name: "Big spender", tag: "Shiny cards only, big wallet", f: [1.15, 1.55], payP: 0.6, open: 0.9, yes: 0.7, meet: 0.6, walk: 0.1, stretch: 1.3, w: 1 },
};
const KIND_R = { kid: (r) => r <= 2, collector: (r) => r >= 2, whale: (r) => r >= 3 };
const WHO = ["Mo", "Priya", "Dex", "Lou", "Kiko", "Abe", "Rosa", "Tam", "Juno", "Ike", "Bea", "Sal"];

const activeSets = () => CFG.activeSets.map((id) => SETS.findIndex((s) => s.id === id)).filter((i) => i >= 0);
const roll = (rng, a, b) => a + rng() * (b - a);
const pickW = (rng, list) => {
    let x = rng() * list.reduce((t, [, w]) => t + w, 0);
    for (const [v, w] of list) if ((x -= w) < 0) return v;
    return list[0][0];
};
const owned = (state, s, k) => state.own[s][k] || 0;
const onTable = (state, s, k) => state.table[s].filter((d) => d && d.k === k).length;
const spare = (state, s, k) => owned(state, s, k) - onTable(state, s, k);
const sticker = (state, s, slot) => {
    const d = state.table[s][slot];
    return d ? r2(value(state, d.k) * CFG.tiers[d.tier]) : 0;
};
const quick = (state, k) => r2(value(state, k) * CFG.dealer);
const worth = (state, s) =>
    r2(state.cash[s] + Object.entries(state.own[s]).reduce((t, [k, n]) => t + n * quick(state, +k), 0) + state.packs[s].reduce((t, n, p) => t + n * state.pack[p] * CFG.dealer, 0));
const cheapest = (state) => {
    const on = state.stock.filter((x) => x.q > 0).map((x) => x.price);
    return Math.min(...(on.length ? on : state.active.map((p) => state.pack[p])));
};
function bubble(state, s, ty, text, kind) {
    state.bubbles.push({ id: ++state.eid, s, ty, text, kind, day: state.day });
    if (state.bubbles.length > 40) state.bubbles.shift();
}
function shout(state, text, kind, s) {
    state.shouts.push({ id: ++state.eid, text, kind, s, day: state.day });
    if (state.shouts.length > 12) state.shouts.shift();
}
function addCard(state, s, k) {
    state.own[s][k] = owned(state, s, k) + 1;
}
function dropCard(state, s, k, slot) {
    if (--state.own[s][k] <= 0) delete state.own[s][k];
    if (slot !== undefined && onTable(state, s, k) > owned(state, s, k)) state.table[s][slot] = null;
    state.table[s].forEach((d, i) => d && d.k === k && onTable(state, s, k) > owned(state, s, k) && (state.table[s][i] = null));
}
function timer(state, ctx, ms, fn) {
    const tick = ++state.tick;
    state.deadline = ms ? ctx.now() + ms : null;
    if (ms) ctx.later(ms, () => state.tick === tick && fn());
}

// ---------- the Wanted board ----------
const avgVal = (state, list) => (list.length ? list.reduce((t, i) => t + value(state, i * 2), 0) / list.length : 0);
const fitsNeed = (need, k) => {
    const c = CARDS[idxOf(k)];
    return (need.s === undefined || c.s === need.s) && (need.t === undefined || c.t === need.t) && (need.rmin === undefined || c.r >= need.rmin) && (!need.foil || isFoil(k));
};
function makeWanted(state, rng) {
    const n = state.cash.length;
    const sets = state.stock.map((x) => x.p);
    const pool = state.pool;
    const bonus = (state.stock.reduce((t, x) => t + x.price, 0) / state.stock.length) * CFG.wanted.bonus;
    const ty = () => Math.floor(rng() * TYPES.length);
    const MAKE = [
        () => { const s = pick(rng, sets); return { need: { s }, count: 3, text: "Any 3 " + SETS[s].name + " cards" }; },
        () => { const s = pick(rng, sets); return { need: { s, rmin: 2 }, count: 1, text: "A " + SETS[s].name + " Rare or better" }; },
        () => { const t = ty(); return { need: { t }, count: 2, text: "Any 2 " + TYPES[t].icon + " " + TYPES[t].name + " cards" }; },
        () => { const t = ty(); return { need: { t, rmin: 2 }, count: 1, text: "A " + TYPES[t].icon + " " + TYPES[t].name + " Rare or better" }; },
        () => ({ need: { rmin: 3 }, count: 1, text: "Any Holo Rare or better" }),
        () => ({ need: { foil: true }, count: 1, text: "Any foil card" }),
        () => { const s = pick(rng, sets); return { need: { s }, count: 5, text: "A full set: any 5 " + SETS[s].name + " cards" }; },
    ];
    const kinds = shuffle(rng, [0, 1, 2, 3, 4, 5, 6, 0, 1, 2]).filter((x, i, a) => a.indexOf(x) === i);
    state.wanted = kinds.slice(0, Math.min(6, Math.max(3, n + 1))).map((j) => {
        const w = MAKE[j]();
        // what the cheapest cards that fit are worth, on average
        const fit = pool.filter((i) => fitsNeed({ ...w.need, foil: false }, i * 2));
        const lo = Math.min(...fit.map((i) => CARDS[i].r));
        let exp = avgVal(state, fit.filter((i) => CARDS[i].r === lo)) * (w.need.foil ? state.foilMult : 1);
        if (j === 4) exp = avgVal(state, fit.filter((i) => CARDS[i].r === 3));
        return { id: ++state.eid, ...w, who: pick(rng, WHO), reward: Math.max(5, Math.round(exp * w.count * CFG.wanted.mult + bonus)), by: null };
    });
}
// the cheapest cards of yours that fit, spares before table cards
function handIn(state, s, w) {
    const list = [];
    Object.entries(state.own[s]).forEach(([k, n]) => {
        if (!fitsNeed(w.need, +k)) return;
        for (let j = 0; j < n; j++) list.push({ k: +k, on: j >= n - onTable(state, s, +k) });
    });
    list.sort((a, b) => a.on - b.on || value(state, a.k) - value(state, b.k));
    return list.length >= w.count ? list.slice(0, w.count).map((x) => x.k) : null;
}

// ---------- the day ----------
function startDay(state, ctx) {
    const rng = ctx.rng;
    state.day++;
    state.phase = "prep";
    state.ready = state.ready.map(() => false);
    state.bought = state.bought.map(() => 0);
    state.sales = state.cash.map(() => ({ n: 0, cash: 0, best: null, wanted: 0, haggled: 0 }));
    const news = state.news[state.day];
    applyNews(state, news);
    let sets = shuffle(rng, state.active).slice(0, CFG.onSale);
    if (news.set !== undefined && !sets.includes(news.set)) sets[0] = news.set;
    const n = state.cash.length;
    state.stock = sets
        .sort((a, b) => state.pack[a] - state.pack[b])
        .map((p) => {
            const re = news.id === "reprint" && news.set === p;
            const q = Math.max(2, n) * (re ? 2 : 1);
            return { p, q, of: q, price: re ? Math.round(state.pack[p] * 0.7) : state.pack[p] };
        });
    makeWanted(state, rng);
    timer(state, ctx, state.timed ? CFG.ms.prep[state.day === 1 ? 0 : 1] : null, () => startRush(state, ctx));
}
function makeCustomer(state, rng) {
    const news = state.news[state.day];
    const ty = pickW(rng, Object.entries(KINDS).map(([k, K]) => [k, K.w * (news.id === "kids" && k === "kid" ? 4 : 1) * (news.id === "shiny" && (k === "whale" || k === "collector") ? 2.5 : 1)]));
    const hotSet = news.set !== undefined && news.id === "hot" ? news.set : null;
    const set = () => (hotSet !== null && rng() < 0.5 ? hotSet : pick(rng, state.active));
    const type = () => (news.id === "type" && rng() < 0.6 ? news.type : Math.floor(rng() * TYPES.length));
    let want = {};
    const x = rng();
    if (ty === "collector") want = { s: set() };
    else if (ty === "fan") want = x < 0.45 ? { s: set() } : x < 0.8 ? { t: type() } : {};
    else if (ty === "kid") want = x < 0.35 ? { t: type() } : {};
    else if (ty === "bargain") want = x < 0.4 ? { s: set() } : {};
    return { id: ++state.eid, ty, want, f: roll(rng, KINDS[ty].f[0], KINDS[ty].f[1]), seen: [] };
}
const wantText = (cu) =>
    cu.want.s !== undefined ? "Wants " + SETS[cu.want.s].name : cu.want.t !== undefined ? "Wants " + TYPES[cu.want.t].icon + " " + TYPES[cu.want.t].name : cu.ty === "whale" ? "Wants anything shiny" : cu.ty === "kid" ? "Wants cheap cards" : "Looking for a deal";
// what this customer would pay for card k, today
function willing(state, cu, k) {
    const c = CARDS[idxOf(k)];
    const n = state.news[state.day];
    let f = cu.f;
    if (n.id === "hot" && c.s === n.set) f *= 1.15;
    if (n.id === "type" && c.t === n.type) f *= 1.25;
    if (n.id === "shiny" && (c.r >= 3 || isFoil(k))) f *= 1.2;
    return r2(value(state, k) * f);
}
const wants = (state, cu, k) => {
    const c = CARDS[idxOf(k)];
    const R = KIND_R[cu.ty];
    return (!R || R(c.r)) && (cu.want.s === undefined || c.s === cu.want.s) && (cu.want.t === undefined || c.t === cu.want.t) && (cu.ty !== "kid" || value(state, k) <= CFG.kidCap);
};
function startRush(state, ctx) {
    state.phase = "rush";
    state.ready = state.ready.map(() => false);
    state.q = state.cash.map(() => []);
    const tick = ++state.tick;
    state.deadline = ctx.now() + CFG.ms.rush;
    const n = state.cash.length;
    const news = state.news[state.day];
    const C = CFG.crowd;
    const count = Math.round((C.base + C.per * n) * (1 + C.grow * (state.day - 1)) * (news.id === "rush" ? 1.4 : 1));
    const span = CFG.ms.rush - 9000;
    const list = Array.from({ length: count }, () => makeCustomer(state, ctx.rng));
    const order = list;
    state.crowd = { total: order.length, in: 0 };
    order.forEach((cu, i) => {
        ctx.later(1500 + Math.floor(((i + ctx.rng() * 0.9) / order.length) * span), () => state.tick === tick && (state.crowd.in++, arrive(state, ctx, cu)));
    });
    ctx.later(CFG.ms.rush, () => state.tick === tick && endRush(state, ctx));
}
function walker(state, cu, to, kind) {
    state.walk.push({ id: ++state.eid, ty: cu.ty, to, kind });
    if (state.walk.length > 24) state.walk.shift();
}
// a customer looks over every booth on the floor and walks up to the best deal on a card they want
function arrive(state, ctx, cu) {
    const rng = ctx.rng;
    const K = KINDS[cu.ty];
    let best = null;
    seats(state.cash.length).forEach((s) => {
        if (cu.seen.includes(s) || state.q[s].length >= CFG.queue) return;
        state.table[s].forEach((d, slot) => {
            if (!d || !wants(state, cu, d.k) || state.q[s].some((o) => o.slot === slot)) return;
            const ask = sticker(state, s, slot);
            const w = willing(state, cu, d.k);
            if (ask > w * K.stretch * CFG.stretch) return;
            const sc = (w - ask) / w + rng() * 0.25 - state.q[s].length * 0.15;
            if (!best || sc > best.sc) best = { s, slot, ask, w, sc };
        });
    });
    if (!best && (cu.want.s !== undefined || cu.want.t !== undefined) && cu.ty !== "collector") {
        // nothing they came for: fans, kids and bargain hunters will look at anything
        cu.want = {};
        return arrive(state, ctx, cu);
    }
    if (!best) {
        walker(state, cu, -1, "walk");
        return cu.seen.length ? null : (state.missed = (state.missed || 0) + 1);
    }
    const { s, slot, ask, w } = best;
    const d = state.table[s][slot];
    cu.seen.push(s);
    walker(state, cu, s, "visit");
    const m = value(state, d.k);
    if (ask <= w && rng() < K.payP + (ask <= m ? CFG.bargain : 0)) return sell(state, s, slot, ask, cu, "full");
    const cash = r2(Math.min(w, ask * K.open));
    if (cash >= ask - 0.01) return sell(state, s, slot, ask, cu, "full");
    const o = { id: cu.id, cu, ty: cu.ty, slot, k: d.k, m, ask, cash, w, rounds: 0, log: [{ who: "them", amt: cash }], until: null, t: 0 };
    o.opts = counters(o);
    state.q[s].push(o);
    bubble(state, s, cu.ty, "Offers $" + cash.toFixed(2), "offer");
    if (state.q[s].length === 1) head(state, s, ctx, CFG.ms.offer);
}
function counters(o) {
    if (o.rounds >= CFG.counters) return [];
    const out = [{ id: "half", amt: r2((o.cash + o.ask) / 2) }, { id: "full", amt: o.ask }];
    return out.filter((x, i) => x.amt > o.cash + 0.01 && !(i === 0 && Math.abs(x.amt - o.ask) < 0.02));
}
function head(state, s, ctx, ms) {
    const o = state.q[s][0];
    if (!o) return;
    o.until = ctx.now() + ms;
    const t = (o.t = ++state.eid);
    ctx.later(ms, () => {
        const h = state.q[s][0];
        if (state.phase !== "rush" || !h || h.t !== t) return;
        bubble(state, s, h.ty, "Got tired of waiting", "walk");
        leave(state, s, ctx, true);
    });
}
// the customer at the front of booth s leaves; turned away, they may try someone else's booth
function leave(state, s, ctx, retry) {
    const o = state.q[s].shift();
    if (o && retry && ctx.rng() < CFG.retry) ctx.later(1200, () => state.phase === "rush" && arrive(state, ctx, o.cu));
    while (state.q[s][0] && !live(state, s, state.q[s][0])) state.q[s].shift();
    head(state, s, ctx, CFG.ms.offer);
}
const live = (state, s, o) => state.table[s][o.slot] && state.table[s][o.slot].k === o.k;
function sell(state, s, slot, price, cu, how) {
    const d = state.table[s][slot];
    const k = d.k;
    state.cash[s] = r2(state.cash[s] + price);
    const sl = state.sales[s];
    sl.n++;
    sl.cash = r2(sl.cash + price);
    if (how === "haggle") sl.haggled++;
    if (!sl.best || price > sl.best.price) sl.best = { k, price };
    const st = state.stats[s];
    st.sold++;
    st.rev = r2(st.rev + price);
    st.over = r2(st.over + price - value(state, k));
    dropCard(state, s, k, slot);
    bubble(state, s, cu.ty, (how === "full" ? "Paid your price: $" : "Deal! $") + price.toFixed(2), how);
    walker(state, cu, s, "buy");
    state.feed.push({ id: ++state.eid, s, k, price, ty: cu.ty, day: state.day });
    if (state.feed.length > 24) state.feed.shift();
}
function endRush(state, ctx) {
    state.q = state.cash.map(() => []);
    state.phase = "night";
    state.ready = state.ready.map(() => false);
    state.worthHist.forEach((h, s) => h.push(worth(state, s)));
    if (state.day >= CFG.days) {
        state.phase = "done";
        state.deadline = null;
        state.tick++;
        return;
    }
    timer(state, ctx, CFG.ms.night, () => startDay(state, ctx));
}
function allReady(state, ctx) {
    if (!state.ready.every(Boolean)) return;
    if (state.phase === "prep") startRush(state, ctx);
    else if (state.phase === "night") startDay(state, ctx);
}

// ---------- fishing: broke in the morning? hold to reel ----------
function fish(state, s, p, ctx) {
    const f = state.fished[s];
    const F = CFG.fish;
    if (p.start) {
        if (f && f.day === state.day) return { error: "One fishing trip a day." };
        if (state.cash[s] >= cheapest(state)) return { error: "You can still afford a pack." };
        state.fished[s] = { day: state.day, start: ctx.now(), done: false, caught: null };
        return { ok: true };
    }
    if (!f || f.day !== state.day || f.done) return { error: "You're not fishing right now." };
    const prog = Number(p.progress);
    if (!(prog >= 0 && prog <= 1)) return { error: "Bad catch." };
    const t = ctx.now() - f.start;
    if (t < F.minMs) return { error: "Keep reeling!" };
    f.done = true;
    const rng = ctx.rng;
    const landed = prog >= 1 && t <= F.ms + 6000;
    const x = rng() * 100;
    const kind = !landed ? "boot" : x < F.golden ? "golden" : x < F.golden + F.pack ? "pack" : "cash";
    f.caught = { kind, landed };
    state.stats[s].fish++;
    if (kind === "boot") {
        f.caught.cash = F.boot;
        state.cash[s] = r2(state.cash[s] + F.boot);
    } else if (kind === "cash") {
        f.caught.cash = Math.round(cheapest(state) * roll(rng, 1, 1.6));
        state.cash[s] = r2(state.cash[s] + f.caught.cash);
    } else {
        const on = state.stock.map((x) => x.p);
        const pk = kind === "golden" ? state.active.reduce((b, x) => (state.pack[x] > state.pack[b] ? x : b), state.active[0]) : pick(rng, on.slice(0, 2));
        f.caught.p = pk;
        state.packs[s][pk]++;
        if (kind === "golden") shout(state, "🐟 #" + s + "# reeled in a GOLDEN FISH and a " + SETS[pk].name + " pack!", "golden", s);
    }
    return { ok: true };
}

// ---------- what each phone sees ----------
function cardInfo(state, i) {
    const x = CARDS[i];
    const c = x.c;
    return { id: c.id, set: x.s, n: c.name, r: x.r, t: x.t, hp: c.hp, atk: c.atk, def: c.def, spd: c.spd, mv: c.move ? c.move.name : "", pw: c.move ? c.move.power : 0, fl: c.flavor || "", p: M.price(state, i) };
}
const offerOut = (o) => ({ id: o.id, ty: o.ty, say: wantText(o.cu), k: o.k, cash: o.cash, ask: o.ask, m: o.m, until: o.until, rounds: o.rounds, log: o.log, opts: o.opts });
function pub(state, refs) {
    const n = state.cash.length;
    const add = (k) => refs.add(idxOf(k));
    state.table.forEach((t) => t.forEach((d) => d && add(d.k)));
    state.feed.forEach((f) => add(f.k));
    state.sales.forEach((x) => x.best && add(x.best.k));
    const news = state.news[state.day];
    const next = state.news[state.day + 1];
    return {
        phase: state.phase,
        day: state.day,
        days: CFG.days,
        deadline: state.deadline,
        timed: state.timed,
        ready: state.ready,
        name: CFG.name,
        news: news && { ...news, setName: news.set !== undefined ? SETS[news.set].name : null },
        next: (state.phase === "night" || state.phase === "done") && next ? { ...next, setName: next.set !== undefined ? SETS[next.set].name : null } : null,
        sets: SETS.map((s, p) => ({ id: s.id, name: s.name, code: s.code, color: s.color, accent: s.accent, theme: s.theme, on: state.active.includes(p), pack: state.pack[p] })),
        stock: state.stock,
        wanted: state.wanted.map((w) => ({ id: w.id, who: w.who, text: w.text, count: w.count, reward: w.reward, by: w.by })),
        types: TYPES.map((t) => ({ name: t.name, color: t.color, icon: t.icon })),
        rar: RARITIES.map((r) => r.name),
        foil: state.foilMult,
        kinds: Object.fromEntries(Object.entries(KINDS).map(([k, K]) => [k, { icon: K.icon, name: K.name, tag: K.tag }])),
        tables: state.table.map((t, s) => t.map((d, i) => (d ? { k: d.k, tier: d.tier, price: sticker(state, s, i) } : null))),
        lines: state.q.map((q) => q.length),
        crowd: state.phase === "rush" ? state.crowd : null,
        sales: state.sales,
        bubbles: state.bubbles.filter((b) => b.day === state.day).slice(-18),
        shouts: state.shouts.filter((b) => b.day === state.day),
        walk: state.phase === "rush" ? state.walk.slice(-14) : [],
        feed: state.feed.filter((f) => f.day === state.day),
        worth: seats(n).map((s) => worth(state, s)),
        worthHist: state.worthHist,
        stats: state.phase === "done" ? state.stats : null,
        cfg: { packSize: CFG.packSize, packsPerDay: CFG.packsPerDay, tiers: CFG.tiers, offerMs: CFG.ms.offer, dealer: CFG.dealer, fish: CFG.fish, queue: CFG.queue },
    };
}
function view(state, seat) {
    const refs = new Set();
    const v = pub(state, refs);
    const own = Object.keys(state.own[seat]).map((k) => [+k, state.own[seat][k]]);
    own.forEach(([k]) => refs.add(idxOf(k)));
    const rip = state.rips[seat];
    if (rip) rip.keys.forEach((k) => refs.add(idxOf(k)));
    const o = state.phase === "rush" && state.q[seat][0];
    if (o) refs.add(idxOf(o.k));
    const f = state.fished[seat];
    v.me = {
        cash: state.cash[seat],
        own,
        packs: state.packs[seat],
        bought: state.bought[seat],
        rip,
        offer: o ? { ...offerOut(o), waiting: state.q[seat].length - 1 } : null,
        fish: f && f.day === state.day ? f : null,
        canFish: state.phase === "prep" && !(f && f.day === state.day) && state.cash[seat] < cheapest(state),
        can: state.wanted.map((w) => !w.by && !!handIn(state, seat, w)),
    };
    v.cat = {};
    refs.forEach((i) => (v.cat[i] = cardInfo(state, i)));
    return v;
}

// ---------- moves ----------
const okSet = (p) => Number.isInteger(p) && p >= 0 && p < SETS.length;
function move(state, s, p, ctx) {
    if (!p || typeof p !== "object") return { error: "Bad move." };
    const ph = state.phase;
    if (ph === "done") return { error: "The show is over." };
    if (p.act === "ready") {
        if (ph === "rush") return { error: "The doors are open, watch your booth!" };
        state.ready[s] = p.on !== false;
        allReady(state, ctx);
        return { ok: true };
    }
    if (p.act === "next") {
        if (!ctx.host) return { error: "Only the host can move everyone on." };
        if (ph === "prep") startRush(state, ctx);
        else if (ph === "rush") endRush(state, ctx);
        else if (ph === "night") startDay(state, ctx);
        return { ok: true };
    }
    if (p.act === "wanted") {
        if (ph !== "prep" && ph !== "rush") return { error: "The Wanted board opens in the morning." };
        const w = state.wanted.find((x) => x.id === p.id);
        if (!w) return { error: "That request is gone." };
        if (w.by !== null) return { error: "Someone already filled that one." };
        const keys = handIn(state, s, w);
        if (!keys) return { error: "You don't have the cards for that yet." };
        keys.forEach((k) => dropCard(state, s, k));
        state.cash[s] = r2(state.cash[s] + w.reward);
        w.by = s;
        w.keys = keys;
        state.sales[s].wanted = r2(state.sales[s].wanted + w.reward);
        state.stats[s].wanted++;
        state.stats[s].wantedCash = r2(state.stats[s].wantedCash + w.reward);
        shout(state, "📋 #" + s + "# filled " + w.who + "'s request for $" + w.reward, "wanted", s);
        return { ok: true };
    }
    if (ph !== "prep") {
        if (ph === "rush") return answer(state, s, p, ctx);
        return { error: "The floor is closed for the night." };
    }
    if (p.act === "fish") return fish(state, s, p, ctx);
    if (p.act === "buy") {
        const st = state.stock.find((x) => x.p === p.p);
        if (!okSet(p.p) || !st) return { error: "That pack isn't on sale today." };
        if (st.q < 1) return { error: "Sold out!" };
        if (state.bought[s] >= CFG.packsPerDay) return { error: "That's " + CFG.packsPerDay + " packs today. The distributor has other customers!" };
        if (st.price > state.cash[s] + 0.001) return { error: "Not enough cash." };
        state.cash[s] = r2(state.cash[s] - st.price);
        state.packs[s][p.p]++;
        state.bought[s]++;
        st.q--;
        state.stats[s].packs++;
        state.stats[s].spent = r2(state.stats[s].spent + st.price);
        return { ok: true };
    }
    if (p.act === "rip") {
        if (!okSet(p.p) || state.packs[s][p.p] < 1) return { error: "You don't have that pack." };
        state.packs[s][p.p]--;
        const keys = openPack(state, ctx.rng, s, p.p, CFG);
        keys.forEach((k) => addCard(state, s, k));
        const vals = keys.map((k) => value(state, k));
        state.rips[s] = { no: ++state.eid, p: p.p, keys, vals, cost: state.pack[p.p] };
        state.stats[s].pulled = r2(state.stats[s].pulled + vals.reduce((t, v) => t + v, 0));
        const top = keys.reduce((b, k, i) => (vals[i] > vals[b] ? i : b), 0);
        if (CARDS[idxOf(keys[top])].r >= 3) shout(state, "✨ #" + s + "# pulled " + CARDS[idxOf(keys[top])].c.name + (isFoil(keys[top]) ? " (foil)" : "") + ": $" + vals[top].toFixed(2), "pull", s);
        return { ok: true };
    }
    if (p.act === "dealer") {
        const list = p.bulk ? Object.keys(state.own[s]).map(Number).filter((k) => CARDS[idxOf(k)].r <= 1 && !isFoil(k)) : [p.k];
        let got = 0;
        list.forEach((k) => {
            if (!Number.isInteger(k)) return;
            const n = p.bulk ? spare(state, s, k) : Math.min(1, owned(state, s, k));
            for (let j = 0; j < n; j++) {
                got += quick(state, k);
                dropCard(state, s, k);
            }
        });
        if (!got) return { error: p.bulk ? "No spare commons or uncommons to sell." : "You don't have that card." };
        state.cash[s] = r2(state.cash[s] + got);
        state.stats[s].dealer = r2(state.stats[s].dealer + got);
        return { ok: true, got: r2(got) };
    }
    if (p.act === "slot") {
        const i = p.i;
        if (!Number.isInteger(i) || i < 0 || i >= CFG.spots) return { error: "Pick a spot on your table." };
        if (p.clear) {
            state.table[s][i] = null;
            return { ok: true };
        }
        const tier = CFG.tiers[p.tier] ? p.tier : "fair";
        const cur = state.table[s][i];
        if (p.k === undefined && cur) {
            cur.tier = tier;
            return { ok: true };
        }
        const k = p.k;
        if (!Number.isInteger(k) || spare(state, s, k) + (cur && cur.k === k ? 1 : 0) < 1) return { error: "You don't have a spare copy of that card." };
        state.table[s][i] = { k, tier };
        return { ok: true };
    }
    return { error: "Bad move." };
}
// haggling with the customer at the front of your line
function answer(state, s, p, ctx) {
    const o = state.q[s][0];
    if (!o || o.id !== p.id) return { error: "That customer is gone." };
    if (!live(state, s, o)) {
        leave(state, s, ctx, false);
        return { error: "That card already sold." };
    }
    const K = KINDS[o.ty];
    if (p.act === "deal") {
        sell(state, s, o.slot, o.cash, o.cu, "haggle");
        leave(state, s, ctx, false);
        return { ok: true };
    }
    if (p.act === "no") {
        bubble(state, s, o.ty, "Shrugged and walked off", "walk");
        leave(state, s, ctx, true);
        return { ok: true };
    }
    if (p.act !== "counter") return { error: "Bad move." };
    const c = o.opts.find((x) => x.id === p.c) || o.opts[0];
    if (!c) return { error: "They won't haggle any more." };
    const rng = ctx.rng;
    const push = Math.min(1, (c.amt - o.cash) / Math.max(0.01, o.ask - o.cash));
    o.rounds++;
    o.log.push({ who: "you", amt: c.amt });
    state.stats[s].counters++;
    if (c.amt <= o.w + 0.001 && rng() < K.yes * (1 - push * 0.45)) {
        sell(state, s, o.slot, c.amt, o.cu, "haggle");
        state.stats[s].cwin++;
        leave(state, s, ctx, false);
        return { ok: true };
    }
    const back = r2(Math.min(o.w, o.cash + (c.amt - o.cash) * K.meet * (0.7 + rng() * 0.6)));
    if (rng() < K.walk + push * 0.25 || back <= o.cash + 0.04 || o.rounds >= CFG.counters + 1) {
        bubble(state, s, o.ty, "Too rich for me. Bye!", "walk");
        leave(state, s, ctx, true);
        return { ok: true };
    }
    o.cash = back;
    o.log.push({ who: "them", amt: back });
    o.opts = counters(o);
    bubble(state, s, o.ty, "How about $" + back.toFixed(2) + "?", "counter");
    head(state, s, ctx, CFG.ms.counter + 2000);
    return { ok: true };
}

module.exports = {
    id: "cardshop",
    name: CFG.name,
    kind: "sim",
    quick: false,
    players: [2, 6],
    options: { timer: [false, true] },
    CFG,
    KINDS,
    worth,
    handIn,
    cheapest,
    willing,
    init({ rng, ctx, players = 2, options = {} }) {
        const n = players;
        const state = {
            timed: options.timer === true,
            day: 0,
            phase: "prep",
            deadline: null,
            tick: 0,
            eid: 0,
            ready: new Array(n).fill(false),
            cash: new Array(n).fill(CFG.cash),
            own: seats(n).map(() => ({})),
            packs: seats(n).map(() => SETS.map(() => 0)),
            bought: new Array(n).fill(0),
            rips: new Array(n).fill(null),
            table: seats(n).map(() => new Array(CFG.spots).fill(null)),
            fished: new Array(n).fill(null),
            sales: seats(n).map(() => ({ n: 0, cash: 0, best: null, wanted: 0, haggled: 0 })),
            stats: seats(n).map(() => ({ sold: 0, rev: 0, over: 0, packs: 0, spent: 0, pulled: 0, wanted: 0, wantedCash: 0, counters: 0, cwin: 0, dealer: 0, fish: 0 })),
            q: seats(n).map(() => []),
            rdeck: seats(n).map(() => []),
            fdeck: seats(n).map(() => []),
            bubbles: [],
            shouts: [],
            walk: [],
            feed: [],
            stock: [],
            wanted: [],
            crowd: null,
        };
        state.active = activeSets();
        state.pool = CARDS.map((c, i) => i).filter((i) => state.active.includes(CARDS[i].s));
        initMarket(state, rng, CFG);
        state.news = [null].concat(Array.from({ length: CFG.days + 1 }, (_, d) => makeNews(rng, d + 1, state.active)));
        state.worthHist = seats(n).map(() => [CFG.cash]);
        startDay(state, ctx);
        return state;
    },
    view,
    tv(state) {
        const refs = new Set();
        const v = pub(state, refs);
        v.cat = {};
        refs.forEach((i) => (v.cat[i] = cardInfo(state, i)));
        return v;
    },
    move,
    result(state) {
        if (state.phase !== "done") return null;
        const w = seats(state.cash.length).map((s) => worth(state, s));
        return ranked(w, "high", "Top booth closed the show worth $" + Math.max(...w).toFixed(2) + " (everyone started with $" + CFG.cash + ")");
    },
};
