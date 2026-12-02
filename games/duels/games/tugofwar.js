// Tug of War: everyone mashes. Two teams (odd and even seats); a tap pulls the rope one notch shared across your team,
// so uneven teams are fair. Drag the marker past your line,
// or be ahead when the 20s whistle blows. Phones send batched tap counts; the server caps the rate.
const START_MS = 3000;
const GAME_MS = 20000;
const TICK_MS = 250;
const LINE = 40;
const MAX_RATE = 15; // taps per second per player
const BURST = 6; // taps a player may bank up (covers batching and network jitter)
const MAX_BATCH = 30;

function refill(state, seat, now) {
    const b = state.bucket[seat];
    b.tokens = Math.min(BURST, b.tokens + ((now - b.at) * MAX_RATE) / 1000);
    b.at = now;
}

const sideOf = (seat) => seat % 2;
const sizeOf = (state, side) => state.own.filter((x, s) => sideOf(s) === side).length;

function updateRates(state, now) {
    for (const s of [0, 1]) {
        state.recent[s] = state.recent[s].filter((r) => now - r[0] < 1000);
        state.rate[s] = Math.round(state.recent[s].reduce((a, r) => a + r[1], 0) / sizeOf(state, s));
    }
}

function finish(state, now, reason) {
    state.phase = "done";
    state.reason = reason;
    state.endedAt = now;
    updateRates(state, now);
}

function tick(state, ctx) {
    ctx.later(TICK_MS, (now) => {
        if (state.phase !== "play") return;
        updateRates(state, now);
        if (now >= state.endAt) finish(state, now, "time");
        else tick(state, ctx);
    });
}

module.exports = {
    id: "tugofwar",
    name: "Tug of War",
    kind: "live",
    quick: true,
    players: [2, 12],
    init({ ctx, players = 2 }) {
        const now = ctx.now();
        const startAt = now + START_MS;
        const state = {
            phase: "play",
            startAt,
            endAt: startAt + GAME_MS,
            pos: 0, // + toward team 0, - toward team 1
            own: new Array(players).fill(0),
            pulls: [0, 0],
            rate: [0, 0],
            recent: [[], []],
            bucket: Array.from({ length: players }, () => ({ tokens: BURST, at: startAt })),
            reason: null,
            endedAt: null,
        };
        ctx.later(START_MS, () => tick(state, ctx));
        return state;
    },
    view(state, seat) {
        return {
            side: sideOf(seat),
            own: state.own,
            phase: state.phase,
            startAt: state.startAt,
            endAt: state.endAt,
            pos: state.pos,
            line: LINE,
            pulls: state.pulls,
            rate: state.rate,
            reason: state.reason,
            maxRate: MAX_RATE,
        };
    },
    tv(state) {
        return { headline: state.own.length > 2 ? "Two teams, one rope" : "Pull!", endAt: state.endAt, scores: state.own, status: state.own.map((x, s) => (state.own.length > 2 ? "Team " + (sideOf(s) + 1) : "")) };
    },
    move(state, seat, p, ctx) {
        if (!p || typeof p !== "object" || !Number.isInteger(p.taps) || p.taps < 1 || p.taps > MAX_BATCH) return { error: "Bad taps." };
        if (state.phase !== "play") return { error: "It's over." };
        const now = ctx.now();
        if (now < state.startAt) return { error: "Not yet!" };
        if (now >= state.endAt) {
            finish(state, now, "time");
            return { ok: true };
        }
        refill(state, seat, now);
        const n = Math.min(p.taps, Math.floor(state.bucket[seat].tokens));
        if (n <= 0) return { ok: true };
        state.bucket[seat].tokens -= n;
        const side = sideOf(seat);
        state.own[seat] += n;
        state.pulls[side] += n;
        state.recent[side].push([now, n]);
        const pull = n / sizeOf(state, side);
        state.pos = Math.round(Math.max(-LINE, Math.min(LINE, state.pos + (side === 0 ? pull : -pull))) * 1000) / 1000;
        updateRates(state, now);
        if (Math.abs(state.pos) >= LINE) finish(state, now, "line");
        return { ok: true };
    },
    result(state) {
        if (state.phase !== "done") return null;
        const n = state.own.length;
        if (state.pos === 0) return { winner: null, places: new Array(n).fill(1), text: "Dead even at the whistle" };
        const w = state.pos > 0 ? 0 : 1;
        const text = state.reason === "line" ? "Dragged them over the line" : "Ahead by " + Math.max(1, Math.round(Math.abs(state.pos))) + " at the whistle";
        if (n === 2) return { winner: w, text };
        return { winner: null, teams: true, places: state.own.map((x, s) => (sideOf(s) === w ? 1 : 2)), text };
    },
};
