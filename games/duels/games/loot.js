// Split the Loot: every round a few chests of coins go out, one fewer than there are players, so they get crowded.
// Everyone secretly picks ONE chest and how much to take from it. If what a chest's takers asked for adds up to more
// than it holds, it bursts and nobody gets anything from it; otherwise everyone gets what they asked for. A chest
// nobody picks just goes away. Most coins after the last round wins.
const { ranked, seats } = require("../rank");
const ROUNDS = 6;
const FIRST_MS = 30000;
const PICK_MS = 20000;
const REVEAL_MS = 7000;

// three sizes, so every round has a safe little one, a tempting big one and something in between
const SIZES = [
    { name: "Crate", icon: "📦", lo: 4, hi: 8 },
    { name: "Sack", icon: "💰", lo: 9, hi: 15 },
    { name: "Treasure chest", icon: "💎", lo: 16, hi: 26 },
];
const int = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));

function makeChests(rng, n) {
    const k = Math.max(2, Math.min(6, n - 1));
    const out = [];
    for (let i = 0; i < k; i++) {
        const z = SIZES[i % 3 === 0 ? 2 : i % 3 === 1 ? 0 : 1];
        out.push({ name: z.name, icon: z.icon, value: int(rng, z.lo, z.hi) });
    }
    // smallest first, so the lineup reads left to right
    return out.sort((a, b) => a.value - b.value);
}

function startRound(state, ctx) {
    state.round++;
    state.phase = "pick";
    state.chests = makeChests(ctx.rng, state.coins.length);
    state.picks = state.coins.map(() => null);
    state.deadline = ctx.now() + (state.round === 1 ? FIRST_MS : PICK_MS);
    const r = state.round;
    ctx.later(state.deadline - ctx.now(), () => {
        if (state.round === r && state.phase === "pick") resolve(state, ctx);
    });
}

function resolve(state, ctx) {
    const picks = state.picks.slice();
    const gain = state.coins.map(() => 0);
    const chests = state.chests.map((c, i) => {
        const who = seats(picks.length).filter((s) => picks[s] && picks[s].chest === i);
        const asked = who.reduce((t, s) => t + picks[s].amt, 0);
        const bust = asked > c.value;
        if (!bust) for (const s of who) gain[s] = picks[s].amt;
        return { ...c, who, asked, bust };
    });
    gain.forEach((g, s) => (state.coins[s] += g));
    state.last = { round: state.round, picks, gain, chests, best: Math.max(...gain) };
    state.history.push(state.last);
    state.phase = "reveal";
    state.deadline = ctx.now() + REVEAL_MS;
    const r = state.round;
    ctx.later(REVEAL_MS, () => {
        if (state.round !== r || state.phase !== "reveal") return;
        if (state.round >= state.rounds) state.phase = "done";
        else startRound(state, ctx);
    });
}

function pub(state) {
    return {
        phase: state.phase,
        round: state.round,
        rounds: state.rounds,
        chests: state.chests.map((c) => ({ name: c.name, icon: c.icon, value: c.value })),
        deadline: state.deadline,
        coins: state.coins,
        // who has locked in, never what they picked
        in: state.phase === "pick" ? state.picks.map((p) => p !== null) : state.coins.map(() => false),
        last: state.phase === "pick" && state.round > 1 ? null : state.last,
        history: state.history.map((h) => ({ round: h.round, gain: h.gain, bust: h.chests.filter((c) => c.bust).length })),
    };
}

module.exports = {
    id: "loot",
    name: "Split the Loot",
    kind: "sim",
    quick: true,
    players: [3, 10],
    options: {
        rounds: { label: "Rounds", values: [4, 6, 8], def: ROUNDS, icon: "🔁", say: "New chests every round" },
    },
    init({ ctx, options = {}, players = 3 }) {
        const state = { rounds: options.rounds || ROUNDS, round: 0, coins: new Array(players).fill(0), chests: [], picks: [], last: null, history: [] };
        startRound(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.me = { pick: state.phase === "pick" ? state.picks[seat] : null };
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (state.phase !== "pick") return { error: "Wait for the next chests." };
        if (!p || typeof p !== "object") return { error: "Bad move." };
        if (p.act === "unpick") {
            if (state.picks[seat] === null) return { ok: true, quiet: true };
            state.picks[seat] = null;
            return { ok: true };
        }
        if (p.act !== "pick") return { error: "Bad move." };
        const c = state.chests[p.chest];
        if (!Number.isInteger(p.chest) || !c) return { error: "Pick a chest." };
        if (!Number.isInteger(p.amt) || p.amt < 1 || p.amt > c.value) return { error: "Take 1 to " + c.value + " coins." };
        state.picks[seat] = { chest: p.chest, amt: p.amt };
        if (state.picks.every((x) => x !== null)) resolve(state, ctx);
        return { ok: true };
    },
    result(state) {
        if (state.phase !== "done") return null;
        const best = Math.max(...state.coins);
        const burst = state.history.reduce((t, h) => t + h.chests.filter((c) => c.bust).length, 0);
        return ranked(state.coins, "high", "Top haul " + best + " coins · " + burst + " chest" + (burst === 1 ? "" : "s") + " burst");
    },
};
