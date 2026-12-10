// Lifeboat: everyone's adrift in one leaky boat, trying to reach the shore (or get spotted) before the boat sinks.
// Each day the TV flips an event (storm, shark, leak, crate, island, fog, ship, rain), then everyone secretly plays
// one card: Row, Bail, Fish, Signal, Hoard or Push. The cards are shown shuffled, so nobody knows who played what.
// Any Push starts a vote to throw someone overboard. Public roles: the Captain breaks tied votes, the Doctor can save
// one person once, the Lookout sees tomorrow's event. Hidden roles: the Stowaway wins if the boat sinks, and the
// Smuggler wants 3 hoarded supplies by the time you're saved. Overboard players become seagulls and still play.
// Crates hand out items (life jacket, flare, oar, ukulele), and everyone has a little personal goal for a bonus.
const { seats, ranked } = require("../rank");
const CARDS = ["row", "bail", "fish", "signal", "hoard", "push"];
const GULL = ["spot", "steal"];
const EVENTS = {
    calm: { name: "Calm seas", icon: "☀️", say: "Nothing happens. Enjoy it while it lasts." },
    storm: { name: "Storm", icon: "⛈️", say: "The hull takes 2 damage, but you catch 2 water." },
    shark: { name: "Shark", icon: "🦈", say: "The hull takes 1 damage, and fishing catches nothing today." },
    leak: { name: "Leak", icon: "💧", say: "The hull takes 1 damage today and 1 more tomorrow." },
    crate: { name: "Supply crate", icon: "📦", say: "1 food, and someone finds an item inside." },
    island: { name: "Island", icon: "🏝️", say: "Rowing counts double today, and you grab 2 food." },
    fog: { name: "Fog", icon: "☁️", say: "Signals do nothing today, and rowing loses 1." },
    ship: { name: "Ship on the horizon", icon: "🚢", say: "Signals are three times as likely to get you rescued today." },
    rain: { name: "Rain", icon: "🌧️", say: "You catch 3 water." },
};
const DECK = ["calm", "storm", "storm", "shark", "leak", "leak", "crate", "crate", "island", "fog", "ship", "rain", "rain"];
const ITEMS = {
    jacket: { name: "Life jacket", icon: "🛟", say: "Survive being thrown overboard once." },
    flare: { name: "Flare", icon: "🔥", say: "Your Signal counts double." },
    oar: { name: "Oar", icon: "🛶", say: "Your Row counts double." },
    uke: { name: "Ukulele", icon: "🎸", say: "Play it instead of a card: everyone cheers up and nobody can Push today." },
};
const ROLES = {
    captain: { name: "Captain", icon: "🎖️", say: "Your vote breaks ties.", open: true },
    doctor: { name: "Doctor", icon: "🏥", say: "Once per voyage, save someone who's voted overboard.", open: true },
    lookout: { name: "Lookout", icon: "🔭", say: "You see tomorrow's event before anyone else.", open: true },
    sailor: { name: "Sailor", icon: "🧭", say: "Get everyone home.", open: true },
    stowaway: { name: "Stowaway", icon: "🕳️", say: "Secret: you win if the boat sinks or never makes it. Look helpful.", open: false },
    smuggler: { name: "Smuggler", icon: "💰", say: "Secret: hoard 3 supplies before you're saved for a big bonus.", open: false },
};
const GOALS = {
    nopush: "Never play Push", signal: "Play Signal 3 times", bail: "Play Bail 3 times", row: "Play Row 4 times", hull: "Get saved with the hull at 4 or more",
    allhome: "Get saved with nobody overboard", fish: "Play Fish 3 times", gull: "Get saved even if you end up a seagull",
};
const DAYS = 14, START = { hull: 8, food: 5, water: 5 };
// the shore is further and each signal counts for less with a bigger crew; a heavier boat wears down faster
const shoreFor = (n) => Math.round(6 + 2 * n), signalFor = (n) => 0.25 / n;
const PTS = { saved: 5, gull: 2, stowaway: 7, smuggler: 4, goal: 2 }, HOARD = 3;
const MS = { event: 6000, play: 40000, vote: 30000, reveal: 9000, end: 12000 };

const shuffle = (rng, a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const aboard = (st) => seats(st.n).filter((s) => st.on[s]);
const has = (st, s, it) => st.items[s].includes(it);
const take = (st, s, it) => { const i = st.items[s].indexOf(it); if (i >= 0) st.items[s].splice(i, 1); };

function startVoyage(state, ctx) {
    state.voyage++;
    const n = state.n, rng = ctx.rng;
    const deck = ["captain", "doctor", "lookout"].concat(n >= 4 ? ["stowaway"] : [], n >= 5 ? ["smuggler"] : []);
    while (deck.length < n) deck.push("sailor");
    state.role = shuffle(rng, deck.slice(0, n));
    if (n < 4 && rng() < 0.5) state.role[Math.floor(rng() * n)] = "stowaway"; // small boats might still have a stowaway
    const goals = shuffle(rng, Object.keys(GOALS));
    state.goal = seats(n).map((s) => goals[s % goals.length]);
    Object.assign(state, { ...START, shore: shoreFor(n), dist: 0, day: 0, on: seats(n).map(() => true), items: seats(n).map(() => []), stash: seats(n).map(() => 0), played: seats(n).map(() => ({})), saveUsed: false, leak: 0, end: null, log: [] });
    state.deck = shuffle(rng, DECK);
    state.next = state.deck.pop();
    newDay(state, ctx);
}

function newDay(state, ctx) {
    state.day++;
    if (!state.deck.length) state.deck = shuffle(ctx.rng, DECK);
    state.event = state.next;
    state.next = state.deck.pop();
    state.cards = seats(state.n).map(() => null);
    state.noms = seats(state.n).map(() => null);
    state.votes = seats(state.n).map(() => null);
    state.save = false;
    state.target = -1;
    state.today = null;
    state.phase = "event";
    state.deadline = ctx.now() + MS.event;
    const d = state.day + ":" + state.voyage;
    state.dkey = d;
    ctx.later(MS.event, () => { if (state.dkey === d && state.phase === "event") { state.phase = "play"; state.deadline = ctx.now() + MS.play; ctx.later(MS.play, () => { if (state.dkey === d && state.phase === "play") afterPlay(state, ctx); }); } });
}

// everyone who hasn't played gets a default card
function afterPlay(state, ctx) {
    seats(state.n).forEach((s) => { if (state.cards[s] === null) state.cards[s] = state.on[s] ? "row" : "spot"; });
    const uke = state.cards.some((c) => c === "uke");
    const pushers = seats(state.n).filter((s) => state.cards[s] === "push" && state.noms[s] !== null && state.on[state.noms[s]]);
    if (pushers.length && !uke) {
        // the most-nominated person faces the vote (ties: the earliest seat among them, so it's not random)
        const count = {};
        pushers.forEach((s) => (count[state.noms[s]] = (count[state.noms[s]] || 0) + 1));
        const top = Math.max(...Object.values(count));
        state.target = +Object.keys(count).filter((t) => count[t] === top).sort((a, b) => a - b)[0];
        state.phase = "vote";
        state.deadline = ctx.now() + MS.vote;
        const d = state.dkey;
        ctx.later(MS.vote, () => { if (state.dkey === d && state.phase === "vote") resolve(state, ctx); });
        return;
    }
    resolve(state, ctx);
}

function resolve(state, ctx) {
    const st = state, ev = st.event, rng = ctx.rng;
    const t = { rows: 0, bail: 0, fish: 0, signal: 0, hoard: 0, push: 0, spot: 0, steal: 0, uke: 0, rescueChance: 0, overboard: -1, saved: null, item: null, starve: false, vote: null };
    // the vote
    if (st.phase === "vote" && st.target >= 0) {
        const voters = aboard(st).filter((s) => s !== st.target);
        let yes = voters.filter((s) => st.votes[s] === true).length, no = voters.filter((s) => st.votes[s] !== true).length;
        const cap = st.role.indexOf("captain");
        if (yes === no && cap >= 0 && st.on[cap] && cap !== st.target) { if (st.votes[cap] === true) yes++; else no++; }
        t.vote = { target: st.target, yes, no };
        if (yes > no) {
            const doc = st.role.indexOf("doctor");
            if (st.save && doc >= 0 && st.on[doc] && !st.saveUsed && doc !== st.target) { st.saveUsed = true; t.saved = "doctor"; }
            else if (has(st, st.target, "jacket")) { take(st, st.target, "jacket"); t.saved = "jacket"; }
            else { st.on[st.target] = false; t.overboard = st.target; }
        }
    }
    // the cards
    seats(st.n).forEach((s) => {
        const c = st.cards[s];
        if (st.on[s] || t.overboard === s) st.played[s][c] = (st.played[s][c] || 0) + 1;
        if (c === "row") t.rows += has(st, s, "oar") ? 2 : 1;
        else if (c === "signal") t.signal += has(st, s, "flare") ? 2 : 1;
        else if (c === "hoard") { if (st.food > 0) { st.food--; st.stash[s]++; } t.hoard++; }
        else if (c in t) t[c]++;
        if (c === "uke") take(st, s, "uke");
    });
    let row = t.rows * (ev === "island" ? 2 : 1) - (ev === "fog" ? 1 : 0);
    st.dist = Math.max(0, st.dist + row);
    t.rowed = Math.max(0, row);
    st.hull = Math.min(10, st.hull + t.bail);
    st.food += (ev === "shark" ? 0 : t.fish) + t.spot - t.steal;
    if (ev === "storm") { st.hull -= 2; st.water += 2; }
    if (ev === "shark") st.hull -= 1;
    if (ev === "leak") { st.hull -= 1; st.leak = 1; } else if (st.leak) { st.hull -= 1; st.leak = 0; }
    if (ev === "crate") {
        st.food += 1;
        const who = aboard(st), it = shuffle(rng, Object.keys(ITEMS))[0];
        if (who.length) { const s = who[Math.floor(rng() * who.length)]; st.items[s].push(it); t.item = { s, it }; }
    }
    if (ev === "island") st.food += 2;
    if (ev === "rain") st.water += 3;
    // eating and drinking: 1 of each for every 3 people aboard; running out weakens everyone and the hull suffers
    if (aboard(st).length >= 6 || st.day % 2 === 0) st.hull -= 1;
    const eat = Math.ceil(aboard(st).length / 3);
    st.food -= eat; st.water -= eat;
    if (st.food < 0 || st.water < 0) { t.starve = true; st.hull -= 1; st.food = Math.max(0, st.food); st.water = Math.max(0, st.water); }
    st.food = Math.min(12, st.food); st.water = Math.min(12, st.water);
    // rescue?
    t.rescueChance = ev === "fog" ? 0 : Math.min(0.9, t.signal * signalFor(st.n) * (ev === "ship" ? 3 : 1));
    const rescued = rng() < t.rescueChance;
    st.today = t;
    st.log.push({ day: st.day, event: ev, t });
    if (st.hull <= 0) end(st, ctx, "sank");
    else if (st.dist >= st.shore) end(st, ctx, "shore");
    else if (rescued) end(st, ctx, "rescued");
    else if (st.day >= DAYS) end(st, ctx, "lost");
    else if (!aboard(st).length) end(st, ctx, "lost");
    else {
        st.phase = "reveal";
        st.deadline = ctx.now() + MS.reveal;
        const d = st.dkey;
        ctx.later(MS.reveal, () => { if (st.dkey === d && st.phase === "reveal") newDay(st, ctx); });
    }
}

function goalMet(st, s, saved) {
    const p = st.played[s], g = st.goal[s];
    if (g === "nopush") return !p.push;
    if (g === "signal") return (p.signal || 0) >= 3;
    if (g === "bail") return (p.bail || 0) >= 3;
    if (g === "row") return (p.row || 0) >= 4;
    if (g === "fish") return (p.fish || 0) >= 3;
    if (g === "hull") return saved && st.hull >= 4;
    if (g === "allhome") return saved && st.on.every(Boolean);
    if (g === "gull") return saved;
    return false;
}

function end(st, ctx, how) {
    const saved = how === "shore" || how === "rescued";
    const pts = seats(st.n).map(() => 0), why = seats(st.n).map(() => []);
    seats(st.n).forEach((s) => {
        const r = st.role[s];
        if (r === "stowaway") { if (!saved) { pts[s] += PTS.stowaway; why[s].push("the boat didn't make it"); } }
        else if (saved) { pts[s] += st.on[s] ? PTS.saved : PTS.gull; why[s].push(st.on[s] ? "saved" : "saved as a seagull"); }
        if (r === "smuggler" && saved && st.stash[s] >= HOARD) { pts[s] += PTS.smuggler; why[s].push("smuggled " + st.stash[s] + " supplies"); }
        if (r !== "stowaway" && goalMet(st, s, saved)) { pts[s] += PTS.goal; why[s].push("goal: " + GOALS[st.goal[s]]); }
    });
    pts.forEach((p, s) => (st.score[s] += p));
    st.end = { how, pts, why, role: st.role.slice(), goal: st.goal.slice(), stash: st.stash.slice() };
    st.history.push({ voyage: st.voyage, how, days: st.day, pts });
    st.phase = "end";
    st.deadline = ctx.now() + MS.end;
    const v = st.voyage;
    ctx.later(MS.end, () => { if (st.voyage === v && st.phase === "end") { if (st.voyage >= st.voyages) st.phase = "done"; else startVoyage(st, ctx); } });
}

function pub(st) {
    const v = {
        phase: st.phase, voyage: st.voyage, voyages: st.voyages, day: st.day, days: DAYS, shore: st.shore, deadline: st.deadline, hull: st.hull, food: st.food, water: st.water, dist: st.dist,
        on: st.on, items: st.items, event: st.event, events: EVENTS, itemInfo: ITEMS, roles: ROLES, goals: GOALS, score: st.score, history: st.history, saveUsed: st.saveUsed,
        open: st.role.map((r) => (ROLES[r].open ? r : "sailor")), played: st.cards.map((c) => c !== null),
    };
    if (st.phase === "vote") { v.target = st.target; v.voted = st.votes.map((x) => x !== null); }
    if (st.phase === "reveal" || st.phase === "end" || (st.phase === "vote")) {
        // cards are shown as a shuffled pile: counts only, never who played what
        if (st.phase !== "vote") {
            const pile = {};
            st.cards.forEach((c) => { if (c) pile[c] = (pile[c] || 0) + 1; });
            v.pile = pile;
            v.today = st.today;
        }
    }
    if (st.phase === "end" || st.phase === "done") v.end = st.end;
    return v;
}

module.exports = {
    id: "lifeboat",
    name: "Lifeboat",
    kind: "sim",
    quick: false,
    players: [3, 8],
    options: {
        voyages: { label: "Voyages", values: [1, 2, 3], def: 2, icon: "🛶", say: "How many times you set sail (new roles each time)" },
    },
    CARDS, EVENTS, ITEMS, ROLES,
    init({ rng, ctx, options = {}, players = 4 }) {
        const n = Math.max(3, players);
        const state = { n, voyage: 0, voyages: options.voyages || 2, score: new Array(n).fill(0), history: [] };
        startVoyage(state, ctx);
        return state;
    },
    view(st, seat) {
        const v = pub(st);
        v.me = { seat, role: st.role[seat], goal: st.goal[seat], stash: st.stash[seat], card: st.cards[seat], nom: st.noms[seat] };
        if (st.role[seat] === "lookout" && st.on[seat]) v.me.next = st.next;
        if (st.phase === "vote") v.me.vote = st.votes[seat];
        if (st.role[seat] === "doctor" && st.phase === "vote") v.me.save = st.save;
        return v;
    },
    tv(st) {
        return pub(st);
    },
    move(st, seat, p, ctx) {
        if (!p || typeof p !== "object") return { error: "Bad move." };
        if (st.phase === "play") {
            if (p.act !== "card") return { error: "Play a card." };
            const ok = st.on[seat] ? CARDS.concat(has(st, seat, "uke") ? ["uke"] : []) : GULL;
            if (!ok.includes(p.c)) return { error: "You can't play that." };
            if (p.c === "push") {
                if (!Number.isInteger(p.t) || p.t < 0 || p.t >= st.n || p.t === seat || !st.on[p.t]) return { error: "Pick who to push." };
                st.noms[seat] = p.t;
            } else st.noms[seat] = null;
            st.cards[seat] = p.c;
            if (seats(st.n).every((s) => st.cards[s] !== null)) afterPlay(st, ctx);
            return { ok: true };
        }
        if (st.phase === "vote") {
            if (!st.on[seat] || seat === st.target) return { error: "You can't vote on this one." };
            if (p.act === "save") { if (st.role[seat] !== "doctor" || st.saveUsed) return { error: "You can't save." }; st.save = !!p.on; return { ok: true }; }
            if (p.act !== "vote" || typeof p.yes !== "boolean") return { error: "Vote yes or no." };
            st.votes[seat] = p.yes;
            if (aboard(st).filter((s) => s !== st.target).every((s) => st.votes[s] !== null)) resolve(st, ctx);
            return { ok: true };
        }
        return { error: "Watch the TV." };
    },
    result(st) {
        if (st.phase !== "done") return null;
        return ranked(st.score, "high", "Top score: " + Math.max(...st.score));
    },
};
