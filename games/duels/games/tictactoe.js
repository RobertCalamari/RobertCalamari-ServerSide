// three in a row on 3x3, or 5x5 with three players and 6x6 with four
const SIZE = { 2: 3, 3: 5, 4: 6 };
const LINES = {};
Object.values(SIZE).forEach((N) => {
    LINES[N] = [];
    for (let r = 0; r < N; r++)
        for (let c = 0; c < N; c++)
            for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
                const er = r + dr * 2, ec = c + dc * 2;
                if (er < N && ec < N && ec >= 0) LINES[N].push([0, 1, 2].map((k) => (r + dr * k) * N + c + dc * k));
            }
});

function winnerOf(b) {
    for (const [a, c, d] of LINES[Math.sqrt(b.length)]) if (b[a] !== null && b[a] === b[c] && b[a] === b[d]) return { seat: b[a], line: [a, c, d] };
    return null;
}

module.exports = {
    id: "tictactoe",
    name: "Tic-Tac-Toe",
    kind: "turn",
    quick: true,
    players: [2, 4],
    init({ rng, players = 2 }) {
        const size = SIZE[players];
        return { size, players, board: Array(size * size).fill(null), turn: Math.floor(rng() * players), line: null };
    },
    view(state, seat) {
        return { size: state.size, board: state.board, turn: state.turn, line: state.line, myTurn: state.turn === seat };
    },
    tv(state) {
        return { headline: "First to three in a row", status: Array.from({ length: state.players }, (_, s) => (s === state.turn && !state.line ? "Their turn" : "")) };
    },
    move(state, seat, p) {
        if (state.turn !== seat) return { error: "It's not your turn." };
        const i = Number(p.cell);
        if (!Number.isInteger(i) || i < 0 || i >= state.board.length || state.board[i] !== null) return { error: "Pick an empty square." };
        state.board[i] = seat;
        const w = winnerOf(state.board);
        if (w) state.line = w.line;
        else state.turn = (seat + 1) % state.players;
        return { ok: true };
    },
    result(state) {
        const w = winnerOf(state.board);
        if (w) return { winner: w.seat, text: "Three in a row!" };
        if (state.board.every((x) => x !== null)) return { winner: null, text: "Cat's game." };
        return null;
    },
};
