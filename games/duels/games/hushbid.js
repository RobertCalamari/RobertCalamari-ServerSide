// Hush Auction: six lots, everyone bids in secret at the same time. The purse starts small and gets INCOME more coins
// each lot. Top bid wins the lot and pays; a tie at the top means nobody gets it and nobody pays. Each lot is one of
// three kinds, and one of each makes a set worth SET points, so spreading out beats dumping coins on two lots.
// Every 10 coins left over is a point. Some lots are mystery crates whose worth only shows once the hammer falls.
const { ranked, seats } = require("../rank");
const LOTS = 6;
const COINS = 100;
const INCOME = 10;
const SET = 10;
const KINDS = ["magic", "gadget", "relic"];
const FIRST_MS = 25000;
const BID_MS = 20000;
const REVEAL_MS = 6500;

const POOL = {
    magic: [["Comet Shard", "☄️"], ["Moon Pebble", "🌑"], ["Dragon Egg", "🥚"], ["Magic Lamp", "🪔"], ["Lucky Clover", "🍀"], ["Crystal Ball", "🔮"], ["Glass Slipper", "👠"]],
    gadget: [["Clockwork Owl", "🦉"], ["Pirate Compass", "🧭"], ["Tiny Rocket", "🚀"], ["Royal Yo-yo", "🪀"], ["Robot Butler", "🤖"], ["Golden Kazoo", "🎺"]],
    relic: [["Jade Teapot", "🫖"], ["Velvet Map", "🗺️"], ["Ancient Coin", "🪙"], ["Painted Vase", "🏺"], ["Fossil Fern", "🌿"]],
};
const MYSTERY = [0, 1, 2, 3, 12, 16, 20, 25];
// most lots are worth 2 to 8, but now and then a rare one is worth 12 to 20
const RARE = 0.18;

function shuffle(rng, list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

// the kinds come round evenly (6 lots: two of each), in a shuffled order
function makeLots(rng, n) {
    const box = shuffle(rng, seats(n)).slice(0, 2);
    const kinds = shuffle(rng, seats(n).map((i) => KINDS[i % KINDS.length]));
    const bags = Object.fromEntries(KINDS.map((k) => [k, shuffle(rng, POOL[k])]));
    return kinds.map((kind, i) => {
        const [name, icon] = bags[kind].pop();
        const mystery = box.includes(i);
        const rare = !mystery && rng() < RARE;
        return { name: mystery ? "Mystery crate" : name, icon: mystery ? "📦" : icon, kind, rare, value: mystery ? MYSTERY[Math.floor(rng() * MYSTERY.length)] : rare ? 12 + Math.floor(rng() * 9) : 2 + Math.floor(rng() * 7), mystery };
    });
}

const sets = (state, s) => Math.min(...KINDS.map((k) => state.lots.filter((l) => l.open && l.winner === s && l.kind === k).length));
const total = (state, s) => state.points[s] + sets(state, s) * SET + Math.floor(state.coins[s] / 10);

function startLot(state, ctx) {
    state.lot++;
    if (state.lot > 0) state.coins = state.coins.map((c) => c + INCOME);
    state.phase = "bid";
    state.bids = state.coins.map(() => null);
    state.deadline = ctx.now() + (state.lot === 0 ? FIRST_MS : BID_MS);
    const lot = state.lot;
    ctx.later(state.deadline - ctx.now(), () => {
        if (state.lot === lot && state.phase === "bid") resolve(state, ctx);
    });
}

function resolve(state, ctx) {
    const bids = state.bids.map((b) => b || 0);
    const top = Math.max(...bids);
    const at = seats(bids.length).filter((s) => bids[s] === top);
    const lot = state.lots[state.lot];
    const winner = top > 0 && at.length === 1 ? at[0] : null;
    if (winner !== null) {
        state.coins[winner] -= top;
        state.points[winner] += lot.value;
    }
    lot.winner = winner;
    lot.paid = winner === null ? 0 : top;
    lot.open = true;
    state.last = { lot: state.lot, bids, winner, top, tie: top > 0 && at.length > 1, value: lot.value };
    state.phase = "reveal";
    state.deadline = ctx.now() + REVEAL_MS;
    const n = state.lot;
    ctx.later(REVEAL_MS, () => {
        if (state.lot !== n || state.phase !== "reveal") return;
        if (state.lot >= state.lots.length - 1) state.phase = "done";
        else startLot(state, ctx);
    });
}

function pub(state) {
    return {
        phase: state.phase,
        lot: state.lot,
        // lots still to come stay under a cloth: nobody knows what's next
        lots: state.lots.map((l, i) => (i > state.lot && state.phase !== "done" ? { hidden: true, open: false, winner: null, value: null } : { name: l.name, icon: l.icon, kind: l.kind, rare: !!l.rare, mystery: l.mystery, value: l.mystery && !l.open ? null : l.value, winner: l.open ? l.winner : null, paid: l.open ? l.paid : null, open: !!l.open })),
        deadline: state.deadline,
        coins: state.coins,
        points: state.points,
        in: state.phase === "bid" ? state.bids.map((b) => b !== null) : state.coins.map(() => false),
        last: state.last,
        purse: COINS,
        income: INCOME,
        set: SET,
        sets: state.coins.map((_, s) => sets(state, s)),
        total: state.coins.map((_, s) => total(state, s)),
    };
}

module.exports = {
    id: "hushbid",
    name: "Hush Auction",
    kind: "sim",
    quick: true,
    players: [3, 12],
    options: {
        lots: { label: "Lots", values: [4, 6, 8], def: 6, icon: "🔨", say: "100 coins over the game however many lots come up" },
    },
    init({ rng, ctx, options = {}, players = 3 }) {
        const n = options.lots || LOTS;
        const state = { lots: makeLots(rng, n), coins: new Array(players).fill(COINS - INCOME * (n - 1)), points: new Array(players).fill(0), lot: -1, last: null };
        startLot(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.me = { bid: state.phase === "bid" ? state.bids[seat] : null };
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (state.phase !== "bid") return { error: "Bidding is closed." };
        if (!p || typeof p !== "object") return { error: "Bad move." };
        if (p.act === "unbid") {
            if (state.bids[seat] === null) return { ok: true, quiet: true };
            state.bids[seat] = null;
            return { ok: true };
        }
        if (p.act !== "bid") return { error: "Bad move." };
        const a = p.amt;
        if (!Number.isInteger(a) || a < 0) return { error: "Bid a whole number of coins." };
        if (a > state.coins[seat]) return { error: "You only have " + state.coins[seat] + " coins." };
        state.bids[seat] = a;
        if (state.bids.every((b) => b !== null)) resolve(state, ctx);
        return { ok: true };
    },
    result(state) {
        if (state.phase !== "done") return null;
        const all = seats(state.points.length);
        const best = Math.max(...all.map((s) => total(state, s)));
        const sold = state.lots.filter((l) => l.winner !== null).length;
        return ranked(all.map((s) => total(state, s) * 1000 + state.coins[s]), "high", "Top haul " + best + " points · " + sold + " of " + state.lots.length + " lots sold");
    },
};
