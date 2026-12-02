const { ranked, seats } = require("../rank");
// N x N boxes (5, or 6 with four or more players). h[r * N + c]: line from dot (r,c) to (r,c+1). v[r * (N + 1) + c]: dot (r,c) to (r+1,c).

function boxDone(state, b) {
    const N = state.size;
    const r = Math.floor(b / N), c = b % N;
    return state.h[r * N + c] !== null && state.h[(r + 1) * N + c] !== null && state.v[r * (N + 1) + c] !== null && state.v[r * (N + 1) + c + 1] !== null;
}

function boxesOf(N, t, r, c) {
    if (t === "h") return [r > 0 ? (r - 1) * N + c : -1, r < N ? r * N + c : -1].filter((b) => b >= 0);
    return [c > 0 ? r * N + c - 1 : -1, c < N ? r * N + c : -1].filter((b) => b >= 0);
}

function score(state, seat) {
    return state.boxes.filter((x) => x === seat).length;
}

module.exports = {
    id: "dotsboxes",
    name: "Dots and Boxes",
    kind: "turn",
    quick: false,
    players: [2, 6],
    init({ rng, players = 2 }) {
        const N = players > 3 ? 6 : 5;
        return {
            size: N,
            players,
            h: Array((N + 1) * N).fill(null),
            v: Array(N * (N + 1)).fill(null),
            boxes: Array(N * N).fill(null),
            turn: Math.floor(rng() * players),
            last: null,
            n: 0,
            resigned: null,
        };
    },
    view(state, seat) {
        return {
            size: state.size,
            h: state.h,
            v: state.v,
            boxes: state.boxes,
            turn: state.turn,
            myTurn: state.turn === seat && state.resigned === null && state.boxes.includes(null),
            scores: seats(state.players).map((s) => score(state, s)),
            last: state.last,
            n: state.n,
        };
    },
    tv(state) {
        return { headline: state.boxes.filter((b) => b === null).length + " boxes left", scores: seats(state.players).map((s) => score(state, s)), status: seats(state.players).map((s) => (s === state.turn ? "Drawing" : "")) };
    },
    move(state, seat, p) {
        const N = state.size;
        if (state.resigned !== null || !state.boxes.includes(null)) return { error: "The game is over." };
        if (p && p.resign === true && state.players === 2) {
            state.resigned = seat;
            return { ok: true };
        }
        if (state.turn !== seat) return { error: "It's not your turn." };
        const t = p && p.t, r = Number(p && p.r), c = Number(p && p.c);
        if (t !== "h" && t !== "v") return { error: "Pick a line." };
        if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || c < 0) return { error: "Pick a line." };
        if (t === "h" ? r > N || c >= N : r >= N || c > N) return { error: "Pick a line." };
        const arr = t === "h" ? state.h : state.v;
        const idx = t === "h" ? r * N + c : r * (N + 1) + c;
        if (arr[idx] !== null) return { error: "That line is already drawn." };
        arr[idx] = seat;
        const won = boxesOf(N, t, r, c).filter((b) => state.boxes[b] === null && boxDone(state, b));
        won.forEach((b) => (state.boxes[b] = seat));
        state.n++;
        state.last = { seat, t, r, c, boxes: won, n: state.n };
        if (!won.length) state.turn = (seat + 1) % state.players;
        return { ok: true };
    },
    result(state) {
        if (state.resigned !== null) return { winner: 1 - state.resigned, text: "Resigned." };
        if (state.boxes.includes(null)) return null;
        const all = seats(state.players).map((s) => score(state, s));
        const list = all.slice().sort((a, b) => b - a);
        const res = ranked(all, "high", "");
        res.text = res.winner === null ? "Tied on " + list[0] + " boxes." : list.length === 2 ? list.join(" boxes to ") + "." : list[0] + " boxes. Next best " + list[1] + ".";
        return res;
    },
};
