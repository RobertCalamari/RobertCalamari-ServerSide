const { ranked, seats } = require("../rank");
// 10x10 grids, cell = r * 10 + c. shots[s] = every shot fired at seat s's grid (with three or four, everyone sees them all).
const N = 10;
const FLEET = [
    { name: "Carrier", len: 5 },
    { name: "Battleship", len: 4 },
    { name: "Cruiser", len: 3 },
    { name: "Submarine", len: 3 },
    { name: "Destroyer", len: 2 },
];

function cellsOf(i, v, len) {
    const r = Math.floor(i / N), c = i % N;
    if (v ? r + len > N : c + len > N) return null;
    const out = [];
    for (let k = 0; k < len; k++) out.push(v ? i + k * N : i + k);
    return out;
}

function buildFleet(list) {
    if (!Array.isArray(list) || list.length !== FLEET.length) return null;
    const used = new Set(), ships = [];
    for (let k = 0; k < FLEET.length; k++) {
        const s = list[k];
        if (!s || typeof s !== "object") return null;
        const i = Number(s.i), v = s.v;
        if (!Number.isInteger(i) || i < 0 || i >= N * N || typeof v !== "boolean") return null;
        const cells = cellsOf(i, v, FLEET[k].len);
        if (!cells || cells.some((x) => used.has(x))) return null;
        cells.forEach((x) => used.add(x));
        ships.push({ name: FLEET[k].name, len: FLEET[k].len, i, v, cells });
    }
    return ships;
}

function randomFleet(rng) {
    for (;;) {
        const list = [], used = new Set();
        let ok = true;
        for (const f of FLEET) {
            let placed = false;
            for (let tries = 0; tries < 200 && !placed; tries++) {
                const v = rng() < 0.5, i = Math.floor(rng() * N * N);
                const cells = cellsOf(i, v, f.len);
                if (!cells || cells.some((x) => used.has(x))) continue;
                cells.forEach((x) => used.add(x));
                list.push({ i, v });
                placed = true;
            }
            if (!placed) ok = false;
        }
        if (ok) return buildFleet(list);
    }
}

function sunk(state, owner, k) {
    const shots = state.shots[owner];
    return state.fleets[owner][k].cells.every((x) => shots[x] === "h");
}

function allSunk(state, owner) {
    return state.fleets[owner].every((s, k) => sunk(state, owner, k));
}

const n4 = (state) => seats(state.fleets.length);
const afloat = (state) => n4(state).filter((s) => !allSunk(state, s));

function pub(ship) {
    return { name: ship.name, len: ship.len, i: ship.i, v: ship.v, cells: ship.cells };
}

module.exports = {
    id: "battleship",
    name: "Battleship",
    kind: "turn",
    quick: false,
    players: [2, 4],
    init({ rng, players = 2 }) {
        return {
            phase: "setup",
            fleets: seats(players).map(() => randomFleet(rng)),
            ready: seats(players).map(() => false),
            shots: seats(players).map(() => Array(N * N).fill(null)),
            outAt: seats(players).map(() => null),
            turn: Math.floor(rng() * players),
            last: null,
            n: 0,
            winner: null,
            resigned: null,
        };
    },
    view(state, seat) {
        const over = state.winner !== null || state.resigned !== null;
        const others = n4(state).filter((s) => s !== seat);
        const them = others.find((s) => !allSunk(state, s)) ?? others[0];
        const fleetOf = (who) => state.fleets[who].map((s, k) => {
            const down = sunk(state, who, k);
            return down || over ? { ...pub(s), sunk: down } : { name: s.name, len: s.len, sunk: false };
        });
        const theirs = fleetOf(them);
        return {
            them,
            rivals: others.map((s) => ({ seat: s, fleet: fleetOf(s), shots: state.shots[s], out: allSunk(state, s) })),
            out: allSunk(state, seat),
            size: N,
            phase: state.phase,
            ready: state.ready,
            turn: state.turn,
            myTurn: state.phase === "play" && state.turn === seat && !over,
            fleet: state.fleets[seat].map((s, k) => ({ ...pub(s), sunk: sunk(state, seat, k) })),
            theirFleet: theirs,
            myShots: state.shots[them],
            theirShots: state.shots[seat],
            last: state.last,
            n: state.n,
            over,
        };
    },
    tv(state) {
        return { headline: state.phase === "setup" ? "Placing fleets" : "Last fleet afloat wins", scores: n4(state).map((s) => state.fleets[s].filter((x, k) => !sunk(state, s, k)).length), status: n4(state).map((s) => (state.phase === "setup" ? (state.ready[s] ? "Ready" : "Placing") : allSunk(state, s) ? "Sunk" : s === state.turn ? "Firing" : "ships afloat")) };
    },
    move(state, seat, p) {
        if (state.winner !== null || state.resigned !== null) return { error: "The game is over." };
        if (p && p.resign === true && state.fleets.length === 2) {
            state.resigned = seat;
            return { ok: true };
        }
        if (state.phase === "setup") {
            if (state.ready[seat]) return { error: "Your fleet is locked in." };
            const ships = buildFleet(p && p.fleet);
            if (!ships) return { error: "Ships can't overlap or hang off the board." };
            state.fleets[seat] = ships;
            state.ready[seat] = true;
            if (state.ready.every(Boolean)) state.phase = "play";
            return { ok: true };
        }
        if (state.turn !== seat) return { error: "It's not your turn." };
        const i = Number(p && p.i);
        if (!Number.isInteger(i) || i < 0 || i >= N * N) return { error: "Pick a square." };
        const t = p.t === undefined ? afloat(state).find((s) => s !== seat) : Number(p.t);
        if (!afloat(state).includes(t) || t === seat) return { error: "Pick a fleet that's still afloat." };
        const shots = state.shots[t];
        if (shots[i] !== null) return { error: state.fleets.length > 2 ? "Someone already fired there." : "You already fired there." };
        const them = t;
        const k = state.fleets[them].findIndex((s) => s.cells.includes(i));
        shots[i] = k >= 0 ? "h" : "m";
        state.n++;
        const down = k >= 0 && sunk(state, them, k);
        state.last = { seat, t, i, hit: k >= 0, sunk: down ? state.fleets[them][k].name : null, n: state.n };
        if (down && allSunk(state, them)) state.outAt[them] = state.n;
        const up = afloat(state);
        if (up.length < 2) state.winner = seat;
        else do state.turn = (state.turn + 1) % state.fleets.length; while (!up.includes(state.turn));
        return { ok: true };
    },
    result(state) {
        if (state.resigned !== null) return { winner: 1 - state.resigned, text: "Resigned." };
        if (state.winner !== null) {
            const left = state.fleets[state.winner].filter((s, k) => !sunk(state, state.winner, k)).length;
            return { winner: state.winner, places: ranked(state.outAt.map((x) => (x === null ? 1e6 : x)), "high", "").places, text: "Fleet sunk! " + left + " ship" + (left === 1 ? "" : "s") + " left afloat." };
        }
        return null;
    },
};
