// Critter Island: a survival sim for the TV. Everyone picks a species and drops a home on one shared island, all at
// once. The critters have minds of their own: by day they wander at random, bump into bushes and carry berries home,
// stumble over coins, wander into rival camps and pinch from their stash, and walk into predators let loose from the
// dens. You only change the world: each morning you spend coins (and berries) on bushes, walls, traps and home
// upgrades, and once a day you can ring your bell or lay a lure. At night everyone walks home, eats, and maybe breeds:
// the more berries in the pantry (and a fire going), the better the odds, as long as the den has room.
// Lose every critter and you're out. After 12 days the biggest colony wins, unless one outlasts the rest first.
const { seats } = require("../rank");
const DAYS = 12;
const PICK_MS = 40000; // every timer is a backstop: each step moves on as soon as everyone is ready
const HOME_MS = 40000;
const BUILD_MS = 75000;
const NIGHT_MS = 15000;
const TICK = 500;
const DAY_TICKS = 60;
const DUSK_TICKS = 10;
const CALL_TICKS = 20; // the bell or a lure lasts 10 seconds
const W = 30;
const H = 18;
const HOME_R = 1.2;
const SNIFF = 2;
const PEN = 1.4; // a fence's reach around its bush
const SAFE = 6; // ticks a critter can't be hurt after a hit (3 seconds)
const PAY = 3; // everyone's coins each morning
const BEHIND = 2; // and the smallest colony's extra
const WALL_HP = 4;
const PANTRY = 25;
const PANTRY_UP = 10;
const THINGS = 15; // fences, traps and the like each player can have out at once
// every limit grows with the island's crowd but stays put, so even 8 players stay smooth
// every colony starts small: 3 grown-ups and a baby (a bunny baby forages straight away, like any bunny baby)
const START = 3;
const denBase = (n) => (n >= 7 ? 9 : n >= 5 ? 10 : 12);
const denUp = (n) => (n >= 7 ? 3 : 4);
const bushCap = (n) => 8 + 5 * n;
const berryCap = (n) => 10 + 2 * n;
const lootCap = 12;
const denCount = (n) => Math.max(2, Math.ceil(n / 2) + 1);
const DEN_TOP = 3;
// 4, 6, 9, 13, 18…: every step costs a little more than the last
const ramp = (base, k) => base + (k * (k + 3)) / 2;

const SPECIES = {
    bunny: { icon: "🐰", name: "Bunnies", perk: "Breed easily: +20% baby chance, and babies forage straight away" },
    turtle: { icon: "🐢", name: "Turtles", perk: "3 hit points instead of 2, but they walk a bit slower" },
    squirrel: { icon: "🐿️", name: "Squirrels", perk: "Carry 3 berries at once instead of 2" },
    mouse: { icon: "🐭", name: "Mice", perk: "Eat less: 1 mouse in every 7 eats free" },
    hedgehog: { icon: "🦔", name: "Hedgehogs", perk: "Thorns don't hurt them; predators that bite them die half the time" },
    fox: { icon: "🦊", name: "Foxes", perk: "3 times in 4, a predator that touches them dies instead" },
    lizard: { icon: "🦎", name: "Lizards", perk: "Heatwaves, wildfire and thorn bushes can't hurt them" },
    frog: { icon: "🐸", name: "Frogs", perk: "Swim through ponds and floods, fishing out berries as they go; floods leave their stash alone" },
    raccoon: { icon: "🦝", name: "Raccoons", perk: "Find shiny things: +3 extra coins every morning" },
    skunk: { icon: "🦨", name: "Skunks", perk: "Stink: rivals can't pinch from their camp, and their pantry holds 10 more" },
    beaver: { icon: "🦫", name: "Beavers", perk: "Fences cost 1 less and take twice the knocks" },
};
// place is the kind of spot it needs: "spot" anywhere sensible, "bush" a bush to fence in, none = at home
const SHOP = {
    seed: { icon: "🌱", name: "Berry bush", coins: 3, place: "spot", text: "Plant a bush. It fruits tomorrow (6 berries) and regrows 3 every night. Anyone's critters can pick it." },
    thorn: { icon: "🌵", name: "Thorn bush", coins: 2, place: "spot", text: "Fruits straight away and regrows 4 a night, but every pick costs that critter 1 hit point. Yours too." },
    winterberry: { icon: "🎄", name: "Winterberry bush", coins: 4, place: "spot", text: "Fruits tomorrow and keeps regrowing through winter and heatwaves." },
    tree: { icon: "🍎", name: "Fruit tree", coins: 5, place: "spot", text: "Takes 3 days to grow, then drops 3 berries on the ground around it every night." },
    fence: { icon: "🧱", name: "Fence", coins: 3, place: "bush", text: "Fence in a bush: only your critters can get in to pick it, and predators can't reach them there. Predators knock it down after 4 bumps." },
    spikes: { icon: "🗡️", name: "Spike strip", coins: 3, place: "spot", text: "Predators that step on it die. Breaks after 3. Your critters walk over it safely." },
    tower: { icon: "🏹", name: "Watchtower", coins: 4, place: "spot", text: "Shoots every second at a predator within 3 squares: 30% of shots kill. Lasts all game." },
    scarecrow: { icon: "🎃", name: "Scarecrow", coins: 2, place: "spot", text: "Predators that wander near it turn round and go the other way." },
    hive: { icon: "🐝", name: "Beehive", coins: 5, place: "spot", text: "A critter that bumps it grabs honey (2 berries) but may get stung for 1 hit point." },
    herb: { icon: "🌿", name: "Healing herb", coins: 3, place: "spot", text: "A hurt critter that bumps it heals 1 hit point. Regrows 2 days after it's used." },
    tunnel: { icon: "🕳️", name: "Bolt hole", coins: 3, place: "spot", text: "A burrow linked to your home. Your critters carrying berries that fall in pop out at home and drop them off." },
    snare: { icon: "🪤", name: "Hidden snare", coins: 1, place: "spot", text: "Only you can see it. Whoever walks in is stuck: a teammate bumping into them sets them free, otherwise they starve the next night. Catches predators too." },
    fire: { icon: "🔥", name: "Campfire", coins: 2, food: 1, text: "Lit at your home for 2 nights: +20% baby chance." },
    den: { icon: "🛏️", name: "Bigger den", coins: 4, home: true, text: "Room for # more critters. Babies only arrive while there's room. Costs more each time." },
    pantry: { icon: "🧺", name: "Bigger pantry", coins: 3, home: true, text: "Holds 10 more berries. Anything over goes bad at night. Costs more each time." },
    store: { icon: "🔒", name: "Pantry lock", coins: 4, home: true, once: true, text: "Rival critters that wander into your camp can't pinch berries any more." },
    nest: { icon: "🧶", name: "Wool nest", coins: 4, home: true, once: true, text: "Your critters stay warm: cold snaps don't make them eat more, and in winter they get +20% baby chance." },
};
const HOME = ["den", "pantry", "store", "nest"];
// every shop has these and the home upgrades; the rest is 4 random picks per player, rolled fresh each morning
const FIXED = ["seed", "fence", "fire"];
const price = (state, s, k) => (k === "den" || k === "pantry" ? ramp(SHOP[k].coins, state.up[s][k]) : SHOP[k].coins - (perk(state, s, "beaver") && k === "fence" ? 1 : 0));
const WEATHER = {
    sunny: { icon: "☀️", name: "Sunny", text: "A normal day." },
    rain: { icon: "🌧️", name: "Rain", text: "Everyone moves a bit slower. Bushes regrow double tonight." },
    wind: { icon: "🌬️", name: "Windy", text: "Critters and predators get blown one way across the island." },
    heat: { icon: "🥵", name: "Heatwave", text: "Bushes don't regrow tonight. Lizards don't care." },
    cold: { icon: "🥶", name: "Cold snap", text: "Everyone eats double tonight." },
    winter: { icon: "❄️", name: "Winter", text: "The last 3 days: bushes only regrow 1 a night (winterberries as normal). Stock up!" },
    rainbow: { icon: "🌈", name: "Rainbow", text: "Extra coins and gems lie around the island." },
};
const DISASTERS = {
    lightning: { icon: "⛈️", name: "Lightning", text: "Strikes all day. Anyone close takes a hit." },
    wildfire: { icon: "🔥", name: "Wildfire", text: "Part of the island burns: bushes, walls and anything standing in it." },
    flood: { icon: "🌊", name: "Flood", text: "The shore is underwater all day. Homes near the shore lose half their berries." },
    quake: { icon: "🫨", name: "Earthquake", text: "Knocks down half the fences and shuffles the rocks." },
    locusts: { icon: "🦗", name: "Locusts", text: "Every bush is stripped down to 1 berry." },
    sickness: { icon: "🤒", name: "Sickness", text: "Some critters on every team lose a hit point." },
    migration: { icon: "🐺", name: "Migration", text: "A new predator den moves in." },
};
const DENS = {
    wolf: { icon: "🐺", den: "🕳️", name: "Wolf den", pace: [0.25, 0.5] },
    bear: { icon: "🐻", den: "🪨", name: "Bear cave", pace: [0.15, 0.35] },
    snake: { icon: "🐍", den: "🕳️", name: "Snake pit", pace: [0.2, 0.4] },
    boar: { icon: "🐗", den: "🌿", name: "Boar thicket", pace: [0.3, 0.55] },
};
const SCENERY = { rock: "🪨", tree: "🌳", pine: "🌲", pond: "💧" };

const r1 = (x) => Math.round(x * 10) / 10;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// how close p came to the line walked from a to b, so a quick step can't hop over a bush
function passed(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const l = dx * dx + dy * dy;
    const k = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
    return Math.hypot(p.x - (a.x + dx * k), p.y - (a.y + dy * k));
}
const ellipse = (x, y) => ((x - W / 2) / (W / 2 - 1)) ** 2 + ((y - H / 2) / (H / 2 - 1)) ** 2;
const onIsland = (p) => ellipse(p.x, p.y) <= 0.96;
const between = (rng, [a, b]) => a + rng() * (b - a);
function spot(rng, ok = () => true) {
    for (let k = 0; k < 500; k++) {
        const p = { x: 1.5 + rng() * (W - 3), y: 1.5 + rng() * (H - 3) };
        if (onIsland(p) && ok(p)) return { x: r1(p.x), y: r1(p.y) };
    }
    return null;
}
const alive = (state) => seats(state.n).filter((s) => state.out[s] === null);
const mine = (state, s) => state.critters.filter((c) => c.s === s);
const perk = (state, s, k) => state.picks[s] === k;
const homeOf = (state, p) => state.homes.findIndex((h) => h && dist(h, p) <= HOME_R);
const carryCap = (state, s) => (perk(state, s, "squirrel") ? 3 : 2);
const maxHp = (state, s) => (perk(state, s, "turtle") ? 3 : 2);
const denCap = (state, s) => denBase(state.n) + denUp(state.n) * state.up[s].den;
const pantryCap = (state, s) => PANTRY + PANTRY_UP * (state.up[s].pantry + (perk(state, s, "skunk") ? 1 : 0));
// supper: a berry each. Mice: 1 in 7 eats free. Cold snaps double it, unless there's a wool nest
function needOf(state, s, pop, weather) {
    const base = perk(state, s, "mouse") ? pop - Math.floor(pop / 7) : pop;
    return weather === "cold" && !state.owned[s].includes("nest") ? base * 2 : base;
}
// each pair's chance of a baby, in %: every berry left in the pantry adds 1; a fire, or a wool nest in winter, adds 20
const chanceOf = (state, s, stash, fire) => Math.min(90, (perk(state, s, "bunny") ? 60 : 40) + stash + (fire ? 20 : 0) + (state.weather === "winter" && state.owned[s].includes("nest") ? 20 : 0));
function log(state, s, text, kind) {
    state.log.push({ n: ++state.seq, s, text, kind, day: state.day });
    if (state.log.length > 40) state.log.shift();
}
function poof(state, p, why) {
    state.poofs.push({ x: r1(p.x), y: r1(p.y), why, n: ++state.seq });
    if (state.poofs.length > 24) state.poofs.shift();
}
function addCritter(state, s, rng, young) {
    const h = state.homes[s];
    const a = rng() * Math.PI * 2;
    const rr = rng() * HOME_R * 0.6;
    const hp = maxHp(state, s);
    state.critters.push({ id: ++state.ids, s, x: h.x + Math.cos(a) * rr, y: h.y + Math.sin(a) * rr, hp, max: hp, carry: 0, safe: 0, calm: 0, young: !!young, snared: null, dir: a, steps: 0, rest: 0, pace: 0.3, cool: 0 });
}
function kill(state, c, why) {
    const i = state.critters.indexOf(c);
    if (i < 0) return;
    state.critters.splice(i, 1);
    const nt = state.night[c.s];
    nt.lost[why] = (nt.lost[why] || 0) + 1;
    poof(state, c, why);
}
// one hit point off, then a few seconds where nothing can hurt it again
function hurt(state, c, why) {
    if (c.safe > state.t || !state.critters.includes(c)) return;
    c.hp--;
    c.calm = 0;
    c.safe = state.t + SAFE;
    if (c.hp <= 0) kill(state, c, why);
    else poof(state, c, "hit");
}

// ---------- what's in the way ----------
const fenceAt = (state, p) => state.items.find((it) => it.k === "fence" && Math.abs(it.x - p.x) < PEN && Math.abs(it.y - p.y) < PEN && dist(it, p) < PEN);
function blocked(state, p, who) {
    if (!onIsland(p)) return true;
    const frog = who && who.s !== undefined && perk(state, who.s, "frog");
    if (state.disaster === "flood" && state.phase === "day" && ellipse(p.x, p.y) > 0.72 && !frog) return true;
    for (const d of state.scenery) {
        if (d.k === "pond" ? dist(d, p) < 1.2 && !frog : dist(d, p) < 0.55) return true;
    }
    const w = fenceAt(state, p);
    if (w && !(who && who.s === w.s)) return true;
    if (who && who.kind) {
        // predators keep out of homes and away from scarecrows
        if (state.homes.some((h) => h && dist(h, p) < HOME_R)) return true;
        if (state.items.some((it) => it.k === "scarecrow" && dist(it, p) < 1.3)) return true;
    }
    return false;
}
// wander: pick a random way, walk it at a random pace for a random time, stop for a random time, repeat
function wander(state, a, rng, pace) {
    if (a.rest > 0) return a.rest--;
    if (a.steps <= 0) {
        a.dir = rng() * Math.PI * 2;
        a.steps = 2 + Math.floor(rng() * 9);
        a.pace = between(rng, pace);
        a.restNext = Math.floor(rng() * 6);
    }
    const sp = a.pace * (state.weather === "rain" ? 0.7 : 1);
    const p = { x: a.x + Math.cos(a.dir) * sp, y: a.y + Math.sin(a.dir) * sp };
    if (state.weather === "wind") {
        p.x += state.wind.x * 0.15;
        p.y += state.wind.y * 0.15;
    }
    if (blocked(state, p, a)) {
        a.steps = 0;
        a.rest = 1;
        // only predators knock fences down
        const w = a.kind && fenceAt(state, p);
        if (w && --w.hp <= 0) {
            state.items.splice(state.items.indexOf(w), 1);
            poof(state, w, "crack");
        }
        return;
    }
    a.x = p.x;
    a.y = p.y;
    if (--a.steps <= 0) a.rest = a.restNext;
}
// a called critter heads for a spot, sidestepping whatever's in the way
function heads(state, c, rng, to, pace) {
    const d = dist(c, to);
    if (d < 0.8) return wander(state, c, rng, pace);
    const sp = pace[1] * (state.weather === "rain" ? 0.7 : 1);
    const p = { x: c.x + ((to.x - c.x) / d) * Math.min(d, sp), y: c.y + ((to.y - c.y) / d) * Math.min(d, sp) };
    if (blocked(state, p, c)) {
        c.steps = 0;
        return wander(state, c, rng, pace);
    }
    c.x = p.x;
    c.y = p.y;
}

// ---------- setup: everyone picks at once; clashes go to a roll ----------
const both = (ss) => ss.map((x) => "#" + x + "#").join(" and ");
function startPick(state, ctx) {
    state.phase = "pick";
    const id = ++state.tick;
    state.deadline = ctx.now() + PICK_MS;
    ctx.later(PICK_MS, () => {
        if (state.tick !== id || state.phase !== "pick") return;
        seats(state.n).forEach((s) => {
            if (state.picks[s] || state.want[s]) return;
            const left = Object.keys(SPECIES).filter((k) => !state.picks.includes(k));
            state.want[s] = left[Math.floor(ctx.rng() * left.length)];
        });
        settlePicks(state, ctx);
    });
}
function settlePicks(state, ctx) {
    const by = {};
    seats(state.n).forEach((s) => !state.picks[s] && (by[state.want[s]] = (by[state.want[s]] || []).concat(s)));
    Object.entries(by).forEach(([k, ss]) => {
        const w = ss[Math.floor(ctx.rng() * ss.length)];
        state.picks[w] = k;
        if (ss.length > 1) log(state, null, "🎲 " + both(ss) + " all wanted " + SPECIES[k].name.toLowerCase() + ": #" + w + "# won the roll", "info");
    });
    state.want = state.want.map(() => null);
    if (state.picks.every(Boolean)) return startHome(state, ctx);
    startPick(state, ctx);
}
const homeOk = (state, p, s) => ellipse(p.x, p.y) < 0.7 && state.homes.every((h, i) => !h || i === s || dist(h, p) >= 4.5) && !state.scenery.some((d) => dist(d, p) < (d.k === "pond" ? 2.4 : 1.4)) && state.dens.every((d) => dist(d, p) >= 3) && state.bushes.every((b) => dist(b, p) >= 1);
function startHome(state, ctx) {
    state.phase = "home";
    const id = ++state.tick;
    state.deadline = ctx.now() + HOME_MS;
    ctx.later(HOME_MS, () => {
        if (state.tick !== id || state.phase !== "home") return;
        seats(state.n).forEach((s) => {
            if (state.homes[s] || state.spot[s]) return;
            state.spot[s] = spot(ctx.rng, (q) => homeOk(state, q, s)) || spot(ctx.rng, (q) => ellipse(q.x, q.y) < 0.7);
        });
        settleHomes(state, ctx);
    });
}
function settleHomes(state, ctx) {
    const order = seats(state.n).filter((s) => !state.homes[s]).sort(() => ctx.rng() - 0.5);
    const late = order.length === 1; // the last one left can't clash with anyone
    order.forEach((s) => {
        const p = state.spot[s];
        const clash = order.find((o) => o !== s && state.homes[o] && dist(state.homes[o], p) < 4.5);
        if (late || clash === undefined) state.homes[s] = { x: r1(p.x), y: r1(p.y) };
        else log(state, null, "🎲 " + both([clash, s]) + " picked spots too close together: #" + clash + "# won the roll, #" + s + "# picks again", "info");
    });
    state.spot = state.spot.map(() => null);
    if (state.homes.every(Boolean)) return startGame(state, ctx);
    startHome(state, ctx);
}
function addDen(state, rng) {
    if (state.dens.length >= denCount(state.n) + 2) return;
    const kinds = Object.keys(DENS);
    const p = spot(rng, (q) => ellipse(q.x, q.y) < 0.8 && state.homes.every((h) => !h || dist(h, q) > 6) && state.dens.every((d) => dist(d, q) > 5) && !blocked(state, q));
    if (p) state.dens.push({ id: ++state.ids, kind: kinds[Math.floor(rng() * kinds.length)], x: p.x, y: p.y, lvl: 1 });
}
const BUSH_LIFE = 40; // berries a bush gives before it withers
// a fence goes with its bush
const unfence = (state) => (state.items = state.items.filter((it) => it.k !== "fence" || state.bushes.some((b) => b.id === it.bush)));
function addBush(state, p, k, ready, food) {
    state.bushes.push({ id: ++state.ids, x: r1(p.x), y: r1(p.y), thorn: k === "thorn", tree: k === "tree", hardy: k === "winterberry", ready, food, max: k === "tree" ? 0 : 8, left: BUSH_LIFE });
}
function startGame(state, ctx) {
    const rng = ctx.rng;
    seats(state.n).forEach((s) => {
        for (let k = 0; k < START; k++) addCritter(state, s, rng);
        addCritter(state, s, rng, !perk(state, s, "bunny"));
    });
    startBuild(state, ctx);
}

// ---------- morning: everyone spends ----------
function startBuild(state, ctx) {
    state.day++;
    state.phase = "build";
    state.ready = state.ready.map((_, s) => state.out[s] !== null);
    state.behind = state.behind.map(() => false);
    if (state.day > 1) {
        const live = alive(state);
        alive(state).forEach((s) => (state.coins[s] += PAY + (perk(state, s, "raccoon") ? 3 : 0)));
        // the smallest colony gets a hand up
        const pops = live.map((s) => mine(state, s).length);
        const low = Math.min(...pops);
        if (live.length > 1 && Math.max(...pops) > low)
            live.forEach((s, i) => {
                if (pops[i] !== low) return;
                state.coins[s] += BEHIND;
                state.behind[s] = true;
            });
    }
    state.offers = seats(state.n).map((s) => {
        const pool = Object.keys(SHOP).filter((k) => !FIXED.includes(k) && !HOME.includes(k));
        return [0, 1, 2, 3].map(() => pool.splice(Math.floor(ctx.rng() * pool.length), 1)[0]).filter(Boolean);
    });
    const id = ++state.tick;
    state.deadline = ctx.now() + BUILD_MS;
    ctx.later(BUILD_MS, () => state.tick === id && state.phase === "build" && startDay(state, ctx));
}
// a bush you can fence in: not already fenced, and not on someone else's doorstep
const penOk = (state, b, s) => !state.items.some((it) => it.k === "fence" && it.bush === b.id) && state.homes.every((h, i) => i === s || dist(h, b) >= 3);
const penFor = (state, p, s) => state.bushes.filter((b) => dist(b, p) < 1.5 && penOk(state, b, s)).sort((a, b) => dist(a, p) - dist(b, p))[0];
function placeOk(state, p, k, s) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !onIsland(p) || ellipse(p.x, p.y) > 0.9) return "Pick a spot on the island.";
    if (blocked(state, p)) return "Something's already there.";
    if (state.homes.some((h) => h && dist(h, p) < HOME_R + 1)) return "Too close to a home.";
    if (state.dens.some((d) => dist(d, p) < 1.5)) return "Too close to a predator den.";
    if (state.bushes.some((b) => dist(b, p) < 1)) return "Too close to a bush.";
    // nothing gets jammed against anything else
    if (state.items.some((it) => dist(it, p) < 1 && !(it.k === "snare" && it.s !== s))) return "Too close to something else.";
    return null;
}
function buy(state, s, p) {
    const it = SHOP[p.k];
    if (!it) return { error: "Pick something from the shop." };
    const cost = price(state, s, p.k);
    if (state.coins[s] < cost) return { error: "You need " + cost + " coins." };
    if (it.food && state.stash[s] < it.food) return { error: "You need " + it.food + " berries too." };
    if (it.once && state.owned[s].includes(p.k)) return { error: "You already have one." };
    if (!FIXED.includes(p.k) && !HOME.includes(p.k) && !(state.offers[s] || []).includes(p.k)) return { error: "That's not in your shop today." };
    const bush = ["seed", "thorn", "tree", "winterberry"].includes(p.k);
    if (bush && state.bushes.length >= bushCap(state.n)) return { error: "The island's full of bushes. Wait for an old one to wither." };
    const pen = it.place === "bush" && penFor(state, { x: Number(p.x), y: Number(p.y) }, s);
    if (it.place === "bush" && !pen) return { error: "Tap a bush that isn't fenced in or on someone's doorstep." };
    const at = pen ? { x: pen.x, y: pen.y } : it.place ? { x: Math.floor(Number(p.x)) + 0.5, y: Math.floor(Number(p.y)) + 0.5 } : null;
    if (at && state.items.filter((x) => x.s === s).length >= THINGS) return { error: "You've got " + THINGS + " things out already. Wait for some to break." };
    const why = at && !pen && placeOk(state, at, p.k, s);
    if (why) return { error: why };
    state.coins[s] -= cost;
    if (it.food) state.stash[s] -= it.food;
    if (bush) addBush(state, at, p.k, state.day + (p.k === "thorn" ? 0 : p.k === "tree" ? 3 : 1), p.k === "thorn" ? 4 : 0);
    else if (p.k === "fire") state.fire[s] = 2;
    else if (p.k === "den" || p.k === "pantry") state.up[s][p.k]++;
    else if (it.once) state.owned[s].push(p.k);
    else state.items.push({ id: ++state.ids, k: p.k, s, x: r1(at.x), y: r1(at.y), bush: pen ? pen.id : undefined, ready: 0, hp: p.k === "spikes" ? 3 : WALL_HP * (perk(state, s, "beaver") ? 2 : 1) });
    return { ok: true };
}

// ---------- the day ----------
function startDay(state, ctx) {
    const rng = ctx.rng;
    state.phase = "day";
    state.t = 0;
    state.night = seats(state.n).map(() => blankNight());
    state.strikes = [];
    state.blaze = null;
    state.trader = null;
    state.preds = [];
    state.calls = state.calls.map(() => null);
    state.critters.forEach((c) => {
        c.steps = 0;
        c.rest = Math.floor(rng() * 4);
    });
    const dis = state.disaster;
    if (dis === "wildfire") {
        const p = spot(rng, (q) => state.homes.every((h) => dist(h, q) > 5));
        if (p) {
            state.blaze = { x: p.x, y: p.y, r: 3.5 };
            const inside = (o) => dist(o, state.blaze) <= state.blaze.r;
            state.bushes = state.bushes.filter((b) => !inside(b));
            state.items = state.items.filter((it) => !inside(it));
            state.scenery = state.scenery.filter((d) => !(d.k === "tree" || d.k === "pine") || !inside(d));
            unfence(state);
        }
    }
    if (dis === "flood")
        alive(state).forEach((s) => {
            if (ellipse(state.homes[s].x, state.homes[s].y) > 0.3 && !perk(state, s, "frog") && state.stash[s]) {
                state.stash[s] = Math.floor(state.stash[s] / 2);
                log(state, s, "🌊 The flood washed away half of #" + s + "#'s berries", "bad");
            }
        });
    if (dis === "quake") {
        state.items = state.items.filter((it) => it.k !== "fence" || rng() < 0.5);
        state.scenery.forEach((d) => {
            if (d.k !== "rock") return;
            const p = spot(rng, (q) => state.homes.every((h) => dist(h, q) > 3) && state.dens.every((x) => dist(x, q) > 1.5));
            if (p) Object.assign(d, p);
        });
    }
    if (dis === "locusts") state.bushes.forEach((b) => (b.food = Math.min(b.food, 1)));
    if (dis === "sickness") state.critters.slice().forEach((c) => rng() < (perk(state, c.s, "turtle") ? 0.2 : 0.3) && hurt(state, c, "sickness"));
    if (dis === "migration") addDen(state, rng);
    // predators come out of every den, more as the dens grow. Day 1 is calm: they stay in their dens
    if (state.day > 1) state.dens.forEach((d) => {
        for (let k = 0; k < d.lvl; k++) state.preds.push({ id: ++state.ids, kind: d.kind, x: d.x + rng() - 0.5, y: d.y + rng() - 0.5, home: d.id, steps: 0, rest: k * 2, dir: 0, pace: 0.3 });
    });
    // things to stumble over
    const loot = 3 + state.n + (state.weather === "rainbow" ? 6 : 0);
    for (let k = 0; k < loot && state.pickups.filter((q) => q.k !== "berry").length < lootCap; k++) {
        const p = spot(rng, (q) => !blocked(state, q) && state.homes.every((h) => dist(h, q) > HOME_R + 0.5));
        if (p) state.pickups.push({ id: ++state.ids, k: rng() < (state.weather === "rainbow" ? 0.25 : 0.1) ? "gem" : "coin", x: p.x, y: p.y });
    }
    if (rng() < 0.3) {
        const p = spot(rng, (q) => !blocked(state, q));
        if (p) {
            state.trader = { x: p.x, y: p.y, steps: 0, rest: 0, dir: 0, pace: 0.2 };
            log(state, null, "🛒 A trader is wandering the island today: 1 coin a berry", "info");
        }
    }
    const day = state.day;
    state.deadline = ctx.now() + DAY_TICKS * TICK;
    const loop = () => {
        if (state.day !== day || state.phase !== "day") return;
        tick(state, ctx);
        if (state.t >= DAY_TICKS) return startNight(state, ctx);
        ctx.later(TICK, loop);
    };
    ctx.later(TICK, loop);
}
const blankNight = () => ({ stored: 0, stole: 0, robbed: 0, coins: 0, ate: 0, born: 0, lost: {}, odds: 0, spilled: 0, full: false });
// once a day: ring the bell (everyone heads home) or lay a lure (everyone heads for a spot) for 10 seconds
function call(state, s, p) {
    if (state.phase !== "day") return { error: "You can only call your critters by day." };
    if (state.used[s] === state.day) return { error: "You've already called them today." };
    if (state.t > DAY_TICKS - DUSK_TICKS) return { error: "They're heading home anyway." };
    let at = null;
    if (p.x !== undefined) {
        at = { x: r1(Number(p.x)), y: r1(Number(p.y)) };
        if (!Number.isFinite(at.x) || !Number.isFinite(at.y) || !onIsland(at)) return { error: "Tap the island." };
        if (state.homes.some((h, i) => i !== s && dist(h, at) < 3)) return { error: "Not on someone's doorstep." };
    }
    state.used[s] = state.day;
    state.calls[s] = { k: at ? "lure" : "bell", x: at ? at.x : state.homes[s].x, y: at ? at.y : state.homes[s].y, until: state.t + CALL_TICKS };
    log(state, s, at ? "🍯 #" + s + "# laid a lure" : "🔔 #" + s + "# rang the bell", "info");
    return { ok: true };
}
function tick(state, ctx) {
    const rng = ctx.rng;
    state.t++;
    const dusk = state.t > DAY_TICKS - DUSK_TICKS;
    if (state.disaster === "lightning" && state.t % 4 === 0 && !dusk) {
        const p = spot(rng);
        state.strikes.push({ x: p.x, y: p.y, n: ++state.seq });
        if (state.strikes.length > 6) state.strikes.shift();
        state.critters.slice().forEach((c) => dist(c, p) <= 1.5 && hurt(state, c, "storm"));
    }
    // predators wander at random too; at dusk they slink back to their dens
    state.preds.slice().forEach((b) => {
        const den = state.dens.find((d) => d.id === b.home);
        if (dusk) {
            if (!den || dist(b, den) < 0.6) return state.preds.splice(state.preds.indexOf(b), 1);
            const d = dist(b, den);
            b.x += ((den.x - b.x) / d) * Math.min(d, 0.6);
            b.y += ((den.y - b.y) / d) * Math.min(d, 0.6);
            return;
        }
        wander(state, b, rng, DENS[b.kind].pace);
        const sn = state.items.find((it) => it.k === "snare" && dist(it, b) < 0.6);
        if (sn) {
            state.items.splice(state.items.indexOf(sn), 1);
            state.preds.splice(state.preds.indexOf(b), 1);
            poof(state, b, "snare");
            return log(state, sn.s, "🪤 #" + sn.s + "#'s snare caught a " + DENS[b.kind].icon, "good");
        }
        if (state.blaze && dist(b, state.blaze) <= state.blaze.r && rng() < 0.2) return state.preds.splice(state.preds.indexOf(b), 1);
        const spikes = state.items.find((it) => it.k === "spikes" && dist(it, b) < 0.7);
        // a watchtower shoots once a second
        const now = state.day * 1000 + state.t;
        const tower = !spikes && state.items.find((it) => it.k === "tower" && it.ready <= now && dist(it, b) < 3);
        const shot = tower && rng() < 0.3;
        if (tower) tower.ready = now + 2;
        if (spikes || shot) {
            state.preds.splice(state.preds.indexOf(b), 1);
            poof(state, b, spikes ? "spikes" : "arrow");
            if (spikes && --spikes.hp <= 0) state.items.splice(state.items.indexOf(spikes), 1);
            const by = (spikes || tower).s;
            return log(state, by, (spikes ? "🗡️ #" + by + "#'s spikes got" : "🏹 #" + by + "#'s watchtower shot") + " a " + DENS[b.kind].icon, "good");
        }
        const c = state.critters.find((x) => dist(x, b) < 0.7 && x.safe <= state.t && homeOf(state, x) !== x.s);
        if (!c) return;
        if (perk(state, c.s, "fox") && rng() < 0.75) {
            state.preds.splice(state.preds.indexOf(b), 1);
            poof(state, b, "beast");
            return log(state, c.s, "🦊 One of #" + c.s + "#'s foxes saw off a " + DENS[b.kind].icon, "good");
        }
        hurt(state, c, "beast");
        if (perk(state, c.s, "hedgehog") && rng() < 0.5) {
            state.preds.splice(state.preds.indexOf(b), 1);
            poof(state, b, "beast");
        }
    });
    if (state.trader) wander(state, state.trader, rng, [0.1, 0.3]);
    state.critters.slice().forEach((c) => {
        if (!state.critters.includes(c) || c.snared !== null) return;
        const home = state.homes[c.s];
        if (dusk) {
            // everyone heads straight home for the night and nothing happens on the way: they only drop off what they carry
            const d = dist(c, home);
            if (d > 0.4) {
                c.x += ((home.x - c.x) / d) * Math.min(d, 0.9);
                c.y += ((home.y - c.y) / d) * Math.min(d, 0.9);
            }
            if (c.carry && homeOf(state, c) === c.s) {
                state.stash[c.s] += c.carry;
                state.night[c.s].stored += c.carry;
                c.carry = 0;
            }
            return;
        }
        const from = { x: c.x, y: c.y };
        const pace = perk(state, c.s, "turtle") ? [0.12, 0.38] : [0.15, 0.45];
        const cl = state.calls[c.s];
        // a critter with free paws smells ripe berries 2 squares away
        const ripe = !c.young && c.carry < carryCap(state, c.s) && state.bushes.find((b) => b.ready <= state.day && b.food > 0 && Math.abs(b.x - c.x) < SNIFF && Math.abs(b.y - c.y) < SNIFF && dist(b, c) < SNIFF);
        if (cl && cl.until >= state.t) heads(state, c, rng, cl, pace);
        else if (ripe) heads(state, c, rng, ripe, pace);
        else wander(state, c, rng, pace);
        touch(state, c, rng, from);
    });
    // a teammate bumping into a snared critter sets it free
    if (!dusk) state.critters.forEach((c) => {
        if (c.snared === null) return;
        const pal = state.critters.find((o) => o !== c && o.s === c.s && o.snared === null && dist(o, c) < 0.8);
        if (pal) {
            c.snared = null;
            log(state, c.s, "🐾 #" + c.s + "# freed a critter from a snare", "good");
        }
    });
}
// everything a critter can bump into
function touch(state, c, rng, from) {
    const s = c.s;
    const nt = state.night[s];
    const cap = carryCap(state, s);
    if (state.blaze && dist(c, state.blaze) <= state.blaze.r && !perk(state, s, "lizard")) return hurt(state, c, "fire");
    const sn = state.items.find((it) => it.k === "snare" && dist(it, c) < 0.5);
    if (sn) {
        state.items.splice(state.items.indexOf(sn), 1);
        c.snared = state.day;
        poof(state, c, "snare");
        return log(state, sn.s, "🪤 #" + sn.s + "#'s snare caught " + (sn.s === s ? "one of their own!" : "one of #" + s + "#'s critters"), sn.s === s ? "bad" : "good");
    }
    const at = homeOf(state, c);
    if (at === s && c.carry) {
        state.stash[s] += c.carry;
        nt.stored += c.carry;
        c.carry = 0;
    } else if (at >= 0 && at !== s && !c.young && c.carry < cap && state.stash[at] > 0 && !state.owned[at].includes("store") && !perk(state, at, "skunk") && c.cool <= state.t) {
        state.stash[at]--;
        state.night[at].robbed++;
        nt.stole++;
        c.carry++;
        c.cool = state.t + 6;
    }
    if (!c.young && c.carry < cap) {
        const b = state.bushes.find((x) => x.ready <= state.day && x.food > 0 && passed(x, from, c) < 0.85);
        if (b) {
            b.food--;
            c.carry++;
            if (--b.left <= 0) {
                state.bushes.splice(state.bushes.indexOf(b), 1);
                poof(state, b, "wither");
            }
            if (b.thorn && !perk(state, s, "hedgehog") && !perk(state, s, "lizard")) hurt(state, c, "thorn");
        }
    }
    // frogs fish a berry out of any pond they swim through
    if (perk(state, s, "frog") && !c.young && c.carry < cap && c.cool <= state.t && state.scenery.some((d) => d.k === "pond" && dist(d, c) < 1.2)) {
        c.carry++;
        c.cool = state.t + 4;
    }
    const q = state.pickups.find((x) => passed(x, from, c) < 0.6 && (x.k !== "berry" || (!c.young && c.carry < cap)));
    if (q) {
        state.pickups.splice(state.pickups.indexOf(q), 1);
        if (q.k === "berry") c.carry++;
        else {
            const v = q.k === "gem" ? 5 : 1;
            state.coins[s] += v;
            nt.coins += v;
            if (q.k === "gem") log(state, s, "💎 #" + s + "# found a gem! +5 coins", "good");
        }
    }
    if (!state.critters.includes(c)) return;
    for (const it of state.items) {
        if (it.k === "hive" && dist(it, c) < 0.7 && c.cool <= state.t && !c.young) {
            c.carry += 2;
            c.cool = state.t + 20;
            if (rng() < 0.3) hurt(state, c, "sting");
            break;
        }
        if (it.k === "herb" && it.ready <= state.day && c.hp < c.max && dist(it, c) < 0.7) {
            c.hp++;
            it.ready = state.day + 2;
            poof(state, c, "heal");
            break;
        }
        // a bolt hole drops your own critter straight home
        if (it.k === "tunnel" && it.s === s && c.carry && c.cool <= state.t && dist(it, c) < 0.6) {
            const h = state.homes[s];
            c.x = h.x;
            c.y = h.y;
            c.cool = state.t + 8;
            c.steps = 0;
            if (c.carry) {
                state.stash[s] += c.carry;
                nt.stored += c.carry;
                c.carry = 0;
            }
            break;
        }
    }
    const tr = state.trader;
    if (tr && c.carry && dist(tr, c) < 0.8) {
        state.coins[s] += c.carry;
        nt.coins += c.carry;
        c.carry = 0;
    }
}
function startNight(state, ctx) {
    const rng = ctx.rng;
    state.phase = "night";
    state.preds = [];
    state.trader = null;
    state.strikes = [];
    state.calls = state.calls.map(() => null);
    // whoever didn't make it home walks the rest of the way; the snared stay put
    state.critters.forEach((c) => {
        if (c.snared !== null) return;
        const h = state.homes[c.s];
        const a = rng() * Math.PI * 2;
        c.x = h.x + Math.cos(a) * rng() * HOME_R * 0.6;
        c.y = h.y + Math.sin(a) * rng() * HOME_R * 0.6;
        if (c.carry) {
            state.stash[c.s] += c.carry;
            state.night[c.s].stored += c.carry;
            c.carry = 0;
        }
    });
    state.critters.slice().forEach((c) => c.snared !== null && c.snared < state.day && kill(state, c, "snare"));
    alive(state).forEach((s) => {
        const nt = state.night[s];
        // supper; short on food and the ones who go without take 1 damage
        const fed = mine(state, s).filter((c) => c.snared === null);
        const need = needOf(state, s, fed.length, state.weather);
        const ate = Math.min(need, state.stash[s]);
        state.stash[s] -= ate;
        nt.ate = ate;
        if (ate < need)
            fed.sort(() => rng() - 0.5).slice(0, Math.ceil(((need - ate) * fed.length) / need)).forEach((c) => {
                c.hp--;
                c.calm = 0;
                if (c.hp <= 0) kill(state, c, "hunger");
                else nt.hungry = (nt.hungry || 0) + 1;
            });
        // the pantry only holds so much
        const room = pantryCap(state, s);
        if (state.stash[s] > room) {
            nt.spilled = state.stash[s] - room;
            state.stash[s] = room;
        }
        // babies: every pair has a chance, better with berries in the pantry and a fire. A baby costs 1 berry and needs room in the den
        const now = mine(state, s);
        const odds = chanceOf(state, s, state.stash[s], state.fire[s] > 0);
        nt.odds = odds;
        let born = 0;
        for (let k = 0; k < Math.floor(now.length / 2); k++) if (rng() * 100 < odds) born++;
        born = Math.min(born, state.stash[s]);
        const space = Math.max(0, denCap(state, s) - now.length);
        if (born > space) {
            nt.full = true;
            born = space;
        }
        state.stash[s] -= born;
        now.forEach((c) => (c.young = false));
        for (let k = 0; k < born; k++) addCritter(state, s, rng, !perk(state, s, "bunny"));
        nt.born = born;
        if (state.fire[s] > 0) state.fire[s]--;
        // two calm nights in a row and they're back to full health
        mine(state, s).forEach((c) => {
            if (c.young) return;
            c.calm++;
            if (c.calm >= 2) c.hp = c.max;
        });
    });
    alive(state).forEach((s) => {
        if (!mine(state, s).length) {
            state.out[s] = state.day;
            log(state, s, "💀 #" + s + "#'s " + SPECIES[state.picks[s]].name.toLowerCase() + " are gone", "bad");
        }
    });
    // the island regrows; fruit trees drop berries; dens grow every 4th night
    const grow = state.weather === "heat" ? 0 : state.weather === "rain" ? 2 : 1;
    state.bushes.forEach((b) => {
        if (b.tree) {
            if (b.ready <= state.day + 1)
                for (let k = 0; k < 3; k++) {
                    const p = { x: b.x + rng() * 3 - 1.5, y: b.y + rng() * 3 - 1.5 };
                    if (!blocked(state, p)) state.pickups.push({ id: ++state.ids, k: "berry", x: r1(p.x), y: r1(p.y) });
                }
            return;
        }
        if (b.ready === state.day + 1) b.food = 6;
        else if (b.ready <= state.day) b.food = Math.min(b.max, b.food + (state.weather === "winter" && !b.hardy ? 1 : (b.thorn ? 4 : 3) * (b.hardy ? Math.max(1, grow) : grow)));
    });
    unfence(state);
    state.pickups = state.pickups.filter((q) => q.k === "berry").slice(-berryCap(state.n)).concat(state.pickups.filter((q) => q.k !== "berry").slice(-lootCap));
    if (state.day % 4 === 0) state.dens.forEach((d) => (d.lvl = Math.min(DEN_TOP, d.lvl + 1)));
    if (state.day % 4 === 0) addDen(state, rng);
    // tomorrow's weather, and a disaster every third day
    const ws = ["sunny", "sunny", "rain", "wind", "heat", "cold", "rainbow"];
    state.weather = state.day + 1 > DAYS - 3 ? "winter" : ws[Math.floor(rng() * ws.length)];
    const ds = Object.keys(DISASTERS);
    state.disaster = (state.day + 1) % 3 === 0 ? ds[Math.floor(rng() * ds.length)] : null;
    if (state.disaster === "wildfire" && state.weather === "rain") state.weather = "sunny";
    const a = rng() * Math.PI * 2;
    state.wind = { x: r1(Math.cos(a)), y: r1(Math.sin(a)) };
    state.hist.push(seats(state.n).map((s) => mine(state, s).length));
    state.ready = state.ready.map((_, s) => state.out[s] !== null);
    state.deadline = ctx.now() + NIGHT_MS;
    const id = ++state.tick;
    ctx.later(NIGHT_MS, () => state.tick === id && state.phase === "night" && afterNight(state, ctx));
}
function afterNight(state, ctx) {
    state.tick++;
    if ((state.n > 1 && alive(state).length <= 1) || !alive(state).length || state.day >= DAYS) return end(state);
    startBuild(state, ctx);
}
function end(state) {
    state.phase = "done";
    state.deadline = null;
    state.tick++;
}
// what tonight looks like from the shop: about how many berries come home, what supper costs, the baby chance and den room
function forecast(state, s) {
    const pop = mine(state, s).length;
    const nt = state.night[s];
    const gain = state.day > 1 ? nt.stored : pop;
    const eat = needOf(state, s, pop, state.weather);
    const left = Math.max(0, Math.min(pantryCap(state, s), state.stash[s] + gain - eat));
    return { gain, eat, chance: chanceOf(state, s, left, state.fire[s] > 0), pairs: Math.floor(pop / 2), room: Math.max(0, denCap(state, s) - pop) };
}

function pub(state) {
    const n = state.n;
    const setup = state.phase === "pick" || state.phase === "home";
    return {
        phase: state.phase,
        day: state.day,
        days: DAYS,
        t: state.t,
        dayTicks: DAY_TICKS,
        duskTicks: DUSK_TICKS,
        deadline: state.deadline,
        w: W,
        h: H,
        picks: state.picks,
        speciesDefs: SPECIES,
        shop: { ...SHOP, den: { ...SHOP.den, text: SHOP.den.text.replace("#", denUp(n)) } },
        home: HOME,
        pay: PAY,
        wallHp: WALL_HP,
        weatherDefs: WEATHER,
        disasterDefs: DISASTERS,
        denDefs: DENS,
        sceneryDefs: SCENERY,
        homes: state.homes,
        homeR: HOME_R,
        pen: PEN,
        critters: state.critters.map((c) => [c.id, c.s, r1(c.x), r1(c.y), c.hp, c.max, c.carry, (c.snared !== null ? 1 : 0) | (c.safe > state.t ? 2 : 0) | (c.young ? 4 : 0)]),
        preds: state.preds.map((b) => [b.id, b.kind, r1(b.x), r1(b.y)]),
        dens: state.dens,
        bushes: state.bushes.map((b) => ({ id: b.id, x: b.x, y: b.y, food: b.food, old: !b.tree && b.left <= 6, hardy: b.hardy, thorn: b.thorn, tree: b.tree, grow: Math.max(0, b.ready - state.day) })),
        scenery: state.scenery,
        items: state.items.filter((it) => it.k !== "snare").map((it) => ({ id: it.id, k: it.k, s: it.s, x: it.x, y: it.y, hp: it.hp, off: it.k === "herb" && it.ready > state.day })),
        pickups: state.pickups.map((q) => [q.id, q.k, q.x, q.y]),
        trader: state.trader && { x: r1(state.trader.x), y: r1(state.trader.y) },
        blaze: state.blaze,
        flood: state.phase === "day" && state.disaster === "flood",
        strikes: state.strikes,
        poofs: state.poofs.slice(-14),
        weather: state.weather,
        disaster: state.disaster,
        wind: state.wind,
        fire: state.fire,
        owned: state.owned,
        caps: seats(n).map((s) => (state.picks[s] ? denCap(state, s) : denBase(n))),
        pantries: seats(n).map((s) => pantryCap(state, s)),
        calls: state.calls.map((c) => c && c.until >= state.t && { k: c.k, x: c.x, y: c.y }),
        used: state.used.map((d) => d === state.day),
        behind: state.behind,
        pops: seats(n).map((s) => mine(state, s).length),
        stash: state.stash,
        coins: state.coins,
        out: state.out,
        night: state.phase === "night" || state.phase === "done" || (state.phase === "build" && state.day > 1) ? state.night : null,
        hist: state.hist,
        log: state.log.filter((l) => l.day >= state.day - 1).slice(-10),
        // in setup, ready = locked in (but nobody sees what anyone else chose until the reveal)
        ready: setup ? seats(n).map((s) => !!(state.phase === "pick" ? state.picks[s] || state.want[s] : state.homes[s] || state.spot[s])) : state.ready,
    };
}
const rankValue = (state) => seats(state.n).map((s) => (state.out[s] === null ? 1000 : state.out[s] * 10) * 100000 + mine(state, s).length * 1000 + Math.min(999, state.stash[s]));

module.exports = {
    id: "critters",
    name: "Critter Island",
    kind: "sim",
    quick: false,
    players: [1, 8],
    SPECIES,
    SHOP,
    canPlace: placeOk,
    penFor,
    price,
    init({ rng, ctx, players = 2 }) {
        const n = players;
        const arr = (v) => new Array(n).fill(v);
        const a = rng() * Math.PI * 2;
        const state = {
            n, ids: 0, seq: 0, t: 0, day: 0, phase: "pick", deadline: null, tick: 0,
            picks: arr(null), want: arr(null), homes: arr(null), spot: arr(null),
            critters: [], preds: [], dens: [], bushes: [], scenery: [], items: [], pickups: [], strikes: [], poofs: [], log: [],
            blaze: null, trader: null, weather: "sunny", disaster: null, wind: { x: r1(Math.cos(a)), y: r1(Math.sin(a)) },
            stash: arr(10), coins: arr(6), fire: arr(0), owned: seats(n).map(() => []), up: seats(n).map(() => ({ den: 0, pantry: 0 })),
            calls: arr(null), used: arr(0), behind: arr(false),
            out: arr(null), ready: arr(false), offers: seats(n).map(() => []), night: seats(n).map(() => blankNight()), hist: [],
        };
        // a little scenery that only gets in the way
        const add = (k, count, gap) => {
            for (let i = 0; i < count; i++) {
                const p = spot(rng, (q) => ellipse(q.x, q.y) < (k === "pond" ? 0.55 : 0.85) && state.scenery.every((d) => dist(d, q) > (d.k === "pond" || k === "pond" ? 3 : gap)));
                if (p) state.scenery.push({ id: ++state.ids, k, x: p.x, y: p.y });
            }
        };
        add("pond", 1, 3);
        add("rock", 3, 3);
        add("tree", 3, 3);
        add("pine", 2, 3);
        // dens and bushes are out before anyone picks, so homes can be placed with them in mind
        for (let k = 0; k < denCount(n); k++) addDen(state, rng);
        for (let k = 0; k < 4 + n * 3; k++) {
            const p = spot(rng, (q) => ellipse(q.x, q.y) < 0.85 && !blocked(state, q) && state.dens.every((d) => dist(d, q) > 2) && state.bushes.every((b) => dist(b, q) > 2));
            if (p) addBush(state, p, "seed", 0, 6);
        }
        startPick(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.offers = FIXED.concat(state.offers[seat] || []);
        v.prices = Object.fromEntries(Object.keys(SHOP).map((k) => [k, state.picks[seat] ? price(state, seat, k) : SHOP[k].coins]));
        v.items = v.items.concat(state.items.filter((it) => it.k === "snare" && it.s === seat).map((it) => ({ id: it.id, k: it.k, s: it.s, x: it.x, y: it.y })));
        v.want = state.want[seat];
        v.spot = state.spot[seat];
        v.things = state.items.filter((it) => it.s === seat).length;
        v.thingCap = THINGS;
        v.bushFull = state.bushes.length >= bushCap(state.n);
        if (state.homes[seat] && state.phase !== "done" && state.out[seat] === null) v.forecast = forecast(state, seat);
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (!p || typeof p !== "object") return { error: "Bad move." };
        if (p.act === "pick") {
            if (state.phase !== "pick" || state.picks[seat]) return { error: "You've got your species." };
            if (!SPECIES[p.k] || state.picks.includes(p.k)) return { error: "Pick a species nobody has." };
            state.want[seat] = p.k;
            if (seats(state.n).every((s) => state.picks[s] || state.want[s])) settlePicks(state, ctx);
            return { ok: true };
        }
        if (p.act === "home") {
            if (state.phase !== "home" || state.homes[seat]) return { error: "Your home's built." };
            const q = { x: Number(p.x), y: Number(p.y) };
            if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) return { error: "Tap the island." };
            if (ellipse(q.x, q.y) >= 0.7) return { error: "Too close to the water. Tap further in." };
            if (!homeOk(state, q, seat)) return { error: "Too close to another home or something in the way." };
            state.spot[seat] = { x: r1(q.x), y: r1(q.y) };
            if (seats(state.n).every((s) => state.homes[s] || state.spot[s])) settleHomes(state, ctx);
            return { ok: true };
        }
        if (state.out[seat] !== null) return { error: "Your critters are gone. Watch the rest play out!" };
        if (p.act === "buy") {
            if (state.phase !== "build") return { error: "The shop's open in the morning." };
            return buy(state, seat, p);
        }
        if (p.act === "call") return call(state, seat, p);
        if (p.act === "ready") {
            if (!["build", "night"].includes(state.phase)) return { error: "Nothing to finish." };
            state.ready[seat] = p.on !== false;
            if (state.ready.every(Boolean)) {
                if (state.phase === "build") startDay(state, ctx);
                else afterNight(state, ctx);
            }
            return { ok: true };
        }
        return { error: "Bad move." };
    },
    result(state) {
        if (state.phase !== "done") return null;
        const v = rankValue(state);
        const order = seats(state.n).slice().sort((a, b) => v[b] - v[a]);
        const places = seats(state.n).map((s) => 1 + order.findIndex((x) => v[x] === v[s]));
        const w = order[0];
        const winner = places.filter((p) => p === 1).length === 1 ? w : null;
        const sp = SPECIES[state.picks[w]];
        const left = alive(state).length;
        const text = !left ? "The island won. Nobody survived." : left === 1 && state.n > 1 ? sp.icon + " The " + sp.name.toLowerCase() + " outlasted everyone (day " + state.day + ")" : sp.icon + " The " + sp.name.toLowerCase() + " came out biggest after " + state.day + " days, with " + mine(state, w).length;
        return { winner, places, text };
    },
};
