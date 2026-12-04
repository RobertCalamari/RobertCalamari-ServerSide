// Hit, Stay: a card-and-betting game. Each hand everyone antes, an 8-sided die (5–12) rolls the limit, and everyone gets
// three face-down cards from a 35-card deck (−1 to 7) and turns one face up. Bet (call, raise up to the smallest stack
// still in, or fold), then take turns to hit (one more card, face up) or stay, bet again, and show down: closest to the
// limit without going over takes the pot (if everyone busts, the lowest total does). More cards breaks a tie, then the
// pot is split. After a hand anyone whose cards stayed hidden may show them. Out of chips and you're out; last one with chips wins.
const { seats, ranked } = require("../rank");

// the house rules, all in one place
const CFG = {
    chips: [30, 20, 50, 100], // starting stack (start option, first is the default)
    ante: { 20: 1, 30: 1, 50: 2, 100: 3 }, // ante each hand by starting stack, never more than you have
    anteEvery: 5, // the ante goes up by that much again every this many hands
    deck: [[-1, 7], [1, 7], [2, 6], [3, 5], [4, 4], [5, 3], [6, 2], [7, 1]], // [value, count]: 35 cards, reshuffled every hand
    die: [5, 12], // the limit die: 8 sides, 5 to 12
    deal: 3, // cards each, one turned face up
    shortHands: 10, // the "short" length option: most chips after this many hands
    turnMs: 30000, // a betting or hit/stay turn (timer on). Out of time: check if you can, else fold; stay when hitting
    revealMs: 20000, // picking the card to turn up (timer on). Out of time: a random one
    rollMs: 2200, // the die rolling on screen before anyone can pick
    showMs: 10000, // after a hand: results, and time to show hidden cards (always on; hidden is the default)
    doneMs: 2500, // once everyone has chosen to show or hide
};
const DIE = CFG.die[1] - CFG.die[0] + 1;
const sum = (cs) => cs.reduce((a, c) => a + c.v, 0);

function shuffle(rng, list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}
const freshDeck = (rng) => shuffle(rng, CFG.deck.flatMap(([v, c]) => Array(c).fill(v)));

function note(state, s, text, extra) {
    state.log.push({ n: ++state.seq, s, text, ...extra });
    if (state.log.length > 30) state.log.shift();
}
// a deadline and its timer; a newer clock cancels the old one
function clock(state, ctx, ms, fn, always) {
    const id = ++state.tick;
    state.deadline = state.timed || always ? ctx.now() + ms : null;
    if (state.deadline) ctx.later(ms, () => state.tick === id && !state.over && fn());
}
const live = (state) => seats(state.n).filter((s) => state.in[s]);
// seats in turn order, starting left of the dealer
const order = (state) => seats(state.n).map((k) => (state.dealer + 1 + k) % state.n);
const capOf = (state) => Math.min(...live(state).map((s) => state.chips[s] + state.bet[s]));
const draw = (state) => ({ id: ++state.ids, v: state.deck.pop(), up: false });

function newHand(state, ctx) {
    state.hand++;
    const was = state.ante;
    state.ante = state.base * (1 + Math.floor((state.hand - 1) / CFG.anteEvery));
    if (state.hand > 1) do state.dealer = (state.dealer + 1) % state.n; while (state.out[state.dealer] !== null);
    state.deck = freshDeck(ctx.rng);
    state.pot = 0;
    state.high = 0;
    state.show = null;
    seats(state.n).forEach((s) => {
        const on = state.out[s] === null;
        const a = on ? Math.min(state.ante, state.chips[s]) : 0;
        state.chips[s] -= a;
        state.pot += a;
        state.put[s] = a;
        state.bet[s] = 0;
        state.in[s] = on;
        state.dealt[s] = on;
        state.folded[s] = false;
        state.stayed[s] = false;
        state.acted[s] = false;
        state.shown[s] = false;
        state.chose[s] = false;
        state.cards[s] = [];
    });
    for (let k = 0; k < CFG.deal; k++) order(state).forEach((s) => state.in[s] && state.cards[s].push(draw(state)));
    state.limit = CFG.die[0] + Math.floor(ctx.rng() * DIE);
    state.roll = { n: state.limit, k: ++state.seq, at: ctx.now() };
    state.phase = "reveal";
    state.turn = -1;
    if (state.hand > 1 && state.ante > was) note(state, -1, "The ante goes up to " + state.ante);
    note(state, -1, "Hand " + state.hand + ": everyone antes " + state.ante + ", the die rolls a limit of " + state.limit);
    clock(state, ctx, CFG.revealMs + CFG.rollMs, () => {
        live(state).forEach((s) => {
            if (state.cards[s].some((c) => c.up)) return;
            state.cards[s][Math.floor(ctx.rng() * state.cards[s].length)].up = true;
            note(state, s, "ran out of time, so a random card turned up");
        });
        startBet(state, ctx, 1);
    });
}

function startBet(state, ctx, r) {
    state.phase = "bet" + r;
    state.high = 0;
    seats(state.n).forEach((s) => {
        state.bet[s] = 0;
        state.acted[s] = false;
    });
    if (capOf(state) <= 0) {
        note(state, -1, "Someone is all in, so there's no betting this round");
        return endBet(state, ctx, r);
    }
    state.turn = order(state).find((s) => state.in[s]);
    turnClock(state, ctx);
}
function turnClock(state, ctx) {
    const s = state.turn;
    clock(state, ctx, CFG.turnMs, () => {
        if (state.phase === "hit") {
            note(state, s, "ran out of time and stayed");
            return stay(state, s, ctx);
        }
        const call = state.high === state.bet[s];
        note(state, s, "ran out of time");
        bet(state, s, { act: call ? "call" : "fold" }, ctx);
    });
}
// the next seat that still has to act this betting round (bet below the high, or not acted since the last raise)
function nextBetter(state, from) {
    for (let k = 1; k <= state.n; k++) {
        const s = (from + k) % state.n;
        if (state.in[s] && (!state.acted[s] || state.bet[s] < state.high)) return s;
    }
    return -1;
}
function pay(state, s, x) {
    state.chips[s] -= x;
    state.bet[s] += x;
    state.put[s] += x;
    state.pot += x;
}
function bet(state, s, p, ctx) {
    const owe = state.high - state.bet[s];
    if (p.act === "call") {
        pay(state, s, owe);
        note(state, s, owe ? "called " + owe : "checked");
    } else if (p.act === "raise") {
        const cap = capOf(state);
        if (!Number.isInteger(p.to)) return "Pick how much to raise to.";
        if (p.to <= state.high) return "A raise has to go above " + state.high + ".";
        if (p.to > cap) return "You can't bet more than the smallest stack still in can pay (" + cap + ").";
        pay(state, s, p.to - state.bet[s]);
        state.high = p.to;
        live(state).forEach((x) => (state.acted[x] = false));
        note(state, s, "raised to " + p.to);
    } else if (p.act === "fold") {
        state.in[s] = false;
        state.folded[s] = true;
        note(state, s, "folded");
        if (live(state).length === 1) return foldWin(state, ctx);
    } else return "Bad move.";
    state.acted[s] = true;
    const nxt = nextBetter(state, s);
    if (nxt < 0) return endBet(state, ctx, state.phase === "bet1" ? 1 : 2);
    state.turn = nxt;
    turnClock(state, ctx);
    return null;
}
function endBet(state, ctx, r) {
    state.high = 0;
    seats(state.n).forEach((s) => (state.bet[s] = 0));
    if (r === 2) return showdown(state, ctx);
    state.phase = "hit";
    state.turn = order(state).find((s) => state.in[s]);
    turnClock(state, ctx);
    return null;
}
function nextHit(state, from, ctx) {
    if (!state.deck.length) {
        note(state, -1, "The deck ran out, so everyone stays");
        live(state).forEach((s) => (state.stayed[s] = true));
        return startBet(state, ctx, 2);
    }
    for (let k = 1; k <= state.n; k++) {
        const s = (from + k) % state.n;
        if (state.in[s] && !state.stayed[s]) {
            state.turn = s;
            return turnClock(state, ctx);
        }
    }
    startBet(state, ctx, 2);
}
function stay(state, s, ctx) {
    state.stayed[s] = true;
    note(state, s, "stayed");
    nextHit(state, s, ctx);
}

// pot split between seats, odd chips one at a time from the first seat after the dealer
function share(state, who) {
    const got = new Array(state.n).fill(0);
    const each = Math.floor(state.pot / who.length);
    let odd = state.pot - each * who.length;
    order(state).forEach((s) => {
        if (!who.includes(s)) return;
        got[s] = each + (odd > 0 ? 1 : 0);
        if (odd > 0) odd--;
        state.chips[s] += got[s];
    });
    state.pot = 0;
    return got;
}
function foldWin(state, ctx) {
    const w = live(state)[0];
    const pot = state.pot;
    const got = share(state, [w]);
    note(state, w, "won " + pot + " as everyone else folded", { good: true });
    state.show = { k: ++state.seq, fold: true, limit: state.limit, pot, rows: [{ s: w, win: true, got: got[w] }] };
    afterHand(state, ctx);
    return null;
}
function showdown(state, ctx) {
    const who = live(state);
    who.forEach((s) => (state.shown[s] = state.chose[s] = true));
    const rows = who.map((s) => ({ s, total: sum(state.cards[s]), count: state.cards[s].length, bust: sum(state.cards[s]) > state.limit }));
    const safe = rows.filter((r) => !r.bust);
    // everyone bust: the lowest total is the closest to the limit
    const pool = safe.length ? safe : rows;
    const best = safe.length ? Math.max(...safe.map((r) => r.total)) : Math.min(...rows.map((r) => r.total));
    const top = pool.filter((r) => r.total === best);
    const most = Math.max(...top.map((r) => r.count));
    const win = top.filter((r) => r.count === most).map((r) => r.s);
    const how = win.length > 1 ? "split" : top.length > 1 ? "cards" : safe.length ? "best" : "closest";
    const pot = state.pot;
    const got = share(state, win);
    rows.forEach((r) => {
        r.win = win.includes(r.s);
        r.got = got[r.s];
    });
    rows.sort((a, b) => (a.bust - b.bust) || (a.bust ? a.total - b.total : b.total - a.total) || b.count - a.count);
    state.show = { k: ++state.seq, how, limit: state.limit, pot, rows };
    if (!safe.length) note(state, -1, "Everyone bust! Closest to " + state.limit + " wins");
    if (how === "split") win.forEach((s) => note(state, s, "split the pot: +" + got[s], { good: true }));
    else note(state, win[0], "won " + pot + " with " + best + (how === "cards" ? " (more cards breaks the tie)" : ""), { good: true });
    afterHand(state, ctx);
    return null;
}
// results up, and anyone whose cards are still hidden may show them (or keep them hidden: the default)
function afterHand(state, ctx) {
    state.phase = "show";
    state.turn = -1;
    clock(state, ctx, CFG.showMs, () => finishHand(state, ctx), true);
    allChose(state, ctx);
}
const choosers = (state) => seats(state.n).filter((s) => state.dealt[s] && !state.chose[s]);
function allChose(state, ctx) {
    if (choosers(state).length) return;
    const left = state.deadline - ctx.now();
    if (left > CFG.doneMs) clock(state, ctx, CFG.doneMs, () => finishHand(state, ctx), true);
}
function finishHand(state, ctx) {
    seats(state.n).forEach((s) => {
        if (state.out[s] === null && state.chips[s] <= 0) {
            state.out[s] = state.hand;
            note(state, s, "ran out of chips and is out");
        }
    });
    const alive = seats(state.n).filter((s) => state.out[s] === null);
    if (alive.length <= 1 || (state.hands && state.hand >= state.hands)) {
        state.over = true;
        state.phase = "done";
        state.deadline = null;
        state.tick++;
        return;
    }
    newHand(state, ctx);
}

// a card shows its value to everyone once it's face up, or once its owner has shown their hand
const mask = (state, s) => state.cards[s].map((c) => (c.up || state.shown[s] ? c : { id: c.id, v: null, up: false }));
function pub(state) {
    const alive = seats(state.n).filter((s) => state.out[s] === null);
    return {
        n: state.n,
        hand: state.hand,
        hands: state.hands,
        start: state.start,
        ante: state.ante,
        dealer: state.dealer,
        phase: state.phase,
        limit: state.limit,
        roll: state.roll,
        rollMs: CFG.rollMs,
        pot: state.pot,
        chips: state.chips,
        bet: state.bet,
        put: state.put,
        high: state.high,
        cap: state.phase === "bet1" || state.phase === "bet2" ? capOf(state) : 0,
        turn: state.turn,
        deadline: state.deadline,
        timed: state.timed,
        over: state.over,
        in: state.in,
        dealt: state.dealt,
        folded: state.folded,
        stayed: state.stayed,
        shown: state.shown,
        out: state.out.map((x) => x !== null),
        picked: state.cards.map((cs) => cs.some((c) => c.up)),
        cards: seats(state.n).map((s) => mask(state, s)),
        shownTotal: seats(state.n).map((s) => (state.shown[s] ? sum(state.cards[s]) : null)),
        deckLeft: state.deck.length,
        show: state.show,
        log: state.log.slice(-8),
        // for the plain watcher screen
        headline: state.over ? "Game over" : "Limit " + state.limit + " · pot " + state.pot,
        sub: "Hand " + state.hand + (state.hands ? " of " + state.hands : ""),
        scores: state.chips,
        status: seats(state.n).map((s) => (state.out[s] !== null ? "out" : state.folded[s] ? "folded" : state.stayed[s] ? "stays" : "")),
        alive: alive.length,
    };
}

module.exports = {
    id: "hitstay",
    name: "Hit, Stay",
    kind: "turn",
    quick: false,
    players: [2, 8],
    options: { timer: [true, false], length: ["full", "short"], chips: CFG.chips },
    CFG,
    sum,
    init({ rng, ctx, players = 2, options = {} }) {
        const n = players;
        const start = CFG.chips.includes(options.chips) ? options.chips : CFG.chips[0];
        const per = () => new Array(n).fill(false);
        const state = {
            n, start, ante: CFG.ante[start] || 1, base: CFG.ante[start] || 1, timed: options.timer !== false, hands: options.length === "short" ? CFG.shortHands : 0,
            ids: 0, seq: 0, tick: 0, hand: 0, dealer: Math.floor(rng() * n), phase: "reveal", limit: 0, roll: null, deck: [], pot: 0, high: 0,
            turn: -1, deadline: null, over: false, show: null, log: [],
            chips: new Array(n).fill(start), out: new Array(n).fill(null), bet: new Array(n).fill(0), put: new Array(n).fill(0),
            in: per(), dealt: per(), folded: per(), stayed: per(), acted: per(), shown: per(), chose: per(), cards: seats(n).map(() => []),
        };
        newHand(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        const mine = state.cards[seat] || [];
        v.cards[seat] = mine;
        v.myTurn = !state.over && state.turn === seat;
        v.me = {
            total: mine.length ? sum(mine) : null,
            owe: state.in[seat] ? state.high - state.bet[seat] : 0,
            canShow: state.phase === "show" && state.dealt[seat] && !state.chose[seat],
        };
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (state.over) return { error: "The game's over." };
        if (!p || typeof p !== "object") return { error: "Bad move." };
        if (state.out[seat] !== null) return { error: "You're out of chips. You're watching now." };
        if (p.act === "show" || p.act === "hide") {
            if (state.phase !== "show") return { error: "You can only show your cards after a hand." };
            if (!state.dealt[seat]) return { error: "You weren't in this hand." };
            if (state.chose[seat]) return { error: state.shown[seat] ? "Your cards are already showing." : "You've already chosen." };
            state.chose[seat] = true;
            if (p.act === "show") {
                state.shown[seat] = true;
                note(state, seat, "showed their cards: " + sum(state.cards[seat]));
            }
            allChose(state, ctx);
            return { ok: true };
        }
        if (p.act === "reveal") {
            if (state.phase !== "reveal") return { error: "You've already turned a card up." };
            if (!state.in[seat]) return { error: "You're not in this hand." };
            const cs = state.cards[seat];
            if (cs.some((c) => c.up)) return { error: "You've already turned a card up." };
            if (!Number.isInteger(p.i) || !cs[p.i]) return { error: "Pick one of your cards." };
            cs[p.i].up = true;
            note(state, seat, "turned up a " + (cs[p.i].v < 0 ? "−" + -cs[p.i].v : cs[p.i].v));
            if (live(state).every((s) => state.cards[s].some((c) => c.up))) startBet(state, ctx, 1);
            return { ok: true };
        }
        if (["call", "raise", "fold"].includes(p.act)) {
            if (state.phase !== "bet1" && state.phase !== "bet2") return { error: "It's not time to bet." };
            if (state.turn !== seat) return { error: "It's not your turn." };
            const err = bet(state, seat, p, ctx);
            return err ? { error: err } : { ok: true };
        }
        if (p.act === "hit" || p.act === "stay") {
            if (state.phase !== "hit") return { error: "It's not time to hit or stay." };
            if (state.stayed[seat]) return { error: "You've stayed for this hand." };
            if (state.turn !== seat) return { error: "It's not your turn." };
            if (p.act === "stay") stay(state, seat, ctx);
            else {
                const c = draw(state);
                c.up = true;
                state.cards[seat].push(c);
                note(state, seat, "hit: " + (c.v < 0 ? "−" + -c.v : c.v));
                nextHit(state, seat, ctx);
            }
            return { ok: true };
        }
        return { error: "Bad move." };
    },
    result(state) {
        if (!state.over) return null;
        // still in: by chips; out: whoever lasted longer places higher
        const vals = seats(state.n).map((s) => (state.out[s] === null ? 1e6 + state.chips[s] : state.out[s]));
        const alive = vals.filter((v) => v >= 1e6).length;
        return ranked(vals, "high", alive > 1 ? "Most chips after " + state.hands + " hands" : "Last one with chips");
    },
};
