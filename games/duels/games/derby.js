// Patchwork Derby: a championship of silly races. Everyone starts with a sad old nag and a few coins. Before each race, in
// the stable, you get ONE action: go shopping (buy what you can afford, each part replaces its slot , the old one goes to the barn), train a part, buy a
// whole new random creature, or rest for interest. Swapping barn parts on and selling them is free. Four runners race every
// time; empty lanes get stand-in rivals who rebuild to stay about as good as the players. Points every race, double in the
// final, most points wins the championship.
const { ranked, seats } = require("../rank");
const P = require("../derby/parts");
const R = require("../derby/race");
const RG = require("../derby/ragdoll");

const LANES = 4;
const COINS = 50;
const PRIZE = [30, 18, 10, 5];
const POINTS = [5, 3, 2, 1];
const NEW_HORSE = 45;
const REROLL = 5;
const BARN = 3;
const OFFERS = 4;
const MAX_TRAITS = 4;
const STABLE_MS = 75000;
const FIRST_MS = 100000;
const COUNT_MS = 3500;
const RESULTS_MS = 9000;
const RIVALS = ["Sir Gallops", "Wobbles McGee", "Doctor Hooves", "Pudding", "Kevin", "Thunder Toast", "Lady Neigh", "Big Lenny", "Soggy Biscuit", "Turbo Nana", "Professor Trot", "Meatball", "Captain Clip-Clop", "Noodle", "Duchess", "Gravy Train"];

function shuffle(rng, list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
function mulberry(a) { return function () { a |= 0; a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

const part = (state, rng, slot, id, lvl) => P.makePart(rng, slot, id, clamp(lvl, 0, 1), ++state.uid);
const nag = (state, rng, lvl) => Object.fromEntries(P.SLOTS.map((s) => [s, part(state, rng, s, s === "gear" || s === "shoes" ? "none" : "nag", lvl)]));
const randomId = (rng, slot) => (slot === "gear" || slot === "shoes") && rng() < 0.35 ? "none" : P.pick(rng, P.PARTS[slot]).id;
const randomBuild = (state, rng, lvl) => Object.fromEntries(P.SLOTS.map((s) => [s, part(state, rng, s, randomId(rng, s), lvl + (rng() - 0.5) * 0.4)]));
function bornTraits(rng, n, goodShare = 0.6) {
    const out = [];
    while (out.length < n) {
        const t = P.pick(rng, rng() < goodShare ? P.GOOD : P.BAD);
        if (!out.includes(t)) out.push(t);
    }
    return out;
}
// how far along the championship is, 0 to 1: the shop gets better as it goes
const progress = (state) => state.of > 1 ? state.race / (state.of - 1) : 1;

// a rough rating: average speed over a few fixed practice tracks, the same every time for the same creature
const PRACTICE = ["grand", "grand", "mud", "hill"].map((th, i) => R.makeTrack(mulberry(1000 + i), th));
function power(build, traits) {
    let sum = 0;
    PRACTICE.forEach((tr, i) => { const out = R.runRace(mulberry(77 + i), [{ build, traits }], tr); sum += tr.len / out.time[0]; });
    return sum / PRACTICE.length;
}

function makeOffer(state, rng) {
    const lvl = 0.2 + 0.55 * progress(state);
    const r = rng();
    if (r < 0.1) { const t = P.pick(rng, P.GOOD); return { kind: "lesson", trait: t, price: 18 + Math.floor(rng() * 10) }; }
    if (r < 0.16) return { kind: "cure", price: 12 + Math.floor(rng() * 6) };
    const slot = P.pick(rng, P.SLOTS);
    let id = P.pick(rng, P.PARTS[slot]).id;
    if (id === "nag" || id === "none") id = P.pick(rng, P.PARTS[slot]).id;
    const p = part(state, rng, slot, id, lvl + (rng() - 0.5) * 0.6);
    return { kind: "part", part: p, price: P.priceOf(p) };
}
function restock(state, rng, s) {
    state.offers[s] = Array.from({ length: OFFERS }, () => makeOffer(state, rng));
}

function startStable(state, ctx) {
    state.phase = "stable";
    state.track = R.makeTrack(ctx.rng, state.themes[state.race]);
    for (const s of seats(state.n)) { state.did[s] = null; state.ready[s] = false; state.rerolled[s] = false; restock(state, ctx.rng, s); }
    state.deadline = ctx.now() + (state.race === 0 ? FIRST_MS : STABLE_MS);
    const n = state.race;
    ctx.later(state.deadline - ctx.now(), () => { if (state.race === n && state.phase === "stable") startRace(state, ctx); });
}

// rivals swap one part at a time towards the players' average, so they change like the players do instead of popping in new
function tuneRivals(state, rng) {
    const players = state.runners.filter((r) => r.seat !== null);
    const target = players.reduce((a, r) => a + power(r.build, r.traits), 0) / players.length;
    for (const r of state.runners.filter((x) => x.seat === null)) {
        const aim = target * (0.92 + rng() * 0.24);
        let now = power(r.build, r.traits);
        for (let k = 0; k < 14 && Math.abs(now - aim) > aim * 0.05; k++) {
            const slot = P.pick(rng, P.SLOTS);
            const old = r.build[slot];
            const up = now < aim;
            const lvl = clamp(P.avgRoll(old) + (up ? 0.25 : -0.25) + (rng() - 0.5) * 0.2, 0, 1);
            r.build[slot] = part(state, rng, slot, rng() < 0.6 ? randomId(rng, slot) : old.id, lvl);
            const next = power(r.build, r.traits);
            if (Math.abs(next - aim) < Math.abs(now - aim)) now = next;
            else r.build[slot] = old;
        }
    }
}

function startRace(state, ctx) {
    tuneRivals(state, ctx.rng);
    const final = state.race === state.of - 1;
    const input = state.runners.map((r) => ({
        build: r.build, traits: r.traits, fav: r.fav, hate: r.hate, final,
        trained: r.seat !== null && state.did[r.seat] === "train", rested: r.seat !== null && state.did[r.seat] === "rest",
        grudge: state.lastWinner !== null && state.lastWinner !== state.runners.indexOf(r) ? state.lastWinner : undefined,
    }));
    // the race sim gives each runner's speeds and moods; the physics race runs on those, once, here, and every screen plays
    // back its recording, so the finish is whatever the legs managed
    const plan = R.runRace(ctx.rng, input, state.track).plan;
    const sim = RG.raceSim(state.runners.map((r) => Object.fromEntries(P.SLOTS.map((s) => [s, P.show(r.build[s])]))), plan, state.track);
    const out = { time: sim.time, finish: sim.finish, falls: sim.falls, knocks: sim.knocks, fps: sim.fps, frames: sim.rec.length, rec: pack(sim.rec), ev: plan.ev.concat(sim.ev).sort((a, b) => a.t - b.t) };
    state.phase = "race";
    state.startAt = ctx.now() + COUNT_MS;
    state.result = { track: state.track, out, ...score(state, out, final), names: state.runners.map((r) => r.name) };
    state.deadline = state.startAt + Math.round((sim.rec.length / sim.fps) * 1000) + 1500;
    const n = state.race;
    ctx.later(state.deadline - ctx.now(), () => { if (state.race === n && state.phase === "race") settle(state, ctx); });
}

// the recording, small enough to send: every frame, each runner's [x, y, tilt, front leg, back leg, neck, tail] as whole
// numbers (SCALES in the site's derby/RaceView.js undo them), in base64
const SCALES = [8, 8, 50, 4000, 4000, 100, 100];
function pack(rec) {
    const a = new Int16Array(rec.length * rec[0].length * 7);
    let k = 0;
    for (const f of rec) for (const p of f) for (let j = 0; j < 7; j++) a[k++] = clamp(Math.round(p[j] * SCALES[j]), -32767, 32767);
    return Buffer.from(a.buffer).toString("base64");
}

// prizes and points from a finish
function score(state, out, final) {
    const pay = state.runners.map(() => 0);
    const pts = state.runners.map(() => 0);
    out.finish.forEach((i, place) => {
        const r = state.runners[i];
        pts[i] = POINTS[place] * (final ? 2 : 1);
        let c = PRIZE[place];
        if (r.traits.includes("greedy")) c = Math.round(c * 1.2);
        if (r.traits.includes("crowd")) c += 4;
        if (r.traits.includes("drama")) c += 2 * out.falls[i];
        for (const s of ["tail", "gear"]) { const q = P.def(s, r.build[s].id).q; if (q === "showy") c += 4; }
        pay[i] = c;
    });
    return { pay, pts };
}

function settle(state, ctx) {
    const { out, pay, pts } = state.result;
    const last = out.finish[out.finish.length - 1];
    state.runners.forEach((r, i) => {
        r.points += pts[i];
        if (r.seat !== null) state.coins[r.seat] += pay[i];
        r.races++;
        const place = out.finish.indexOf(i);
        r.places.push(place + 1);
        if (place === 0) r.wins++;
        const add = (t) => { if (!r.traits.includes(t)) r.traits.push(t); };
        const drop = (t) => { r.traits = r.traits.filter((x) => x !== t); };
        if (place === 0) add("confident");
        if (i === last) drop("confident");
        if (out.falls[i] >= 3) add("shaken");
        if (r.races >= 5) add("veteran");
    });
    state.lastWinner = out.finish[0];
    state.history.push({ track: state.track.name, icon: state.track.icon, finish: out.finish, pts, pay });
    state.phase = "results";
    state.deadline = ctx.now() + RESULTS_MS;
    const n = state.race;
    ctx.later(RESULTS_MS, () => {
        if (state.race !== n || state.phase !== "results") return;
        state.race++;
        if (state.race >= state.of) state.phase = "done";
        else startStable(state, ctx);
    });
}

const runnerOf = (state, s) => state.runners.find((r) => r.seat === s);
const showRunner = (state, r) => ({
    name: r.name, seat: r.seat, points: r.points, wins: r.wins, places: r.places, fav: r.fav, hate: r.hate,
    build: Object.fromEntries(P.SLOTS.map((s) => [s, P.show(r.build[s])])),
    traits: r.traits.map((t) => ({ id: t, name: P.TRAITS[t].name, good: !!P.TRAITS[t].good, text: P.TRAITS[t].text })),
});
const showOffer = (o) => (o.kind === "part" ? { kind: "part", part: P.show(o.part), price: o.price } : o.kind === "lesson" ? { kind: "lesson", trait: o.trait, name: P.TRAITS[o.trait].name, text: P.TRAITS[o.trait].text, price: o.price } : { kind: "cure", price: o.price });

function pub(state) {
    const v = {
        phase: state.phase, race: state.race, of: state.of, deadline: state.deadline, startAt: state.startAt || null,
        track: state.track ? { theme: state.track.theme, name: state.track.name, icon: state.track.icon, len: state.track.len, segs: state.track.segs, hurdles: state.track.hurdles } : null,
        final: state.race === state.of - 1,
        runners: state.runners.map((r) => showRunner(state, r)),
        coins: state.coins,
        ready: state.ready,
        did: state.did,
        history: state.history,
        prize: PRIZE, points: POINTS,
    };
    // the race only goes out once it has started, so nobody sees the result coming in the stable
    if ((state.phase === "race" || state.phase === "results" || state.phase === "done") && state.result) {
        const { out, pay, pts } = state.result;
        v.run = { ...out, pay, pts };
    }
    return v;
}

const ok = { ok: true };
function act(state, s, p, ctx) {
    const r = runnerOf(state, s);
    const coins = state.coins[s];
    const offers = state.offers[s];
    const barn = state.barn[s];
    if (p.act === "ready") { if (barn.length > BARN) return { error: "The barn is full: sell a part first." }; state.ready[s] = true; if (state.ready.every((x, i) => x || (ctx.online && !ctx.online[i]))) startRace(state, ctx); return ok; }
    if (p.act === "unready") { state.ready[s] = false; return ok; }
    if (p.act === "equip") {
        const k = barn.findIndex((b) => b.uid === p.uid);
        if (k < 0) return { error: "That part isn't in your barn." };
        const b = barn[k];
        barn[k] = r.build[b.slot];
        r.build[b.slot] = b;
        return ok;
    }
    if (p.act === "sell") {
        const k = barn.findIndex((b) => b.uid === p.uid);
        if (k < 0) return { error: "That part isn't in your barn." };
        state.coins[s] += Math.max(1, Math.round(P.priceOf(barn[k]) * 0.4));
        barn.splice(k, 1);
        return ok;
    }
    if (p.act === "reroll") {
        if (state.did[s] && state.did[s] !== "buy") return { error: "You've already used your action." };
        if (state.rerolled[s]) return { error: "One reroll per visit." };
        if (coins < REROLL) return { error: "A reroll costs " + REROLL + " coins." };
        state.coins[s] -= REROLL;
        state.rerolled[s] = true;
        restock(state, ctx.rng, s);
        return ok;
    }
    // the one action of the visit (shopping counts as one, however many you buy)
    if (state.did[s] && !(state.did[s] === "buy" && p.act === "buy")) return { error: "You've already used your action this visit." };
    if (p.act === "buy") {
        const o = offers[p.offer];
        if (!Number.isInteger(p.offer) || !o || o.sold) return { error: "That's not on offer." };
        if (coins < o.price) return { error: "That costs " + o.price + " coins." };
        if (o.kind === "lesson") {
            if (r.traits.includes(o.trait)) return { error: "It already has that trait." };
            if (r.traits.length >= MAX_TRAITS + 2) return { error: "It can't learn any more." };
            r.traits.push(o.trait);
        } else if (o.kind === "cure") {
            const bad = r.traits.filter((t) => !P.TRAITS[t].good);
            if (!bad.length) return { error: "Nothing to cure: no bad traits." };
            const t = typeof p.trait === "string" && bad.includes(p.trait) ? p.trait : bad[0];
            r.traits = r.traits.filter((x) => x !== t);
        } else {
            const np = o.part;
            barn.push(r.build[np.slot]);
            r.build[np.slot] = np;
            // an empty slot ("none") isn't worth keeping
            if (["none"].includes(barn[barn.length - 1].id)) barn.pop();
        }
        state.coins[s] -= o.price;
        o.sold = true;
        state.did[s] = "buy";
        return ok;
    }
    if (p.act === "train") {
        if (!P.SLOTS.includes(p.slot)) return { error: "Train which part?" };
        if (r.build[p.slot].id === "none") return { error: "Nothing there to train." };
        P.train(r.build[p.slot]);
        r.traits = r.traits.filter((t) => t !== "shaken");
        state.did[s] = "train";
        return ok;
    }
    if (p.act === "newhorse") {
        if (coins < NEW_HORSE) return { error: "A new creature costs " + NEW_HORSE + " coins." };
        state.coins[s] -= NEW_HORSE;
        r.build = randomBuild(state, ctx.rng, 0.25 + 0.5 * progress(state));
        r.traits = bornTraits(ctx.rng, ctx.rng() < 0.4 ? 3 : 2, 0.6);
        r.fav = P.pick(ctx.rng, R.KINDS);
        r.hate = P.pick(ctx.rng, R.KINDS.filter((k) => k !== r.fav));
        state.did[s] = "newhorse";
        return ok;
    }
    if (p.act === "rest") {
        const gain = 5 + Math.floor(coins * 0.15);
        state.coins[s] += gain;
        state.did[s] = "rest";
        return ok;
    }
    return { error: "Bad move." };
}

module.exports = {
    id: "derby",
    name: "Patchwork Derby",
    kind: "sim",
    quick: false,
    players: [1, 4],
    options: {
        races: { label: "Races", values: [4, 6, 8], def: 8, icon: "🏁", say: "The last race is the Grand Prix, worth double points" },
    },
    init({ rng, ctx, options = {}, players = 2 }) {
        const of = options.races || 8;
        const themes = shuffle(rng, R.KINDS).concat(shuffle(rng, R.KINDS)).slice(0, of - 1).concat(["grand"]);
        const state = { n: players, of, race: 0, themes, uid: 0, phase: "stable", track: null, coins: new Array(players).fill(COINS), offers: [], barn: seats(players).map(() => []), did: new Array(players).fill(null), ready: new Array(players).fill(false), rerolled: new Array(players).fill(false), runners: [], history: [], lastWinner: null, result: null, deadline: 0, startAt: 0 };
        const names = shuffle(rng, RIVALS);
        for (let i = 0; i < LANES; i++) {
            const seat = i < players ? i : null;
            const fav = P.pick(rng, R.KINDS);
            state.runners.push({ name: seat === null ? names[i] : null, seat, build: nag(state, rng, 0.15 + rng() * 0.2), traits: seat === null ? bornTraits(rng, 2, 0.5) : [P.pick(rng, P.BAD), P.pick(rng, P.GOOD)], fav, hate: P.pick(rng, R.KINDS.filter((k) => k !== fav)), points: 0, wins: 0, races: 0, places: [] });
        }
        startStable(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.me = { offers: (state.offers[seat] || []).map((o) => ({ ...showOffer(o), sold: !!o.sold })), barn: state.barn[seat].map(P.show), did: state.did[seat], ready: state.ready[seat], rerolled: state.rerolled[seat], reroll: REROLL, newHorse: NEW_HORSE, barnMax: BARN };
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (state.phase !== "stable") return { error: "Wait for the stable." };
        if (!p || typeof p !== "object" || typeof p.act !== "string") return { error: "Bad move." };
        // the host can start the race once they are set, without waiting on anyone else (a phone gone to sleep, say)
        if (p.act === "go") { if (!ctx.host) return { error: "Only the host can start the race." }; startRace(state, ctx); return ok; }
        if (state.ready[seat] && p.act !== "unready") return { error: "You're ready: tap Not ready to change things." };
        return act(state, seat, p, ctx);
    },
    result(state) {
        if (state.phase !== "done") return null;
        const all = seats(state.n);
        const rs = all.map((s) => runnerOf(state, s));
        const champ = state.runners.slice().sort((a, b) => b.points - a.points)[0];
        return ranked(rs.map((r, s) => r.points * 10000 + r.wins * 100 + Math.min(99, state.coins[s])), "high", (champ.seat === null ? "A rival took the cup" : "Champion") + " with " + champ.points + " points over " + state.of + " races");
    },
    power,
};
