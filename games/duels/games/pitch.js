// Pitch Meeting: everyone gets two word cards (Haunted + Toaster) and invents that product: draw it, name it, give it a
// slogan. The pitches play on the TV one at a time with no names on them, then everyone puts three investment chips on
// other people's pitches (stacking is fine, your own is off limits). Every chip on your pitch raises $1M, and every chip
// you put on the round's top pitch earns you $1M too. Most money after the last round wins.
const { ranked, seats } = require("../rank");
const ROUNDS = 2;
const CHIPS = 3;
const MS = { make: 100000, first: 130000, invest: 35000, results: 9000 };
const SHOW_MS = 9000;
const W = 400, H = 300, INKS = 4, SIZES = 3;
const MAX_STROKE = 300, MAX_POINTS = 3000, MAX_STROKES = 150;
const MAX_NAME = 32, MAX_SLOGAN = 80;

const ADJ = ["Haunted", "Inflatable", "Solar-powered", "Tiny", "Self-driving", "Invisible", "Edible", "Musical", "Glow-in-the-dark", "Waterproof", "Talking", "Emotional", "Royal", "Turbo", "Fluffy", "Ancient", "Smart", "Sticky", "Frozen", "Bulletproof", "Pocket-sized", "Luxury", "Magnetic", "Giant", "Spicy", "Sleepy", "Rocket-powered", "Bouncy", "Disposable", "Haunted", "Underwater", "Vintage", "Robotic", "Scented", "Reversible", "Heated", "Remote-control", "Foldable", "Singing", "Sarcastic"];
const THING = ["Toaster", "Umbrella", "Sock", "Pillow", "Bicycle", "Helmet", "Spoon", "Backpack", "Couch", "Lamp", "Toothbrush", "Hat", "Doorbell", "Shoe", "Blanket", "Mug", "Phone case", "Fridge", "Bathtub", "Alarm clock", "Wallet", "Mailbox", "Lawn mower", "Treadmill", "Hot tub", "Sandwich", "Ladder", "Pet bed", "Fork", "Scarf", "Car", "Tent", "Diaper", "Wig", "Trash can", "Pizza box", "Mirror", "Desk", "Shopping cart", "Kite"];

const shuffle = (rng, a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const clean = (t, max) => (typeof t === "string" ? t.replace(/\s+/g, " ").trim().slice(0, max) : "");

function cleanStroke(p) {
    if (!p || typeof p !== "object") return null;
    const { c, s, pts } = p;
    if (!Number.isInteger(c) || c < 0 || c >= INKS || !Number.isInteger(s) || s < 0 || s >= SIZES) return null;
    if (!Array.isArray(pts) || pts.length < 2 || pts.length % 2 || pts.length > MAX_STROKE * 2) return null;
    for (let i = 0; i < pts.length; i++) if (!Number.isInteger(pts[i]) || pts[i] < 0 || pts[i] > (i % 2 ? H : W)) return null;
    return { c, s, p: pts };
}

function startRound(state, ctx) {
    state.round++;
    state.phase = "make";
    const a = shuffle(ctx.rng, [...new Set(ADJ)]), t = shuffle(ctx.rng, THING);
    state.work = seats(state.n).map((s) => ({ cards: [a[s % a.length], t[s % t.length]], strokes: [], points: 0, name: "", slogan: "", done: false }));
    state.chips = seats(state.n).map(() => null);
    state.lineup = [];
    state.show = 0;
    state.deadline = ctx.now() + (state.round === 1 ? MS.first : MS.make);
    const r = state.round;
    ctx.later(state.deadline - ctx.now(), () => { if (state.round === r && state.phase === "make") startShow(state, ctx); });
}

// every pitch that has anything to show, in a shuffled order, with nobody's name on it
function startShow(state, ctx) {
    state.lineup = shuffle(ctx.rng, seats(state.n).filter((s) => { const w = state.work[s]; return w.strokes.length || w.name || w.slogan; }));
    if (state.lineup.length < 2) return endRound(state, ctx);
    state.phase = "show";
    state.show = 0;
    nextShow(state, ctx);
}

function nextShow(state, ctx) {
    state.deadline = ctx.now() + SHOW_MS;
    const r = state.round, k = state.show;
    ctx.later(SHOW_MS, () => {
        if (state.round !== r || state.phase !== "show" || state.show !== k) return;
        if (state.show >= state.lineup.length - 1) {
            state.phase = "invest";
            state.deadline = ctx.now() + MS.invest;
            ctx.later(MS.invest, () => { if (state.round === r && state.phase === "invest") endRound(state, ctx); });
        } else {
            state.show++;
            nextShow(state, ctx);
        }
    });
}

function endRound(state, ctx) {
    const raised = seats(state.n).map(() => 0), smart = seats(state.n).map(() => 0);
    for (const c of state.chips) if (c) for (const k of c) raised[state.lineup[k]]++;
    const top = Math.max(0, ...raised);
    if (top > 0) state.chips.forEach((c, s) => { if (c) for (const k of c) if (raised[state.lineup[k]] === top) smart[s]++; });
    seats(state.n).forEach((s) => (state.money[s] += raised[s] + smart[s]));
    state.last = { round: state.round, raised, smart, top, lineup: state.lineup.slice(), chips: state.chips.slice() };
    state.history.push({ round: state.round, raised, smart, best: top > 0 ? seats(state.n).filter((s) => raised[s] === top) : [], pitches: state.lineup.map((s) => ({ by: s, ...pitchOf(state, s) })) });
    state.phase = "results";
    state.deadline = ctx.now() + MS.results;
    const r = state.round;
    ctx.later(MS.results, () => {
        if (state.round !== r || state.phase !== "results") return;
        if (state.round >= state.rounds) state.phase = "done";
        else startRound(state, ctx);
    });
}

const pitchOf = (state, s) => { const w = state.work[s]; return { cards: w.cards, strokes: w.strokes, name: w.name || "Untitled", slogan: w.slogan }; };

function pub(state) {
    const v = { phase: state.phase, round: state.round, rounds: state.rounds, deadline: state.deadline, money: state.money, chipsEach: CHIPS };
    if (state.phase === "make") v.in = state.work.map((w) => w.done);
    // the pitches go out without their makers until the results
    if (["show", "invest", "results"].includes(state.phase)) {
        v.pitches = state.lineup.map((s) => pitchOf(state, s));
        v.show = state.phase === "show" ? state.show : null;
    }
    if (state.phase === "invest") v.in = state.chips.map((c) => c !== null);
    if (state.phase === "results") { v.last = state.last; v.makers = state.lineup.slice(); }
    if (state.phase === "done") v.history = state.history;
    return v;
}

module.exports = {
    id: "pitch",
    name: "Pitch Meeting",
    kind: "sim",
    quick: false,
    players: [3, 10],
    options: {
        rounds: { label: "Rounds", values: [1, 2, 3], def: ROUNDS, icon: "🔁", say: "A new pair of cards every round" },
    },
    ADJ,
    THING,
    init({ ctx, options = {}, players = 3 }) {
        const state = { n: players, rounds: options.rounds || ROUNDS, round: 0, money: new Array(players).fill(0), work: [], chips: [], lineup: [], show: 0, last: null, history: [] };
        startRound(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        const w = state.work[seat];
        v.me = { cards: w.cards, done: w.done, name: w.name, slogan: w.slogan, strokes: state.phase === "make" ? w.strokes : null, mine: state.lineup.indexOf(seat), chips: state.phase === "invest" ? state.chips[seat] : null };
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (!p || typeof p !== "object") return { error: "Bad move." };
        if (state.phase === "make") {
            const w = state.work[seat];
            if (p.act === "edit") { w.done = false; return { ok: true }; }
            if (w.done) return { error: "You're done. Tap edit to change it." };
            if (p.act === "stroke") {
                const st = cleanStroke(p);
                if (!st) return { error: "That stroke didn't fit." };
                if (w.strokes.length >= MAX_STROKES || w.points + st.p.length / 2 > MAX_POINTS) return { error: "That's a lot of ink. Undo some or tap done." };
                w.strokes.push(st);
                w.points += st.p.length / 2;
                return { ok: true, quiet: true };
            }
            if (p.act === "undo") { const st = w.strokes.pop(); if (st) w.points -= st.p.length / 2; return { ok: true, quiet: true }; }
            if (p.act === "clear") { w.strokes = []; w.points = 0; return { ok: true, quiet: true }; }
            if (p.act === "words") { w.name = clean(p.name, MAX_NAME); w.slogan = clean(p.slogan, MAX_SLOGAN); return { ok: true, quiet: true }; }
            if (p.act === "done") {
                if (p.name !== undefined) { w.name = clean(p.name, MAX_NAME); w.slogan = clean(p.slogan, MAX_SLOGAN); }
                // a whole drawing in one go (the bots draw this way)
                if (Array.isArray(p.strokes)) {
                    const list = p.strokes.map(cleanStroke);
                    const pts = list.reduce((t, x) => t + (x ? x.p.length / 2 : 0), 0);
                    if (list.some((x) => !x) || list.length > MAX_STROKES || pts > MAX_POINTS) return { error: "That drawing didn't fit." };
                    w.strokes = list;
                    w.points = pts;
                }
                if (!w.strokes.length) return { error: "Draw your product first." };
                if (!w.name) return { error: "Give it a name." };
                w.done = true;
                if (state.work.every((x) => x.done)) startShow(state, ctx);
                return { ok: true };
            }
            return { error: "Bad move." };
        }
        if (state.phase === "invest") {
            if (p.act === "uninvest") { state.chips[seat] = null; return { ok: true }; }
            if (p.act !== "invest" || !Array.isArray(p.chips) || p.chips.length !== CHIPS) return { error: "Place all " + CHIPS + " chips." };
            const mine = state.lineup.indexOf(seat);
            if (p.chips.some((k) => !Number.isInteger(k) || k < 0 || k >= state.lineup.length)) return { error: "Pick a pitch." };
            if (p.chips.includes(mine)) return { error: "You can't invest in your own pitch." };
            state.chips[seat] = p.chips.slice();
            if (state.chips.every((c) => c !== null)) endRound(state, ctx);
            return { ok: true };
        }
        return { error: "Hang on, it's not your turn to do anything." };
    },
    result(state) {
        if (state.phase !== "done") return null;
        const best = Math.max(...state.money);
        return ranked(state.money, "high", "Top founder raised $" + best + "M");
    },
};
