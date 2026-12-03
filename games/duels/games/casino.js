// Last Call Casino: a casino night against the house. Each round 4 random tables open on the floor and everyone walks
// between them, betting as often as they like. Shared tables (roulette, horses, the money wheel, craps, crash) run on a
// clock: bets open, then one spin/race/roll for everybody, repeat. Once a round, at a random moment, one table turns into
// the Hot Table for 25 seconds (+10% of the bet on every win there). No single payout is ever more than 50× the bet.
// After the play window comes the shop (drinks for other people, plus 5 random specials each, one of each per visit),
// then the reveal: everything that lands on someone plays out on the TV one at a time. Out of chips? You're out, and a
// Heckler: 3 free sips to hand out each round, and anyone still in can chip in to bring you back (40 chips). The host
// picks the number of rounds (and the optional Last Call finale) before the night starts. Richest at the end wins.
const { ranked, seats } = require("../rank");
const C = require("../casino/games");
const { GAMES, r2 } = C;
const START = 100;
const MIN = 5;
const COMPS = 30; // every round after the first, the casino comps everyone still in a few chips
const TABLES = 4;
const CAP = 50; // no single payout over 50× the bet
const FEED = 30;
const SHOW = { roulette: 7000, horses: 9500, wheel: 6500, craps: 7000, crash: 4000 };
const HIGH = { min: 250, max: 10000 };
const LOAN = { chips: 100, owe: 170 };
const SPECIAL_COUNT = 5;
const BACK = 40; // donated chips that bring a knocked-out player back
const HECKLE = 3; // free sips a Heckler hands out each round
const TARGET = 1000; // solo: the goal by last call
const BONUS = { hot: 0.1, lucky: 0.1, horse: 0.2, jinx: 0.25, skim: 0.15 };
const CAPS = { tally: 10, copycat: 10, parlay: 8 }; // most sips one deal can make anyone drink
// the night: play seconds, shared tables' bet window, the Hot Table's window, the finale's pick window
const CFG = { rounds: 5, play: 75, spin: 20, hot: 25, pick: 20 };
const ROUNDS = [5, 3, 4, 6, 7, 8, 9, 10, 11, 12];
// Last Call: one shared spin at the end. Pick a segment; the wheel lands on one
const FINALE = { safe: { mult: 1.5, p: 0.6 }, risky: { mult: 3, p: 0.3 }, jackpot: { mult: 10, p: 0.08 }, bust: { mult: 0, p: 0.02 } };
const FIN_SPIN = 7000;
const FIN_SHOW = 9000;
// the main floor's max bet: 50 in round 1, +50 a round, up to 500
const tableMax = (round) => Math.min(500, 50 * (round + 1));
// Market Crash: someone else bought it, your max is halved
const limits = (state, s) => {
    const base = state.room[s] === "high" ? HIGH : { min: MIN, max: tableMax(state.round) };
    const crashed = state.now && state.now.market && state.now.market.some((b) => b !== s);
    return crashed ? { min: base.min, max: Math.max(base.min, Math.floor(base.max / 2)) } : base;
};

// the shop. drinks are always on the shelf; everyone gets 5 random specials. to: who it's for. pick: a number to call
const ITEMS = {
    sip: { name: "Two Sips", icon: "🍺", cost: 5, to: "one", text: "They drink 2" },
    gulp: { name: "Big Gulp", icon: "🍻", cost: 15, to: "one", text: "They drink 5" },
    table: { name: "Round on Me", icon: "🎉", cost: 25, to: "all", text: "Everyone else drinks 2" },
    finish: { name: "Drown 'Em", icon: "🌊", cost: 150, to: "one", text: "They finish their drink (paused until done)" },
    shot: { name: "Shot Caller", icon: "🥃", cost: 200, to: "one", text: "They take a shot (paused until done)" },
    dd: { name: "Designated Driver", icon: "🛡️", cost: 60, to: "self", text: "Keep it. Block one drink, shot or finish sent at you, any time" },
    lucky: { name: "Lucky Charm", icon: "🍀", cost: 60, to: "self", text: "Next round every win pays +10% of your bet" },
    insure: { name: "Insurance", icon: "🧯", cost: 50, to: "self", text: "Lose chips next round? Get 30% of it back" },
    xray: { name: "X-Ray Specs", icon: "👀", cost: 50, to: "self", text: "Next round, peek at one random hidden card once (Three Card Poker's dealer, Video Poker's draw)" },
    horse: { name: "Rigged Race", icon: "🐎", cost: 40, to: "self", text: "Next round your horse wins pay 20% more" },
    ban: { name: "Bouncer", icon: "🚫", cost: 40, to: "one", text: "While the Hot Table is on next round, they can't sit at it" },
    bounty: { name: "Bounty", icon: "🎯", cost: 25, to: "one", text: "If they lose chips next round, they drink 4 and you get 60" },
    skim: { name: "Skim", icon: "🧾", cost: 60, to: "one", text: "All next round you get 15% of everything they win (the house pays)" },
    loan: { name: "Payday Loan", icon: "💸", cost: 0, to: "self", text: "+" + LOAN.chips + " chips now. Finish your drink, and owe " + LOAN.owe + " at the end" },
    mirror: { name: "Mirror", icon: "🪞", cost: 80, to: "self", text: "Keep it. Bounce one drink sent at you back to whoever sent it" },
    jinx: { name: "Jinx", icon: "🐈‍⬛", cost: 90, to: "one", text: "Their wins pay 25% less next round" },
    double: { name: "Double Down", icon: "✌️", cost: 70, to: "self", text: "Your first win next round pays double" },
    mystery: { name: "Mystery Box", icon: "🎁", cost: 40, to: "self", text: "Anywhere from −50 to +150 chips" },
    hair: { name: "Hair of the Dog", icon: "🐕", cost: 25, to: "self", text: "You drink 2, the house pays you 30" },
    rule: { name: "Rule Maker", icon: "📜", cost: 100, to: "self", text: "Make a drinking rule that lasts all next round" },
    chug: { name: "Chug Clock", icon: "⏱️", cost: 35, to: "one", text: "They chug for 5 seconds" },
    buddy: { name: "Drinking Buddy", icon: "👯", cost: 10, to: "one", text: "This reveal, whenever you drink, they drink the same" },
    rocks: { name: "On the Rocks", icon: "🧊", cost: 30, to: "self", text: "Halve the sips coming at you this reveal" },
    trap: { name: "Trap Card", icon: "💣", cost: 55, to: "self", text: "The first drink sent at you this reveal goes back to the sender, doubled" },
    spy: { name: "Spy", icon: "🕵️", cost: 30, to: "self", text: "See what everyone's buying, right now, before the reveal" },
    magnet: { name: "Magnet", icon: "🧲", cost: 70, to: "self", text: "While the Hot Table is on next round, it follows you to whatever table you sit at" },
    market: { name: "Market Crash", icon: "📉", cost: 100, to: "none", text: "Everyone else's max bet is halved next round" },
    called: { name: "Called Shot", icon: "📣", cost: 15, to: "one", text: "They end next round down: they drink 3. They end up: you drink 3" },
    wild: { name: "Wild Card", icon: "🃏", cost: 45, to: "none", text: "A random player (maybe you!) finishes their drink" },
    bulk: { name: "Bulk Order", icon: "📦", cost: 40, to: "self", text: "At your next shop visit, buy one item twice" },
    tally: { name: "Tally", icon: "🧮", cost: 30, to: "one", text: "Next round your wins +1, losses −1. Ends up: they drink it. Ends down: you drink it (10 max)" },
    potato: { name: "Hot Potato", icon: "🥔", cost: 20, to: "none", text: "A bomb lands on a random player next round and jumps whenever its holder loses a bet. Holding it at the end: drink 4" },
    parlay: { name: "Parlay", icon: "🎲", cost: 25, to: "self", pick: [3, 8], text: "Call how many bets you'll win next round. Exactly right: everyone else drinks that many. Wrong: you drink the difference" },
    copycat: { name: "Copycat", icon: "🐒", cost: 30, to: "one", text: "Next round, +5 chips every time they win, 1 sip every time they lose (10 max)" },
    number: { name: "Lucky Number", icon: "🔢", cost: 20, to: "self", pick: [0, 36], text: "Pick a roulette number. Roulette opens next round; every time it hits, everyone else drinks 1 and you get 10" },
    faceoff: { name: "Face-Off", icon: "⚔️", cost: 40, to: "one", text: "Next round, whoever makes the bigger profit makes the other drink 3" },
};
const OTHER = { heckle: "📣", comeback: "🔄", lastcall: "🔔" };
// sips each plain drink is worth
const SIPS = { sip: 2, gulp: 5 };
const DRINKS = ["sip", "gulp", "table", "finish", "shot"];
const SPECIALS = Object.keys(ITEMS).filter((id) => !DRINKS.includes(id));
// drinks someone can block (Designated Driver) or bounce back (Mirror, Trap Card)
const STOPPABLE = ["sip", "gulp", "finish", "shot", "chug", "wild", "heckle", "bounty", "called", "tally", "faceoff", "potato"];
// what the reveal show plays, in this order (anything else stays on the buyer's phone)
const ORDER = ["skim", "bounty", "tally", "faceoff", "parlay", "copycat", "number", "called", "potato", "loan", "lastcall", "comeback", "market", "sip", "gulp", "table", "finish", "shot", "chug", "wild", "buddy", "rule", "heckle", "magnet", "ban", "jinx"];
const MS = { market: 6500, comeback: 5500, finish: 5000, shot: 5000, wild: 5500, lastcall: 5500, loan: 4000 };
const N = (s) => "#" + s + "#"; // a player, filled in with their name on the phone
const blank = () => ({ lucky: [], insure: [], xray: [], horse: [], ban: [], bounty: [], skim: [], jinx: [], double: [], magnet: [], market: [], called: [], tally: [], parlay: [], copycat: [], number: [], faceoff: [], potato: [] });
const JACKPOT_SEED = 250;
const capd = (x) => Math.min(CAP, x);
// what the screens need to draw the tables (pay tables shown with the 50× cap)
const META = {
    games: Object.fromEntries(Object.entries(GAMES).map(([id, g]) => [id, { name: g.name, icon: g.icon, blurb: g.blurb, kind: g.kind, shared: !!g.shared }])),
    wheel: C.WHEEL, red: C.RED, mines: C.MINES, slots: C.SLOTS, slot3: C.SLOT_3.map((x) => (x > 0 ? capd(x) : x)),
    plinko: Object.fromEntries(Object.entries(C.PLINKO).map(([k, v]) => [k, v.map(capd)])),
    horses: C.HORSES.map((h, i) => ({ name: h.name, pay: C.HORSE_PAY[i] })),
    pack: C.PACK.map((x) => ({ tier: x.tier, pay: capd(x.pay), odds: x.p })),
    cases: C.CASE.map((x) => ({ tier: x.tier, pay: capd(x.pay), odds: x.p })),
    scratch: C.SCRATCH.map((x, i) => ({ pay: capd(x.pay), odds: x.p, sym: C.SCRATCH_SYMS[i] })),
    keno: Object.fromEntries(Object.entries(C.KENO).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([h, m]) => [h, capd(m)]))])),
    vp: C.VP.map(([n, p]) => [n, capd(p)]), tower: C.TOWER, towerFloors: C.TOWER_FLOORS, road: C.ROAD, roadLanes: C.ROAD_LANES,
    jp: { syms: C.JP_SYMS, three: C.JP_3 }, cap: CAP, finale: FINALE, back: BACK, heckle: HECKLE, target: TARGET, other: OTHER,
};

const pickN = (rng, list, k) => {
    const a = list.slice();
    const out = [];
    while (out.length < k && a.length) out.push(a.splice(Math.floor(rng() * a.length), 1)[0]);
    return out;
};
const one = (rng, list) => list[Math.floor(rng() * list.length)];

function feed(state, s, text, kind) {
    state.feed.push({ n: ++state.feedNo, s, text, kind });
    if (state.feed.length > FEED) state.feed.shift();
}
// the big moments: these pop up on every phone and the TV
function shout(state, s, text, kind) {
    state.shouts.push({ n: ++state.feedNo, s, text, kind });
    if (state.shouts.length > 6) state.shouts.shift();
}

const net = (state, s) => state.chips[s] - state.owed[s];
const live = (state) => seats(state.n).filter((s) => !state.out[s]);
const riding = (state, s) => Object.values(state.tables || {}).some((t) => t.bets && t.bets[s] && (t.phase === "bet" || (t.phase === "run" && !(t.results && t.results[s]))));
// chips from a payoff: a knocked-out player's go on their comeback pile
function pay(state, s, amt) {
    if (state.out[s]) state.pile[s] += amt;
    else state.chips[s] += amt;
}
// an event for the reveal show. g: 1 = last round's payoffs, 2 = comebacks, 3 = this round's shopping
const pend = (state, e) => state.pend.push({ id: ++state.pendNo, g: 3, to: null, sips: 0, icon: (ITEMS[e.item] || {}).icon || OTHER[e.item], ...e });

// out of chips (nothing riding, no hand going): knocked out, and a Heckler
function sweep(state) {
    seats(state.n).forEach((s) => {
        if (state.out[s] || state.chips[s] >= MIN || state.sess[s] || riding(state, s)) return;
        state.out[s] = true;
        state.at[s] = null;
        state.room[s] = "main";
        feed(state, s, "💀 Out of chips: " + N(s), "bad");
        shout(state, s, "💀 Knocked out: " + N(s) + "!" + (state.n > 1 ? " Now a Heckler 📣" : ""), "bad");
    });
    syncHot(state);
}
// after anything that settles bets mid-round: everyone out ends the round early
function after(state, ctx) {
    sweep(state);
    if (state.phase === "play" && !live(state).length) endPlay(state, ctx);
}

// ---------- rounds ----------
function startRound(state, ctx) {
    state.round++;
    state.phase = "play";
    state.final = state.round + 1 >= state.cfg.rounds;
    state.now = state.next;
    state.next = blank();
    if (state.round > 0) {
        live(state).forEach((s) => (state.chips[s] += COMPS));
        feed(state, null, "The house comps everyone still in " + COMPS + " chips", "info");
    }
    // donations: a pile of 40 brings a knocked-out player back
    state.back.forEach((s) => {
        state.out[s] = false;
        state.chips[s] += state.pile[s];
        state.pile[s] = 0;
        state.stats[s].back++;
    });
    state.back = [];
    state.at = seats(state.n).map(() => null);
    state.sess = seats(state.n).map(() => null);
    state.hot = state.hotUntil = state.hotRoll = state.hotBy = null;
    sweep(state);
    // a few tables can stay open from last round, but at least half the floor is new. A Lucky Number opens roulette
    const prev = state.open || [];
    const keep = pickN(ctx.rng, prev, Math.floor(ctx.rng() * (Math.floor(TABLES / 2) + 1)));
    const open = keep.concat(pickN(ctx.rng, Object.keys(GAMES).filter((g) => !prev.includes(g)), TABLES - keep.length));
    if (state.now.number.length && !open.includes("roulette")) open[open.length - 1] = "roulette";
    state.open = open;
    state.wins = seats(state.n).map(() => 0);
    state.losses = seats(state.n).map(() => 0);
    state.start = state.chips.slice();
    // hot potatoes land on random players still in
    const ins = live(state);
    state.now.potato.forEach((x) => {
        x.at = ins.length ? one(ctx.rng, ins) : null;
        if (x.at !== null) feed(state, x.at, "🥔 " + N(x.by) + "'s Hot Potato landed on " + N(x.at), "bad");
    });
    state.endAt = ctx.now() + state.cfg.play * 1000;
    const rid = ++state.rid;
    state.tables = {};
    open.filter((g) => GAMES[g].shared).forEach((g) => openBets(state, g, ctx, rid));
    shout(state, null, "🎲 Round " + (state.round + 1) + (state.final ? " (the last one!)" : "") + ": the floor is open. Watch for the Hot Table 🚨", "info");
    ctx.later(state.cfg.play * 1000, () => state.rid === rid && state.phase === "play" && endPlay(state, ctx));
    // the Hot Table: once a round, at a random moment, for 25 seconds
    const hot = state.cfg.hot * 1000;
    const lo = Math.min(10000, state.cfg.play * 1000 - hot);
    const at = lo + Math.floor(ctx.rng() * Math.max(0, state.cfg.play * 1000 - hot - 5000 - lo));
    ctx.later(at, () => {
        if (state.rid !== rid || state.phase !== "play") return;
        state.hotRoll = one(ctx.rng, state.open);
        state.hotUntil = ctx.now() + hot;
        state.hotNo++;
        syncHot(state, true);
        ctx.later(hot, () => {
            if (state.rid !== rid || state.phase !== "play") return;
            feed(state, null, "The Hot Table cooled off", "info");
            state.hot = state.hotUntil = state.hotRoll = state.hotBy = null;
        });
    });
}

// the Magnet holder (first buyer who's still in and not Bounced) drags the Hot Table to wherever they sit
const banned = (state, s) => state.now.ban.includes(s);
const magnetOf = (state) => state.now.magnet.find((m) => !state.out[m] && !banned(state, m));
function syncHot(state, start) {
    if (!state.hotUntil) return;
    const m = magnetOf(state);
    const g = m !== undefined && state.at[m] && state.open.includes(state.at[m]) ? state.at[m] : state.hotRoll;
    const moved = g !== state.hot;
    state.hot = g;
    state.hotBy = m !== undefined && g === state.at[m] ? m : null;
    if (start) shout(state, state.hotBy, "🚨 HOT TABLE: " + GAMES[g].name + "! +10% of your bet on every win for " + state.cfg.hot + "s" + (state.hotBy !== null ? " (🧲 " + N(state.hotBy) + "'s Magnet)" : ""), "hot");
    else if (moved) {
        state.hotNo++;
        shout(state, state.hotBy, state.hotBy !== null ? "🧲 The Hot Table follows " + N(state.hotBy) + " to " + GAMES[g].name + "!" : "🚨 The Hot Table is back at " + GAMES[g].name, "hot");
    }
    // the Bouncer walks banned players away from it (a hand in progress gets finished, without the bonus)
    seats(state.n).forEach((s) => {
        if (banned(state, s) && state.at[s] === g && !state.sess[s]) {
            state.at[s] = null;
            feed(state, s, "🚫 The bouncer walked " + N(s) + " away from the Hot Table", "bad");
        }
    });
}

// the play window is over: settle everything, pay last round's deals, then the shop (or the end of the night)
function endPlay(state, ctx) {
    state.rid++;
    state.hot = state.hotUntil = state.hotRoll = state.hotBy = null;
    seats(state.n).forEach((s) => closeSession(state, s, ctx));
    // shared tables: spin what's been bet, cash crash riders out where the rocket is
    Object.keys(state.tables).forEach((g) => {
        const t = state.tables[g];
        if (g === "crash" && t.phase === "run") crashOver(state, ctx, Math.min(t.point, crashNow(t, ctx)), true);
        else if (t.phase === "bet" && Object.keys(t.bets).length) {
            if (g === "crash") Object.entries(t.bets).forEach(([s, b]) => (state.chips[s] += b.amount));
            else spin(state, g, ctx, null);
        }
        t.phase = "closed";
        t.bets = {};
        t.gen++;
    });
    seats(state.n).forEach((s) => {
        const lost = state.start[s] - state.chips[s];
        if (lost > 0 && state.now.insure.includes(s)) {
            const back = Math.ceil(lost * 0.3);
            state.chips[s] += back;
            feed(state, s, N(s) + "'s insurance paid " + back, "info");
        }
    });
    sweep(state);
    payoffs(state);
    if (state.final) {
        if (state.cfg.finale && live(state).some((s) => state.chips[s] > 0)) return startFinale(state, ctx);
        return startResolve(state, ctx);
    }
    startShop(state, ctx);
}

const sign = (x) => (x > 0 ? "+" : x < 0 ? "−" : "") + Math.abs(x);
// last round's deals, settled on what happened (profit = chips now vs. the start of the round)
function payoffs(state) {
    const N0 = state.now;
    const prof = seats(state.n).map((s) => state.chips[s] - state.start[s]);
    const ev = (e) => pend(state, { g: 1, ...e });
    N0.skim.forEach(({ by, to, got }) => {
        if (got) pay(state, by, got);
        ev({ by, to, item: "skim", note: true, text: got ? "🧾 " + N(by) + " skimmed " + got + " chips off " + N(to) + "'s wins" : "🧾 " + N(by) + "'s skim on " + N(to) + " came up empty" });
    });
    N0.bounty.forEach(({ by, to }) => {
        if (prof[to] < 0) {
            pay(state, by, 60);
            ev({ by, to, item: "bounty", sips: 4, text: "🎯 " + N(to) + " lost chips: " + N(by) + " collects the bounty (+60) and " + N(to) + " drinks 4" });
        } else ev({ by, to, item: "bounty", note: true, text: "🎯 " + N(to) + " stayed up: " + N(by) + "'s bounty missed" });
    });
    N0.tally.forEach(({ by, to, n }) => {
        if (n > 0) ev({ by, to, item: "tally", sips: n, text: "🧮 " + N(by) + "'s tally ended +" + n + ": " + N(to) + " drinks " + n });
        else if (n < 0) ev({ by, to: by, item: "tally", sips: -n, text: "🧮 " + N(by) + "'s tally ended " + sign(n) + ": " + N(by) + " drinks " + -n });
        else ev({ by, to, item: "tally", note: true, text: "🧮 " + N(by) + "'s tally on " + N(to) + " ended even" });
    });
    N0.faceoff.forEach(({ by, to }) => {
        if (prof[by] === prof[to]) return ev({ by, to, item: "faceoff", note: true, text: "⚔️ " + N(by) + " vs " + N(to) + ": a dead heat" });
        const w = prof[by] > prof[to] ? by : to;
        const l = w === by ? to : by;
        ev({ by: w, to: l, item: "faceoff", sips: 3, text: "⚔️ Face-Off: " + N(w) + " (" + sign(prof[w]) + ") beat " + N(l) + " (" + sign(prof[l]) + "). " + N(l) + " drinks 3" });
    });
    N0.parlay.forEach(({ by, n }) => {
        const w = state.wins[by];
        const miss = Math.min(CAPS.parlay, Math.abs(w - n));
        if (w === n) ev({ by, item: "parlay", all: true, sips: n, text: "🎲 " + N(by) + " called " + n + " wins and hit it exactly! Everyone else drinks " + n });
        else ev({ by, to: by, item: "parlay", sips: miss, text: "🎲 " + N(by) + " called " + n + " wins, got " + w + ": drinks " + miss });
    });
    N0.copycat.forEach(({ by, to, chips, sips }) => {
        if (chips) pay(state, by, chips);
        ev({ by, to: by, item: "copycat", sips, note: !sips, text: "🐒 " + N(by) + " copied " + N(to) + ": +" + chips + " chips" + (sips ? " and " + sips + (sips > 1 ? " sips" : " sip") : "") });
    });
    N0.number.forEach(({ by, n, hits }) => {
        if (hits) pay(state, by, 10 * hits);
        ev(hits ? { by, item: "number", all: true, sips: hits, text: "🔢 " + n + " hit " + hits + "× for " + N(by) + " (+" + 10 * hits + "): everyone else drinks " + hits } : { by, item: "number", note: true, text: "🔢 " + N(by) + "'s lucky " + n + " never came up" });
    });
    N0.called.forEach(({ by, to }) => {
        const down = prof[to] < 0;
        ev({ by, to: down ? to : by, item: "called", sips: 3, text: down ? "📣 " + N(by) + " called it: " + N(to) + " ended down and drinks 3" : "📣 " + N(by) + " called it wrong: " + N(to) + " didn't end down. " + N(by) + " drinks 3" });
    });
    N0.potato.forEach(({ by, at }) => at !== null && ev({ by, to: at, item: "potato", sips: 4, text: "🥔💥 " + N(by) + "'s Hot Potato blew up on " + N(at) + ": drinks 4" }));
}

function startShop(state, ctx) {
    state.phase = "shop";
    state.spies = [];
    // everyone still in gets their own specials and one thing on sale; Hecklers get their free sips
    state.specials = seats(state.n).map((s) => (state.out[s] ? [] : pickN(ctx.rng, SPECIALS, SPECIAL_COUNT)));
    state.sale = state.specials.map((mine, s) => {
        if (state.out[s]) return null;
        const pool = DRINKS.concat(mine).filter((id) => ITEMS[id].cost > 0);
        return { id: one(ctx.rng, pool), pct: 10 * (1 + Math.floor(ctx.rng() * 5)) };
    });
    state.bought = seats(state.n).map(() => ({}));
    state.bulk = state.bulkNext.slice();
    state.bulkNext = seats(state.n).map(() => 0);
    state.heckle = seats(state.n).map((s) => (state.out[s] ? HECKLE : 0));
    // no clock: the shop closes when everyone taps done (or the host skips)
    state.shopDone = seats(state.n).map(() => false);
    state.endAt = null;
    state.tick++;
}

// the reveal: one event after another on the TV, then everyone taps Done
function startResolve(state, ctx) {
    state.phase = "resolve";
    state.endAt = null;
    seats(state.n).forEach((s) => {
        if (!state.out[s] || state.pile[s] < BACK || state.final) return;
        state.back.push(s);
        pend(state, { g: 2, by: s, to: s, item: "comeback", note: true, text: "🔄 Back in the game: " + N(s) + ", with " + state.pile[s] + " donated chips!" });
    });
    state.resolved = state.pend;
    state.pend = [];
    state.resolveDone = seats(state.n).map(() => false);
    // trap cards spring on the first drink sent at their owner
    state.resolved.filter((e) => e.item === "trap").forEach((t) => {
        const e = state.resolved.find((x) => x.to === t.by && x.by !== t.by && STOPPABLE.includes(x.item) && !x.trapped && !x.note);
        if (!e) return;
        e.trapped = true;
        e.bouncer = t.by;
        e.to = e.by;
        if (e.sips) e.sips *= 2;
        feed(state, t.by, N(t.by) + "'s trap card sent it back to " + N(e.by) + " 💣", "bad");
    });
    // the show: everything that hits someone else, in order, with time for an animation each
    const rank = (e) => e.g * 100 + (ORDER.includes(e.item) ? ORDER.indexOf(e.item) : 99);
    state.resolved.sort((a, b) => rank(a) - rank(b) || a.id - b.id);
    let t = ctx.now() + 1500;
    state.showAt = t;
    state.resolved.forEach((e) => {
        if (!ORDER.includes(e.item)) return;
        e.at = t;
        e.ms = MS[e.item] || (e.note ? 2800 : 3400);
        t += e.ms;
    });
    state.showEnd = t;
    state.tick++;
}

// everything that lands on one player in the reveal: sips, a finish/shot, a chug. Drinking Buddies add their buyer's drinks
const BIG = { finish: "finish", wild: "finish", shot: "shot", loan: "finish", lastcall: "finish" };
function drinksOwn(state, s) {
    const on = state.resolved.filter((e) => !e.blocked);
    let sips = 0;
    let big = null;
    let chug = false;
    on.forEach((e) => {
        if (e.all && e.by !== s) sips += e.sips || 0;
        if (e.all || e.to !== s) return;
        if (e.sips) sips += e.sips;
        if (BIG[e.item] && !e.note && big !== "shot") big = BIG[e.item];
        if (e.item === "chug") chug = true;
    });
    if (on.some((e) => e.item === "rocks" && e.by === s)) sips = Math.ceil(sips / 2);
    return { sips, big, chug };
}
function drinks(state, s) {
    const d = drinksOwn(state, s);
    const buddies = state.resolved.filter((e) => !e.blocked && e.item === "buddy" && e.to === s).map((e) => e.by);
    buddies.forEach((b) => {
        const o = drinksOwn(state, b);
        d.sips += o.sips;
        if (o.big && d.big !== "shot") d.big = o.big;
        d.chug = d.chug || o.chug;
    });
    d.buddies = buddies;
    return d;
}

function endResolve(state, ctx) {
    state.tick++;
    // finishes and shots that weren't blocked: those people are paused until they say they're done
    seats(state.n).forEach((s) => {
        const d = drinks(state, s);
        if (d.big) state.paused[s] = d.big;
    });
    state.resolved = [];
    state.showAt = state.showEnd = null;
    if (state.final || (!live(state).length && !state.back.length)) {
        state.phase = "done";
        state.endAt = null;
        return;
    }
    startRound(state, ctx);
}

// ---------- Last Call: one shared spin after the last round ----------
const finMin = (c) => Math.max(1, Math.ceil(c * 0.25));
function startFinale(state, ctx) {
    state.phase = "finale";
    const rid = ++state.rid;
    state.fin = { step: "pick", picks: {}, who: live(state).filter((s) => state.chips[s] > 0), land: null, spinAt: null, won: {} };
    state.endAt = ctx.now() + state.cfg.pick * 1000;
    shout(state, null, "🔔 LAST CALL! One spin for everyone. Put at least a quarter of your chips on it", "hot");
    ctx.later(state.cfg.pick * 1000, () => state.rid === rid && state.phase === "finale" && state.fin.step === "pick" && finaleSpin(state, ctx));
}
function finaleSpin(state, ctx) {
    const f = state.fin;
    // anyone who didn't pick: a quarter on Safe
    f.who.forEach((s) => f.picks[s] || (f.picks[s] = { amount: finMin(state.chips[s]), pick: "safe", auto: true }));
    let x = ctx.rng();
    f.land = Object.keys(FINALE).find((k) => (x -= FINALE[k].p) < 0) || "safe";
    f.step = "spin";
    f.spinAt = ctx.now();
    state.endAt = null;
    const rid = ++state.rid;
    ctx.later(FIN_SPIN, () => state.rid === rid && state.phase === "finale" && finaleSettle(state, ctx));
}
function finaleSettle(state, ctx) {
    const f = state.fin;
    f.step = "show";
    f.who.forEach((s) => {
        const p = f.picks[s];
        const won = p.pick === f.land ? Math.floor(p.amount * FINALE[p.pick].mult) - p.amount : -p.amount;
        state.chips[s] += won;
        f.won[s] = won;
    });
    shout(state, null, f.land === "bust" ? "💀 BUST! Everybody loses their bet" : "🎡 Last Call landed on " + f.land.toUpperCase() + " (" + FINALE[f.land].mult + "×)!", f.land === "bust" ? "bad" : "jackpot");
    const ws = Object.entries(f.won).map(([s, w]) => [+s, w]);
    const lo = ws.reduce((a, b) => (b[1] < a[1] ? b : a), [null, 0]);
    const hi = ws.reduce((a, b) => (b[1] > a[1] ? b : a), [null, 0]);
    if (lo[0] !== null) pend(state, { g: 1, by: lo[0], to: lo[0], item: "lastcall", text: "🔔 " + N(lo[0]) + " lost the most on Last Call (" + -lo[1] + "): finish your drink!" });
    if (hi[0] !== null) pend(state, { g: 1, by: hi[0], item: "lastcall", note: true, text: "🔔 " + N(hi[0]) + " won the most on Last Call (+" + hi[1] + "): hand out 5 sips!" });
    const rid = ++state.rid;
    state.endAt = ctx.now() + FIN_SHOW;
    ctx.later(FIN_SHOW, () => state.rid === rid && state.phase === "finale" && startResolve(state, ctx));
}

// ---------- shared tables ----------
function openBets(state, g, ctx, rid) {
    const t = state.tables[g] || (state.tables[g] = { spins: 0, out: null, results: {} });
    t.phase = "bet";
    t.bets = {};
    t.endAt = ctx.now() + state.cfg.spin * 1000;
    const gen = (t.gen = (t.gen || 0) + 1);
    ctx.later(state.cfg.spin * 1000, () => {
        if (state.rid !== rid || state.phase !== "play" || t.gen !== gen) return;
        if (g === "crash") crashGo(state, ctx, rid);
        else spin(state, g, ctx, rid);
    });
}

function spin(state, g, ctx, rid) {
    const t = state.tables[g];
    const G = GAMES[g];
    t.out = G.roll(ctx.rng);
    t.spins++;
    t.results = {};
    Object.entries(t.bets).forEach(([s, b]) => {
        s = +s;
        const p = G.pay(t.out, b.sel);
        const won = settle(state, s, g, b.amount, b.amount * p.mult, { ...t.out, sel: b.sel, shared: true }, p.text, ctx);
        t.results[s] = { won, sel: b.sel, amount: b.amount };
    });
    if (g === "roulette")
        state.now.number.forEach((x) => {
            if (x.n !== t.out.n) return;
            x.hits++;
            shout(state, x.by, "🔢 " + x.n + " hit! " + N(x.by) + "'s Lucky Number: everyone else owes a sip", "good");
        });
    t.phase = "show";
    t.endAt = ctx.now() + SHOW[g];
    const gen = (t.gen = t.gen + 1);
    if (rid !== null) {
        after(state, ctx);
        ctx.later(SHOW[g], () => state.rid === rid && state.phase === "play" && t.gen === gen && openBets(state, g, ctx, rid));
    }
}

const crashNow = (t, ctx) => r2(Math.exp(C.CRASH_K * Math.max(0, ctx.now() - t.startAt)));

function crashGo(state, ctx, rid) {
    const t = state.tables.crash;
    t.phase = "run";
    t.point = GAMES.crash.point(ctx.rng);
    t.startAt = ctx.now() + 1500;
    t.crashAt = t.startAt + Math.log(t.point) / C.CRASH_K;
    t.cashed = {};
    t.results = {};
    t.endAt = null;
    const gen = (t.gen = t.gen + 1);
    // auto cash-outs on the way up
    const on = () => state.rid === rid && state.tables.crash === t && t.gen === gen && t.phase === "run";
    Object.entries(t.bets).forEach(([s, b]) => {
        if (b.sel && b.sel <= t.point) ctx.later(Math.max(0, t.startAt + Math.log(b.sel) / C.CRASH_K - ctx.now()), () => on() && crashCash(state, +s, b.sel, ctx) && after(state, ctx));
    });
    ctx.later(Math.max(0, t.crashAt - ctx.now()), () => {
        if (!on()) return;
        crashOver(state, ctx, t.point, false);
        t.phase = "show";
        t.endAt = ctx.now() + SHOW.crash;
        const gen2 = (t.gen = t.gen + 1);
        after(state, ctx);
        ctx.later(SHOW.crash, () => state.rid === rid && state.phase === "play" && t.gen === gen2 && openBets(state, "crash", ctx, rid));
    });
}

function crashCash(state, s, m, ctx) {
    const t = state.tables.crash;
    const b = t.bets[s];
    if (!b || t.cashed[s] !== undefined) return false;
    t.cashed[s] = m;
    const won = settle(state, s, "crash", b.amount, b.amount * m, { point: null, cash: m, shared: true }, "Cashed out at " + m + "×", ctx);
    t.results[s] = { won, sel: m, amount: b.amount };
    return true;
}

// the rocket is gone (or the round ended: cashOut = everyone still riding takes the current multiplier)
function crashOver(state, ctx, at, cashOut) {
    const t = state.tables.crash;
    t.results = t.results || {};
    Object.entries(t.bets).forEach(([s, b]) => {
        s = +s;
        if (t.cashed[s] !== undefined) return;
        if (cashOut) return crashCash(state, s, at, ctx);
        const won = settle(state, s, "crash", b.amount, 0, { point: t.point, cash: null, shared: true }, "Crashed at " + t.point + "×", ctx);
        t.results[s] = { won, sel: null, amount: b.amount };
    });
    t.out = { point: t.point };
    t.spins++;
}

// ---------- settling a bet ----------
const hotFor = (state, s, g) => state.hot === g && !banned(state, s);
function settle(state, s, g, stake, ret, out, text, ctx) {
    const capped = ret > stake * CAP;
    let back = Math.min(ret, stake * CAP);
    let dbl = false;
    const hot = back > stake && hotFor(state, s, g);
    if (back > stake) {
        const N0 = state.now;
        dbl = N0.double.includes(s);
        const profit = (back - stake) * (1 + (g === "horses" && N0.horse.includes(s) ? BONUS.horse : 0) - (N0.jinx.includes(s) ? BONUS.jinx : 0)) * (dbl ? 2 : 1);
        const extra = stake * ((hot ? BONUS.hot : 0) + (N0.lucky.includes(s) ? BONUS.lucky : 0));
        back = Math.min(stake * CAP, stake + profit + extra);
        if (dbl) N0.double = N0.double.filter((x) => x !== s);
    }
    back = Math.floor(back);
    state.chips[s] = Math.max(0, state.chips[s] + back);
    const won = back - stake;
    if (dbl) feed(state, s, N(s) + " doubled down ✌️", "good");
    if (capped) feed(state, s, N(s) + " hit the " + CAP + "× cap at " + GAMES[g].name, "info");
    deals(state, s, won, ctx);
    const st = state.stats[s];
    st.played++;
    st.wagered += stake;
    if (won > st.best) {
        st.best = won;
        st.bestAt = g;
    }
    state.last[s] = { n: ++state.lastNo, g, stake, back, won, mult: stake ? r2(back / stake) : 0, out, text, hot };
    if (won >= 40 || (stake && back / stake >= 5)) feed(state, s, N(s) + " won " + won + " at " + GAMES[g].name + " (" + r2(back / stake) + "×)", "good");
    else if (won <= -40) feed(state, s, N(s) + " lost " + -won + " at " + GAMES[g].name, "bad");
    if (won >= 100 || (stake >= 10 && back / stake >= 10)) shout(state, s, "💰 " + N(s) + " just won " + won + " at " + GAMES[g].name + (stake ? " (" + r2(back / stake) + "×)" : "") + "!", "good");
    else if (won <= -100) shout(state, s, "💸 " + N(s) + " just lost " + -won + " at " + GAMES[g].name, "bad");
    if (state.room[s] === "high" && state.chips[s] < HIGH.min) {
        state.room[s] = "main";
        feed(state, s, N(s) + " got walked out of the High Roller room", "bad");
    }
    return won;
}

// the live deals riding on every bet: skims, tallies, copycats, hot potatoes
function deals(state, s, won, ctx) {
    if (!won) return;
    const N0 = state.now;
    if (won > 0) state.wins[s]++;
    else state.losses[s]++;
    N0.skim.forEach((x) => x.to === s && won > 0 && (x.got += Math.floor(won * BONUS.skim)));
    N0.tally.forEach((x) => x.by === s && (x.n = Math.max(-CAPS.tally, Math.min(CAPS.tally, x.n + (won > 0 ? 1 : -1)))));
    N0.copycat.forEach((x) => {
        if (x.to !== s) return;
        if (won > 0) x.chips += 5;
        else x.sips = Math.min(CAPS.copycat, x.sips + 1);
    });
    if (won < 0)
        N0.potato.forEach((x) => {
            if (x.at !== s) return;
            const others = live(state).filter((o) => o !== s);
            if (!others.length) return;
            x.at = one(ctx.rng, others);
            x.jumps++;
            feed(state, x.at, "🥔 The Hot Potato jumped from " + N(s) + " to " + N(x.at) + "!", "bad");
        });
}

// personal hands (mines, hi-lo, blackjack, poker): pay out once done
function finishHand(state, s, ctx) {
    const x = state.sess[s];
    if (!x || !x.h.done) return;
    const g = x.g;
    let text = "";
    if (g === "mines") text = x.h.boom !== undefined ? "Hit a mine 💥" : "Cashed out at " + x.h.mult + "×";
    if (g === "hilo") text = x.h.mult ? "Cashed out at " + r2(x.h.mult) + "×" : "Wrong guess";
    if (g === "blackjack") text = "You " + C.bjTotal(x.h.me) + " · dealer " + C.bjTotal(x.h.dealer);
    if (g === "poker") text = x.h.folded ? "Folded" : x.h.mine + " vs " + x.h.theirs + (x.h.qualifies ? "" : " (dealer didn't qualify)");
    if (g === "vpoker") text = x.h.hand + (x.h.mult ? " pays " + x.h.mult + "×" : "");
    if (g === "tower") text = x.h.boom ? "Trap on floor " + x.h.path.length + " 💥" : "Cashed out on floor " + x.h.path.length + " at " + x.h.mult + "×";
    if (g === "road") text = x.h.splat ? "Got hit in lane " + x.h.lanes + " 🚗" : "Made it " + x.h.lanes + " lanes: " + x.h.mult + "×";
    const ret = g === "poker" ? x.ante * x.h.mult : x.stake * x.h.mult;
    state.sess[s] = null;
    settle(state, s, g, x.stake, ret, { ...x.h }, text, ctx);
}

function closeSession(state, s, ctx) {
    const x = state.sess[s];
    if (!x) return;
    // time's up: cash out (mines, hi-lo), stand (blackjack), fold (poker)
    const m = x.g === "blackjack" ? "stand" : x.g === "poker" ? "fold" : x.g === "vpoker" ? "draw" : "cash";
    x.h = GAMES[x.g].act(x.h, { m, hold: [0, 1, 2, 3, 4] }, ctx.rng) || { ...x.h, done: true };
    finishHand(state, s, ctx);
}

function bet(state, s, p, ctx) {
    const g = state.at[s];
    if (!g) return { error: "Sit at a table first." };
    const G = GAMES[g];
    const amount = p.amount;
    const lim = limits(state, s);
    if (!Number.isInteger(amount) || amount < lim.min) return { error: "Bet at least " + lim.min + (state.room[s] === "high" ? " in the High Roller room." : ".") };
    if (amount > lim.max) return { error: "Table max is " + lim.max + (state.room[s] === "high" ? "." : " this round. Bigger bets are in the High Roller room.") };
    const sel = G.sel(p.sel);
    if (sel === null || sel === undefined) return { error: "Pick your bet first." };
    if (G.shared) {
        const t = state.tables[g];
        if (!t || t.phase !== "bet") return { error: g === "crash" ? "Wait for the next rocket." : "Bets are closed. Next one soon." };
        const old = t.bets[s];
        const have = state.chips[s] + (old ? old.amount : 0);
        if (amount > have) return { error: "You only have " + have + "." };
        if (g === "wheel" && have < amount * 2) return { error: "The wheel can take double. Keep " + amount * 2 + " to bet " + amount + "." };
        state.chips[s] = have - amount;
        t.bets[s] = { amount, sel };
        return { ok: true };
    }
    if (state.sess[s]) return { error: "Finish your hand first." };
    if (amount > state.chips[s]) return { error: "You only have " + state.chips[s] + "." };
    if ((g === "blackjack" || g === "poker") && state.chips[s] < amount * 2) return { error: "Keep enough to " + (g === "poker" ? "raise" : "double") + ": you need " + amount * 2 + "." };
    if (g === "slots" && state.chips[s] < amount * 3) return { error: "Skulls can take triple. Keep " + amount * 3 + " to spin." };
    state.chips[s] -= amount;
    if (G.kind === "instant") {
        const r = G.run(ctx.rng, sel);
        let extra = 0;
        // jackpot slots: 🏆🏆🏆 takes up to 50× the bet out of the pot, every losing spin feeds it
        if (g === "jackpot") {
            if (r.out.jackpot) {
                extra = Math.min(state.jackpot, amount * CAP);
                state.jackpot = Math.max(JACKPOT_SEED, state.jackpot - extra);
                r.text = "🏆 JACKPOT! " + extra + " chips";
                feed(state, s, "🏆 " + N(s) + " HIT THE JACKPOT for " + extra + "!", "good");
                shout(state, s, "🏆 " + N(s) + " HIT THE JACKPOT for " + extra + "!", "jackpot");
            } else if (r.mult < 1) state.jackpot += Math.ceil(amount * 0.1);
            r.out.pot = state.jackpot;
        }
        settle(state, s, g, amount, amount * r.mult + extra, { ...r.out, sel }, r.text, ctx);
        after(state, ctx);
        return { ok: true };
    }
    const h = G.start(ctx.rng, sel);
    state.sess[s] = { g, stake: amount, ante: amount, h, peek: null };
    if (h.done) finishHand(state, s, ctx);
    after(state, ctx);
    return { ok: true };
}

function unbet(state, s) {
    const g = state.at[s];
    const t = g && state.tables[g];
    if (!t || t.phase !== "bet" || !t.bets[s]) return { error: "No bet to take back." };
    state.chips[s] += t.bets[s].amount;
    delete t.bets[s];
    return { ok: true };
}

function hand(state, s, p, ctx) {
    if (state.at[s] === "crash" || (p.m === "cash" && state.tables.crash && state.tables.crash.bets[s] && !state.sess[s])) {
        const t = state.tables.crash;
        if (!t || t.phase !== "run" || !t.bets[s]) return { error: "You're not riding this one." };
        if (ctx.now() < t.startAt) return { error: "It hasn't taken off yet." };
        if (ctx.now() >= t.crashAt) return { error: "Too late, it crashed!" };
        const m = Math.min(t.point, crashNow(t, ctx));
        if (!crashCash(state, s, m, ctx)) return { error: "You already cashed out." };
        after(state, ctx);
        return { ok: true };
    }
    const x = state.sess[s];
    if (!x) return { error: "No hand going." };
    let extra = 0;
    if (x.g === "blackjack" && p.m === "double") extra = x.stake;
    if (x.g === "poker" && p.m === "play") extra = x.ante;
    if (extra > state.chips[s]) return { error: "Not enough chips for that." };
    const h = GAMES[x.g].act(x.h, p, ctx.rng);
    if (!h) return { error: "You can't do that." };
    state.chips[s] -= extra;
    x.stake += extra;
    x.h = h;
    if (h.done) finishHand(state, s, ctx);
    after(state, ctx);
    return { ok: true };
}

// X-Ray Specs: one random hidden card, once, at a table that hides more than one
const XRAY = { poker: (h) => h.dealer.map((c, i) => ["dealer", i]), vpoker: (h) => h.spare.map((c, i) => ["spare", i]) };
const XRAY_NO = { hilo: "Hi-Lo only hides one card, so X-Ray can't help here", blackjack: "Blackjack only hides one dealer card, so X-Ray can't help here" };
function xray(state, s, ctx) {
    const x = state.sess[s];
    if (!state.now.xray.includes(s)) return { error: "You don't have X-Ray Specs this round." };
    if (!x) return { error: "Start a hand first." };
    if (!XRAY[x.g]) return { error: (XRAY_NO[x.g] || "X-Ray only works at Three Card Poker and Video Poker") + "." };
    const [k, i] = one(ctx.rng, XRAY[x.g](x.h));
    x.peek = { k, i, c: x.h[k][i] };
    state.now.xray = state.now.xray.filter((v) => v !== s);
    feed(state, s, "👀 " + N(s) + " put on the X-Ray Specs", "info");
    return { ok: true };
}

// what a player may see of their own hand
function ownHand(state, s) {
    const x = state.sess[s];
    if (!x) return null;
    const h = { ...x.h };
    if (x.g === "mines") delete h.mines;
    delete h.next;
    if (x.g === "blackjack") h.dealer = [h.dealer[0]];
    if (x.g === "poker") h.dealer = null;
    delete h.spare;
    return { g: x.g, stake: x.stake, ante: x.ante, h, peek: x.peek };
}

function tablesView(state) {
    const out = {};
    Object.entries(state.tables || {}).forEach(([g, t]) => {
        out[g] = {
            phase: t.phase, endAt: t.endAt, spins: t.spins, bets: t.bets, results: t.results, out: t.phase === "bet" || t.phase === "show" ? t.out : null,
            ...(g === "crash" ? { startAt: t.startAt, cashed: t.cashed, point: t.phase === "run" ? null : t.point } : null),
        };
    });
    return out;
}

// ---------- shop ----------
const price = (state, s, id) => (state.sale && state.sale[s] && state.sale[s].id === id ? Math.ceil((ITEMS[id].cost * (100 - state.sale[s].pct)) / 100) : ITEMS[id].cost);

function buy(state, s, p, ctx) {
    if (state.phase !== "shop") return { error: "The shop is closed." };
    if (state.out[s]) return { error: "You're out. Hand out your Heckler sips instead." };
    const id = p.item;
    const it = ITEMS[id];
    if (!it || (!DRINKS.includes(id) && !state.specials[s].includes(id))) return { error: "That's not for sale right now." };
    const had = state.bought[s][id] || 0;
    if (had >= 2 || (had === 1 && state.bulk[s] < 1)) return { error: had >= 2 ? "Two is the most of anything." : "One of each per visit. A Bulk Order lets you double up next time." };
    const cost = price(state, s, id);
    if (state.chips[s] < cost) return { error: "You need " + cost + " chips." };
    let to = null;
    if (it.to === "one") {
        to = p.to;
        if (!Number.isInteger(to) || to < 0 || to >= state.n || to === s) return { error: "Pick who it's for." };
    }
    const n = p.n;
    if (it.pick && (!Number.isInteger(n) || n < it.pick[0] || n > it.pick[1])) return { error: "Pick a number from " + it.pick[0] + " to " + it.pick[1] + "." };
    if (had === 1) state.bulk[s]--;
    state.bought[s][id] = had + 1;
    state.chips[s] -= cost;
    state.stats[s].spent += cost;
    state.stats[s].bought++;
    const ev = (e) => pend(state, { by: s, item: id, to, ...e });
    const nx = state.next;
    const add = (k) => nx[k].includes(s) || nx[k].push(s);
    if (id === "dd") state.inv[s].dd++;
    else if (id === "mirror") state.inv[s].mirror++;
    else if (["lucky", "insure", "xray", "horse", "double"].includes(id)) add(id);
    else if (id === "bulk") state.bulkNext[s]++;
    else if (id === "ban" || id === "jinx") {
        nx[id].includes(to) || nx[id].push(to);
        ev({ note: true, text: id === "ban" ? "🚫 " + N(s) + " hired a Bouncer: " + N(to) + " can't go near the Hot Table next round" : "🐈‍⬛ " + N(s) + " jinxed " + N(to) + ": their wins pay 25% less next round" });
    } else if (id === "bounty") {
        nx.bounty.push({ by: s, to });
        ev({ note: true, text: "🎯 " + N(s) + " put a bounty on " + N(to) + ": lose chips next round and drink 4" });
    } else if (id === "skim") {
        nx.skim.push({ by: s, to, got: 0 });
        ev({ note: true, text: "🧾 " + N(s) + " is skimming 15% of " + N(to) + "'s wins next round" });
    } else if (id === "tally") {
        nx.tally.push({ by: s, to, n: 0 });
        ev({ note: true, text: "🧮 " + N(s) + " started a Tally on " + N(to) + ": every win +1, every loss −1" });
    } else if (id === "copycat") {
        nx.copycat.push({ by: s, to, chips: 0, sips: 0 });
        ev({ note: true, text: "🐒 " + N(s) + " is copying " + N(to) + ": their wins pay " + N(s) + " 5, their losses cost " + N(s) + " a sip" });
    } else if (id === "faceoff") {
        nx.faceoff.push({ by: s, to });
        ev({ note: true, text: "⚔️ Face-Off: " + N(s) + " vs " + N(to) + ". Smaller profit next round drinks 3" });
    } else if (id === "potato") {
        nx.potato.push({ by: s, at: null, jumps: 0 });
        ev({ note: true, text: "🥔 " + N(s) + " bought a Hot Potato. It lands on someone next round…" });
    } else if (id === "parlay") {
        nx.parlay.push({ by: s, n });
        ev({ note: true, text: "🎲 " + N(s) + " calls exactly " + n + " wins next round. Hit it and everyone else drinks " + n });
    } else if (id === "number") {
        nx.number.push({ by: s, n, hits: 0 });
        ev({ note: true, text: "🔢 " + N(s) + " picked lucky number " + n + ". Roulette's open next round" });
    } else if (id === "magnet") {
        add("magnet");
        ev({ to: s, note: true, text: "🧲 " + N(s) + " has a Magnet: the Hot Table follows them next round" });
    } else if (id === "market") {
        add("market");
        ev({ note: true, text: "📉 " + N(s) + " CRASHED THE MARKET! Everyone else's max bet is halved next round" });
    } else if (id === "called") {
        nx.called.push({ by: s, to });
        ev({ note: true, text: "📣 " + N(s) + " called a shot on " + N(to) + ": down next round = they drink 3, up = " + N(s) + " drinks 3" });
    } else if (id === "loan") {
        state.chips[s] += LOAN.chips;
        state.owed[s] += LOAN.owe;
        state.stats[s].loans++;
        ev({ g: 1, to: s, text: "💸 " + N(s) + " took a Payday Loan: +" + LOAN.chips + " now, owes " + LOAN.owe + ". Finish your drink!" });
    } else if (id === "mystery") {
        // averages about 29: worse than its price
        const got = one(ctx.rng, [-50, -50, -25, -25, 0, 0, 0, 20, 20, 20, 20, 40, 40, 40, 60, 60, 60, 100, 100, 150]);
        state.chips[s] = Math.max(0, state.chips[s] + got);
        ev({ to: s, sips: got ? 0 : 1, text: got > 0 ? "opened a mystery box: +" + got + " chips" : got < 0 ? "opened a mystery box: a bill for " + -got + " chips" : "opened an empty mystery box: drinks 1" });
    } else if (id === "hair") {
        state.chips[s] += 30;
        ev({ to: s, sips: 2, text: "had some hair of the dog: drinks 2, +30 chips" });
    } else if (id === "rule") ev({ to: s, text: "📜 " + N(s) + " makes a drinking rule for next round" });
    else if (id === "table") ev({ all: true, sips: 2, text: "🎉 " + N(s) + " bought a round: everyone else drinks 2" });
    else if (id === "rocks") ev({ to: s, text: "is drinking on the rocks: half sips this reveal 🧊" });
    else if (id === "trap") ev({ to: s, text: "set a trap card 💣" });
    else if (id === "spy") {
        state.spies.includes(s) || state.spies.push(s);
        ev({ to: s, text: "spied on everyone's shopping 🕵️" });
    } else if (id === "wild") {
        to = Math.floor(ctx.rng() * state.n);
        ev({ to, text: "🃏 " + N(s) + "'s Wild Card picked " + N(to) + ": finish your drink!" });
    } else if (id === "buddy") ev({ text: "👯 " + N(s) + " made " + N(to) + " their Drinking Buddy: whatever " + N(s) + " drinks this reveal, they drink too" });
    else if (id === "chug") ev({ text: "⏱️ " + N(s) + " started a Chug Clock on " + N(to) + ": chug for 5 seconds!" });
    else ev({ sips: SIPS[id] || 0, text: it.icon + " " + N(s) + " sent " + N(to) + " " + it.name + ": " + it.text.replace("They ", "") });
    if (["sip", "gulp", "table", "finish", "shot", "bounty", "ban", "skim", "jinx", "chug", "called", "market", "wild", "buddy", "tally", "potato", "copycat", "faceoff"].includes(id)) state.stats[s].mean++;
    return { ok: true };
}

// a Heckler's free sips: give them out one or more at a time
function heckle(state, s, p) {
    if (state.phase !== "shop") return { error: "Heckling happens in the shop." };
    if (!state.out[s]) return { error: "Only knocked-out players heckle." };
    const to = p.to;
    const k = p.n === undefined ? 1 : p.n;
    if (!Number.isInteger(to) || to < 0 || to >= state.n || to === s) return { error: "Pick who drinks." };
    if (!Number.isInteger(k) || k < 1 || k > state.heckle[s]) return { error: state.heckle[s] ? "You have " + state.heckle[s] + " left." : "You've handed them all out." };
    state.heckle[s] -= k;
    let e = state.pend.find((x) => x.item === "heckle" && x.by === s && x.to === to);
    if (e) e.sips += k;
    else {
        pend(state, { by: s, to, item: "heckle", sips: k });
        e = state.pend[state.pend.length - 1];
    }
    e.text = "📣 Heckler " + N(s) + " makes " + N(to) + " drink " + e.sips;
    return { ok: true };
}

// chips for a knocked-out friend: 40 brings them back next round
function donate(state, s, p) {
    if (state.phase !== "shop") return { error: "Donations happen in the shop." };
    if (state.out[s]) return { error: "You're out yourself." };
    const to = p.to;
    const amt = p.amount;
    if (!Number.isInteger(to) || to < 0 || to >= state.n || !state.out[to]) return { error: "Pick someone who's out." };
    const need = BACK - state.pile[to];
    if (need <= 0) return { error: "They're already coming back." };
    if (!Number.isInteger(amt) || amt < 1) return { error: "Give at least 1 chip." };
    if (amt > need) return { error: "They only need " + need + " more." };
    if (amt > state.chips[s]) return { error: "You only have " + state.chips[s] + "." };
    state.chips[s] -= amt;
    state.pile[to] += amt;
    state.stats[s].donated += amt;
    feed(state, s, "💝 " + N(s) + " chipped in " + amt + " for " + N(to) + " (" + state.pile[to] + "/" + BACK + ")", "good");
    if (state.pile[to] >= BACK) shout(state, to, "🔄 " + BACK + " chips in the pot for " + N(to) + ": back in next round!", "good");
    return { ok: true };
}

// the live deals, for the phones and the TV
function dealsView(state) {
    const N0 = state.now;
    const prof = seats(state.n).map((s) => state.chips[s] - state.start[s]);
    return {
        potato: N0.potato.filter((x) => x.at !== null).map((x) => ({ by: x.by, at: x.at, jumps: x.jumps })),
        tally: N0.tally.map((x) => ({ by: x.by, to: x.to, n: x.n })),
        copycat: N0.copycat.map((x) => ({ by: x.by, to: x.to, chips: x.chips, sips: x.sips })),
        faceoff: N0.faceoff.map((x) => ({ by: x.by, to: x.to, a: prof[x.by], b: prof[x.to] })),
        parlay: N0.parlay.map((x) => ({ by: x.by, n: x.n, wins: state.wins[x.by] })),
        number: N0.number.map((x) => ({ by: x.by, n: x.n, hits: x.hits })),
        skim: N0.skim.map((x) => ({ by: x.by, to: x.to, got: x.got })),
        bounty: N0.bounty.map((x) => ({ by: x.by, to: x.to, down: prof[x.to] < 0 })),
        called: N0.called.map((x) => ({ by: x.by, to: x.to, down: prof[x.to] < 0 })),
    };
}

function pub(state, seat) {
    const resolving = state.phase === "resolve";
    const f = state.fin;
    return {
        phase: state.phase,
        round: state.round,
        final: state.final,
        cfg: state.cfg,
        endAt: state.endAt,
        open: state.open,
        hot: state.hot,
        hotUntil: state.hotUntil,
        hotBy: state.hotBy,
        hotNo: state.hotNo,
        tables: tablesView(state),
        chips: state.chips,
        owed: state.owed,
        out: state.out,
        pile: state.pile,
        at: state.at,
        busy: state.sess.map((x) => (x ? x.g : null)),
        last: state.last,
        paused: state.paused,
        feed: state.feed,
        shouts: state.shouts,
        banned: state.now.ban,
        jinxed: state.now.jinx,
        deals: state.phase === "play" ? dealsView(state) : null,
        room: state.room,
        tableMax: tableMax(Math.max(0, state.round)),
        high: HIGH,
        resolveDone: resolving ? state.resolveDone : null,
        jackpot: state.jackpot,
        market: state.now.market,
        magnet: state.now.magnet,
        shop: state.phase === "shop" ? { drinks: DRINKS, specials: seat >= 0 ? state.specials[seat] : [], sale: seat >= 0 ? state.sale[seat] : null, done: state.shopDone, heckle: state.heckle } : null,
        // shop buys stay secret until the reveal (you see your own; a spy sees everything)
        resolve: resolving ? state.resolved : seat >= 0 ? state.pend.filter((e) => e.g === 3 && (e.by === seat || (state.phase === "shop" && state.spies.includes(seat)))) : [],
        showAt: resolving ? state.showAt : null,
        showEnd: resolving ? state.showEnd : null,
        // Last Call: who has locked in is public, what they picked isn't (until the spin)
        fin: state.phase === "finale" ? { ...f, picks: f.step === "pick" ? Object.fromEntries(Object.keys(f.picks).map((k) => [k, +k === seat ? f.picks[k] : { locked: true }])) : f.picks } : null,
        stats: state.phase === "done" ? state.stats : null,
        items: ITEMS,
        meta: META,
        min: MIN,
        crashK: C.CRASH_K,
    };
}

module.exports = {
    id: "casino",
    name: "Last Call Casino",
    kind: "sim",
    quick: false,
    players: [1, 10],
    options: { rounds: ROUNDS, finale: [false, true] },
    init({ players = 2, options = {}, ctx }) {
        const n = players;
        const z = (v) => new Array(n).fill(v);
        const state = {
            n, phase: "play", round: -1, final: false, cfg: { ...CFG, rounds: ROUNDS.includes(options.rounds) ? options.rounds : CFG.rounds, finale: options.finale === true }, tick: 0, rid: 0, endAt: null, open: null, tables: {},
            hot: null, hotUntil: null, hotRoll: null, hotBy: null, hotNo: 0,
            chips: z(START), owed: z(0), out: z(false), pile: z(0), back: [], heckle: z(0), bought: seats(n).map(() => ({})), bulk: z(0), bulkNext: z(0),
            at: z(null), sess: z(null), last: z(null), paused: z(null), wins: z(0), losses: z(0),
            inv: seats(n).map(() => ({ dd: 0, mirror: 0 })), room: z("main"), resolveDone: [], spies: [], jackpot: JACKPOT_SEED,
            stats: seats(n).map(() => ({ played: 0, wagered: 0, best: 0, bestAt: null, spent: 0, bought: 0, mean: 0, donated: 0, back: 0, loans: 0 })),
            now: blank(), next: blank(), start: z(START), pend: [], pendNo: 0, resolved: [], showAt: null, showEnd: null, specials: [], sale: [], shopDone: [], fin: null,
            feed: [], shouts: [], feedNo: 0, lastNo: 0,
        };
        if (ctx) startRound(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state, seat);
        v.me = {
            hand: ownHand(state, seat),
            inv: state.inv[seat],
            lucky: state.now.lucky.includes(seat),
            insured: state.now.insure.includes(seat),
            xray: state.now.xray.includes(seat),
            horse: state.now.horse.includes(seat),
            double: state.now.double.includes(seat),
            jinxed: state.now.jinx.includes(seat),
            spy: state.phase === "shop" && state.spies.includes(seat),
            drinks: state.phase === "resolve" ? drinks(state, seat) : null,
            max: limits(state, seat).max,
            bought: state.bought[seat] || {},
            bulk: state.bulk[seat] || 0,
            bulkNext: state.bulkNext[seat] || 0,
            next: Object.keys(state.next).filter((k) => state.next[k].some((x) => x === seat || (x && x.by === seat))),
        };
        return v;
    },
    tv(state) {
        const v = pub(state, -1);
        v.hands = seats(state.n).map((s) => {
            const h = ownHand(state, s);
            return h && { ...h, peek: null };
        });
        return v;
    },
    move(state, s, p, ctx) {
        if (!p || typeof p !== "object") return { error: "Bad move." };
        const act = p.act;
        if (state.phase === "done") return { error: "The casino is closed." };
        if (act === "unpause") {
            const who = ctx.host && Number.isInteger(p.who) ? p.who : s;
            if (!state.paused[who]) return { ok: true, quiet: true };
            feed(state, who, N(who) + (state.paused[who] === "shot" ? " took the shot" : " finished their drink") + " 🍻", "info");
            state.paused[who] = null;
            return { ok: true };
        }
        if (act === "skip") {
            if (!ctx.host) return { error: "Only the host can hurry things along." };
            if (state.phase === "play") endPlay(state, ctx);
            else if (state.phase === "shop") startResolve(state, ctx);
            else if (state.phase === "resolve") endResolve(state, ctx);
            else if (state.phase === "finale") {
                if (state.fin.step === "pick") finaleSpin(state, ctx);
                else if (state.fin.step === "show") startResolve(state, ctx);
            }
            return { ok: true };
        }
        if (act === "block") {
            if (state.phase !== "resolve") return { error: "Nothing to block right now." };
            const e = state.resolved.find((x) => x.id === p.id);
            if (!e || e.to !== s || e.blocked || e.mirrored || e.trapped || e.note || e.all || !STOPPABLE.includes(e.item)) return { error: "You can't block that." };
            if (p.mirror) {
                if (state.inv[s].mirror < 1) return { error: "You need a Mirror." };
                if (e.by === s) return { error: "That one's from you." };
                state.inv[s].mirror--;
                e.mirrored = true;
                e.bouncer = s;
                e.to = e.by;
                feed(state, s, N(s) + " bounced it back to " + N(e.by) + " 🪞", "bad");
                return { ok: true };
            }
            if (state.inv[s].dd < 1) return { error: "You need a Designated Driver." };
            state.inv[s].dd--;
            e.blocked = true;
            feed(state, s, N(s) + " used a Designated Driver 🛡️", "info");
            return { ok: true };
        }
        if (act === "ready" && state.phase === "resolve") {
            if (ctx.now() < state.showEnd) return { error: "Watch the show first!" };
            state.resolveDone[s] = true;
            if (state.resolveDone.every(Boolean)) endResolve(state, ctx);
            return { ok: true };
        }
        if (act === "stake") {
            if (state.phase !== "finale" || state.fin.step !== "pick") return { error: "Last Call isn't taking bets." };
            if (!state.fin.who.includes(s)) return { error: "You're watching this one." };
            const c = state.chips[s];
            const amt = p.amount;
            if (!FINALE[p.pick] || p.pick === "bust") return { error: "Pick Safe, Risky or Jackpot." };
            if (!Number.isInteger(amt) || amt > c || (amt < finMin(c) && amt !== c)) return { error: "Put in at least " + finMin(c) + " (a quarter), up to all " + c + "." };
            state.fin.picks[s] = { amount: amt, pick: p.pick };
            if (state.fin.who.every((x) => state.fin.picks[x])) finaleSpin(state, ctx);
            return { ok: true };
        }
        if (act === "room") {
            if (state.phase !== "play") return { error: "Rooms open with the tables." };
            if (state.out[s]) return { error: "You're out. Heckle from the rail." };
            if (state.sess[s]) return { error: "Finish your hand first." };
            if (riding(state, s)) return { error: "Wait for your bet to finish." };
            if (p.room === "high") {
                if (state.chips[s] < HIGH.min) return { error: "The High Roller room needs " + HIGH.min + " chips to get in." };
                state.room[s] = "high";
                feed(state, s, N(s) + " walked into the High Roller room 💎", "good");
            } else state.room[s] = "main";
            return { ok: true };
        }
        if (state.paused[s]) return { error: state.paused[s] === "shot" ? "Take your shot first!" : "Finish your drink first!" };
        if (act === "buy") return buy(state, s, p, ctx);
        if (act === "heckle") return heckle(state, s, p);
        if (act === "donate") return donate(state, s, p);
        if (act === "ready") {
            if (state.phase !== "shop") return { ok: true, quiet: true };
            state.shopDone[s] = true;
            if (state.shopDone.every(Boolean)) startResolve(state, ctx);
            return { ok: true };
        }
        if (state.phase !== "play") return { error: "The tables are closed right now." };
        if (state.out[s]) return { error: "You're out." + (state.n > 1 ? " Someone can chip in " + BACK + " chips in the shop to bring you back." : "") };
        if (act === "sit") {
            const g = p.g;
            if (!state.open.includes(g)) return { error: "That table isn't open this round." };
            if (state.sess[s]) return { error: "Finish your hand first." };
            if (g === state.hot && banned(state, s)) return { error: "The bouncer won't let you near the Hot Table right now." };
            state.at[s] = g;
            syncHot(state);
            return { ok: true };
        }
        if (act === "leave") {
            if (state.sess[s]) return { error: "Finish your hand first." };
            state.at[s] = null;
            syncHot(state);
            return { ok: true };
        }
        if (act === "bet") {
            if (state.at[s] && state.at[s] === state.hot && banned(state, s)) return { error: "The bouncer won't let you bet at the Hot Table." };
            return bet(state, s, p, ctx);
        }
        if (act === "unbet") return unbet(state, s);
        if (act === "hand") return hand(state, s, p, ctx);
        if (act === "xray") return xray(state, s, ctx);
        return { error: "Bad move." };
    },
    result(state) {
        if (state.phase !== "done") return null;
        const worth = seats(state.n).map((s) => net(state, s));
        if (state.n === 1) return { winner: 0, places: [1], score: worth[0], text: worth[0] >= TARGET ? "Made it to " + TARGET + "! Closed with " + worth[0] + " chips" : "Closed with " + worth[0] + " chips. The target was " + TARGET };
        const best = Math.max(...worth);
        return ranked(worth, "high", "Richest at closing: " + best + " chips (after paying back loans)");
    },
    ITEMS, CFG, FINALE, BACK, CAP,
};
