const { ranked, seats } = require("../rank");
// board[r * 8 + c], row 0 at the top. With three or four players you flip any run of other people's discs
const DIRS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];

function flipsFor(board, i, seat) {
    if (board[i] !== null) return [];
    const r = Math.floor(i / 8), c = i % 8, out = [];
    for (const [dr, dc] of DIRS) {
        const line = [];
        let rr = r + dr, cc = c + dc;
        while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && board[rr * 8 + cc] !== null && board[rr * 8 + cc] !== seat) {
            line.push(rr * 8 + cc);
            rr += dr;
            cc += dc;
        }
        if (line.length && rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && board[rr * 8 + cc] === seat) out.push(...line);
    }
    return out;
}

function legal(board, seat) {
    const out = [];
    for (let i = 0; i < 64; i++) if (flipsFor(board, i, seat).length) out.push(i);
    return out;
}

// the opening discs, as [square, how far after the first player]
const OPEN = {
    2: [[27, 1], [36, 1], [28, 0], [35, 0]],
    3: [[26, 0], [27, 1], [28, 2], [34, 1], [35, 2], [36, 0]],
    4: [[27, 0], [28, 1], [35, 2], [36, 3]],
};

function count(board, seat) {
    return board.filter((x) => x === seat).length;
}

module.exports = {
    id: "reversi",
    name: "Reversi",
    kind: "turn",
    quick: false,
    players: [2, 4],
    init({ rng, players = 2 }) {
        const first = Math.floor(rng() * players);
        const board = Array(64).fill(null);
        OPEN[players].forEach(([i, k]) => (board[i] = (first + k) % players));
        return { players, board, turn: first, first, last: null, n: 0, over: false, resigned: null };
    },
    view(state, seat) {
        const mine = state.turn === seat && !state.over && state.resigned === null;
        return {
            board: state.board,
            turn: state.turn,
            first: state.first,
            myTurn: mine,
            moves: mine ? legal(state.board, seat) : [],
            counts: seats(state.players).map((s) => count(state.board, s)),
            last: state.last,
            n: state.n,
        };
    },
    tv(state) {
        return { headline: state.board.filter((x) => x === null).length + " squares left", scores: seats(state.players).map((s) => count(state.board, s)), status: seats(state.players).map((s) => (s === state.turn && !state.over ? "Their turn" : "")) };
    },
    move(state, seat, p) {
        if (state.over || state.resigned !== null) return { error: "The game is over." };
        if (p && p.resign === true && state.players === 2) {
            state.resigned = seat;
            return { ok: true };
        }
        if (state.turn !== seat) return { error: "It's not your turn." };
        const i = Number(p && p.i);
        if (!Number.isInteger(i) || i < 0 || i > 63) return { error: "Pick a square on the board." };
        if (state.board[i] !== null) return { error: "That square is taken." };
        const flips = flipsFor(state.board, i, seat);
        if (!flips.length) return { error: "That move doesn't flip anything." };
        state.board[i] = seat;
        flips.forEach((f) => (state.board[f] = seat));
        state.n++;
        state.last = { seat, i, flips, n: state.n, passed: null };
        const order = seats(state.players).map((k) => (seat + 1 + k) % state.players);
        const next = order.find((s) => legal(state.board, s).length);
        if (next === undefined) state.over = true;
        else {
            if (next !== order[0]) state.last.passed = order[0];
            state.turn = next;
        }
        return { ok: true };
    },
    result(state) {
        if (state.resigned !== null) return { winner: 1 - state.resigned, text: "Resigned." };
        if (!state.over) return null;
        const all = seats(state.players).map((s) => count(state.board, s));
        const res = ranked(all, "high", "");
        const list = all.slice().sort((a, b) => b - a).join(" to ");
        res.text = res.winner === null ? list + ". Dead even." : list + ".";
        return res;
    },
};
