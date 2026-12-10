// Last Round Mixology: draft ingredients from the bar to serve drink orders before your partner does.
// A round is one deck. On your turn: first serve any orders you can make and/or spike someone with hot sauce,
// then draft: take 1 card from the bar, or sweep every card of one kind (2+) and hand a card of your choice to the next player.
// When the deck runs dry everyone gets one last turn, then whoever is behind on the round drinks half the gap (up to MAX_SIPS).
// Hands are open: you can see what everyone is collecting.
const { ranked, seats } = require("../rank");
const KINDS = ["spirit", "citrus", "sweet", "fizz", "herb"];
const PER_KIND = 6;
const ICE = 3; // wild: ice goes in anything
const HOT = 2; // hot sauce: spike someone
const BAR = 5;
const ORDERS = 3;
const HAND = 3;
const LIMIT = 8;
const MAX_SIPS = 5;
const ROUND_MS = 9000;
const NAMES = ["Sunset Fizz", "Midnight Mule", "Velvet Sour", "Porch Swing", "Honey Bee", "Garden Party", "Last Dance", "Slow Burn", "Moonlight Spritz", "Sweet Talk", "Old Flame", "Lucky Break", "Night Cap", "First Date", "Tall Tale", "Pink Sky", "Little Secret", "Kiss Goodnight"];
const ICONS = ["🍹", "🍸", "🍾", "🍒"];

function shuffle(rng, list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

function makeDeck(state, rng) {
    const cards = [];
    KINDS.forEach((k) => { for (let i = 0; i < PER_KIND; i++) cards.push(k); });
    for (let i = 0; i < ICE; i++) cards.push("ice");
    for (let i = 0; i < HOT; i++) cards.push("hot");
    return shuffle(rng, cards).map((k) => ({ id: ++state.ids, k }));
}

// an order: 3 to 5 ingredients from 2 or 3 kinds; worth its size, +1 for a third kind, +1 for 5 ingredients
function makeOrder(state, rng) {
    const size = 3 + Math.floor(rng() * 3);
    const kinds = shuffle(rng, KINDS).slice(0, size === 3 ? 2 : 2 + Math.floor(rng() * 2));
    const need = {};
    kinds.forEach((k) => (need[k] = 1));
    for (let i = kinds.length; i < size; i++) need[kinds[Math.floor(rng() * kinds.length)]]++;
    const name = state.names.length ? state.names.pop() : "House Special";
    return { id: ++state.ids, name, icon: ICONS[Math.floor(rng() * ICONS.length)], need, points: size + (kinds.length === 3 ? 1 : 0) + (size === 5 ? 1 : 0) };
}

// which cards of a hand would make the order: its own kinds first, ice for whatever is missing
function recipe(hand, need) {
    const use = [];
    let short = 0;
    Object.entries(need).forEach(([k, n]) => {
        const have = hand.filter((c) => c.k === k).slice(0, n);
        use.push(...have);
        short += n - have.length;
    });
    const ice = hand.filter((c) => c.k === "ice");
    if (ice.length < short) return null;
    return use.concat(ice.slice(0, short));
}

const draw = (state) => state.deck.shift() || null;
function refill(state) {
    while (state.bar.length < BAR && state.deck.length) state.bar.push(draw(state));
    if (!state.deck.length && state.final === null) state.final = state.turn; // last orders: one more turn each, ending with this player
}

function startRound(state, ctx) {
    const rng = ctx.rng;
    state.round++;
    state.phase = "turn";
    state.deck = makeDeck(state, rng);
    state.names = shuffle(rng, NAMES);
    state.hands = state.hands.map(() => []);
    state.hands.forEach((h) => { for (let i = 0; i < HAND; i++) h.push(draw(state)); });
    state.bar = [];
    state.final = null;
    state.passed = false;
    state.orders = [];
    for (let i = 0; i < ORDERS; i++) state.orders.push(makeOrder(state, rng));
    state.roundPts = state.hands.map(() => 0);
    state.turn = (state.round - 1) % state.hands.length;
    state.drafted = false;
    state.pending = null;
    refill(state);
}

function endTurn(state, ctx) {
    const n = state.hands.length;
    const was = state.turn;
    state.drafted = false;
    state.pending = null;
    if (state.final !== null && was === state.final && state.passed) return endRound(state, ctx);
    if (state.final !== null) state.passed = true;
    state.turn = (was + 1) % n;
}

function endRound(state, ctx) {
    const top = Math.max(...state.roundPts);
    const sips = state.roundPts.map((p) => (p < top ? Math.min(MAX_SIPS, Math.ceil((top - p) / 2)) : 0));
    sips.forEach((x, s) => (state.sips[s] += x));
    state.rounds.push({ pts: state.roundPts.slice(), sips });
    state.phase = state.round >= state.of ? "done" : "round";
    state.last = { act: "round", round: state.round, pts: state.roundPts.slice(), sips };
    if (state.phase === "round") {
        state.deadline = ctx.now() + ROUND_MS;
        const r = state.round;
        ctx.later(ROUND_MS, () => { if (state.round === r && state.phase === "round") startRound(state, ctx); });
    }
}

function pub(state) {
    return {
        phase: state.phase,
        round: state.round,
        of: state.of,
        turn: state.turn,
        drafted: state.drafted,
        pending: state.pending,
        bar: state.bar,
        deck: state.deck.length,
        lastCall: state.final !== null,
        orders: state.orders,
        hands: state.hands,
        score: state.score,
        roundPts: state.roundPts,
        sips: state.sips,
        drinks: state.drinks !== false,
        rounds: state.rounds,
        last: state.last,
        deadline: state.phase === "round" ? state.deadline : null,
        limit: LIMIT,
    };
}

module.exports = {
    id: "mixology",
    name: "Last Round Mixology",
    kind: "cards",
    quick: false,
    players: [2, 4],
    options: {
        rounds: { label: "Rounds", values: [1, 2, 3, 4], def: 3, icon: "🍸", say: "One deck per round, most points wins" },
        drinks: { label: "Drinking", values: [true, false], def: true, icon: "🍺", say: { true: "Whoever's behind drinks after each round", false: "Just points. Tap to play it as a drinking game" } },
    },
    init({ rng, ctx, options = {}, players = 2 }) {
        const state = { ids: 0, of: options.rounds || 3, drinks: options.drinks !== false, round: 0, hands: new Array(players).fill(null).map(() => []), score: new Array(players).fill(0), sips: new Array(players).fill(0), rounds: [], last: null, passed: false };
        startRound(state, { ...ctx, rng });
        return state;
    },
    // nothing here is secret except the order of the deck
    view(state, seat) {
        const v = pub(state);
        v.can = state.phase === "turn" && state.turn === seat ? state.orders.map((o) => Boolean(recipe(state.hands[seat], o.need))) : state.orders.map(() => false);
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (state.phase !== "turn") return { error: "Hang on, the next round is being poured." };
        if (state.turn !== seat) return { error: "It's not your turn." };
        if (!p || typeof p !== "object") return { error: "Bad move." };
        const hand = state.hands[seat];
        const n = state.hands.length;
        const next = (seat + 1) % n;
        const pick = (id) => hand.findIndex((c) => c.id === id);

        if (state.pending === "give" || state.pending === "discard") {
            if (p.act !== state.pending) return { error: state.pending === "give" ? "Pick a card to hand over." : "Too many cards: pick one to pour out." };
            const i = pick(p.card);
            if (i < 0) return { error: "That card isn't in your hand." };
            const [c] = hand.splice(i, 1);
            if (state.pending === "give") {
                state.hands[next].push(c);
                state.last = { act: "give", seat, to: next, k: c.k };
            } else state.last = { act: "discard", seat, k: c.k };
            state.pending = hand.length > LIMIT ? "discard" : null;
            if (!state.pending) endTurn(state, ctx);
            return { ok: true };
        }

        if (p.act === "serve") {
            if (state.drafted) return { error: "Serve before you take from the bar." };
            const o = state.orders.find((x) => x.id === p.order);
            if (!o) return { error: "That order is gone." };
            const use = recipe(hand, o.need);
            if (!use) return { error: "You don't have what that drink needs." };
            use.forEach((c) => hand.splice(hand.indexOf(c), 1));
            state.score[seat] += o.points;
            state.roundPts[seat] += o.points;
            state.orders[state.orders.indexOf(o)] = makeOrder(state, ctx.rng);
            state.last = { act: "serve", seat, name: o.name, points: o.points };
            return { ok: true };
        }
        if (p.act === "spike") {
            if (state.drafted) return { error: "Spike before you take from the bar." };
            const t = Number.isInteger(p.to) ? p.to : next;
            if (t === seat || t < 0 || t >= n) return { error: "Pick someone else." };
            const hi = hand.findIndex((c) => c.k === "hot");
            if (hi < 0) return { error: "You need a hot sauce card." };
            const theirs = state.hands[t];
            const ti = theirs.findIndex((c) => c.id === p.card);
            if (theirs.length && ti < 0) return { error: "Pick one of their cards to ruin." };
            hand.splice(hi, 1);
            const [lost] = ti >= 0 ? theirs.splice(ti, 1) : [null];
            state.sips[t] += 1;
            state.last = { act: "spike", seat, to: t, k: lost ? lost.k : null };
            return { ok: true };
        }
        if (state.drafted) return { error: "You already took from the bar." };
        if (p.act === "take") {
            const i = state.bar.findIndex((c) => c.id === p.card);
            if (i < 0) return { error: "That card is gone." };
            const [c] = state.bar.splice(i, 1);
            hand.push(c);
            state.drafted = true;
            state.last = { act: "take", seat, k: c.k };
            refill(state);
            state.pending = hand.length > LIMIT ? "discard" : null;
            if (!state.pending) endTurn(state, ctx);
            return { ok: true };
        }
        if (p.act === "sweep") {
            const got = state.bar.filter((c) => c.k === p.kind);
            if (!KINDS.includes(p.kind) || got.length < 2) return { error: "Sweep a kind with at least 2 cards on the bar." };
            state.bar = state.bar.filter((c) => c.k !== p.kind);
            hand.push(...got);
            state.drafted = true;
            state.last = { act: "sweep", seat, k: p.kind, n: got.length };
            refill(state);
            state.pending = "give";
            return { ok: true };
        }
        if (p.act === "pass" && !state.bar.length) {
            state.last = { act: "pass", seat };
            endTurn(state, ctx);
            return { ok: true };
        }
        return { error: "Bad move." };
    },
    result(state) {
        if (state.phase !== "done") return null;
        const all = seats(state.score.length);
        const best = Math.max(...state.score);
        return ranked(all.map((s) => state.score[s] * 100 - state.sips[s]), "high", "Top bartender " + best + " points" + (state.drinks === false ? "" : " · " + state.sips.reduce((a, b) => a + b, 0) + " sips poured"));
    },
};

module.exports.recipe = recipe;
