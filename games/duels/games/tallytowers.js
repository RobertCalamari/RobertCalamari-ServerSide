// Tally Towers: four shared towers of number blocks. A tower reads top down as a running sum: a plain number on top,
// then each block below applies to the total (+3, −2, ×4). Everyone holds their own random hand of 10 blocks (just one
// plain number) and 3 target numbers (secret or public). Each tower starts with 3 blocks, one plain number somewhere in it. Towers work like stacks: on your turn you must take exactly 3 actions: play a block from
// your hand onto the top of any tower, pick a block and lift it with everything above it onto the top of another tower,
// or flip a block and everything above it over (like a sandwich: the lowest one ends up on top). Once a turn you may also
// throw away a block from your hand for a 4th action. Towers can be nonsense while you build. After your actions you
// may submit one tower: if it makes sense and equals one of your targets, you claim it; everyone else gets 2 new operator
// blocks of their own and you get 1 (never plain numbers). No tower gets wiped. First to claim all 3 targets wins.
const { seats } = require("../rank");
const SPOTS = 4;
const HAND = 10;
const TARGETS = 3;
const TURN_MS = 75000;
const ACTIONS = 3; // actions every turn

// an operator block only (+, − or ×), never a plain number
function opBlock(state, rng) {
    const r = rng();
    const id = ++state.ids;
    if (r < 0.42) return { id, op: "+", n: 1 + Math.floor(rng() * 9) };
    if (r < 0.82) return { id, op: "-", n: 1 + Math.floor(rng() * 9) };
    return { id, op: "*", n: 2 + Math.floor(rng() * 3) };
}
// a hand of its own for each player: 1 plain number, and the rest operators with exactly 2 × blocks
function dealHand(state, rng) {
    const hand = [{ id: ++state.ids, n: 1 + Math.floor(rng() * 9) }];
    hand.push({ id: ++state.ids, op: "*", n: 2 + Math.floor(rng() * 3) }, { id: ++state.ids, op: "*", n: 2 + Math.floor(rng() * 3) });
    while (hand.length < HAND) hand.push({ id: ++state.ids, op: rng() < 0.5 ? "+" : "-", n: 1 + Math.floor(rng() * 9) });
    // shuffle so the number isn't always first
    for (let k = hand.length - 1; k > 0; k--) {
        const j = Math.floor(rng() * (k + 1));
        [hand[k], hand[j]] = [hand[j], hand[k]];
    }
    return hand;
}
// a starting tower: 3 blocks, exactly one plain number, sitting anywhere (not necessarily on top)
function startTower(state, rng) {
    const tw = [opBlock(state, rng), opBlock(state, rng), opBlock(state, rng)];
    tw[Math.floor(rng() * 3)] = { id: ++state.ids, n: 1 + Math.floor(rng() * 9) };
    return tw;
}
const label = (b) => (b.op ? { "+": "+", "-": "−", "*": "×" }[b.op] + b.n : String(b.n));
// a tower only counts if it reads as a real equation: one plain number on top, operators below
const valid = (t) => t.length > 0 && !t[0].op && t.slice(1).every((b) => b.op);
function value(t) {
    if (!valid(t)) return null;
    let v = t[0].n;
    for (const b of t.slice(1)) v = b.op === "+" ? v + b.n : b.op === "-" ? v - b.n : v * b.n;
    return v;
}

// every action a player could take right now (used for timeouts and bots)
function actions(state, seat) {
    const out = [];
    const hand = state.hands[seat];
    hand.forEach((b) => {
        for (let t = 0; t < SPOTS; t++) out.push({ act: "play", id: b.id, t, end: "top" });
    });
    state.towers.forEach((tw, t) => {
        for (let k = 1; k <= tw.length; k++) {
            for (let u = 0; u < SPOTS; u++) if (u !== t) out.push({ act: "move", t, k, from: "top", to: u, end: "top" });
            if (k >= 2) for (let u = 0; u < SPOTS; u++) out.push(u === t ? { act: "flip", t, k, from: "top" } : { act: "flip", t, k, from: "top", to: u });
        }
    });
    return out;
}
// carry out one action on towers/hand in place; returns an error string or null
function apply(towers, hand, a) {
    // towers are stacks: blocks only ever go on top, and come off the top
    const put = (t, list) => towers[t].unshift(...list);
    if (a.act === "play") {
        const i = hand.findIndex((b) => b.id === a.id);
        if (i < 0) return "That block isn't in your hand.";
        if (!towers[a.t]) return "Pick a tower.";
        put(a.t, [hand.splice(i, 1)[0]]);
        return null;
    }
    const tw = towers[a.t];
    if (!tw || !Number.isInteger(a.k) || a.k < 1 || a.k > tw.length) return "Pick some blocks in a tower.";
    const take = () => tw.splice(0, a.k);
    if (a.act === "move") {
        if (!towers[a.to] || a.to === a.t) return "Move them to a different tower.";
        put(a.to, take());
        return null;
    }
    // a flip can land back on the same tower or on top of another one; either way it's one action
    if (a.act === "flip") {
        if (a.k < 2) return "Flip at least 2 blocks.";
        const dest = a.to === undefined || a.to === null ? a.t : a.to;
        if (!towers[dest]) return "Pick a tower.";
        put(dest, take().reverse());
        return null;
    }
    return "Bad move.";
}

function startTurn(state, ctx) {
    state.phase = "act";
    state.left = ACTIONS;
    state.discarded = false; // the once-a-turn "throw a block away for an extra action"
    const id = ++state.tick;
    state.deadline = state.timed ? ctx.now() + TURN_MS : null;
    if (state.timed) ctx.later(TURN_MS, () => state.tick === id && !state.over && timeout(state, ctx));
}
// out of time: random actions to finish the turn, then move on without submitting
function timeout(state, ctx) {
    const s = state.turn;
    while (state.phase === "act") {
        const list = actions(state, s);
        if (!list.length) break;
        act(state, s, list[Math.floor(ctx.rng() * list.length)], ctx);
    }
    if (state.phase === "submit") note(state, s, "ran out of time");
    next(state, ctx);
}
function note(state, s, text, extra) {
    state.log.push({ n: ++state.seq, s, text, ...extra });
    if (state.log.length > 30) state.log.shift();
}
function act(state, s, a, ctx) {
    const err = apply(state.towers, state.hands[s], a);
    if (err) return err;
    const what = a.act === "play" ? "played " + label(state.towers[a.t][0]) + " on tower " + (a.t + 1) : a.act === "move" ? "moved " + a.k + " block" + (a.k > 1 ? "s" : "") + " from tower " + (a.t + 1) + " to tower " + (a.to + 1) : a.to !== undefined && a.to !== null && a.to !== a.t ? "flipped " + a.k + " blocks from tower " + (a.t + 1) + " onto tower " + (a.to + 1) : "flipped " + a.k + " blocks on tower " + (a.t + 1);
    note(state, s, what, { t: a.act === "move" || (a.act === "flip" && a.to !== undefined && a.to !== null) ? a.to : a.t });
    state.moves++;
    if (--state.left <= 0) state.phase = "submit";
    return null;
}
function next(state, ctx) {
    state.turn = (state.turn + 1) % state.n;
    startTurn(state, ctx);
}
// after a claim: everyone gets 2 new operator blocks of their own (never plain numbers), and play moves on
// a claim: the claimer gets 1 new block, everyone else 2, so whoever is behind can catch up
function reward(state, ctx) {
    state.hands.forEach((h, s) => {
        h.push(opBlock(state, ctx.rng));
        if (s !== state.turn) h.push(opBlock(state, ctx.rng));
    });
    note(state, state.turn, "Everyone else gets 2 new blocks, the claimer gets 1");
    next(state, ctx);
}

function pub(state) {
    return {
        n: state.n,
        towers: state.towers,
        values: state.towers.map(value),
        turn: state.turn,
        phase: state.phase,
        left: state.left,
        discarded: Boolean(state.discarded),
        deadline: state.deadline,
        over: state.over,
        open: state.open,
        hands: state.hands.map((h) => h.length),
        claimed: state.claimed,
        targets: state.open || state.over ? state.targets : null,
        need: TARGETS,
        log: state.log.slice(-8),
        last: state.last,
    };
}

module.exports = {
    id: "tallytowers",
    name: "Tally Towers",
    kind: "turn",
    quick: false,
    players: [2, 6],
    options: { timer: [true, false], targets: ["secret", "public"] },
    value,
    valid,
    actions,
    apply,
    init({ rng, ctx, players = 2, options = {} }) {
        const n = players;
        const state = {
            n, ids: 0, seq: 0, tick: 0, moves: 0, turn: Math.floor(rng() * n), phase: "act", left: ACTIONS, deadline: null, over: false, winner: null,
            timed: options.timer !== false, open: options.targets === "public", towers: [], hands: [], targets: [], claimed: [], log: [], last: null,
        };
        // every player gets their own random hand (1 plain number each)
        state.hands = seats(n).map(() => dealHand(state, rng));
        // each tower starts with 3 blocks: one plain number, somewhere in it
        for (let t = 0; t < SPOTS; t++) state.towers.push(startTower(state, rng));
        // every target is a different number across all players, so nobody ever shares one (or rides someone's tower)
        const taken = new Set();
        state.targets = seats(n).map(() => {
            const mine = [];
            while (mine.length < TARGETS) {
                const x = Math.floor(rng() * 101);
                if (taken.has(x)) continue;
                taken.add(x);
                mine.push(x);
            }
            return mine.sort((a, b) => a - b);
        });
        // nobody gets a free win: no starting tower may already equal anyone's target
        const all = new Set(state.targets.flat());
        state.towers.forEach((tw, t) => {
            for (let k = 0; all.has(value(tw)) && k < 50; k++) state.towers[t] = tw = startTower(state, rng);
        });
        state.claimed = seats(n).map(() => []);
        startTurn(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.myTurn = !state.over && state.turn === seat;
        v.hand = state.hands[seat] || [];
        v.mine = state.targets[seat] || [];
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (state.over) return { error: "The game's over." };
        if (!p || typeof p !== "object") return { error: "Bad move." };
        if (state.turn !== seat) return { error: "It's not your turn." };
        if (["play", "move", "flip"].includes(p.act)) {
            if (state.phase !== "act") return { error: "You've used your " + ACTIONS + " actions. Submit a tower or skip." };
            const err = act(state, seat, p, ctx);
            return err ? { error: err } : { ok: true };
        }
        if (p.act === "discard") {
            if (state.phase !== "act") return { error: "You can only do that during your actions." };
            if (state.discarded) return { error: "You've already thrown a block away this turn." };
            const i = state.hands[seat].findIndex((b) => b.id === p.id);
            if (i < 0) return { error: "That block isn't in your hand." };
            const b = state.hands[seat].splice(i, 1)[0];
            state.discarded = true;
            state.left++;
            note(state, seat, "threw away " + label(b) + " for an extra action");
            return { ok: true };
        }
        if (p.act === "pass") {
            if (state.phase !== "act" || actions(state, seat).length) return { error: "You still have moves to make." };
            state.phase = "submit";
            return { ok: true };
        }
        if (p.act === "skip") {
            if (state.phase !== "submit") return { error: "Take your " + ACTIONS + " actions first." };
            next(state, ctx);
            return { ok: true };
        }
        if (p.act === "submit") {
            if (state.phase !== "submit") return { error: "Take your " + ACTIONS + " actions first." };
            const tw = state.towers[p.t];
            if (!tw) return { error: "Pick a tower." };
            const v = value(tw);
            const open = state.targets[seat].filter((x) => !state.claimed[seat].includes(x));
            state.last = { s: seat, t: p.t, v, ok: v !== null && open.includes(v), n: ++state.seq };
            if (!state.last.ok) {
                note(state, seat, v === null ? "submitted tower " + (p.t + 1) + " but it doesn't make sense" : "submitted tower " + (p.t + 1) + " (= " + v + ") but that's not a target");
                next(state, ctx);
                return { ok: true };
            }
            state.claimed[seat].push(v);
            note(state, seat, "claimed " + v + " with tower " + (p.t + 1) + "!", { good: true });
            if (state.claimed[seat].length >= TARGETS) {
                state.over = true;
                state.winner = seat;
                state.deadline = null;
                state.tick++;
                return { ok: true };
            }
            reward(state, ctx);
            return { ok: true };
        }
        return { error: "Bad move." };
    },
    result(state) {
        if (!state.over) return null;
        const w = state.winner;
        const places = seats(state.n).map((s) => (s === w ? 1 : 2 + state.claimed.filter((c, i) => i !== w && c.length > state.claimed[s].length).length));
        return { winner: w, places, text: "Claimed all " + TARGETS + " targets first" };
    },
};
