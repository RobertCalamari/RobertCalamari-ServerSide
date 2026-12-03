// Ripple Market: four made-up companies, 10 rounds of secret orders. Everyone's orders hit together at the bell:
// buying pushes a price up, selling pushes it down, and everybody trades at the pushed price, so your own push never
// pays you. A push is hype: half of it fades at every bell and all of it is gone at the closing bell. Each round's
// headline moves one company's real value at the bell. Everyone also has four secret moves, each once: an offshore
// deal (+20%), a smear (-20%), an audit (everyone else who traded that company this round pays you a 25% fine) and
// an insider tip (next round's headline, right now). Who traded what and who played what are shown at every bell.
const { ranked, seats } = require("../rank");
const ROUNDS = 10;
const CASH = 1000;
const FIRST_MS = 60000;
const TRADE_MS = 40000;
const BELL_MS = 14000;
const STEP = 3; // shares per company per round, each way
const MAX = 10;
const MIN = -5; // short up to 5
const DEAL = 0.2;
const FINE = 0.25;
const MOVES = ["deal", "smear", "audit", "insider"];
const POOL = [
    ["Glowbean Coffee", "GLOW", "☕"], ["Orbitail Freight", "ORBT", "🚀"], ["Mossy Gardens", "MOSS", "🌿"], ["Pixelpine Games", "PIXL", "🕹️"],
    ["Tidewell Energy", "TIDE", "🌊"], ["Brickhen Builders", "BRIK", "🧱"], ["Honeycomb Health", "HONY", "🍯"], ["Zipwing Couriers", "ZIPW", "📦"],
    ["Fernlight Solar", "FERN", "☀️"], ["Puddle Pets", "PUDL", "🐾"], ["Copperpot Foods", "COPR", "🍲"], ["Nimbus Data", "NIMB", "☁️"],
];
const COLORS = ["#3ec1ff", "#ff6b9a", "#ffd23f", "#57e389"];
const GOOD = ["{a} lands a giant new contract", "{a} unveils a surprise hit product", "{a} smashes its sales forecast", "A celebrity can't stop raving about {a}", "{a} opens fifty new locations", "{a} wins product of the year"];
const BAD = ["Fire shuts a {a} factory", "{a}'s CEO quits without warning", "{a} recalls its best seller", "Regulators open a probe into {a}", "Hackers leak {a}'s secret plans", "{a} misses its numbers badly"];
const SWING = ["{a} wins the contract {b} wanted", "{a} poaches {b}'s top engineers"];
const pickOne = (rng, list) => list[Math.floor(rng() * list.length)];
const fill = (t, a, b) => t.replace("{a}", a).replace("{b}", b);
const impact = (n) => 0.1 / (n + 2); // per net share, as a share of value
function shuffle(rng, list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}
// a headline per round: its direction and size (big or small) are public, the exact move isn't
function makeNews(rng, cos) {
    const out = [];
    let prev = -1;
    for (let r = 0; r < ROUNDS; r++) {
        let a = Math.floor(rng() * 4);
        if (a === prev) a = (a + 1 + Math.floor(rng() * 3)) % 4;
        prev = a;
        const size = (big) => (big ? 0.18 + rng() * 0.1 : 0.08 + rng() * 0.06);
        if (rng() < 0.15) {
            const b = (a + 1 + Math.floor(rng() * 3)) % 4;
            out.push({ text: fill(pickOne(rng, SWING), cos[a].name, cos[b].name), eff: [{ co: a, dir: 1, big: false, v: size(false) }, { co: b, dir: -1, big: false, v: -size(false) }] });
            continue;
        }
        const up = rng() < 0.55;
        const big = rng() < 0.4;
        out.push({ text: fill(pickOne(rng, up ? GOOD : BAD), cos[a].name), eff: [{ co: a, dir: up ? 1 : -1, big, v: (up ? 1 : -1) * size(big) }] });
    }
    return out;
}
const hint = (x) => (x ? { text: x.text, eff: x.eff.map((e) => ({ co: e.co, dir: e.dir, big: e.big })) } : null);
const worth = (state, s, price = state.price) => state.cash[s] + state.pos[s].reduce((t, q, c) => t + q * price[c], 0);
const priceOf = (v, h) => Math.max(1, Math.round(v + h));

function startRound(state, ctx) {
    state.round++;
    state.phase = "trade";
    state.deadline = ctx.now() + (state.round === 1 ? FIRST_MS : TRADE_MS);
    state.ready = state.cash.map(() => false);
    state.order = state.cash.map(() => [0, 0, 0, 0]);
    state.play = state.cash.map(() => null);
    const round = state.round;
    ctx.later(state.deadline - ctx.now(), () => {
        if (state.round === round && state.phase === "trade") bell(state, ctx);
    });
}
function bell(state, ctx) {
    const n = state.n;
    const from = state.price.slice();
    const before = seats(n).map((s) => worth(state, s));
    // everyone's orders push the price together, then everyone trades at it
    const flow = [0, 0, 0, 0];
    state.order.forEach((o) => o.forEach((q, c) => (flow[c] += q)));
    state.hype = state.hype.map((h, c) => h + state.val[c] * impact(n) * flow[c]);
    const clear = state.val.map((v, c) => priceOf(v, state.hype[c]));
    const fills = state.order.map(() => [0, 0, 0, 0]);
    // sales first, so their cash can pay for buys; a buy you can't afford at the bell price fills what it can
    state.order.forEach((o, s) => o.forEach((q, c) => {
        if (q >= 0) return;
        const q2 = Math.max(q, MIN - state.pos[s][c]);
        fills[s][c] = q2;
        state.pos[s][c] += q2;
        state.cash[s] -= q2 * clear[c];
    }));
    state.order.forEach((o, s) => o.forEach((q, c) => {
        if (q <= 0) return;
        const q2 = Math.max(0, Math.min(q, MAX - state.pos[s][c], Math.floor(state.cash[s] / clear[c])));
        fills[s][c] = q2;
        state.pos[s][c] += q2;
        state.cash[s] -= q2 * clear[c];
    }));
    const plays = [];
    state.play.forEach((p, s) => {
        if (!p) return;
        state.used[s][p.type] = true;
        plays.push({ seat: s, type: p.type, co: p.type === "insider" ? null : p.co });
    });
    // audits: everyone else who traded that company at this bell pays one fine, split between its auditors
    const fines = [];
    [0, 1, 2, 3].forEach((co) => {
        const by = plays.filter((p) => p.type === "audit" && p.co === co).map((p) => p.seat);
        seats(n).forEach((s) => {
            const q = fills[s][co];
            const to = by.filter((a) => a !== s);
            if (!q || !to.length) return;
            const amt = Math.round((Math.abs(q) * clear[co] * FINE) / to.length);
            to.forEach((a) => {
                state.cash[s] -= amt;
                state.cash[a] += amt;
                fines.push({ by: a, co, seat: s, amt });
            });
        });
    });
    // the headline, offshore deals and smears move real value; half the hype fades (all of it at the closing bell)
    const news = state.news[state.round - 1];
    const move = [0, 0, 0, 0];
    news.eff.forEach((e) => (move[e.co] += e.v));
    plays.forEach((p) => {
        if (p.type === "deal") move[p.co] += DEAL;
        if (p.type === "smear") move[p.co] -= DEAL;
    });
    const last = state.round >= ROUNDS;
    state.val = state.val.map((v, c) => {
        const m = Math.max(0.3, 1 + move[c] + (ctx.rng() - 0.5) * 0.04);
        state.hype[c] = last ? 0 : (state.hype[c] * m) / 2;
        return Math.max(5, v * m);
    });
    state.price = state.val.map((v, c) => priceOf(v, state.hype[c]));
    state.price.forEach((p, c) => state.hist[c].push(p));
    const after = seats(n).map((s) => worth(state, s));
    after.forEach((w, s) => state.worthHist[s].push(w));
    state.last = {
        round: state.round, from, clear, to: state.price.slice(), flow, fills, plays, fines, final: last,
        news: { text: news.text, eff: news.eff.map((e) => ({ co: e.co, v: Math.round(e.v * 100) })) },
        move: move.map((m) => Math.round(m * 100)),
        gain: after.map((w, s) => w - before[s]),
    };
    state.log.push({ round: state.round, plays, fines, gain: state.last.gain });
    state.phase = "bell";
    state.deadline = ctx.now() + BELL_MS;
    const round = state.round;
    ctx.later(BELL_MS, () => {
        if (state.round !== round || state.phase !== "bell") return;
        if (last) state.phase = "done";
        else startRound(state, ctx);
    });
}
// the end: the biggest bell for someone, the worst one, the best audit
function moments(state) {
    const out = [];
    state.log.forEach((l) => {
        l.gain.forEach((g, s) => out.push({ kind: g >= 0 ? "gain" : "loss", seat: s, amt: g, round: l.round }));
        const byAudit = {};
        l.fines.forEach((f) => (byAudit[f.by + ":" + f.co] = (byAudit[f.by + ":" + f.co] || 0) + f.amt));
        Object.keys(byAudit).forEach((k) => {
            const [s, co] = k.split(":").map(Number);
            out.push({ kind: "audit", seat: s, co, amt: byAudit[k], round: l.round });
        });
    });
    const best = (kind, sign = 1) => out.filter((m) => m.kind === kind).sort((a, b) => sign * (b.amt - a.amt))[0];
    return [best("gain"), best("loss", -1), best("audit")].filter(Boolean);
}
function pub(state) {
    const done = state.phase === "done";
    return {
        phase: state.phase,
        round: state.round,
        rounds: ROUNDS,
        deadline: state.deadline,
        companies: state.cos,
        price: state.price,
        hype: state.price.map((p, c) => p - Math.round(state.val[c])),
        hist: state.hist,
        news: hint(state.news[state.round - 1]),
        newsLog: state.log.map((l, k) => ({ text: state.news[k].text, eff: state.news[k].eff.map((e) => ({ co: e.co, v: Math.round(e.v * 100) })) })),
        cash: state.cash,
        pos: state.pos,
        left: state.used.map((u) => MOVES.filter((m) => !u[m])),
        worth: seats(state.n).map((s) => worth(state, s)),
        worthHist: state.worthHist,
        ready: state.ready,
        last: state.last,
        cash0: CASH,
        rules: { step: STEP, max: MAX, min: MIN, deal: DEAL * 100, fine: FINE * 100, impact: impact(state.n) },
        moments: done ? moments(state) : null,
    };
}
module.exports = {
    id: "ripple",
    name: "Ripple Market",
    kind: "sim",
    quick: false,
    players: [2, 8],
    MOVES,
    impact,
    init({ rng, ctx, players = 2 }) {
        const cos = shuffle(rng, POOL).slice(0, 4).map(([name, tick, icon], i) => ({ name, tick, icon, color: COLORS[i] }));
        const val = cos.map(() => 40 + Math.floor(rng() * 81));
        const state = {
            n: players,
            cos,
            val,
            hype: [0, 0, 0, 0],
            price: val.slice(),
            hist: val.map((p) => [p]),
            news: makeNews(rng, cos),
            cash: new Array(players).fill(CASH),
            pos: Array.from({ length: players }, () => [0, 0, 0, 0]),
            used: Array.from({ length: players }, () => ({})),
            tips: Array.from({ length: players }, () => []),
            worthHist: Array.from({ length: players }, () => [CASH]),
            log: [],
            round: 0,
            last: null,
        };
        startRound(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.me = { order: state.order[seat], play: state.play[seat], tips: state.tips[seat] };
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (state.phase !== "trade") return { error: "Wait for the next round." };
        if (!p || typeof p !== "object") return { error: "Bad move." };
        const co = p.co;
        const okCo = Number.isInteger(co) && co >= 0 && co < 4;
        if (p.act === "ready") {
            state.ready[seat] = p.on !== false;
            if (state.ready.every(Boolean)) bell(state, ctx);
            return { ok: true };
        }
        if (state.ready[seat]) return { error: "You're marked ready. Undo it to change your orders." };
        if (p.act === "order") {
            const q = p.qty;
            if (!okCo || !Number.isInteger(q) || Math.abs(q) > STEP) return { error: "Orders are up to " + STEP + " shares a round." };
            const to = state.pos[seat][co] + q;
            if (to > MAX) return { error: "You can own at most " + MAX + " shares of a company." };
            if (to < MIN) return { error: "You can short at most " + -MIN + " shares of a company." };
            state.order[seat][co] = q;
            return { ok: true };
        }
        if (p.act === "play") {
            if (state.play[seat] && state.play[seat].type === "insider") return { error: "You've already read your insider tip this round." };
            if (p.type === null || p.type === undefined) {
                state.play[seat] = null;
                return { ok: true };
            }
            if (!MOVES.includes(p.type)) return { error: "Pick a move." };
            if (state.used[seat][p.type]) return { error: "You've used that move." };
            if (p.type === "insider") {
                if (state.round >= ROUNDS) return { error: "There's no news after the last round." };
                // read on the spot, so it can still change this round's orders; the others see it at the bell
                state.play[seat] = { type: "insider", co: null };
                state.tips[seat].push({ round: state.round + 1, ...hint(state.news[state.round]) });
                return { ok: true };
            }
            if (!okCo) return { error: "Pick a company for that move." };
            state.play[seat] = { type: p.type, co };
            return { ok: true };
        }
        return { error: "Bad move." };
    },
    result(state) {
        if (state.phase !== "done") return null;
        const w = seats(state.n).map((s) => worth(state, s));
        const best = Math.max(...w);
        return ranked(w, "high", "Richest closed on " + best.toLocaleString("en-US") + " from " + CASH.toLocaleString("en-US"));
    },
};
