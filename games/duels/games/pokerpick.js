const { ranked, seats } = require("../rank");
const SUITS = ["S", "H", "D", "C"];
const PICK_MS = 30000;
const REVEAL_MS = 6000;
const FINAL_MS = 4000;
const SUDDEN = 5; // tied at the round limit: up to this many sudden-death rounds, then it's shared
const NAMES = { 2: "2s", 3: "3s", 4: "4s", 5: "5s", 6: "6s", 7: "7s", 8: "8s", 9: "9s", 10: "10s", 11: "Jacks", 12: "Queens", 13: "Kings", 14: "Aces" };
const HIGH = { 11: "Jack", 12: "Queen", 13: "King", 14: "Ace" };
const one = (r) => HIGH[r] || String(r);

// 5 cards {r: 2..14, s} -> { score: [category, ...tiebreakers], name }
function evaluate(cards) {
    const counts = {};
    cards.forEach((c) => (counts[c.r] = (counts[c.r] || 0) + 1));
    const groups = Object.keys(counts)
        .map((r) => [counts[r], Number(r)])
        .sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    const ranks = groups.map((g) => g[1]);
    const flush = cards.every((c) => c.s === cards[0].s);
    let straight = 0;
    if (groups.length === 5) {
        if (ranks[0] - ranks[4] === 4) straight = ranks[0];
        else if (ranks[0] === 14 && ranks[1] === 5) straight = 5;
    }
    if (straight && flush) return { score: [8, straight], name: straight === 14 ? "Royal Flush" : "Straight Flush" };
    if (groups[0][0] === 4) return { score: [7, ...ranks], name: "Four " + NAMES[ranks[0]] };
    if (groups[0][0] === 3 && groups[1][0] === 2) return { score: [6, ...ranks], name: "Full House, " + NAMES[ranks[0]] + " over " + NAMES[ranks[1]] };
    if (flush) return { score: [5, ...ranks], name: one(ranks[0]) + "-high Flush" };
    if (straight) return { score: [4, straight], name: one(straight) + "-high Straight" };
    if (groups[0][0] === 3) return { score: [3, ...ranks], name: "Three " + NAMES[ranks[0]] };
    if (groups[0][0] === 2 && groups[1][0] === 2) return { score: [2, ...ranks], name: "Two Pair, " + NAMES[ranks[0]] + " & " + NAMES[ranks[1]] };
    if (groups[0][0] === 2) return { score: [1, ...ranks], name: "Pair of " + NAMES[ranks[0]] };
    return { score: [0, ...ranks], name: one(ranks[0]) + " High" };
}

function compare(a, b) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const d = (a[i] || 0) - (b[i] || 0);
        if (d) return d > 0 ? 1 : -1;
    }
    return 0;
}

function deal(state, rng, ctx) {
    const deck = [];
    SUITS.forEach((s) => {
        for (let r = 2; r <= 14; r++) deck.push({ r, s });
    });
    for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    state.round++;
    state.phase = "memorize";
    state.grid = deck.slice(0, 12);
    state.community = deck.slice(12, 15);
    state.picks = state.wins.map(() => null);
    state.memorizeUntil = ctx.now() + state.look * 1000;
    state.deadline = state.memorizeUntil + PICK_MS;
    const round = state.round;
    ctx.later(state.look * 1000, () => {
        if (state.round === round && state.phase === "memorize") state.phase = "pick";
    });
    ctx.later(state.look * 1000 + PICK_MS + 300, () => {
        if (state.round !== round || state.phase !== "pick") return;
        resolve(state, rng, ctx, true);
    });
}

function resolve(state, rng, ctx, timeout) {
    const n = state.wins.length;
    const auto = seats(n).map(() => false);
    for (let seat = 0; seat < n; seat++) {
        if (state.picks[seat]) continue;
        const a = Math.floor(rng() * 12);
        let b = Math.floor(rng() * 11);
        if (b >= a) b++;
        state.picks[seat] = [a, b];
        auto[seat] = true;
    }
    const hands = state.picks.map((p) => evaluate([state.grid[p[0]], state.grid[p[1]], ...state.community]));
    const top = seats(n).filter((s) => hands.every((h) => compare(hands[s].score, h.score) >= 0));
    const winner = top.length === 1 ? top[0] : null;
    if (winner !== null) state.wins[winner]++;
    state.phase = "reveal";
    state.reveal = {
        round: state.round,
        grid: state.grid,
        community: state.community,
        picks: state.picks,
        hands: hands.map((h) => ({ name: h.name, rank: h.score[0] })),
        winner,
        tied: top.length > 1 ? top : [],
        auto,
        timeout: !!timeout,
    };
    const best = Math.max(...state.wins);
    const alone = state.wins.filter((w) => w === best).length === 1;
    const decided = best >= state.win || (state.round >= state.cap && alone) || state.round >= state.cap + SUDDEN;
    state.sudden = !decided && state.round >= state.cap;
    if (decided) {
        ctx.later(FINAL_MS, () => {
            state.over = true;
        });
    } else {
        const round = state.round;
        state.nextAt = ctx.now() + REVEAL_MS;
        ctx.later(REVEAL_MS, () => {
            if (state.round === round && state.phase === "reveal") deal(state, rng, ctx);
        });
    }
}

module.exports = {
    id: "pokerpick",
    name: "Poker Pick",
    kind: "sim",
    quick: true,
    players: [2, 8],
    evaluate,
    compare,
    options: {
        wins: { label: "First to", values: [1, 2, 3, 5], def: 2, unit: ["round win", "round wins"], icon: "🏆", say: "Best hand takes a round. Reach this many to win" },
        cap: { label: "Round limit", values: [3, 5, 7, 9, 12], def: 9, unit: "rounds", icon: "🎲", say: "Nobody there yet? Most round wins takes it. Tied: sudden-death rounds" },
        look: { label: "Memorize time", values: [10, 15, 20], def: 10, unit: "seconds", icon: "👀", say: "How long the cards stay face up" },
    },
    init({ rng, ctx, options = {}, players = 2 }) {
        const state = { win: options.wins || 2, cap: options.cap || 9, look: options.look || 10, sudden: false, round: 0, wins: seats(players).map(() => 0), phase: "pick", grid: [], community: [], picks: [], memorizeUntil: 0, deadline: 0, reveal: null, nextAt: null, over: false };
        deal(state, rng, ctx);
        return state;
    },
    view(state, seat) {
        return {
            round: state.round,
            phase: state.phase,
            grid: state.phase === "pick" ? state.grid.map(() => null) : state.grid,
            community: state.community,
            memorizeUntil: state.memorizeUntil,
            myPick: state.picks[seat],
            locked: state.picks.map((x) => !!x),
            theyLocked: state.picks.every((x, s) => s === seat || x),
            wins: state.wins,
            win: state.win,
            cap: state.cap,
            sudden: state.sudden,
            deadline: state.deadline,
            nextAt: state.nextAt,
            reveal: state.reveal,
            over: state.over,
        };
    },
    tv(state) {
        const rv = state.phase === "reveal" ? state.reveal : null;
        return {
            headline: (state.sudden ? "Sudden death · round " : "Round ") + state.round + (state.phase === "memorize" ? " · memorize the cards" : state.phase === "pick" ? " · pick two" : ""),
            endAt: state.phase === "memorize" ? state.memorizeUntil : state.phase === "pick" ? state.deadline : null,
            scores: state.wins,
            status: state.picks.map((x, s) => (rv ? rv.hands[s].name + (rv.winner === s ? " 🏆" : "") : x ? "Locked in" : "")),
        };
    },
    move(state, seat, p, ctx) {
        if (state.phase === "memorize") return { error: "Memorize first! Picking opens when the cards flip." };
        if (state.phase !== "pick") return { error: "Wait for the next deal." };
        if (state.picks[seat]) return { error: "You already locked in." };
        const pick = Array.isArray(p.pick) ? p.pick.map(Number) : [];
        if (pick.length !== 2 || pick[0] === pick[1] || !pick.every((i) => Number.isInteger(i) && i >= 0 && i < 12)) return { error: "Pick exactly 2 cards." };
        state.picks[seat] = pick;
        if (state.picks.every(Boolean)) resolve(state, ctx.rng, ctx, false);
        return { ok: true };
    },
    result(state) {
        if (!state.over) return null;
        const res = ranked(state.wins, "high", "");
        const w = res.winner;
        const h = w !== null && state.reveal && state.reveal.winner === w ? state.reveal.hands[w].name : null;
        const tally = state.wins.slice().sort((a, b) => b - a).join("-");
        res.text = w === null ? "Even at " + tally + "." : (h ? h + " takes it, " : "") + tally + ".";
        return res;
    },
};
