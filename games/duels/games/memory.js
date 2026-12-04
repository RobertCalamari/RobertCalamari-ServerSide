const { ranked, seats } = require("../rank");
const EMOJI = [
    "🐶", "🐱", "🦊", "🐼", "🐸", "🐵", "🦁", "🐯", "🐷", "🐙", "🦄", "🐝", "🦋", "🐢", "🦖", "🐳", "🦀", "🦉", "🐧", "🦩",
    "🍕", "🍔", "🌮", "🍩", "🍉", "🍓", "🍒", "🥑", "🌶️", "🧁", "🍿", "🚀", "🎸", "🎲", "⚽", "🏀", "🎈", "🌈", "⭐", "🔥",
    "👻", "👽", "🤖", "💎", "🎩",
];
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const PAIRS = 18;
const FLIP_BACK = 1200;

function shuffle(a, rng) {
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

function layout(faces, rng) {
    const cards = [];
    faces.forEach(([a, b], pair) => {
        cards.push({ pair, face: a });
        cards.push({ pair, face: b });
    });
    return shuffle(cards, rng);
}

function pictures(rng, n) {
    return layout(shuffle(EMOJI.slice(), rng).slice(0, n).map((e) => [e, e]), rng);
}

function playingCards(rng, n) {
    const all = [];
    RANKS.forEach((r) => {
        all.push([{ r, s: "♥" }, { r, s: "♦" }]);
        all.push([{ r, s: "♠" }, { r, s: "♣" }]);
    });
    return layout(shuffle(all, rng).slice(0, n).map((p) => (rng() < 0.5 ? p : [p[1], p[0]])), rng);
}

module.exports = {
    id: "memory",
    name: "Memory Match",
    kind: "turn",
    quick: false,
    players: [2, 6],
    options: {
        pairs: { label: "Board", values: [6, 12, 18], def: 18, unit: "pairs", icon: "🧩", say: { 6: "Small: 12 cards", 12: "Medium: 24 cards", 18: "Full: 36 cards" } },
    },
    init({ rng, options, players = 2 }) {
        const pairs = (options && options.pairs) || PAIRS;
        const deck = options && options.deck === "cards" ? "cards" : "pictures";
        const decks = { pictures: pictures(rng, pairs), cards: playingCards(rng, pairs) };
        return {
            deck,
            decks,
            matched: Array(pairs * 2).fill(null),
            up: [],
            turn: Math.floor(rng() * players),
            scores: seats(players).map(() => 0),
            started: false,
            waiting: false,
            flips: 0,
            last: null,
        };
    },
    view(state, seat) {
        const cards = state.decks[state.deck].map((c, i) => {
            const shown = state.matched[i] !== null || state.up.includes(i);
            return { face: shown ? c.face : null, owner: state.matched[i], up: state.up.includes(i) };
        });
        return {
            deck: state.deck,
            locked: state.started,
            cards,
            turn: state.turn,
            myTurn: state.turn === seat && !state.waiting,
            waiting: state.waiting,
            scores: state.scores,
            last: state.last,
            flips: state.flips,
        };
    },
    tv(state) {
        return { headline: state.matched.filter((m) => m !== null).length / 2 + " of " + state.matched.length / 2 + " pairs found", scores: state.scores, status: state.scores.map((x, s) => (s === state.turn ? "Flipping" : "")) };
    },
    move(state, seat, p, ctx) {
        if (p.deck !== undefined) {
            if (state.started) return { error: "The deck is locked once someone flips a card." };
            if (p.deck !== "pictures" && p.deck !== "cards") return { error: "Unknown deck." };
            state.deck = p.deck;
            return { ok: true };
        }
        if (state.turn !== seat) return { error: "It's not your turn." };
        if (state.waiting) return { error: "Hang on…" };
        const i = Number(p.card);
        if (!Number.isInteger(i) || i < 0 || i >= state.matched.length / 2 * 2) return { error: "Pick a card." };
        if (state.matched[i] !== null || state.up.includes(i)) return { error: "That card is already up." };
        state.started = true;
        state.flips++;
        state.up.push(i);
        if (state.up.length < 2) return { ok: true };
        const cards = state.decks[state.deck];
        const [a, b] = state.up;
        if (cards[a].pair === cards[b].pair) {
            state.matched[a] = seat;
            state.matched[b] = seat;
            state.scores[seat]++;
            state.up = [];
            state.last = { cards: [a, b], match: true, seat };
            return { ok: true };
        }
        state.waiting = true;
        state.last = { cards: [a, b], match: false, seat };
        const flips = state.flips;
        ctx.later(FLIP_BACK, () => {
            if (state.flips !== flips || !state.waiting) return;
            state.up = [];
            state.waiting = false;
            state.turn = (seat + 1) % state.scores.length;
        });
        return { ok: true };
    },
    result(state) {
        if (state.matched.some((m) => m === null)) return null;
        const res = ranked(state.scores, "high", "");
        const list = state.scores.slice().sort((a, b) => b - a);
        res.text = res.winner === null ? "Tied at " + list[0] + " pairs each." : list.length === 2 ? list.join(" pairs to ") + "." : list[0] + " pairs. Next best " + list[1] + ".";
        return res;
    },
};
