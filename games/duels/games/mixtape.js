// Mixtape: each round the TV picks a style (funk, lullaby, boss fight...). Everyone makes one bar of music on their
// phone: three drum rows and a melody row, 8 steps each, notes kept to the style's scale so nothing sounds wrong. The
// TV stitches every bar into one song (each bar played twice, in a shuffled order, names hidden) and plays it. Then
// everyone votes for the best bar that isn't theirs: 2 points a vote. In remix rounds you start from someone else's
// bar from the round before, and its first maker gets 1 point per vote too. Each bar also has its own sound: pick the
// lead instrument, pitch, note length, drum kit and tone.
const { ranked, seats } = require("../rank");
const MS = { make: 80000, vote: 30000, reveal: 9000, lead: 1500 };
const STEPS = 8, NOTES = 8, VOTE = 2, ORIG = 1;

// bpm counts quarter notes; a bar is 8 eighth-note steps
const STYLES = [
    { id: "funk", name: "Funk", bpm: 104, scale: "dorian", wave: "square", swing: true, root: 57, prog: [0, 3, 0, 4] },
    { id: "lullaby", name: "Lullaby", bpm: 80, scale: "major", wave: "sine", root: 64, prog: [0, 3, 4, 0] },
    { id: "boss", name: "Boss fight", bpm: 138, scale: "minor", wave: "sawtooth", root: 52, prog: [0, 5, 3, 4] },
    { id: "beach", name: "Beach party", bpm: 112, scale: "pent", wave: "triangle", swing: true, root: 60, prog: [0, 4, 5, 3] },
    { id: "spooky", name: "Spooky", bpm: 92, scale: "minor", wave: "sine", root: 57, prog: [0, 5, 0, 4] },
    { id: "disco", name: "Disco", bpm: 120, scale: "major", wave: "square", root: 60, prog: [0, 5, 3, 4] },
    { id: "chip", name: "Video game", bpm: 144, scale: "pent", wave: "square", root: 62, prog: [0, 3, 4, 0] },
    { id: "blues", name: "Late-night blues", bpm: 88, scale: "blues", wave: "triangle", swing: true, root: 55, prog: [0, 3, 0, 4] },
];

const shuffle = (rng, a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
// each bar's sound: lead instrument, pitch (octave), note length, drum kit, tone. Everyone starts with a random mix
const SOUND = { lead: 5, oct: 3, len: 3, kit: 4, tone: 3 };
const randomSound = (rng) => Object.fromEntries(Object.entries(SOUND).map(([k, n]) => [k, Math.floor(rng() * n)]));
const blank = (rng) => ({ d: [0, 0, 0], n: new Array(STEPS).fill(-1), s: randomSound(rng) });
const copy = (b) => ({ d: b.d.slice(), n: b.n.slice(), s: { ...b.s } });
const notes = (b) => b.n.filter((x) => x >= 0).length + b.d.reduce((t, m) => t + m.toString(2).split("1").length - 1, 0);
// how long the TV takes to play the song: a bar of count-in, then every bar twice
const songMs = (style, bars) => Math.round(((1 + 2 * bars) * 4 * 60000) / style.bpm);

function valid(b) {
    if (!b || typeof b !== "object" || !Array.isArray(b.d) || !Array.isArray(b.n) || b.d.length !== 3 || b.n.length !== STEPS) return false;
    if (!b.s || typeof b.s !== "object" || !Object.entries(SOUND).every(([k, n]) => Number.isInteger(b.s[k]) && b.s[k] >= 0 && b.s[k] < n)) return false;
    return b.d.every((m) => Number.isInteger(m) && m >= 0 && m < 1 << STEPS) && b.n.every((x) => Number.isInteger(x) && x >= -1 && x < NOTES);
}

// each player remixes someone else's bar from the round before (nobody gets their own back)
function hand(rng, n) {
    const order = shuffle(rng, seats(n));
    const from = new Array(n);
    order.forEach((s, i) => (from[s] = order[(i + 1) % n]));
    return from;
}

function startRound(state, ctx) {
    state.round++;
    state.phase = "make";
    state.style = state.styles[(state.round - 1) % state.styles.length];
    state.remix = state.round > 1 && state.round % 2 === 0;
    const prev = state.history[state.history.length - 1];
    state.from = state.remix ? hand(ctx.rng, state.n) : seats(state.n).map(() => null);
    state.bars = seats(state.n).map((s) => (state.remix ? copy(prev.bars[prev.order.indexOf(state.from[s])]) : blank(ctx.rng)));
    state.done = seats(state.n).map(() => false);
    state.votes = seats(state.n).map(() => null);
    state.deadline = ctx.now() + MS.make;
    const r = state.round;
    ctx.later(MS.make, () => { if (state.round === r && state.phase === "make") play(state, ctx); });
}

function play(state, ctx) {
    state.phase = "play";
    state.order = shuffle(ctx.rng, seats(state.n));
    state.playAt = ctx.now() + MS.lead;
    state.deadline = state.playAt + songMs(state.style, state.n) + 1000;
    const r = state.round;
    ctx.later(state.deadline - ctx.now(), () => {
        if (state.round !== r || state.phase !== "play") return;
        state.phase = "vote";
        state.deadline = ctx.now() + MS.vote;
        ctx.later(MS.vote, () => { if (state.round === r && state.phase === "vote") reveal(state, ctx); });
    });
}

function reveal(state, ctx) {
    const got = state.order.map(() => 0);
    state.votes.forEach((b) => { if (b !== null) got[b]++; });
    got.forEach((g, b) => {
        const s = state.order[b];
        state.score[s] += g * VOTE;
        if (state.from[s] !== null) state.score[state.from[s]] += g * ORIG;
    });
    state.history.push({ round: state.round, style: state.style.id, remix: state.remix, order: state.order.slice(), bars: state.order.map((s) => copy(state.bars[s])), from: state.order.map((s) => state.from[s]), got, votes: state.votes.slice() });
    state.phase = "reveal";
    state.deadline = ctx.now() + MS.reveal;
    const r = state.round;
    ctx.later(MS.reveal, () => {
        if (state.round !== r || state.phase !== "reveal") return;
        if (state.round >= state.rounds) state.phase = "done";
        else startRound(state, ctx);
    });
}

function pub(state) {
    const v = { phase: state.phase, round: state.round, rounds: state.rounds, deadline: state.deadline, style: state.style, remix: state.remix, score: state.score, done: state.done };
    // the song: bars in play order with no names on them
    if (state.phase === "play" || state.phase === "vote") { v.bars = state.order.map((s) => state.bars[s]); v.playAt = state.playAt; v.voted = state.votes.map((x) => x !== null); }
    if (state.phase === "reveal" || state.phase === "done") v.last = state.history[state.history.length - 1];
    return v;
}

module.exports = {
    id: "mixtape",
    name: "Mixtape",
    kind: "sim",
    quick: true,
    players: [3, 10],
    options: {
        rounds: { label: "Rounds", values: [2, 3, 4], def: 3, icon: "🔁", say: "How many songs you make (every second one is a remix)" },
    },
    STYLES, STEPS, NOTES, SOUND, songMs, valid, notes,
    init({ rng, ctx, options = {}, players = 4 }) {
        rng = rng || ctx.rng;
        const state = { n: players, rounds: options.rounds || 3, round: 0, styles: shuffle(rng, STYLES), score: new Array(players).fill(0), history: [], bars: [], done: [], votes: [], from: [], order: [] };
        startRound(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.me = { seat, bar: state.phase === "make" ? state.bars[seat] : null, done: state.done[seat], vote: state.votes[seat], mine: state.order.indexOf(seat), remixing: state.phase === "make" && state.remix };
        if (state.phase !== "play" && state.phase !== "vote") v.me.mine = -1;
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (!p || typeof p !== "object") return { error: "Bad move." };
        if (state.phase === "make") {
            if (p.act === "set") {
                if (!valid(p.bar)) return { error: "Bad bar." };
                state.bars[seat] = copy(p.bar);
                return { ok: true, quiet: true };
            }
            if (p.act === "done") {
                state.done[seat] = !!p.on;
                if (state.done.every(Boolean)) play(state, ctx);
                return { ok: true };
            }
            return { error: "Make your bar." };
        }
        if (state.phase === "vote") {
            if (p.act !== "vote" || !Number.isInteger(p.b) || p.b < 0 || p.b >= state.n) return { error: "Pick a bar." };
            if (state.order[p.b] === seat) return { error: "That one's yours." };
            state.votes[seat] = p.b;
            if (state.votes.every((x) => x !== null)) reveal(state, ctx);
            return { ok: true };
        }
        return { error: "Listen to the song first." };
    },
    result(state) {
        if (state.phase !== "done") return null;
        return ranked(state.score, "high", "Top score: " + Math.max(...state.score));
    },
};
