// Bots for Game Night. A bot sits in a seat like a person and plays from what its seat can see (view), plus a
// little help from the real state where a person would "just know" (a quiz answer some of the time, a board it
// can read). bot(view, k) -> null | { move, wait } | { moves: [payloads, tried in order], wait }
// k = { game, state, seat, n, rng, now, level: "easy" | "hard", mem (this bot's notebook for the match) }
const r = (k, a, b) => a + k.rng() * (b - a);
const pick = (k, list) => list[Math.floor(k.rng() * list.length)];
const think = (k, easy, hard) => (k.level === "hard" ? r(k, hard[0], hard[1]) : r(k, easy[0], easy[1]));
const clone = (x) => JSON.parse(JSON.stringify(x));
const quiet = { rng: Math.random, now: () => Date.now(), later: () => { }, host: false };

// ---------- open-board turn games: try every move with the game's own rules, then play it out ----------
function tryMove(g, st, seat, p) {
    const s = clone(st);
    let res;
    try {
        res = g.move(s, seat, p, quiet);
    } catch (e) {
        return null;
    }
    return res && !res.error ? s : null;
}
const turnOf = (st) => (typeof st.turn === "number" ? st.turn : null);
function legal(g, st, seat, cands) {
    const out = [];
    for (const p of cands(st, seat)) {
        const s = tryMove(g, st, seat, p);
        if (s) out.push({ p, s });
    }
    return out;
}
const outcome = (g, st, seat) => {
    const res = g.result(st);
    if (!res) return null;
    return res.winner === seat ? 1 : res.winner === null ? 0.5 : 0;
};
function playout(g, st, seat, cands, turn, cap) {
    let s = st;
    for (let d = 0; d < cap; d++) {
        const o = outcome(g, s, seat);
        if (o !== null) return o;
        const who = turn(s);
        if (who === null) return 0.5;
        const ms = cands(s, who).sort(() => Math.random() - 0.5);
        let next = null;
        for (const p of ms) {
            next = tryMove(g, s, who, p);
            if (next) break;
        }
        if (!next) return 0.5;
        s = next;
    }
    return 0.5;
}
// easy: take a win if it sees one, otherwise anything. hard: random playouts per move inside a time budget
function search(g, k, cands, opt = {}) {
    const turn = opt.turn || turnOf;
    if (turn(k.state) !== k.seat) return null;
    const moves = legal(g, k.state, k.seat, cands);
    if (!moves.length) return null;
    const win = moves.find((m) => outcome(g, m.s, k.seat) === 1);
    if (win && (k.level === "hard" || k.rng() < 0.7)) return { move: win.p, wait: think(k, [700, 1600], [500, 1100]) };
    if (k.level !== "hard" || moves.length === 1) return { move: pick(k, moves).p, wait: think(k, [700, 1800], [500, 1000]) };
    const score = moves.map(() => 0);
    const runs = moves.map(() => 0);
    const until = Date.now() + (opt.budget || 220);
    for (let i = 0; Date.now() < until; i = (i + 1) % moves.length) {
        score[i] += playout(g, moves[i].s, k.seat, cands, turn, opt.cap || 80);
        runs[i]++;
    }
    let best = 0;
    moves.forEach((_, i) => runs[i] && score[i] / runs[i] > score[best] / (runs[best] || 1) && (best = i));
    return { move: moves[best].p, wait: r(k, 500, 1000) };
}
const range = (n) => Array.from({ length: n }, (_, i) => i);
const G = (id) => require("./games/" + id);

// ---------- chess: minimax on material, 2 plies on hard ----------
const VAL = { P: 1, N: 3, B: 3.2, R: 5, Q: 9, K: 0 };
function chessEval(b, c) {
    let v = 0;
    b.forEach((x, i) => {
        if (!x) return;
        const centre = 3.5 - Math.max(Math.abs((i & 7) - 3.5), Math.abs((i >> 3) - 3.5));
        const w = VAL[x[1]] + (x[1] === "N" || x[1] === "P" ? centre * 0.05 : 0);
        v += x[0] === c ? w : -w;
    });
    return v;
}
function chessBot(view, k) {
    const g = G("chess");
    const { legal: lg, sqName, colorOf } = g._ai;
    const s = k.state;
    const c = colorOf(s, k.seat);
    if (s.over || s.turn !== c) return null;
    const ms = lg(s, c);
    if (!ms.length) return null;
    const toP = (m) => ({ from: sqName(m.from), to: sqName(m.to), promo: m.promo || undefined });
    const after = (st, m, who) => tryMove(g, st, who, toP(m));
    if (k.level !== "hard") {
        const caps = ms.filter((m) => s.board[m.to]);
        const m = caps.length && k.rng() < 0.6 ? pick(k, caps) : pick(k, ms);
        return { move: toP(m), wait: r(k, 900, 2200) };
    }
    const them = 1 - k.seat;
    let best = null;
    let bestV = -Infinity;
    const until = Date.now() + 700;
    for (const m of ms.sort(() => k.rng() - 0.5)) {
        const s1 = after(s, m, k.seat);
        if (!s1) continue;
        const o = outcome(g, s1, k.seat);
        let v;
        if (o !== null) v = o === 1 ? 1000 : o === 0.5 ? 0 : -1000;
        else {
            // their best reply
            const replies = lg(s1, s1.turn);
            v = Infinity;
            for (const m2 of replies) {
                const s2 = after(s1, m2, them);
                if (!s2) continue;
                const o2 = outcome(g, s2, k.seat);
                const v2 = o2 !== null ? (o2 === 1 ? 1000 : o2 === 0.5 ? 0 : -1000) : chessEval(s2.board, c);
                if (v2 < v) v = v2;
                if (v <= bestV) break;
            }
            if (v === Infinity) v = chessEval(s1.board, c);
        }
        if (v > bestV + 1e-9 || (Math.abs(v - bestV) < 1e-9 && k.rng() < 0.3)) {
            bestV = v;
            best = m;
        }
        if (Date.now() > until) break;
    }
    return { move: toP(best || pick(k, ms)), wait: r(k, 600, 1200) };
}

// ---------- quiz-style: answer right some of the time ----------
function quiz(view, k, q, phaseKey = "phase") {
    if (view[phaseKey] !== "ask" || view.mine !== null && view.mine !== undefined || k.mem.done === view.index) return null;
    if (!q) return null;
    k.mem.done = view.index;
    const good = k.rng() < (k.level === "hard" ? 0.85 : 0.55);
    const wrong = [0, 1, 2, 3].filter((c) => c !== q.answer);
    return { move: { q: view.index, choice: good ? q.answer : pick(k, wrong) }, wait: think(k, [2500, 6000], [1200, 3500]) };
}

// ---------- cards ----------
const { rank, suit } = require("./deck");
const low = (cards) => cards.slice().sort((a, b) => rank(a) + (suit(a) === "S" ? 20 : 0) - rank(b) - (suit(b) === "S" ? 20 : 0));
function spadesBot(v, k) {
    if (v.turn !== k.seat) return null;
    const g = G("spades");
    if (v.phase === "bid") {
        const n = g.autoBid(v.myHand) + (k.level === "hard" ? 0 : Math.round(r(k, -1.4, 1.4)));
        return { move: { act: "bid", n: Math.max(1, Math.min(13, n)) }, wait: r(k, 1500, 3500) };
    }
    if (v.phase !== "play" || !v.legal.length) return null;
    const L = low(v.legal);
    const wait = think(k, [900, 2200], [700, 1500]);
    if (k.level !== "hard" && k.rng() < 0.3) return { move: { act: "play", c: pick(k, L) }, wait };
    if (!v.trick.length) {
        const ace = L.find((c) => rank(c) === 14 && suit(c) !== "S");
        return { move: { act: "play", c: ace || L[0] }, wait };
    }
    const mate = (k.seat + 2) % 4;
    const leader = g.winnerOf(v.trick);
    const wins = L.filter((c) => g.winnerOf([...v.trick, { seat: k.seat, c }]) === k.seat);
    // partner has it (and nobody after me can easily beat it): stay low
    if (leader === mate && (v.trick.length === 3 || rank(v.trick.find((t) => t.seat === mate).c) >= 13)) return { move: { act: "play", c: L[0] }, wait };
    if (wins.length) return { move: { act: "play", c: v.trick.length === 3 ? wins[0] : wins[wins.length - 1] }, wait };
    return { move: { act: "play", c: L[0] }, wait };
}

const GUESS = {
    fruit: ["apple", "banana", "orange"], color: ["blue", "red"], "pizza topping": ["pepperoni"], "breakfast food": ["pancakes", "eggs", "bacon"],
    "farm animal": ["cow", "pig"], sport: ["soccer", "basketball", "football"], superhero: ["batman", "superman", "spiderman"], vegetable: ["carrot", "broccoli"],
    "ice cream flavor": ["vanilla", "chocolate"], "fast food chain": ["mcdonalds"], planet: ["mars", "earth"], "candy bar": ["snickers"], holiday: ["christmas"],
    "sea creature": ["shark", "octopus"], cocktail: ["margarita", "mojito"], "type of cheese": ["cheddar"], "musical instrument": ["guitar", "piano"],
    "kitchen appliance": ["microwave", "toaster"], "type of shoe": ["sneakers"], "social media app": ["instagram", "tiktok"], "famous wizard": ["gandalf", "harry potter"],
    "body part": ["arm", "hand"], bird: ["eagle", "pigeon"], "pasta shape": ["spaghetti", "penne"], soda: ["coke", "pepsi"], "us state": ["california", "texas"],
    "country in europe": ["france", "germany", "italy"], "car brand": ["toyota", "ford"], "phone brand": ["apple", "samsung"], dinosaur: ["t rex"],
    "day of the week": ["friday", "monday"], month: ["december", "july"], "number between 1 and 10": ["7"], "type of liquor": ["vodka", "tequila"],
    "type of dog": ["golden retriever", "labrador"], dessert: ["cake", "ice cream"], flower: ["rose"], bug: ["ant", "spider"], reptile: ["snake", "lizard"],
    gemstone: ["diamond", "ruby"], metal: ["gold", "iron"], pokemon: ["pikachu"], "mario character": ["luigi", "mario"], "star wars character": ["darth vader", "yoda"],
    "harry potter character": ["harry", "hermione"], "marvel hero": ["iron man", "spiderman"], "disney movie": ["frozen", "the lion king"], "pixar movie": ["toy story"],
    "type of tree": ["oak", "pine"], nut: ["peanut", "almond"], sauce: ["ketchup"], spice: ["pepper", "cinnamon"], cereal: ["cheerios", "frosted flakes"],
    "type of bread": ["sourdough", "white"], sandwich: ["blt", "grilled cheese"], language: ["spanish", "english"], "zodiac sign": ["leo", "scorpio"], "greek god": ["zeus"],
    "board game": ["monopoly", "chess"], "card game": ["poker", "uno"], "drinking game": ["beer pong"], "beer brand": ["bud light", "coors"], wine: ["merlot", "pinot noir"],
    "something green": ["grass"], "something red": ["apple", "fire truck"], "something blue": ["sky", "ocean"], "something cold": ["ice"], "something round": ["ball"],
    "something that's yellow": ["banana", "sun"], "something in a fridge": ["milk"], "something at the beach": ["sand"], "something with wheels": ["car"],
};
const guessFor = (prompt) => {
    const t = (prompt || "").toLowerCase().replace(/^name (a |an |)/, "");
    return GUESS[t] || GUESS[t.replace(/^type of /, "")] || null;
};
function groupmindBot(v, k) {
    if (v.phase !== "ask" || v.mine !== null || k.mem.round === v.round) return null;
    // wait a bit, then go with the crowd (hard follows the crowd more), a common answer, or a wild guess
    if (k.mem.wait !== v.round) {
        k.mem.wait = v.round;
        k.mem.at = k.now() + think(k, [5000, 14000], [3500, 9000]);
    }
    if (k.now() < k.mem.at && !v.in.every((x, s) => x || s === k.seat)) return null;
    k.mem.round = v.round;
    const mod = G("groupmind");
    const have = k.state.answers.filter(Boolean);
    const groups = {};
    have.forEach((a) => (groups[mod.key(a)] = (groups[mod.key(a)] || []).concat(a)));
    const crowd = Object.values(groups).sort((a, b) => b.length - a.length);
    const known = guessFor(v.prompt);
    let text;
    if (crowd.length && k.rng() < (k.level === "hard" ? 0.6 : 0.3)) text = (k.level === "hard" ? crowd[0] : pick(k, crowd))[0];
    else if (known) text = k.level === "hard" ? known[0] : pick(k, known);
    else text = crowd.length ? pick(k, crowd)[0] : pick(k, ["pizza", "dog", "blue", "beer", "taco"]);
    return { move: { act: "answer", text }, wait: r(k, 200, 600) };
}

function pricetagBot(v, k) {
    if (v.phase !== "shop" || v.locked[k.seat] || !v.shelf) return null;
    if (k.mem.round !== v.round) {
        k.mem.round = v.round;
        const items = v.shelf.map((x) => x.price);
        let best = [];
        let bestT = 0;
        const tries = k.level === "hard" ? 1 << items.length : 40;
        for (let t = 0; t < tries; t++) {
            const m = k.level === "hard" ? t : Math.floor(k.rng() * (1 << items.length));
            let sum = 0;
            const set = [];
            items.forEach((p, i) => m & (1 << i) && (sum += p) && set.push(i));
            if (sum <= v.budget && sum > bestT) {
                bestT = sum;
                best = set;
            }
        }
        // easy's random tries can all miss: then just the cheapest item
        k.mem.plan = best.length ? best : [items.indexOf(Math.min(...items))];
    }
    const cart = v.cart;
    const off = cart.find((i) => !k.mem.plan.includes(i));
    if (off !== undefined) return { move: { act: "toggle", i: off }, wait: r(k, 400, 900) };
    const on = k.mem.plan.find((i) => !cart.includes(i));
    if (on !== undefined) return { move: { act: "toggle", i: on }, wait: think(k, [1800, 4200], [900, 2200]) };
    return { move: { act: "lock" }, wait: r(k, 600, 1500) };
}

function pokerpickBot(v, k) {
    if (v.phase !== "pick" || v.myPick || v.over) return null;
    const g = G("pokerpick");
    const grid = k.state.grid;
    const pairs = [];
    for (let a = 0; a < 12; a++) for (let b = a + 1; b < 12; b++) pairs.push([a, b]);
    // easy only remembers a handful of the cards
    const pool = k.level === "hard" ? pairs : pairs.sort(() => k.rng() - 0.5).slice(0, 8);
    let best = pool[0];
    let bestS = null;
    for (const p of pool) {
        const s = g.evaluate([grid[p[0]], grid[p[1]], ...k.state.community]).score;
        if (!bestS || g.compare(s, bestS) > 0) {
            best = p;
            bestS = s;
        }
    }
    return { move: { pick: best }, wait: think(k, [4000, 12000], [2500, 7000]) };
}

// every sum of up to 4 tiles: tiles grouped into numbers, then any bracketing of + − × ÷ between them
function digitSums(n) {
    const out = [];
    const perms = (left, cur) => {
        if (cur.length) out.push(cur);
        left.forEach((x) => perms(left.filter((y) => y !== x), cur.concat(x)));
    };
    perms(range(n), []);
    const OPS = ["+", "-", "*", "/"];
    const trees = (units) => {
        if (units.length === 1) return [units[0].map((i) => "d" + i)];
        const res = [];
        for (let s = 1; s < units.length; s++) {
            for (const L of trees(units.slice(0, s))) for (const R of trees(units.slice(s))) for (const op of OPS) res.push(["(", ...L, op, ...R, ")"]);
        }
        return res;
    };
    const sums = [];
    for (const p of out) {
        // split p into consecutive groups
        for (let cut = 0; cut < 1 << (p.length - 1); cut++) {
            const units = [[p[0]]];
            for (let i = 1; i < p.length; i++) cut & (1 << (i - 1)) ? units.push([p[i]]) : units[units.length - 1].push(p[i]);
            if (units.length > 4) continue;
            trees(units).forEach((t) => sums.push(t));
        }
    }
    return sums;
}
let SUMS = null;
function digittargetBot(v, k) {
    if (v.phase !== "ask" || !v.digits || v.mine.exact || v.mine.out) return null;
    const g = G("digittarget");
    if (k.mem.q !== v.index) {
        k.mem.q = v.index;
        SUMS = SUMS || digitSums(4);
        const pool = k.level === "hard" ? SUMS : SUMS.filter(() => k.rng() < 0.08);
        const found = [];
        for (const t of pool) {
            const res = g.evaluate(t, v.digits);
            if (res.error) continue;
            const gap = Math.abs(res.v[0] / res.v[1] - v.target);
            found.push({ t, gap, len: t.length });
        }
        found.sort((a, b) => a.gap - b.gap || a.len - b.len);
        // a first rough try, then the best it finds
        const rough = found.find((f) => f.gap > 0 && f.gap <= 15) || found[Math.min(found.length - 1, 20)];
        k.mem.plan = [rough, found[0]].filter(Boolean);
        k.mem.at = k.now() + think(k, [12000, 30000], [6000, 18000]);
    }
    if (!k.mem.plan.length || k.now() < k.mem.at) return null;
    const f = k.mem.plan.shift();
    k.mem.at = k.now() + think(k, [8000, 18000], [4000, 10000]);
    return { move: { q: v.index, tokens: f.t }, wait: r(k, 300, 800) };
}

// backgammon: hard tries every way to play the roll and keeps the position it likes best
function bgScore(st, s) {
    const me = s === 0 ? 1 : -1;
    const dist = (who, i) => (who === 0 ? i + 1 : 24 - i);
    let v = 0;
    let mine = 0;
    let theirs = 0;
    st.board.forEach((n, i) => {
        if (n * me > 0) mine += Math.abs(n) * dist(s, i);
        if (n * me < 0) theirs += Math.abs(n) * dist(1 - s, i);
        if (n === me) {
            // a lone checker an enemy could land on
            const danger = st.board.some((m, j) => m * me < 0 && (s === 0 ? j > i : j < i) && Math.abs(j - i) <= 12);
            v -= danger ? 4 + (s === 0 ? 24 - i : i) / 8 : 1;
        }
        if (n * me >= 2) v += (s === 0 ? i <= 6 : i >= 17) ? 3 : 1.5;
    });
    mine += st.bar[s] * 25;
    theirs += st.bar[1 - s] * 25;
    return v + (theirs - mine) * 0.6 + st.bar[1 - s] * 6 + st.off[s] * 4;
}
function backgammonBot(v, k) {
    if (!v.myTurn) return null;
    const g = G("backgammon");
    const wait = think(k, [900, 1800], [600, 1200]);
    if (v.canEnd) return { move: { act: "end" }, wait };
    if (k.level !== "hard") {
        const m = pick(k, v.legal);
        return m ? { move: { act: "move", from: m.from, to: m.to, die: m.die }, wait } : null;
    }
    const id = k.state.turnId + ":" + k.state.done.length;
    if (k.mem.id !== id || !k.mem.plan || !k.mem.plan.length) {
        let layer = [{ st: k.state, seq: [] }];
        let done = [];
        const until = Date.now() + 500;
        while (layer.length && Date.now() < until) {
            const nextLayer = [];
            const seen = new Set();
            for (const x of layer) {
                const ms = g.legal(x.st);
                if (!ms.length) {
                    done.push(x);
                    continue;
                }
                for (const m of ms) {
                    const s2 = tryMove(g, x.st, k.seat, { act: "move", from: m.from, to: m.to, die: m.die });
                    if (!s2) continue;
                    const key = s2.board.join() + s2.bar.join() + s2.off.join();
                    if (seen.has(key)) continue;
                    seen.add(key);
                    nextLayer.push({ st: s2, seq: x.seq.concat(m) });
                }
            }
            layer = nextLayer;
        }
        done = done.concat(layer).filter((x) => x.seq.length);
        if (!done.length) return null;
        done.forEach((x) => (x.v = bgScore(x.st, k.seat)));
        done.sort((a, b) => b.v - a.v);
        k.mem.plan = done[0].seq.slice();
    }
    k.mem.id = k.state.turnId + ":" + (k.state.done.length + 1);
    const m = k.mem.plan.shift();
    return { move: { act: "move", from: m.from, to: m.to, die: m.die }, wait };
}

// rummy: dig for cards it can meld, meld everything it can, throw away the loneliest high card
function rummyBot(v, k) {
    if (v.turn !== k.seat) return null;
    const g = G("rummy500");
    const hand = v.myHand;
    const wait = think(k, [1000, 2200], [700, 1500]);
    if (v.phase === "draw") {
        const d = v.discard;
        const depth = k.level === "hard" ? Math.min(d.length, 4) : 1;
        for (let back = 1; back <= depth; back++) {
            const i = d.length - back;
            const cards = d.slice(i);
            if (g.findMeld(cards[0], hand.concat(cards), v.melds) && (k.level === "hard" || k.rng() < 0.5)) return { move: { act: "take", index: i }, wait };
        }
        return { move: { act: "draw" }, wait };
    }
    if (v.phase !== "meld") return null;
    const playOf = (c) => {
        const f = g.findMeld(c, hand, v.melds);
        if (!f) return null;
        return f.layoff !== undefined ? { act: "layoff", meld: f.layoff, cards: [c] } : { act: "meld", cards: f.cards };
    };
    if (v.must) {
        const p = playOf(v.must);
        return p ? { move: p, wait } : { move: { act: "undo" }, wait };
    }
    // keep one card back to discard; easy sometimes sits on melds
    if (hand.length > 1 && (k.level === "hard" || k.rng() < 0.7)) {
        for (const c of hand) {
            const p = playOf(c);
            if (p && p.cards.length < hand.length) return { move: p, wait: r(k, 700, 1300) };
        }
    }
    const near = (c) => hand.filter((x) => x !== c && (x[0] === c[0] || (suit(x) === suit(c) && Math.abs(rank(x) - rank(c)) <= 2))).length;
    const feeds = (c) => v.melds.some((m) => g.typeOf(m.cards.map((x) => x.c).concat(c)) === m.type);
    const order = hand.slice().sort((a, b) => near(a) - near(b) || (k.level === "hard" ? feeds(a) - feeds(b) : 0) || g.value(b) - g.value(a));
    return { move: { act: "discard", card: k.level === "hard" ? order[0] : pick(k, order.slice(0, 3)) }, wait };
}

// battle lines: only sees what a player sees, guesses hidden enemies from what's left of their army
function battlelinesBot(v, k) {
    if (v.winner !== null && v.winner !== undefined) return null;
    if (v.phase === "setup") {
        if (v.ready[k.seat]) return null;
        const king = v.units.find((u) => u.t === "K");
        if (k.level === "hard" && king && king.c !== 0 && king.c !== 5 && !k.mem.swapped) {
            k.mem.swapped = true;
            return { move: { act: "swap", a: king.c, b: k.rng() < 0.5 ? 0 : 5 }, wait: r(k, 1200, 2500) };
        }
        return { move: { act: "ready" }, wait: r(k, 1500, 4000) };
    }
    if (!v.myTurn || !v.moves.length) return null;
    const g = G("battlelines");
    const unit = (p) => v.units.find((u) => u.r === p[0] && u.c === p[1]);
    const enemy = v.units.filter((u) => u.seat !== k.seat);
    const left = ["R", "P", "S", "A", "K"].filter((t) => !v.lost.some((x) => x.seat !== k.seat && x.t === t) && !enemy.some((u) => u.t === t));
    const hidden = enemy.filter((u) => !u.t).length || 1;
    const fwd = k.seat === 0 ? -1 : 1;
    const odds = (a, d) => {
        const types = d.t ? [d.t] : left.length ? left : ["R", "P", "S"];
        let s = 0;
        types.forEach((t) => {
            const o = g.fight(a, t);
            s += (o === "win" ? (t === "K" ? 400 : 60) : o === "lose" ? (a === "K" ? -400 : -55) : -3) * (d.t ? 1 : 1 / types.length);
        });
        return s;
    };
    const threatened = (u, r0, c0) => enemy.some((e) => Math.abs(e.r - r0) + Math.abs(e.c - c0) === 1 && (!e.t || g.fight(e.t, u.t) === "win") && !(e.r === r0 && e.c === c0));
    const score = (m) => {
        const u = unit(m.from);
        const d = unit(m.to);
        if (m.k === "shoot") return d.t === "K" ? 1000 : 120;
        if (m.k === "attack") return odds(u.t, d) + (hidden < 3 ? 5 : 0);
        let s = (m.to[0] - m.from[0]) * fwd * (u.t === "K" ? -6 : 5);
        if (k.level === "hard" && threatened(u, m.to[0], m.to[1])) s -= u.t === "K" ? 300 : 25;
        if (k.level === "hard" && u.t === "A") s -= 4;
        return s + k.rng() * 3;
    };
    let ms = v.moves.slice();
    if (k.level !== "hard" && k.rng() < 0.35) ms = [pick(k, ms)];
    ms.sort((a, b) => score(b) - score(a));
    const m = ms[0];
    return { move: { act: m.k === "shoot" ? "shoot" : "move", from: m.from, to: m.to }, wait: think(k, [1000, 2400], [800, 1600]) };
}

function spitBot(v, k) {
    const s = k.seat;
    if (v.phase === "slap") {
        if (k.mem.slap === v.round) return null;
        k.mem.slap = v.round;
        const [a, b] = v.centre.map((c) => c.n);
        return { move: { act: "slap", pile: a <= b ? 0 : 1 }, wait: think(k, [900, 2200], [380, 800]) };
    }
    if (v.phase !== "play") return null;
    if (v.stuck) return v.votes[s] ? null : { move: { act: "spit" }, wait: r(k, 500, 1400) };
    const fits = G("spit").fits;
    const mine = v.layout[s];
    const moves = [];
    mine.forEach((p, from) => p.n && v.centre.forEach((c, to) => c.n && fits(p.top, c.top) && moves.push({ act: "play", from, to, card: p.top, saw: c.top })));
    const speed = think(k, [1100, 2000], [550, 950]);
    if (moves.length) return { moves, wait: speed };
    const empty = mine.findIndex((p) => !p.n);
    const deep = mine.findIndex((p) => p.n > 1);
    if (empty >= 0 && deep >= 0) return { move: { act: "move", from: deep, to: empty, card: mine[deep].top }, wait: speed };
    return null;
}

// ---------- word games ----------
function wordladderBot(v, k) {
    if (v.phase !== "ask" || v.mine.done || v.mine.out) return null;
    const path = k.state.rounds[k.state.index].path;
    const chain = v.mine.chain;
    if (k.mem.q !== v.index) {
        k.mem.q = v.index;
        k.mem.at = k.now() + think(k, [8000, 16000], [4000, 9000]);
    }
    if (k.now() < k.mem.at) return null;
    k.mem.at = k.now() + think(k, [7000, 15000], [3500, 8000]);
    // off the shortest path (it shouldn't be): back up
    const i = path.indexOf(chain[chain.length - 1]);
    if (i < 0 || chain.length - 1 !== i) return { move: { q: v.index, act: "undo" }, wait: 300 };
    return { move: { q: v.index, w: path[i + 1] }, wait: r(k, 200, 600) };
}
function wordmineBot(v, k) {
    if (v.phase !== "play" || v.me.quit) return null;
    const all = k.state.all;
    if (!k.mem.list) {
        const sorted = all.slice().sort((a, b) => (k.level === "hard" ? b.length - a.length : a.length - b.length) || k.rng() - 0.5);
        k.mem.list = sorted.slice(0, Math.ceil(sorted.length * (k.level === "hard" ? 0.6 : 0.3)));
        k.mem.at = k.now() + r(k, 3000, 6000);
    }
    if (k.now() < k.mem.at) return null;
    const w = k.mem.list.shift();
    if (!w) return v.timed ? null : { move: { act: "stop" }, wait: 800 };
    k.mem.at = k.now() + think(k, [5000, 9500], [2500, 5500]);
    return { move: { w }, wait: r(k, 200, 700) };
}
function scrambleBot(v, k) {
    if (v.phase !== "ask" || v.over || k.now() < v.lockUntil) return null;
    if (k.mem.q !== v.index) {
        k.mem.q = v.index;
        // the hint (first letter) makes it quicker
        k.mem.solveAt = k.now() + think(k, [11000, 30000], [5000, 15000]);
        k.mem.placed = 0;
    }
    const word = k.state.words[k.state.index].word;
    const hintAt = v.deadline - 16000;
    const at = v.hint ? Math.min(k.mem.solveAt, Math.max(hintAt, k.now()) + think(k, [3000, 8000], [1500, 4000])) : k.mem.solveAt;
    if (k.now() >= at) return { move: { q: v.index, guess: word }, wait: r(k, 200, 500) };
    // show tiles going down while it thinks
    const want = Math.min(word.length - 1, Math.floor(((k.now() - (at - 8000)) / 8000) * word.length));
    if (want > k.mem.placed) {
        k.mem.placed = want;
        return { move: { q: v.index, placed: want }, wait: r(k, 100, 300) };
    }
    return null;
}
function typingBot(v, k) {
    if (v.phase !== "play" || v.doneAt[k.seat] !== null) return null;
    if (k.mem.round !== v.round) {
        k.mem.round = v.round;
        k.mem.cps = ((k.level === "hard" ? r(k, 62, 82) : r(k, 32, 50)) * 5) / 60;
    }
    const n = Math.max(0, Math.min(v.len, Math.floor(((k.now() - v.startAt) / 1000) * k.mem.cps)));
    if (n === v.progress[k.seat] && n < v.len) return null;
    return { move: { round: v.round, text: v.sentence.slice(0, n) }, wait: r(k, 350, 550) };
}

// ---------- arcade ----------
function moleBot(v, k) {
    if (v.phase !== "play") return null;
    const t = k.now();
    const tried = (k.mem.tried = k.mem.tried || {});
    const live = v.moles.filter((m) => m.by === null && !tried[m.id] && m.appearAt <= t && m.hideAt > t + 150 && (m.type !== "bomb" || (k.level !== "hard" && k.rng() < 0.12)));
    if (!live.length || t < v.stunUntil[k.seat]) return null;
    const m = live.sort((a, b) => (b.type === "gold") - (a.type === "gold") || a.hideAt - b.hideAt)[0];
    tried[m.id] = true;
    const react = think(k, [420, 700], [260, 420]);
    const at = Math.max(t + 120, m.appearAt + react);
    if (at > m.hideAt) return null;
    return { move: { hole: m.hole, id: m.id }, at };
}
// race games: play it "in its head" and send the score when a person would finish
function aimBot(v, k) {
    if (v.myScore !== null || k.mem.sent) return null;
    k.mem.sent = true;
    const time = Math.round(think(k, [21, 32], [13, 19]) * 100) / 100;
    const misses = Math.floor(think(k, [1, 6], [0, 3]));
    if (time > 40) return { move: { score: 999 - 15, hits: 15 }, at: v.endAt };
    return { move: { score: Math.round((time + misses * 0.5) * 100) / 100, time, misses }, at: v.startAt + time * 1000 };
}
function stackBot(v, k) {
    if (v.myScore !== null || k.mem.sent || !v.puzzle) return null;
    k.mem.sent = true;
    const slice = G("stack").slice;
    let top = v.puzzle.base;
    const drops = [];
    let ms = 0;
    for (let i = 0; i < v.puzzle.speeds.length; i++) {
        // aim gets shakier as the blocks speed up
        const sd = (k.level === "hard" ? 0.012 : 0.028) * (0.6 + v.puzzle.speeds[i]);
        const x = top.x + (k.rng() + k.rng() + k.rng() - 1.5) * sd * 1.4;
        ms += 1000 / Math.max(0.6, v.puzzle.speeds[i]) * 0.7 + 250;
        if (ms > 58000) break;
        drops.push(Math.round(x * 10000) / 10000);
        const next = slice(top, x, top.w);
        if (!next) break;
        top = next;
    }
    let n = 0;
    top = v.puzzle.base;
    for (const d of drops) {
        const next = slice(top, d, top.w);
        if (!next) break;
        top = next;
        n++;
    }
    return { move: { score: n, drops }, at: v.startAt + Math.min(ms, 59000) };
}
function simonBot(v, k) {
    if (v.phase !== "input" || v.status[k.seat] !== "in") return null;
    const i = v.progress[k.seat];
    const key = v.level + ":" + i;
    if (k.mem.key === key) return null;
    k.mem.key = key;
    if (k.mem.level !== v.level) {
        k.mem.level = v.level;
        // where its memory slips this level (if it does)
        const slip = k.level === "hard" ? (v.len - 10) * 0.05 : (v.len - 5) * 0.07;
        k.mem.slip = k.rng() < slip ? Math.floor(k.rng() * v.len) : -1;
    }
    const right = v.seq[i];
    const color = i === k.mem.slip ? (right + 1 + Math.floor(k.rng() * 3)) % 4 : right;
    return { move: { level: v.level, i, color }, wait: i === 0 ? r(k, 500, 900) : think(k, [380, 620], [250, 400]) };
}
function pathBot(v, k) {
    if (v.phase !== "input" || k.mem.r === k.state.round) return null;
    if (k.state.answers[k.seat]) return null;
    k.mem.r = k.state.round;
    const path = k.state.path.slice();
    const slip = k.level === "hard" ? (path.length - 7) * 0.08 : (path.length - 4) * 0.1;
    if (k.rng() < slip) {
        const i = 1 + Math.floor(k.rng() * (path.length - 1));
        const wrong = range(25).filter((c) => !path.includes(c));
        path[i] = pick(k, wrong);
    }
    return { move: { r: k.state.round, cells: path }, wait: path.length * think(k, [650, 900], [380, 550]) + 600 };
}
// slide puzzle: weighted A* (fast, not always shortest, like a person)
function slideSolve(tiles, size, budget) {
    const S = require("./slide");
    const key = (b) => b.join(",");
    const open = [{ b: tiles, g: 0, f: S.distance(tiles, size) * 2, path: [] }];
    const seen = new Set([key(tiles)]);
    const until = Date.now() + budget;
    while (open.length && Date.now() < until) {
        let bi = 0;
        for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
        const cur = open.splice(bi, 1)[0];
        if (S.isSolved(cur.b)) return cur.path;
        const gap = cur.b.indexOf(0);
        for (const c of [gap - 1, gap + 1, gap - size, gap + size]) {
            if (c < 0 || c >= cur.b.length || !S.adjacent(c, gap, size)) continue;
            const b = cur.b.slice();
            b[gap] = b[c];
            b[c] = 0;
            const kk = key(b);
            if (seen.has(kk)) continue;
            seen.add(kk);
            open.push({ b, g: cur.g + 1, f: cur.g + 1 + S.distance(b, size) * 2.2, path: cur.path.concat(cur.b[c]) });
        }
        if (open.length > 60000) open.splice(0, open.length - 30000);
    }
    return null;
}
function slideBot(v, k) {
    if (v.phase !== "ask" || !v.tiles || k.mem.q === v.index) return null;
    const mine = k.state.doneAt[k.seat] !== null || k.state.out[k.seat];
    if (mine) return null;
    k.mem.q = v.index;
    const round = k.state.rounds[k.state.index];
    const size = round.size;
    const moves = slideSolve(v.tiles, size, 200);
    if (!moves) return { move: { q: v.index, act: "out" }, wait: r(k, 30000, 50000) };
    const per = think(k, [900, 1500], [450, 800]);
    return { move: { q: v.index, moves }, wait: Math.min(moves.length * per + 1500, k.state.timed ? round.limit - 2500 : 1e9) };
}

function hedgeBot(v, k) {
    if (!v.myTurn) return null;
    const g = G("hedgerun");
    const me = k.seat;
    // the rival closest to home
    const them = range(v.pos.length).filter((s) => s !== me).sort((a, b) => v.dist[a] - v.dist[b])[0];
    const wait = think(k, [1200, 2600], [900, 1800]);
    const d = g.distances(v.walls, v.goal[me]);
    const step = v.moves.slice().sort((a, b) => d[a[0]][a[1]] - d[b[0]][b[1]])[0];
    const stepMove = step ? { act: "move", r: step[0], c: step[1] } : null;
    const [mine, theirs] = [v.dist[me], v.dist[them]];
    // behind (they move after me, so a tie is behind too): look for the hedge that hurts them most
    const wantWall = v.left[me] > 0 && theirs <= mine && (k.level === "hard" || k.rng() < 0.35);
    if (wantWall) {
        let best = null;
        for (const o of ["h", "v"]) for (let rr = 0; rr < 8; rr++) for (let cc = 0; cc < 8; cc++) {
            const s = tryMove(g, k.state, me, { act: "wall", o, r: rr, c: cc });
            if (!s) continue;
            const gain = g.distances(s.walls, v.goal[them])[s.pos[them][0]][s.pos[them][1]] - theirs - (g.distances(s.walls, v.goal[me])[s.pos[me][0]][s.pos[me][1]] - mine);
            if (!best || gain > best.gain) best = { gain, p: { act: "wall", o, r: rr, c: cc } };
        }
        if (best && best.gain >= (theirs <= 2 ? 1 : 2)) return { move: best.p, wait };
    }
    return stepMove ? { move: stepMove, wait } : null;
}

function cycleBot(v, k) {
    if ((v.phase !== "play" && v.phase !== "count") || v.crashed[k.seat]) return null;
    if (k.mem.tick === v.tick && k.mem.round === v.round) return null;
    k.mem.tick = v.tick;
    k.mem.round = v.round;
    const W = v.w, H = v.h;
    const grid = k.state.grid;
    const head = v.trails[k.seat][v.trails[k.seat].length - 1];
    const D = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
    const OPP = { up: "down", down: "up", left: "right", right: "left" };
    const cur = (k.state.queue[k.seat] || []).slice(-1)[0] || v.dirs[k.seat];
    const nextOf = (i, dir) => {
        const x = (i % W) + D[dir][0], y = Math.floor(i / W) + D[dir][1];
        return x < 0 || y < 0 || x >= W || y >= H ? -1 : y * W + x;
    };
    const free = (i) => i >= 0 && grid[i] === -1;
    // room left if it goes this way (flood fill, capped)
    const room = (start) => {
        const seen = new Set([start]);
        const q = [start];
        for (let j = 0; j < q.length && seen.size < 400; j++) {
            for (const dir of ["up", "down", "left", "right"]) {
                const n = nextOf(q[j], dir);
                if (free(n) && !seen.has(n)) {
                    seen.add(n);
                    q.push(n);
                }
            }
        }
        return seen.size;
    };
    const runOf = (dir) => {
        let i = head, n = 0;
        while (n < 6 && free((i = nextOf(i, dir)))) n++;
        return n;
    };
    const opts = ["up", "down", "left", "right"].filter((d) => d !== OPP[cur]).map((dir) => {
        const n = nextOf(head, dir);
        if (!free(n)) return { dir, s: -1e9 };
        const s = (k.level === "hard" ? room(n) : 0) + runOf(dir) * 3 + (dir === cur ? 2 : 0) + k.rng();
        return { dir, s };
    });
    opts.sort((a, b) => b.s - a.s);
    const best = opts[0];
    // easy looks only a step ahead and sometimes too late
    if (k.level !== "hard" && runOf(cur) > 1 && k.rng() < 0.93) return null;
    if (best.dir === cur || best.s < -1e8) return null;
    return { move: { dir: best.dir, round: v.round }, wait: 1 };
}

function lavaBot(v, k) {
    if (v.phase !== "play" || !v.alive[k.seat]) return null;
    const [C, R] = v.dims;
    const t = v.tiles;
    const [x, y] = v.dots[k.seat];
    const at = (c, r) => (c < 0 || r < 0 || c >= C || r >= R ? "3" : t[r * C + c]);
    const ok = (c, r) => at(c, r) === "0" || (k.level !== "hard" && at(c, r) === "1" && k.rng() < 0.5);
    let best = null;
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        if (!ok(c, r)) continue;
        let around = 0;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) around += at(c + dc, r + dr) === "0" ? 1 : 0;
        const others = v.dots.filter((d, s) => s !== k.seat && v.alive[s] && Math.hypot(d[0] - c - 0.5, d[1] - r - 0.5) < 1.2).length;
        const s = around * (k.level === "hard" ? 1.2 : 0.6) - Math.hypot(c + 0.5 - x, r + 0.5 - y) * 0.9 - others * 2;
        if (!best || s > best.s) best = { s, c, r };
    }
    if (!best) return null;
    const dx = best.c + 0.5 - x, dy = best.r + 0.5 - y;
    const m = Math.hypot(dx, dy);
    const move = m < 0.12 ? { x: 0, y: 0 } : { x: dx / Math.max(m, 0.5), y: dy / Math.max(m, 0.5) };
    return { move, wait: think(k, [260, 420], [110, 180]) };
}

// Crowd Control: each bot works its own part of the robot, reading only what the TV shows. Legs take turns: the back
// leg lifts and swings forward, the front one plants and pushes back. The balance bot leans against the tilt; the
// jetpack bot fires at holes and when the robot is stuck.
function crowdBot(v, k) {
    if (v.phase !== "play" || !v.me) return null;
    const part = v.me.part, m = k.mem, b = v.bot;
    const hard = k.level === "hard";
    const wait = think(k, [170, 280], [90, 130]);
    if (v.fallen) { m.mode = null; return { move: part === "lean" ? { x: 0 } : part === "jet" ? { on: false } : { x: 0, y: 0 }, wait }; }
    const ground = (x) => { let h = null; for (const q of v.boxes) if (x >= q[0] && x <= q[1] && (h === null || q[2] > h)) h = q[2]; return h; };
    // hopelessly stuck for a while: back to the last flag
    if (!m.prog || b[0][0] > m.prog.x + 0.3 || b[0][0] < m.prog.x - 1) m.prog = { x: b[0][0], t: k.now() };
    if (k.now() - m.prog.t > 15000 + k.seat * 500) { m.prog = null; return { move: { act: "reset" }, wait }; }
    const tilt = Math.atan2(b[1][0] - b[0][0], b[1][1] - b[0][1]);
    if (part === "lean") return { move: { x: Math.max(-1, Math.min(1, 0.2 - tilt * (hard ? 2.2 : 1.4) + (hard ? 0 : (k.rng() - 0.5) * 0.4))) }, wait };
    const front = Math.max(b[3][0], b[5][0]);
    if (part === "jet") {
        m.track = m.track || { x: b[0][0], t: k.now() };
        if (b[0][0] > m.track.x + 0.3) m.track = { x: b[0][0], t: k.now() };
        let hole = false;
        for (let d = 0.15; d < 0.9; d += 0.1) if (ground(front + d) === null) hole = true;
        const stuck = k.now() - m.track.t > (hard ? 2500 : 4000);
        m.firing = (hole && (v.on[0] || v.on[1] || m.firing)) || stuck;
        return { move: { on: m.firing }, wait };
    }
    const leg = part === "legL" ? 0 : 1;
    const me = leg ? 5 : 3, other = leg ? 3 : 5;
    const fx = b[me][0] - b[0][0], ox = b[other][0] - b[0][0];
    if (!m.mode) m.mode = fx < ox ? "swing" : "push";
    if (m.mode === "push" && fx < -0.2 && (ox > fx + 0.1 || (leg === 0 && ox > fx - 0.1)) && v.on[1 - leg]) m.mode = "swing";
    else if (m.mode === "swing" && fx > (hard ? 0.32 : 0.25)) m.mode = "push";
    // something taller ahead: lift that foot higher
    const here = ground(b[me][0]) ?? 0;
    let step = false;
    for (let d = 0.05; d < 0.6; d += 0.05) { const g = ground(b[me][0] + d); if (g !== null && g > here + 0.06) step = true; }
    const noise = hard ? 0 : (k.rng() - 0.5) * 0.5;
    const move = m.mode === "swing" ? { x: 0.75 + noise, y: step ? -1 : -0.55 } : { x: -0.55 + noise, y: 0.3 };
    move.x = Math.max(-1, Math.min(1, move.x));
    return { move, wait };
}

// Odd Bot Out: write a line from the stock of human-sounding answers (hard sometimes writes like a robot on purpose,
// to draw votes); vote for the answer that reads flattest. Easy votes more or less at random.
function oddbotBot(v, k) {
    const P = G("oddbot").PROMPTS.find((p) => p[0] === v.prompt);
    if (v.phase === "write" && !v.me.answer) {
        const robot = ["It is " + v.prompt.toLowerCase().replace(/^(a|an|the) /, ""), "I like " + v.prompt.toLowerCase().split(" ").slice(-1)[0] + "s", "Normal " + v.prompt.split(" ").slice(-1)[0]];
        const text = k.level === "hard" && k.rng() < 0.3 ? pick(k, robot) : pick(k, P ? P[2] : ["No idea", "Ask my mom"]);
        return { move: { act: "answer", text }, wait: think(k, [9000, 30000], [6000, 20000]) };
    }
    if (v.phase === "vote" && v.me.vote === null) {
        const opts = v.list.map((t, i) => i).filter((i) => i !== v.me.mine);
        // flat-sounding: short plain words, no jokes or punctuation, "I am"-style statements
        const flat = (t) => (/\b(i am|is|are|things?|normal|place|food|people)\b/i.test(t) ? 2 : 0) + (/[?!',]/.test(t) ? -1.5 : 0) + (t.split(" ").length <= 4 ? 0.8 : 0);
        const kk = k.level === "hard" ? opts.slice().sort((a, b) => flat(v.list[b]) + k.rng() * 1.5 - flat(v.list[a]) - k.rng() * 1.5)[0] : pick(k, opts);
        return { move: { act: "vote", k: kk }, wait: think(k, [5000, 20000], [4000, 14000]) };
    }
    return null;
}

// Silhouette: bots can't see the TV, so they go off the letter hints on the phone: once the letter count shows they
// guess pictures whose name fits it, and the first letter narrows it further. Hard guesses sooner and more often.
function silhouetteBot(v, k) {
    if (v.phase !== "show" || v.me.got || !v.hint || k.now() < v.startAt) return null;
    const G1 = G("silhouette");
    const shape = (ans) => ans.split(" ").map((w) => w.length).join(",");
    const want = v.hint.split("   ").map((w) => w.split(" ").length).join(",");
    const first = /[A-Z]/.test(v.hint) ? v.hint.match(/[A-Z]/)[0].toLowerCase() : null;
    const tried = new Set(v.me.tries.map((t) => t.toLowerCase()));
    const fits = G1.PICS.map((p) => p[1]).filter((a) => shape(a) === want && (!first || a[0] === first) && !tried.has(a));
    if (!fits.length) return null;
    return { move: { act: "guess", text: pick(k, fits) }, wait: think(k, [2500, 6000], [1200, 3000]) };
}

// Weather Makers: drop clouds anywhere but your own goal's place (your weather there would only crowd out the weather
// you need). At the end, guess goals that aren't the player's own weather; hard also reads the clouds: whoever kept
// their weather away from a place probably wanted something else there.
function weatherBot(v, k) {
    if (v.phase === "day" && v.left[k.seat] > 0) {
        const mine = v.spots.indexOf(v.me.goal.spot);
        const opts = k.level === "hard" ? v.spots.map((_, i) => i).filter((i) => i !== mine) : v.spots.map((_, i) => i);
        return { move: { act: "drop", spot: pick(k, opts) }, wait: think(k, [1200, 3000], [700, 1800]) };
    }
    if (v.phase === "guess" && !v.me.guess) {
        const all = v.history;
        const away = (o, spot) => all.reduce((t, d) => t + ((d.clouds[v.spots.indexOf(spot)] || {})[v.power[o]] || 0), 0);
        const picks = {};
        v.power.forEach((w, o) => {
            if (o === k.seat) return;
            const opts = v.list.map((g, i) => i).filter((i) => i !== v.me.mine && v.list[i].weather !== w);
            const pool = opts.length ? opts : v.list.map((g, i) => i);
            picks[o] = k.level === "hard" ? pool.slice().sort((a, b) => away(o, v.list[a].spot) - away(o, v.list[b].spot) + (k.rng() - 0.5) * 2)[0] : pick(k, pool);
        });
        return { move: { act: "guess", picks }, wait: think(k, [8000, 25000], [5000, 15000]) };
    }
    return null;
}

// Ghost Writer: bots don't know anyone, so they write a stock answer for the prompt and guess at random (hard never
// guesses itself as the writer of someone else's answer, and spreads its guesses around).
function ghostBot(v, k) {
    if (v.phase === "write" && !v.me.answer) {
        const P = G("ghost").PROMPTS.find((p) => p[0] === v.prompt);
        return { move: { act: "answer", text: pick(k, P ? P[1] : ["No comment"]) }, wait: think(k, [10000, 40000], [8000, 25000]) };
    }
    if (v.phase === "guess" && !v.me.mine) {
        const who = Array.from({ length: k.n }, (_, i) => i);
        if (v.me.pick.about === null) return { move: { act: "pick", what: "about", s: pick(k, who) }, wait: think(k, [3000, 9000], [2000, 6000]) };
        if (v.me.pick.by === null) return { move: { act: "pick", what: "by", s: pick(k, who.filter((s) => s !== k.seat && s !== v.me.pick.about)) }, wait: think(k, [1500, 5000], [1000, 3000]) };
    }
    return null;
}

// Secret Twins: pick an answer (hard leans on the first option, the obvious one a twin might also go for). To name a
// twin, hard checks everyone against its own matches: a twin picked the same on rounds you matched, and never on
// rounds you didn't. Easy guesses half the time.
function twinsBot(v, k) {
    if (v.phase === "pick" && v.me.pick === null) {
        const kk = k.level === "hard" && k.rng() < 0.5 ? 0 : Math.floor(k.rng() * v.options.length);
        return { move: { act: "pick", k: kk }, wait: think(k, [3000, 12000], [2000, 8000]) };
    }
    if (v.phase === "guess" && v.me.guess === null) {
        const fit = (o) => v.history.reduce((t, h, i) => {
            const mine = h.picks[k.seat], theirs = h.picks[o];
            if (mine === null || theirs === null) return t;
            const same = mine === theirs, hit = v.me.matches[i];
            return t + (hit ? (same ? 2 : v.trio ? 0 : -2) : same ? -3 : 0.3);
        }, 0);
        const others = Array.from({ length: k.n }, (_, i) => i).filter((o) => o !== k.seat);
        const s = k.level === "hard" || k.rng() < 0.5 ? others.slice().sort((a, b) => fit(b) - fit(a) + (k.rng() - 0.5) * 0.5)[0] : pick(k, others);
        return { move: { act: "guess", s }, wait: think(k, [6000, 20000], [4000, 12000]) };
    }
    return null;
}

// Tilt Relay: every bot works out the same plan (nearest star a few cells away, else the goal), steers the marble
// toward the next cell on the way, and holds its own direction(s) when that's the way the marble needs pushing.
// Easy bots take a moment to notice a swap and steer looser.
function tiltBot(v, k) {
    if (v.phase !== "play" || !v.me || v.fallen) return null;
    const m = k.mem, hard = k.level === "hard";
    const T = G("tilt");
    if (m.swaps !== v.swaps) { m.swaps = v.swaps; m.seen = k.now() + think(k, [900, 1800], [250, 500]); }
    if (k.now() < m.seen) return null;
    const w = v.w, [bx, by] = v.ball;
    const at = Math.floor(by) * w + Math.floor(bx);
    const cellOf = (p) => Math.floor(p[1]) * w + Math.floor(p[0]);
    let path = T.route(v.cell, w, v.h, at, v.goal);
    for (const s of v.stars) { const r = T.route(v.cell, w, v.h, at, cellOf(s)); if (r.length <= 4 && r.length < path.length) path = r; }
    const ctr = (c) => [c % w + 0.5, Math.floor(c / w) + 0.5];
    let aim = ctr(path[Math.min(1, path.length - 1)]);
    // not lined up with the way to the next cell yet: get back to the middle of this one first
    if (path.length > 1) {
        const here = ctr(at), horiz = Math.abs(aim[0] - here[0]) > 0.5;
        const off = horiz ? Math.abs(by - here[1]) : Math.abs(bx - here[0]);
        if (off > 0.14) aim = horiz ? [bx + (aim[0] - bx) * 0.2, here[1]] : [here[0], by + (aim[1] - by) * 0.2];
    }
    // straight run ahead: allowed to go faster
    const straight = path.length > 2 && ((path[2] - path[1]) === (path[1] - path[0]));
    const spd = (straight ? 2.6 : 1.5) * (hard ? 1 : 0.8);
    const dx = aim[0] - bx, dy = aim[1] - by, d = Math.hypot(dx, dy) || 1;
    const want = [dx / d * Math.min(spd, d * 4), dy / d * Math.min(spd, d * 4)];
    // velocity from the last look
    const vel = m.last ? [(bx - m.last[0]) / Math.max(0.05, (k.now() - m.last[2]) / 1000), (by - m.last[1]) / Math.max(0.05, (k.now() - m.last[2]) / 1000)] : [0, 0];
    m.last = [bx, by, k.now()];
    const a = [want[0] - vel[0], want[1] - vel[1]];
    const gate = hard ? 0.25 : 0.45;
    const noise = hard ? 0 : (k.rng() - 0.5) * 0.4;
    for (const dir of v.me.hold) {
        const on = a[0] * T.VEC[dir][0] + a[1] * T.VEC[dir][1] + noise > gate;
        if (on !== v.me.press.includes(dir)) return { move: { d: dir, on }, wait: think(k, [160, 260], [70, 110]) };
    }
    return null;
}

// Mixtape: a hard bot writes a tidy groove (kick on the beat, snare on 2 and 4, a melody that steps and lands home);
// an easy bot scatters notes. Votes go to the busiest-but-not-cluttered bar, or at random for easy bots.
function mixtapeBot(v, k) {
    const m = k.mem;
    if (v.phase === "make" && !v.me.done) {
        if (m.round === v.round) return { move: { act: "done", on: true }, wait: think(k, [2000, 6000], [1000, 3000]) };
        m.round = v.round;
        const bar = { d: v.me.bar.d.slice(), n: v.me.bar.n.slice(), s: { ...v.me.bar.s } };
        if (k.rng() < 0.5) bar.s.lead = Math.floor(k.rng() * 5);
        const bits = (list) => list.reduce((t, i) => t | (1 << i), 0);
        if (k.level === "hard") {
            bar.d = [bits(k.rng() < 0.5 ? [0, 4] : [0, 3, 4]), bits([2, 6]), bits(k.rng() < 0.5 ? [0, 1, 2, 3, 4, 5, 6, 7] : [1, 3, 5, 7])];
            let d = Math.floor(k.rng() * 3) + 2;
            for (let s = 0; s < 8; s++) {
                if (s % 2 && k.rng() < 0.5) { bar.n[s] = -1; continue; }
                d = Math.max(0, Math.min(7, d + pick(k, [-1, 1, 1, -2, 2, 0])));
                bar.n[s] = s === 7 ? 0 : d;
            }
        } else {
            for (let r = 0; r < 3; r++) bar.d[r] = bar.d[r] | bits([0, 1, 2, 3, 4, 5, 6, 7].filter(() => k.rng() < 0.3));
            for (let s = 0; s < 8; s++) if (k.rng() < 0.6) bar.n[s] = Math.floor(k.rng() * 8);
        }
        return { move: { act: "set", bar }, wait: think(k, [15000, 50000], [10000, 30000]) };
    }
    if (v.phase === "vote" && v.me.vote === null) {
        const others = v.bars.map((_, b) => b).filter((b) => b !== v.me.mine);
        const fit = (b) => -Math.abs(G("mixtape").notes(v.bars[b]) - 16) + k.rng() * 4;
        const b = k.level === "hard" ? others.sort((a, c) => fit(c) - fit(a))[0] : pick(k, others);
        return { move: { act: "vote", b }, wait: think(k, [3000, 15000], [2000, 8000]) };
    }
    return null;
}

// Heist Crew: crew bots flash red any square their own guards or cameras will watch on the thief's next move (that's
// all the TV shows the thief, so it's fair). A thief bot heads for the nearest loot it can still carry out in time,
// steps around red squares (waiting when it has to), and walks out the door when time gets short.
// Heist Crew: the thief bot stands in for a whole crew reading notes out. It plans with the real schedules (an easy
// bot misses one guard or camera, like a note nobody read out), tries loot orders, and keeps the best plan that gets
// out. Crew bots only vote in mole mode.
function heistBot(v, k) {
    const H = G("heist");
    if (v.phase === "vote") {
        if (v.me.vote !== undefined) return null;
        const others = Array.from({ length: k.n }, (_, i) => i).filter((s) => s !== k.seat);
        return { move: { act: "vote", s: k.rng() < 0.35 ? -1 : pick(k, others) }, wait: think(k, [4000, 12000], [3000, 8000]) };
    }
    if (v.phase !== "plan" || !v.me.thief) return null;
    if (k.mem.lv !== v.level) { k.mem.lv = v.level; k.mem.at = 0; k.mem.sent = false; }
    if (!k.mem.at) { k.mem.at = k.now() + think(k, [15000, 40000], [10000, 25000]); return null; }
    if (k.now() < k.mem.at) return null;
    if (k.mem.sent) return { move: { act: "go" }, wait: think(k, [2000, 5000], [1000, 3000]) };
    const real = k.state.map, hard = k.level === "hard";
    const m = { ...real, guards: real.guards.slice(), cams: real.cams.slice() };
    if (!hard) { if (m.cams.length && k.rng() < 0.5) m.cams.splice(Math.floor(k.rng() * m.cams.length), 1); else if (m.guards.length > 1) m.guards.splice(Math.floor(k.rng() * m.guards.length), 1); }
    const n = m.loot.length, orders = [];
    for (let a = 0; a < n; a++) { orders.push([a]); for (let b = 0; b < n; b++) if (b !== a && (hard || orders.length < 8)) orders.push([a, b]); }
    let best = null;
    for (const o of orders) {
        if (o.length > 1 && m.loot[o[0]].heavy) continue;
        const p = H.planFor(m, o);
        if (p && H.pathTime(real, p.steps) > real.ticks) continue;
        if (!p) continue;
        const val = o.reduce((t, x) => t + m.loot[x].v, 0) - (hard ? 0 : p.t * 3);
        if (!best || val > best.val) best = { val, steps: p.steps };
    }
    if (!best) return { move: { act: "go" }, wait: 500 };
    k.mem.sent = true;
    return { move: { act: "path", steps: best.steps }, wait: 400 };
}

// Excuse Machine: bots put spare words in, fill an excuse template with their secret words, vote at
// random, and guess the forced word in each excuse (hard bots go for the oddest-looking word).
function excuseBot(v, k) {
    const X = G("excuse");
    if (v.phase === "words" && v.me.entered.length < 4) {
        const list = X.SPARE.slice().sort(() => k.rng() - 0.5).slice(0, 8).map((t) => ({ act: "word", t }));
        return { moves: list, wait: think(k, [3000, 9000], [2000, 5000]) };
    }
    if (v.phase === "write" && v.me.writing && !v.me.done) {
        // easy bots sometimes leave a word out (it's optional)
        const w = v.me.words.slice().sort(() => k.rng() - 0.5).map((x) => (k.level === "hard" || k.rng() < 0.7 ? x : pick(k, X.SPARE)));
        const t = pick(k, X.TEMPLATES).replace(/\{(\d)\}/g, (_, i) => w[+i]);
        return { move: { act: "done", t }, wait: think(k, [20000, 60000], [15000, 40000]) };
    }
    if (v.phase === "vote") {
        const others = v.texts.map((_, b) => b).filter((b) => b !== v.me.mine);
        if (v.me.voter && v.me.vote === null) return { move: { act: "vote", b: pick(k, others) }, wait: think(k, [6000, 20000], [4000, 12000]) };
        const b = others.find((o) => v.me.spots[o] === null);
        if (b === undefined) return null;
        const words = v.texts[b].toLowerCase().replace(/[^a-z' ]/g, " ").split(/\s+/).filter((x) => x.length > 2);
        const w = k.level === "hard" ? words.slice().sort((a, c) => c.length - a.length + (k.rng() - 0.5) * 3)[0] : pick(k, words);
        return { move: { act: "spot", b, w }, wait: think(k, [2000, 6000], [1500, 4000]) };
    }
    return null;
}

// Traffic Jam: each bot watches its own lights and switches one when the red side is backing up more than the green
// side (hard bots also rush to clear a queue that's nearly full, and let ambulances through first).
function trafficBot(v, k) {
    if (v.phase !== "play") return null;
    const hard = k.level === "hard";
    k.mem.flip = k.mem.flip || {};
    const weight = (q) => q.length + (q.includes("a") ? 4 : 0) + (hard && q.length >= v.cap - 1 ? 4 : 0);
    let best = null;
    for (const i of v.me.mine) {
        const L = v.lights[i], q = v.q[i];
        if (L.broken || L.yellow || v.t - (k.mem.flip[i] || -9) < (hard ? 3 : 5)) continue;
        const green = L.go === "ns" ? weight(q.n) + weight(q.s) : weight(q.e) + weight(q.w);
        const red = L.go === "ns" ? weight(q.e) + weight(q.w) : weight(q.n) + weight(q.s);
        const gap = red - green - (hard ? 1 : 2);
        if (gap > 0 && (!best || gap > best.gap)) best = { i, gap };
    }
    if (!best) return null;
    k.mem.flip[best.i] = v.t;
    return { move: { act: "flip", i: best.i }, wait: think(k, [600, 1400], [150, 400]) };
}

// Hide in the Picture: bots draw a quick doodle (a blob with a few lines) in the scene's colours, hide it on top of
// something busy, search by tapping (hard bots spot drawings more often), and mostly vote that drawings look right.
function hideoutBot(v, k) {
    const hard = k.level === "hard", me = v.me;
    if (v.phase === "draw" && !me.searcher && !v.drawn[k.seat]) {
        if (!me.prompt) return { move: { act: "pick", t: me.choices[Math.floor(k.rng() * me.choices.length)] }, wait: think(k, [2000, 6000], [1500, 4000]) };
        const n = v.theme.colors.length, c1 = Math.floor(k.rng() * (n - 2)), pts = [];
        for (let a = 0; a <= 12; a++) pts.push(Math.round(50 + 30 * Math.cos(a / 2)), Math.round(50 + 26 * Math.sin(a / 2)));
        const strokes = [{ c: c1, w: 3, p: pts }, { c: n - 1, w: 2, p: [35, 45, 45, 45] }, { c: n - 1, w: 2, p: [55, 45, 65, 45] }, { c: (c1 + 3) % n, w: 2, p: [40, 62, 50, 68, 60, 62] }];
        return { move: { act: "done", s: strokes }, wait: think(k, [20000, 60000], [15000, 40000]) };
    }
    if (v.phase === "hide" && !me.searcher && me.place && !v.placed[k.seat]) {
        const spot = { x: 60 + k.rng() * (v.W - 120), y: 60 + k.rng() * (v.H - 120) };
        const size = v.theme.size * (v.MIN + k.rng() * (hard ? 0.3 : 0.9));
        return { moves: [{ act: "place", x: spot.x, y: spot.y, r: Math.round(k.rng() * 60 - 30), s: size }, { act: "done" }].slice(0, k.mem.placed ? 2 : 1), wait: think(k, [4000, 15000], [3000, 10000]), ...(k.mem.placed = true, {}) };
    }
    if (v.phase === "seek" && me.searcher && v.tapsLeft > 0) {
        const open = v.pieces.filter((p) => p.found === null);
        if (!open.length) return null;
        const hit = k.rng() < (hard ? 0.5 : 0.28), p = open[Math.floor(k.rng() * open.length)];
        const x = hit ? p.x + (k.rng() - 0.5) * p.s * 0.6 : 40 + k.rng() * (v.W - 80), y = hit ? p.y + (k.rng() - 0.5) * p.s * 0.6 : 40 + k.rng() * (v.H - 80);
        return { moves: [{ act: "view", x, y, z: 2 }, { act: "tap", x, y }].slice(k.mem.look === v.tapsLeft ? 1 : 0, k.mem.look === v.tapsLeft ? 2 : 1), wait: think(k, [3000, 8000], [2000, 5000]), ...(k.mem.look = v.tapsLeft, {}) };
    }
    if (v.phase === "check" && me.votes) {
        if (v.voted[k.seat]) return null;
        return { moves: v.pieces.map((p, j) => (me.votes[j] === undefined ? { act: "vote", b: j, ok: k.rng() < (hard ? 0.9 : 0.75) } : null)).filter(Boolean), wait: think(k, [3000, 9000], [2000, 6000]) };
    }
    if (v.phase !== "hide") k.mem.placed = false;
    return null;
}

// Monster Mash: doodle each part, build a monster from the hand (one of each kind in its spot), vote for a random other
const MM_SPOT = { head: [200, 85, 1.4], torso: [200, 200, 1.7], "left arm": [95, 190, 1.3], "right arm": [305, 190, 1.3], "left leg": [155, 320, 1.4], "right leg": [245, 320, 1.4], accessory: [285, 55, 1] };
const MM_NAMES = ["Gloopy", "Sir Stompsalot", "Mrs. Munch", "Big Steve", "Wobbles", "The Sockmonster", "Lord Fangs", "Tiny Terror", "Bonkers", "Grumbleguts"];
function monsterBot(v, k) {
    const r = k.rng || Math.random, me = v.me, hard = k.level !== "easy";
    if (v.phase === "draw") {
        if (me.part >= v.kinds.length) return null;
        const pts = [], cx = 30 + r() * 40, cy = 30 + r() * 40, rad = 14 + r() * 16;
        for (let a = 0; a <= 12; a++) pts.push(Math.round(cx + Math.cos(a / 2) * rad), Math.round(cy + Math.sin(a / 2) * rad * 1.3));
        const s = [{ c: Math.floor(r() * v.colors.length), w: 3, p: pts.map((x) => Math.max(0, Math.min(100, x))) }, { c: 0, w: 1, p: [Math.round(cx - 6), Math.round(cy - 4), Math.round(cx + 6), Math.round(cy - 4)] }];
        return { move: { act: "part", k: me.part, s }, wait: 1500 + r() * (hard ? 4000 : 9000) };
    }
    if (v.phase === "build") {
        if (v.built[me.seat] || !me.hand) return null;
        if (me.build.pieces.length) return { move: { act: "done" }, wait: 1500 + r() * 3000 };
        const pieces = [], used = new Set();
        Object.keys(MM_SPOT).forEach((kind) => {
            const p = me.hand.find((h) => h.kind === kind && !used.has(h.id)) || me.hand.find((h) => !used.has(h.id));
            if (!p) return;
            used.add(p.id);
            const [x, y, sz] = MM_SPOT[kind];
            pieces.push({ p: p.id, x: x + Math.round((r() - 0.5) * 20), y: y + Math.round((r() - 0.5) * 20), r: Math.round((r() - 0.5) * (hard ? 20 : 60)), s: sz, f: r() < 0.2 });
        });
        return { move: { act: "build", b: { pieces, name: MM_NAMES[Math.floor(r() * MM_NAMES.length)] } }, wait: 4000 + r() * (hard ? 10000 : 25000) };
    }
    if (v.phase === "vote") {
        if (me.vote !== null && me.vote !== undefined) return null;
        const opts = v.monsters.map((_, b) => b).filter((b) => b !== me.mine);
        if (!opts.length) return null;
        return { move: { act: "vote", b: opts[Math.floor(r() * opts.length)] }, wait: 2000 + r() * 6000 };
    }
    return null;
}

// Blueprint: builders "listen" (they read the target, standing in for the architect talking) and paint it in
// a few batches with some mistakes; the saboteur paints their own version; votes are guesses
function blueprintBot(v, k) {
    const r = k.rng || Math.random, me = v.me, hard = k.level !== "easy", st = k.state;
    if (v.phase === "build" && !me.architect && !v.done[me.seat]) {
        if (k.mem.round !== v.round) { k.mem.round = v.round; k.mem.step = 0; }
        const z = v.size, tgt = me.sab ? (v.twist.id === "mirror" ? me.bp.map((_, i) => me.bp[Math.floor(i / z) * z + (z - 1 - (i % z))]) : me.bp) : st.target;
        if (k.mem.step >= 3) return { move: { act: "done" }, wait: 1500 + r() * 4000 };
        const miss = hard ? 0.12 : 0.35, cells = [];
        tgt.forEach((c, i) => {
            if (i % 3 !== k.mem.step) return;
            let want = r() < miss ? (r() < 0.5 ? -1 : Math.floor(r() * 6)) : c;
            if (want >= 0 && !me.hues.includes(want)) return;
            if (me.grid[i] !== want && (want >= 0 || v.mode !== "team")) cells.push([i, want]);
        });
        k.mem.step++;
        return { move: { act: "paint", cells }, wait: 6000 + r() * (hard ? 9000 : 18000) };
    }
    if (v.phase === "vote" && me.vote === null) {
        const opts = [-1].concat(v.builds.map((b, s) => (b && s !== me.seat ? s : null)).filter((s) => s !== null));
        return { move: { act: "vote", s: opts[Math.floor(r() * opts.length)] }, wait: 3000 + r() * 8000 };
    }
    return null;
}

// Zoom Out: pick a thing, doodle, pick a spot; guessers get it right more often as the picture pulls out
const ZO_WRONG = ["blob", "hat", "dog", "tree", "cloud", "fish", "rock", "car", "potato", "bird", "worm", "face"];
function zoomoutBot(v, k) {
    const r = k.rng || Math.random, me = v.me, hard = k.level !== "easy";
    if (v.phase === "draw" && !v.drawn[me.seat]) {
        if (!me.thing) return { move: { act: "pick", t: me.choices[Math.floor(r() * me.choices.length)] }, wait: 1500 + r() * 3000 };
        const pts = [], cx = 35 + r() * 30, cy = 35 + r() * 30;
        for (let a = 0; a <= 14; a++) pts.push(Math.round(cx + Math.cos(a / 2.2) * 25), Math.round(cy + Math.sin(a / 2.2) * 20));
        const st = [{ c: Math.floor(r() * 10), w: 3, p: pts.map((x) => Math.max(0, Math.min(100, x))) }, { c: 0, w: 2, p: [Math.round(cx - 8), Math.round(cy), Math.round(cx + 8), Math.round(cy)] }];
        return { move: { act: "done", s: st, spot: [Math.round(cx + 10), Math.round(cy - 5)] }, wait: 15000 + r() * (hard ? 30000 : 50000) };
    }
    if (v.phase === "guess" && v.artist !== me.seat && v.got[me.seat] === null && v.guessed[me.seat] < v.level) {
        const st = k.state, thing = st.thing[v.artist], d = st.details[v.artist];
        const right = r() < (hard ? 0.06 : 0.03) + v.level * (hard ? 0.16 : 0.1);
        const t = right ? thing + (d && r() < 0.6 ? " " + d : "") : ZO_WRONG[Math.floor(r() * ZO_WRONG.length)];
        return { move: { act: "guess", t }, wait: 1500 + r() * 4500 };
    }
    return null;
}

// Lifeboat: crew bots play what the boat needs most; the stowaway mostly blends in but slips in hoards and
// pushes; the smuggler hoards until it has 3; votes lean no unless the target looks shady
function lifeboatBot(v, k) {
    const r = k.rng || Math.random, me = v.me, hard = k.level !== "easy", seat = me.seat;
    if (v.phase === "play" && me.card === null) {
        if (!v.on[seat]) return { move: { act: "card", c: me.role === "stowaway" || r() < 0.15 ? "steal" : "spot" }, wait: 2000 + r() * 6000 };
        const others = v.on.map((o, i) => (o && i !== seat ? i : -1)).filter((i) => i >= 0);
        let c;
        const need = v.hull <= 3 ? "bail" : v.food <= 1 || v.water <= 1 ? (v.water <= 1 && v.food > 1 ? "signal" : "fish") : null;
        if (me.role === "stowaway" && r() < (hard ? 0.35 : 0.5)) c = r() < 0.5 ? "hoard" : "push";
        else if (me.role === "smuggler" && me.stash < 3 && r() < 0.45) c = "hoard";
        else if (need && r() < (hard ? 0.85 : 0.6)) c = need;
        else { const x = r(); c = x < 0.5 ? "row" : x < 0.68 ? "bail" : x < 0.82 ? "fish" : x < 0.97 ? "signal" : "push"; }
        if (v.items[seat].includes("uke") && r() < 0.1) c = "uke";
        const move = { act: "card", c };
        if (c === "push") { if (!others.length) move.c = "row"; else move.t = others[Math.floor(r() * others.length)]; }
        return { move, wait: 3000 + r() * 12000 };
    }
    if (v.phase === "vote" && v.on[seat] && seat !== v.target && me.vote === null) {
        const yes = me.role === "stowaway" ? r() < 0.7 : r() < (v.food <= 1 ? 0.45 : 0.2);
        const moves = [];
        if (me.role === "doctor" && !v.saveUsed && !me.save && r() < 0.6) moves.push({ act: "save", on: true });
        moves.push({ act: "vote", yes });
        return { moves, wait: 2500 + r() * 8000 };
    }
    return null;
}

function paintBot(v, k) {
    if (v.phase !== "play" || k.now() < v.startAt) return null;
    const t = k.now();
    const C = v.cols;
    const last = k.mem.last !== undefined ? k.mem.last : Math.floor(k.rng() * v.owner.length);
    const near = (i) => Math.abs((i % C) - (last % C)) + Math.abs(Math.floor(i / C) - Math.floor(last / C));
    const want = v.owner.map((o, i) => i).filter((i) => v.owner[i] !== k.seat && (v.owner[i] === -1 || v.lockUntil[i] <= t));
    want.sort((a, b) => (v.owner[a] === -1 ? 0 : k.level === "hard" ? -0.5 : 1) - (v.owner[b] === -1 ? 0 : k.level === "hard" ? -0.5 : 1) + (near(a) - near(b)) * 0.6);
    const n = k.level === "hard" ? 7 : 4;
    const tiles = want.slice(0, n);
    if (!tiles.length) return null;
    k.mem.last = tiles[tiles.length - 1];
    return { move: { tiles }, wait: think(k, [700, 1000], [560, 700]) };
}

function hockeyBot(v, k) {
    if (v.phase !== "play") return null;
    const [W, H, , MR, PR] = v.dims;
    const [px, py, vx, vy] = v.puck;
    const s = k.seat % 2;
    const homeY = s === 0 ? H - (k.seat > 1 ? 92 : 44) : k.seat > 1 ? 92 : 44;
    const mineHalf = s === 0 ? py > H / 2 - PR : py < H / 2 + PR;
    const toward = s === 0 ? vy > 30 : vy < -30;
    const goalY = s === 0 ? 0 : H;
    const noise = k.level === "hard" ? 4 : 14;
    let tx, ty;
    if (mineHalf && Math.hypot(vx, vy) < (k.level === "hard" ? 520 : 300)) {
        // get behind the puck, then drive it at their goal
        const ax = W / 2 - px + (k.rng() - 0.5) * 50, ay = goalY - py;
        const m = Math.hypot(ax, ay) || 1;
        const behind = { x: px - (ax / m) * (MR + PR + 4), y: py - (ay / m) * (MR + PR + 4) };
        const [mx, my] = v.mallets[k.seat];
        const lined = Math.hypot(mx - behind.x, my - behind.y) < 10;
        tx = lined ? px + (ax / m) * 40 : behind.x;
        ty = lined ? py + (ay / m) * 40 : behind.y;
    } else {
        // guard: slide across to where the puck will cross the home line
        let gx = px;
        if (toward && vy) {
            gx = px + (vx * (homeY - py)) / vy;
            while (gx < 0 || gx > W) gx = gx < 0 ? -gx : 2 * W - gx;
        }
        tx = W / 2 + (gx - W / 2) * 0.6;
        ty = homeY;
    }
    return { move: { x: tx + (k.rng() - 0.5) * noise, y: ty + (k.rng() - 0.5) * noise }, wait: think(k, [140, 220], [70, 110]) };
}

function penguinBot(v, k) {
    if (v.over || v.meLocked || k.mem.round === v.round) return null;
    k.mem.round = v.round;
    const g = G("penguinpush");
    const mine = v.penguins.filter((p) => p.owner === k.seat && !p.out);
    const theirs = v.penguins.filter((p) => p.owner !== k.seat && !p.out);
    const plan = () =>
        mine.map((p) => {
            const roll = k.rng();
            if (roll < 0.12) return null;
            if (roll < 0.25) return { id: p.id, a: Math.atan2(-p.y, -p.x) + r(k, -0.3, 0.3), p: r(k, 0.2, 0.5) };
            const t = pick(k, theirs);
            return { id: p.id, a: Math.atan2(t.y - p.y, t.x - p.x) + r(k, -0.15, 0.15), p: r(k, 0.55, 1) };
        });
    const guess = () => {
        const a = range(k.n).map(() => ({}));
        theirs.forEach((p) => {
            if (k.rng() < 0.3) return;
            const t = pick(k, mine);
            a[p.owner][p.id] = { a: Math.atan2(t.y - p.y, t.x - p.x) + r(k, -0.3, 0.3), p: r(k, 0.4, 1) };
        });
        return a;
    };
    let best = plan();
    if (k.level === "hard" && theirs.length) {
        let bestV = -Infinity;
        const futures = range(6).map(guess);
        const until = Date.now() + 120;
        while (Date.now() < until) {
            const p = plan();
            let val = 0;
            for (const f of futures) {
                const aims = f.map((x, s) => (s === k.seat ? {} : x));
                p.forEach((x) => x && (aims[k.seat][x.id] = { a: x.a, p: x.p }));
                const { bodies } = g.simulate(v.penguins, aims, v.radius);
                bodies.forEach((b, i) => !b.out || v.penguins[i].out || (val += v.penguins[i].owner === k.seat ? -1.2 : 1));
            }
            if (val > bestV) {
                bestV = val;
                best = p;
            }
        }
    }
    return { move: { aims: best.filter(Boolean), lock: true }, wait: think(k, [4000, 10000], [3000, 7000]) };
}

function knifeBot(v, k) {
    if (v.phase !== "play" || v.out[k.seat] || k.now() < v.logStartAt) return null;
    if (k.now() < (k.mem.next || 0)) return null;
    const g = G("knifethrow");
    const TAU = Math.PI * 2;
    const side = Math.PI / 2 + (k.seat * TAU) / k.n;
    const jitter = k.level === "hard" ? 15 : 45;
    const at = k.now() - r(k, 0, jitter);
    const rot = g.angle(v.log, (at + v.flight - v.logStartAt) / 1000);
    const a = (((side - rot) % TAU) + TAU) % TAU;
    const clear = Math.min(...v.stuck.map((s) => {
        const d = (((s.a - a) % TAU) + TAU) % TAU;
        return Math.min(d, TAU - d);
    }), 9);
    const margin = k.level === "hard" ? 0.1 : 0.04;
    if (clear < v.gap + margin) return null;
    k.mem.next = k.now() + think(k, [800, 1400], [300, 520]);
    return { move: { log: v.logIndex, throwAt: Math.round(at) }, wait: 1 };
}

// ripple: prices each company after the bell (the headline, its own tip, deals the others look likely to make), guesses
// how hard the others chase the news from what they did before, then orders what still pays after everyone's push.
// It plays a secret move when it beats keeping it, and hard aims smears and audits at whoever is winning
function ripplePlan(v, k) {
    const s = k.seat;
    const n = v.pos.length;
    const R = v.rules;
    const K = R.impact;
    const hard = k.level === "hard";
    const st = k.style || {};
    const m = k.mem;
    const left = v.rounds - v.round + 1;
    const val = v.price.map((p, c) => Math.max(1, p - v.hype[c]));
    const pos = v.pos[s];
    const rivals = range(n).filter((o) => o !== s);
    const plan = [];
    const can = (t) => !v.me.play && v.left[s].includes(t) && !(st.no || []).includes(t) && (t !== "insider" || v.round < v.rounds);
    const room = (c) => [Math.max(-R.step, R.min - pos[c]), Math.min(R.step, R.max - pos[c])];
    if (st.random) {
        range(4).forEach((c) => {
            const [lo, hi] = room(c);
            if (k.rng() < 0.6) plan.push({ act: "order", co: c, qty: lo + Math.floor(k.rng() * (hi - lo + 1)) });
        });
        const t = pick(k, v.left[s]);
        if (t && k.rng() < 0.35 && can(t)) plan.unshift({ act: "play", type: t, co: Math.floor(k.rng() * 4) });
        return plan;
    }
    const e = [0, 0, 0, 0];
    v.news.eff.forEach((x) => (e[x.co] += x.dir * (x.big ? 0.23 : 0.11)));
    if (st.pump) return [{ act: "order", co: 0, qty: room(0)[1] }];
    if (st.chase) {
        e.forEach((x, c) => x && plan.push({ act: "order", co: c, qty: x > 0 ? room(c)[1] : room(c)[0] }));
        return plan;
    }
    // the obvious order on each company (the news, less the hype that will fade). What the others did last time
    // against theirs says how hard they'll follow it this time
    const obvious = range(4).map((c) => Math.max(-R.step, Math.min(R.step, (val[c] * e[c] - v.hype[c]) / (2 * K * val[c]))));
    if (v.last && m.obvious && m.seen !== v.last.round) {
        m.seen = v.last.round;
        m.obvious.forEach((q, c) => Math.abs(q) >= 1 && rivals.forEach((o) => {
            m.chase = (m.chase === undefined ? 0.5 : m.chase) * 0.8 + Math.max(-0.5, Math.min(1.5, v.last.fills[o][c] / q)) * 0.2;
        }));
    }
    m.obvious = obvious;
    const chase = hard ? Math.max(0.2, m.chase === undefined ? 0.5 : m.chase) : 0.5;
    const flow = obvious.map((q) => q * chase * (n - 1));
    const tip = v.me.tips.find((t) => t.round === v.round + 1);
    if (tip) tip.eff.forEach((x) => (e[x.co] += x.dir * (x.big ? 0.2 : 0.09)));
    e.forEach((x, c) => (e[c] += hard ? r(k, -0.03, 0.03) : r(k, -0.08, 0.08)));
    // rivals sitting on a big position with a deal (or a big short with a smear) left may well use it
    if (hard) rivals.forEach((o) => {
        const big = range(4).sort((a, b) => v.pos[o][b] - v.pos[o][a]);
        const p = Math.min(0.5, 1.5 / left);
        if (v.left[o].includes("deal") && v.pos[o][big[0]] >= 5) e[big[0]] += (R.deal / 100) * p;
        if (v.left[o].includes("smear") && v.pos[o][big[3]] <= -3) e[big[3]] -= (R.deal / 100) * p;
    });
    const audits = hard ? rivals.filter((o) => v.left[o].includes("audit")).length : 0;
    const risk = (c) => Math.min(0.6, (audits * (e[c] ? 0.9 : 0.15)) / left);
    const leader = rivals.slice().sort((a, b) => v.worth[b] - v.worth[a])[0];
    // the best order on each company with these expected moves, then trim buys to the cash
    function orders(ex) {
        const out = range(4).map((c) => {
            const [lo, hi] = room(c);
            let best = { q: 0, g: 0 };
            for (let q = lo; q <= hi; q++) {
                const cp = v.price[c] + K * val[c] * (flow[c] + q);
                const g = q * (val[c] * (1 + ex[c]) - cp) - Math.abs(q) * cp * ((R.fine / 100) * risk(c) + (hard ? 0.02 : 0));
                if (g > best.g + 0.5) best = { q, g };
            }
            return { c, ...best, cp: v.price[c] + K * val[c] * (flow[c] + best.q) };
        });
        let cash = v.cash[s] - out.reduce((t, o) => t + (o.q < 0 ? o.q * o.cp : 0), 0);
        const buys = out.filter((o) => o.q > 0).sort((a, b) => b.g / b.q / b.cp - a.g / a.q / a.cp);
        buys.forEach((o) => {
            while (o.q > 0 && o.q * o.cp > cash) {
                o.g -= o.g / o.q;
                o.q--;
            }
            cash -= o.q * o.cp;
        });
        const held = range(4).reduce((t, c) => t + pos[c] * val[c] * ex[c], 0);
        return { out, total: out.reduce((t, o) => t + o.g, 0) + held };
    }
    const base = orders(e);
    let best = { v: 0, play: null, res: base };
    const avg = val.reduce((a, b) => a + b, 0) / 4;
    const moves = v.left[s].length;
    const keep = (t) => Math.max(0, 1 - moves / left) * { deal: 0.2 * avg * 6, smear: 0.2 * avg * 4, audit: 0.25 * avg * Math.max(1, chase * R.step * (n - 1)), insider: avg * 0.25 }[t];
    const rel = hard ? 0.6 : 0;
    range(4).forEach((c) => {
        ["deal", "smear"].forEach((t) => {
            if (!can(t)) return;
            const ex = e.slice();
            ex[c] += ((t === "deal" ? 1 : -1) * R.deal) / 100;
            const res = orders(ex);
            const hurt = rel * v.pos[leader][c] * val[c] * ((t === "deal" ? 1 : -1) * R.deal) / 100;
            const gain = res.total - base.total - hurt - keep(t);
            if (gain > best.v) best = { v: gain, play: { act: "play", type: t, co: c }, res };
        });
        if (can("audit")) {
            const vol = hard ? Math.abs(flow[c]) + 0.15 * (n - 1) : e[c] ? R.step : 0.5;
            const gain = vol * v.price[c] * (R.fine / 100) * (1 + (rel && e[c] && v.pos[leader][c] ? 0.3 : 0)) - keep("audit");
            if (gain > best.v) best = { v: gain, play: { act: "play", type: "audit", co: c }, res: base };
        }
    });
    if (can("insider") && avg * 0.35 - keep("insider") > best.v) best = { v: 1, play: { act: "play", type: "insider" }, res: base };
    if (!hard && best.play && k.rng() < 0.4) best = { play: null, res: base };
    // an insider tip is read first, then the orders are planned again with it
    if (best.play && best.play.type === "insider") return [best.play, { replan: true }];
    if (best.play) plan.push(best.play);
    best.res.out.forEach((o) => o.q && plan.push({ act: "order", co: o.c, qty: o.q }));
    return plan;
}
function rippleBot(v, k) {
    if (v.phase !== "trade" || v.ready[k.seat]) return null;
    const m = k.mem;
    if (m.round !== v.round) {
        m.round = v.round;
        m.plan = ripplePlan(v, k);
        m.at = k.now() + think(k, [4000, 12000], [2500, 7000]);
    }
    if (k.now() < m.at) return null;
    m.at = k.now() + think(k, [1500, 4000], [800, 2000]);
    let step = m.plan.shift();
    if (step && step.replan) {
        m.plan = ripplePlan(v, k);
        step = m.plan.shift();
    }
    return { move: step || { act: "ready" }, wait: r(k, 300, 800) };
}

// casino: a gambler with a bankroll plan. Hard bets small and smart and follows the Hot Table, easy chases. Out of chips: heckles
const bj = (cards) => {
    let t = 0;
    let aces = 0;
    cards.forEach((c) => {
        const r0 = c % 13;
        if (r0 === 12) aces++;
        t += r0 === 12 ? 11 : r0 >= 8 ? 10 : r0 + 2;
    });
    while (t > 21 && aces--) t -= 10;
    return t;
};
function casinoHand(x, k) {
    const h = x.h;
    const m = (o) => ({ act: "hand", ...o });
    const stop = k.mem.stop || (k.mem.stop = Math.floor(think(k, [3, 6], [2, 4])));
    if (x.g === "blackjack") {
        const t = bj(h.me);
        const up = h.dealer && h.dealer.length ? bj([h.dealer[0]]) : 10;
        if (k.level === "hard" && h.me.length === 2 && (t === 10 || t === 11) && up < 10) return m({ m: "double" });
        const hit = k.level === "hard" ? t < 12 || (t < 17 && up >= 7) : t < 15;
        return m({ m: hit ? "hit" : "stand" });
    }
    if (x.g === "poker") {
        const ranks = h.me.map((c) => c % 13);
        const good = new Set(ranks).size < 3 || Math.max(...ranks) >= 10;
        return m({ m: k.level !== "hard" || good ? "play" : "fold" });
    }
    if (x.g === "vpoker") {
        const ranks = h.me.map((c) => c % 13);
        const pairs = range(5).filter((i) => ranks.filter((r0) => r0 === ranks[i]).length > 1);
        return m({ m: "draw", hold: pairs.length ? pairs : range(5).filter((i) => ranks[i] >= 9) });
    }
    const steps = (h.open || h.path || h.cards || []).length || h.lanes || 0;
    if (x.g === "hilo") {
        if (steps > stop) return m({ m: "cash" });
        const cur = h.cards[h.cards.length - 1] % 13;
        return m({ m: cur <= 5 ? "hi" : cur >= 7 ? "lo" : pick(k, ["hi", "lo"]) });
    }
    if (steps >= stop) return m({ m: "cash" });
    if (x.g === "mines") return m({ m: "tile", i: pick(k, range(25).filter((i) => !h.open.includes(i))) });
    if (x.g === "tower") return m({ m: "door", i: Math.floor(k.rng() * h.doors) });
    if (x.g === "road") return m({ m: "step" });
    return m({ m: "cash" });
}
function casinoBot(v, k) {
    const st = k.state;
    const s = k.seat;
    const wait = think(k, [1800, 4000], [1200, 2600]);
    if (st.paused && st.paused[s]) return { move: { act: "unpause" }, wait: r(k, 3000, 6000) };
    const others = range(k.n).filter((x) => x !== s);
    const lead = others.slice().sort((a, b) => st.chips[b] - st.owed[b] - (st.chips[a] - st.owed[a]))[0];
    if (st.phase === "shop") {
        if (st.shopDone[s]) return null;
        // knocked out: heckle the leader. Still in: maybe a cheap drink, maybe chip in for a friend who's out
        if (st.out[s]) return st.heckle[s] && lead !== undefined ? { move: { act: "heckle", to: lead, n: st.heckle[s] }, wait: r(k, 2000, 5000) } : { move: { act: "ready" }, wait: r(k, 1500, 4000) };
        const broke = others.find((o) => st.out[o] && st.pile[o] < 40);
        if (broke !== undefined && st.chips[s] > 200 && k.mem.gave !== st.round) {
            k.mem.gave = st.round;
            return { move: { act: "donate", to: broke, amount: Math.min(40 - st.pile[broke], 20) }, wait: r(k, 2000, 4000) };
        }
        if (lead !== undefined && k.mem.shop !== st.round && st.chips[s] > 60) {
            k.mem.shop = st.round;
            return { moves: [{ act: "buy", item: k.rng() < 0.5 ? "sip" : "table", to: lead }, { act: "ready" }], wait: r(k, 4000, 9000) };
        }
        return { move: { act: "ready" }, wait: r(k, 4000, 9000) };
    }
    if (st.phase === "resolve") return st.resolveDone[s] || k.now() < st.showEnd ? null : { move: { act: "ready" }, wait: r(k, 3000, 7000) };
    if (st.phase === "finale") {
        const f = st.fin;
        if (f.step !== "pick" || !f.who.includes(s) || f.picks[s]) return null;
        const c = st.chips[s];
        return { move: { act: "stake", amount: k.level === "hard" ? Math.ceil(c / 4) : Math.ceil(c / 2), pick: k.level === "hard" ? "safe" : pick(k, ["safe", "risky", "jackpot"]) }, wait: r(k, 3000, 9000) };
    }
    if (st.phase !== "play" || st.out[s]) return null;
    const chips = st.chips[s];
    const riding = Object.values(st.tables || {}).some((t) => t.bets && t.bets[s]);
    const x = st.sess[s];
    if (x) return { move: casinoHand(x, k), wait: r(k, 900, 1800) };
    delete k.mem.stop;
    if (riding) return null;
    const C = require("./casino/games").GAMES;
    const at = st.at[s];
    // new table now and then (or when this one closed)
    if (!at || !st.open.includes(at) || k.rng() < 0.18) {
        const opts = st.open.filter((g) => C[g] && g !== at && !(g === st.hot && st.now && st.now.ban && st.now.ban.includes(s)));
        // hard bots head for the Hot Table
        if (k.level === "hard" && st.hot && opts.includes(st.hot)) return { move: { act: "sit", g: st.hot }, wait };
        if (!opts.length) return null;
        return { move: { act: "sit", g: pick(k, opts) }, wait };
    }
    const g = C[at];
    if (g.shared) {
        const t = st.tables[at];
        if (!t || t.phase !== "bet") return null;
    }
    const sel = {
        dice: { dir: pick(k, ["over", "under"]), at: 50 },
        limbo: k.level === "hard" ? 2 : pick(k, [2, 3, 5, 10]),
        roulette: k.level === "hard" ? { t: pick(k, ["red", "black", "odd", "even"]) } : k.rng() < 0.3 ? { t: "n", n: Math.floor(k.rng() * 37) } : { t: pick(k, ["red", "black", "d1", "d2", "d3"]) },
        baccarat: k.level === "hard" ? "b" : pick(k, ["p", "b", "t"]),
        plinko: k.level === "hard" ? "low" : pick(k, ["low", "med", "high"]),
        keno: range(40).sort(() => k.rng() - 0.5).slice(0, k.level === "hard" ? 4 : 6).map((n) => n + 1),
        horses: Math.floor(k.rng() * 6),
        craps: k.level === "hard" ? "pass" : pick(k, ["pass", "dont", "field"]),
        crash: k.level === "hard" ? 1.6 : pick(k, [1.5, 2, 3, 5]),
        mines: k.level === "hard" ? 1 : pick(k, [3, 5]),
        tower: k.level === "hard" ? "easy" : pick(k, ["easy", "med", "hard"]),
        road: k.level === "hard" ? "easy" : pick(k, ["easy", "med"]),
    }[at];
    // hard bets ~5% of the stack, easy 10-30% (and keeps enough for doubles)
    const room = st.room[s] === "high";
    const max = v.max || 50;
    const min = room ? 250 : 5;
    const frac = k.level === "hard" ? r(k, 0.04, 0.07) : r(k, 0.1, 0.3);
    const keep = ["blackjack", "poker", "wheel"].includes(at) ? 2 : at === "slots" ? 3 : 1;
    const amount = Math.max(min, Math.min(max, Math.floor((chips * frac) / 1), Math.floor(chips / keep)));
    if (amount > chips || amount * keep > chips) return null;
    return { move: { act: "bet", amount, sel: sel === undefined ? true : sel }, wait };
}

// drink or drown: plays what it can pay for (hard: the biggest, aimed at the leader), does its tasks, passes on counters
function drinkBot(v, k) {
    const s = k.seat;
    const pend = v.pending;
    if (v.phase === "setup") return s === 0 ? { move: { act: "begin", goal: 25 }, wait: 3000 } : null;
    if (v.phase === "react" && pend && pend.by !== s && v.passed && !v.passed[s]) return { move: { act: "pass" }, wait: r(k, 1200, 3000) };
    if (v.phase === "resolve" && pend && pend.by === s) return { move: { act: "done" }, wait: r(k, 3000, 6000) };
    if (v.phase === "challenge" && pend) {
        const all = pend.everyone || (pend.card && pend.card.who === "everyone");
        if (pend.by !== s) return all && pend.step === "ante" && !pend.players.includes(s) && k.mem.joined !== pend.card.id && (k.mem.joined = pend.card.id) !== undefined ? { move: { act: "join" }, wait: r(k, 1500, 4000) } : null;
        if (pend.step === "ante") return pend.players.length >= 2 ? { move: { act: "start" }, wait: r(k, 2500, 5000) } : null;
        // the challenge happens for real at the table; the bot calls a fair coin
        return { move: { act: "win", seat: pick(k, pend.players) }, wait: r(k, 6000, 12000) };
    }
    if (v.turn !== s) return null;
    if (v.phase === "discard") {
        const over = v.hand.length - 10;
        const order = v.hand.slice().sort((a, b) => (a.t === "number" ? 1 : 0) - (b.t === "number" ? 1 : 0) || a.v - b.v);
        return { move: { act: "discard", ids: order.slice(0, over).map((c) => c.id) }, wait: r(k, 1500, 3000) };
    }
    if (v.phase !== "turn") return null;
    const pay = v.hand.filter((c) => c.t === "number" && !c.wild);
    const budget = pay.reduce((a, c) => a + c.v, 0);
    const playable = v.hand.filter((c) => (c.t === "action" || c.t === "challenge") && !c.fx && c.v <= budget && (c.who !== "anyone" || (c.n || 1) < v.hand.length));
    if (!playable.length || (k.level !== "hard" && k.rng() < 0.15)) return { move: { act: "end" }, wait: r(k, 2000, 4000) };
    const c = k.level === "hard" ? playable.sort((a, b) => b.v - a.v)[0] : pick(k, playable);
    // pay with the fewest cards
    const ids = [];
    let tot = 0;
    for (const y of pay.slice().sort((a, b) => b.v - a.v)) {
        if (tot >= c.v) break;
        ids.push(y.id);
        tot += y.v;
    }
    if (tot < c.v) return { move: { act: "end" }, wait: 1500 };
    const others = range(k.n).filter((x) => x !== s);
    const pts = v.points || [];
    const lead = others.slice().sort((a, b) => (pts[b] || 0) - (pts[a] || 0));
    const targets = c.who === "anyone" ? (k.level === "hard" ? lead : others.sort(() => k.rng() - 0.5)).slice(0, c.n || 1) : [];
    return { moves: [{ act: "play", id: c.id, pay: ids, targets }, { act: "end" }], wait: r(k, 2500, 5000) };
}

// telephone sketch: writes its idea, doodles (badly, on purpose), guesses from what the drawing was meant to be
const DOODLES = [
    // smiley, sun, house, stick figure
    () => [ring(200, 150, 80), ring(170, 125, 8), ring(230, 125, 8), arc(200, 160, 45, 0.2, 2.9)],
    () => [ring(200, 150, 50), ...range(8).map((i) => line(200 + Math.cos(i * 0.785) * 65, 150 + Math.sin(i * 0.785) * 65, 200 + Math.cos(i * 0.785) * 100, 150 + Math.sin(i * 0.785) * 100))],
    () => [poly([[120, 260], [120, 150], [280, 150], [280, 260], [120, 260]]), poly([[110, 155], [200, 70], [290, 155]]), poly([[185, 260], [185, 205], [215, 205], [215, 260]])],
    () => [ring(200, 70, 25), line(200, 95, 200, 190), line(200, 120, 150, 160), line(200, 120, 250, 160), line(200, 190, 160, 260), line(200, 190, 240, 260)],
];
function ring(x, y, rad) {
    return arc(x, y, rad, 0, Math.PI * 2);
}
function arc(x, y, rad, a, b) {
    const pts = [];
    for (let i = 0; i <= 24; i++) {
        const t = a + ((b - a) * i) / 24;
        pts.push([x + Math.cos(t) * rad, y + Math.sin(t) * rad]);
    }
    return pts;
}
function line(x1, y1, x2, y2) {
    return [[x1, y1], [(x1 + x2) / 2, (y1 + y2) / 2], [x2, y2]];
}
function poly(list) {
    return list;
}
function sketchBot(v, k) {
    const st = k.state;
    if (v.phase === "show" && v.show) {
        const key = v.show.chain + ":" + v.show.at;
        if (k.mem.heart === key) return null;
        k.mem.heart = key;
        if (v.show.at < 0 || k.rng() > 0.35) return null;
        const e = st.chains[v.show.chain][v.show.at];
        return e && e.by !== k.seat && !e.hearts.includes(k.seat) ? { move: { act: "heart", chain: v.show.chain, step: v.show.at }, wait: r(k, 800, 2500) } : null;
    }
    if (!v.me || v.me.done) return null;
    const c = st.chains.findIndex((ch) => ch[st.step] && ch[st.step].by === k.seat);
    const chain = c >= 0 ? st.chains[c] : null;
    if (v.me.task === "write") return { move: { act: "text", text: v.me.idea || "a dancing potato" }, wait: r(k, 4000, 9000) };
    if (v.me.task === "guess") {
        const src = chain && st.step >= 2 ? chain[st.step - 2].text || "" : "";
        let words = src.split(" ").filter(Boolean);
        if (!words.length) words = ["a", "mystery", "blob"];
        if (k.level !== "hard" || k.rng() < 0.4) {
            const i = Math.floor(k.rng() * words.length);
            words[i] = pick(k, ["potato", "wizard", "noodle", "dragon", "toaster", "ghost", "llama", "pickle"]);
        }
        return { move: { act: "text", text: words.join(" ").slice(0, 60) }, wait: think(k, [6000, 14000], [4000, 9000]) };
    }
    if (v.me.task === "draw") {
        if (k.mem.drawStep !== st.step) {
            k.mem.drawStep = st.step;
            const wob = k.level === "hard" ? 2 : 7;
            k.mem.strokes = pick(k, DOODLES)().map((pts) => pts.flatMap(([x, y]) => [Math.round(Math.max(0, Math.min(400, x + r(k, -wob, wob)))), Math.round(Math.max(0, Math.min(300, y + r(k, -wob, wob))))]));
            k.mem.ink = Math.floor(k.rng() * 4);
        }
        const pts = k.mem.strokes.shift();
        if (!pts) return { move: { act: "done" }, wait: r(k, 1500, 3000) };
        return { move: { act: "stroke", c: k.mem.ink, s: 1, pts }, wait: r(k, 700, 1600) };
    }
    return null;
}

// shape shifter: works toward the real answer one piece at a time; easy gets stuck on the last couple some rounds
function shapeBot(v, k) {
    const st = k.state;
    if (v.phase !== "play" || st.solvedAt[k.seat] !== null) return null;
    if (k.mem.round !== st.round) {
        k.mem.round = st.round;
        const used = new Set();
        k.mem.plan = st.target.solution.map((s) => {
            const i = st.boards[k.seat].findIndex((p, j) => p.t === s.t && !used.has(j));
            used.add(i);
            return { i, at: s.at };
        });
        k.mem.plan.sort(() => k.rng() - 0.5);
        if (k.level !== "hard" && k.rng() < 0.4) k.mem.plan = k.mem.plan.slice(0, 5);
        k.mem.at = k.now() + think(k, [8000, 15000], [5000, 9000]);
    }
    if (k.now() < k.mem.at || !k.mem.plan.length) return null;
    k.mem.at = k.now() + think(k, [9000, 20000], [5000, 11000]);
    const p = k.mem.plan.shift();
    return { move: { act: "place", i: p.i, at: p.at }, wait: r(k, 200, 600) };
}

// space kitchen (co-op): works its own stations, fetches what the tickets still need, passes food down the line
const KITCHEN = {
    noodles: { src: "fridge", chop: false, cook: true }, star: { src: "fridge", chop: true, cook: false }, comet: { src: "fridge", chop: true, cook: true },
    cheese: { src: "fridge", chop: true, cook: false }, rice: { src: "pantry", chop: false, cook: true }, sauce: { src: "pantry", chop: false, cook: false }, bun: { src: "pantry", chop: false, cook: false },
};
const RECIPE_PARTS = [["bun", "cheese"], ["star", "cheese"], ["rice", "sauce"], ["noodles", "sauce", "star"], ["bun", "comet", "cheese"], ["rice", "comet", "sauce"], ["noodles", "comet", "star"], ["rice", "noodles", "comet", "cheese"], ["bun", "comet", "cheese", "sauce"]];
function kitchenBot(v, k) {
    const st = k.state;
    if (st.phase !== "cook") return null;
    const s = k.seat;
    const mine = st.jobs[s];
    const has = (x) => mine.includes(x);
    const who = (x) => st.jobs.findIndex((j) => j.includes(x));
    const bench = st.bench[s];
    const wait = think(k, [900, 1500], [450, 750]);
    const go = (p) => ({ move: p, wait });
    const count = (list) => list.reduce((m, x) => ((m[x] = (m[x] || 0) + 1), m), {});
    const fits = (parts) => st.orders.some((o) => {
        const need = count(RECIPE_PARTS[o.r]);
        const got = count(parts);
        return Object.keys(got).every((x) => got[x] <= (need[x] || 0));
    });
    const exact = (parts) => st.orders.some((o) => RECIPE_PARTS[o.r].slice().sort().join() === parts.slice().sort().join());
    // the stove: lift anything done before it burns
    if (has("stove")) {
        const b = st.burners.findIndex((x) => x && k.now() - x.at >= 5000);
        if (b >= 0 && bench.length < 5) return go({ act: "lift", b });
    }
    const pass = (it, job) => {
        const to = who(job);
        return to >= 0 && st.bench[to].length < 5 ? go({ act: "pass", id: it.id, to }) : null;
    };
    for (const it of bench) {
        let m = null;
        if (it.k === "plate") {
            if (it.parts.length && exact(it.parts)) m = has("serve") ? go({ act: "serve", id: it.id }) : pass(it, "serve");
            else if (it.parts.length && !fits(it.parts) && k.level === "hard") m = go({ act: "bin", id: it.id });
            if (m) return m;
            continue;
        }
        const K = KITCHEN[it.k];
        if (it.burnt) return go({ act: "bin", id: it.id });
        if (K.chop && !it.chopped && !it.cooked) {
            if ((m = has("chop") ? go({ act: "chop", id: it.id }) : pass(it, "chop"))) return m;
            continue;
        }
        if (K.cook && !it.cooked) {
            if ((m = has("stove") ? (st.burners.some((x) => !x) ? go({ act: "cook", id: it.id }) : null) : pass(it, "stove"))) return m;
            continue;
        }
        if (!has("plate")) {
            if ((m = pass(it, "plate"))) return m;
            continue;
        }
        const plate = bench.find((p) => p.k === "plate" && p.parts.length < 4 && fits(p.parts.concat(it.k)));
        if (plate) return go({ act: "add", id: it.id, plate: plate.id });
        if (bench.filter((p) => p.k === "plate").length < 2 && bench.length < 5) return go({ act: "plate" });
    }
    // fetch what the tickets still need and nobody has yet
    const want = count(st.orders.flatMap((o) => RECIPE_PARTS[o.r]));
    const have = count([
        ...st.bench.flatMap((b) => b.flatMap((it) => (it.k === "plate" ? it.parts : it.burnt ? [] : [it.k]))),
        ...st.burners.filter(Boolean).map((x) => x.item.k),
    ]);
    const fetch = Object.keys(want).filter((x) => want[x] > (have[x] || 0) && has(KITCHEN[x].src));
    if (fetch.length && bench.length < 4) return go({ act: "take", k: k.level === "hard" ? fetch[0] : pick(k, fetch) });
    return null;
}

// card shop: rips what it buys, fills Wanted requests that pay, buys what the news and the board favour, prices its
// table for the day, haggles by personality, and goes fishing when it's broke. k.style lets the sim try other plans
function shopBot(v, k) {
    const st = k.state;
    const s = k.seat;
    const M = require("./cardshop/market");
    const G = require("./games/cardshop");
    const C = G.CFG;
    const hard = k.level === "hard";
    const sty = k.style || {};
    const val = (key) => M.value(st, +key);
    const wait = think(k, [1500, 3000], [800, 1800]);
    if (st.phase === "done") return null;
    const last = st.day >= C.days;
    const news = st.news[st.day];
    if (st.phase === "rush") {
        const o = st.q[s][0];
        if (!o || k.mem.offer === o.id + ":" + o.rounds) return null;
        k.mem.offer = o.id + ":" + o.rounds;
        const x = o.cash / o.m;
        const floor = last ? 0.55 : sty.floor !== undefined ? sty.floor : hard ? 0.8 : 0.65;
        let act = x >= floor ? "deal" : "no";
        let c;
        const haggle = sty.haggle !== undefined ? sty.haggle : hard ? 1 : 0.3;
        if (o.opts.length && x < (sty.take || 1.05) && k.rng() < haggle && !(o.ty === "flipper" && o.rounds)) {
            act = "counter";
            c = (o.ty === "whale" || o.ty === "kid") && o.opts.some((y) => y.id === "full") ? "full" : o.opts[0].id;
        }
        return { move: { act, id: o.id, c }, wait: r(k, 900, 2600) };
    }
    if (st.ready[s]) return null;
    if (st.phase === "night") return { move: { act: "ready" }, wait: r(k, 2500, 6000) };
    const f = st.fished[s];
    if (f && f.day === st.day && !f.done) return { move: { act: "fish", progress: k.rng() < (hard ? 0.85 : 0.6) ? 1 : 0.5 }, at: f.start + r(k, 4000, 9000) };
    const sealed = st.packs[s].findIndex((n) => n > 0);
    if (sealed >= 0) return { move: { act: "rip", p: sealed }, wait: r(k, 1200, 2500) };
    if (sty.wanted !== false)
        for (const w of st.wanted) {
            if (w.by !== null) continue;
            const keys = G.handIn(st, s, w);
            if (keys && w.reward >= keys.reduce((t, x) => t + val(x), 0) * (hard ? 1.05 : 0.8)) return { move: { act: "wanted", id: w.id }, wait };
        }
    const low = G.cheapest(st);
    if (st.cash[s] < low && !(f && f.day === st.day)) return { move: { act: "fish", start: true }, wait };
    const plan = sty.packs ? sty.packs[st.day - 1] : hard ? [3, 3, 3, 2, 1][st.day - 1] : [2, 2, 2, 1, 1][st.day - 1];
    const keep = sty.reserve !== undefined ? sty.reserve : hard ? 5 : 0;
    if (st.bought[s] < plan) {
        const can = st.stock.filter((x) => x.q > 0 && x.price <= st.cash[s] - keep);
        const score = (x) => {
            if (sty.buy === "pricey") return x.price;
            if (sty.buy === "cheap") return -x.price;
            let sc = k.rng() * 0.2;
            if (news.set === x.p) sc += news.id === "hot" ? 0.3 : 0.2;
            st.wanted.forEach((w) => w.by === null && w.need.s === x.p && (sc += 0.15));
            return sc;
        };
        if (can.length) return { move: { act: "buy", p: (hard || sty.buy ? can.sort((a, b) => score(b) - score(a)) : [pick(k, can)])[0].p }, wait };
    }
    // the table: best spares out, priced for the day
    const boosted = (key) => {
        const c = M.CARDS[M.idxOf(key)];
        return (news.id === "hot" && c.s === news.set) || (news.id === "type" && c.t === news.type) || (news.id === "shiny" && (c.r >= 3 || M.isFoil(key)));
    };
    const tier = (key) => (sty.tier ? sty.tier : !hard ? pick(k, ["fair", "fair", "high", "steep"]) : last ? sty.last || "fair" : boosted(key) ? "steep" : "high");
    const row = st.table[s];
    const shown = (key) => row.filter((d) => d && d.k === key).length;
    const spares = Object.keys(st.own[s]).map(Number).filter((key) => st.own[s][key] - shown(key) > 0).sort((a, b) => val(b) - val(a));
    const empty = row.findIndex((d) => !d);
    if (empty >= 0 && spares.length) return { move: { act: "slot", i: empty, k: spares[0], tier: tier(spares[0]) }, wait: r(k, 700, 1500) };
    if (hard && spares.length) {
        const worst = row.reduce((b, d, i) => (d && (b < 0 || val(d.k) < val(row[b].k)) ? i : b), -1);
        if (worst >= 0 && val(row[worst].k) < val(spares[0]) * 0.75) return { move: { act: "slot", i: worst, k: spares[0], tier: tier(spares[0]) }, wait: r(k, 700, 1500) };
    }
    if (hard && k.mem.tiered !== st.day) {
        const i = row.findIndex((d) => d && d.tier !== tier(d.k) && C.tiers[tier(d.k)]);
        if (i >= 0) return { move: { act: "slot", i, tier: tier(row[i].k) }, wait: r(k, 500, 1000) };
        k.mem.tiered = st.day;
    }
    return { move: { act: "ready" }, wait };
}

// town rivals: townrivals/brain.js values every building on every open lot from what everyone can see and bids by
// rule of thumb: on ⭐ lots, a lot far better than the rest, everything in the last round. Easy plays loose, ignores rivals
function townBot(v, k) {
    if (v.phase !== "plan" || v.over || v.locked[k.seat]) return null;
    const hard = k.level === "hard";
    const w = hard ? { noise: 0.6, starBid: 3, gap: 1, endAll: true } : { spite: 0, coin: 0.45, room: 0.3, goal: 0.5, noise: 3, starBid: 1 };
    return { move: require("./townrivals/brain").choose(G("townrivals"), k.state, k.seat, w, k.rng), wait: think(k, [5000, 14000], [3500, 10000]) };
}

// never have I bet: answers honestly-ish, bets on what a room usually says (hard counts itself in properly)
function neverBot(v, k) {
    if (v.phase !== "ask" || (v.me.bet !== null && v.me.yes !== null) || k.mem.round === v.round) return null;
    k.mem.round = v.round;
    const yes = k.rng() < 0.5;
    const others = v.n - 1;
    const guess = k.level === "hard" ? (yes ? 1 : 0) + Math.round(others * r(k, 0.35, 0.55)) : Math.floor(k.rng() * (v.n + 1));
    return { move: { round: v.round, yes, bet: Math.max(0, Math.min(v.n, guess)) }, wait: think(k, [5000, 14000], [3000, 9000]) };
}

// secret recipe: crosses off every card it has seen, asks about what's still unknown, solves once it's sure
function recipeBot(v, k) {
    const hard = k.level === "hard";
    if (v.mustShow) {
        const c = v.mustShow;
        // hard re-shows a card the asker may already know about; easy shows any
        return { move: { act: "show", card: pick(k, c) }, wait: r(k, 1200, 3000) };
    }
    if (!v.myTurn) return null;
    const known = new Set([...v.me.hand, ...v.me.seen, ...v.counter]);
    const unknown = [0, 1, 2].map((g) => v.cards.map((c, i) => (c.g === g && !known.has(i) ? i : -1)).filter((i) => i >= 0));
    const wait = think(k, [2500, 5000], [1500, 3500]);
    const sure = unknown.every((u) => u.length === 1);
    const brave = !hard && unknown.every((u) => u.length <= 2) && k.rng() < 0.3;
    if (sure || brave) return { move: { act: "solve", dish: unknown.map((u) => pick(k, u)) }, wait };
    // ask about unknowns; where a group is solved, use a card from my own hand so only the others can be shown
    const mine = (g) => v.me.hand.find((c) => v.cards[c].g === g);
    const dish = unknown.map((u, g) => (u.length === 1 && hard && mine(g) !== undefined ? mine(g) : pick(k, u.length ? u : [mine(g) ?? g * 5])));
    return { move: { act: "ask", dish }, wait };
}

// critter island: grows its home before the den fills, plants near home, lights fires when fed, calls its critters once a day
function critterBot(v, k) {
    const s = k.seat;
    const hard = k.level === "hard";
    const wait = think(k, [1500, 4000], [900, 2500]);
    const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    if (v.phase === "pick") {
        if (v.picks[s] || v.want) return null;
        const left = Object.keys(v.speciesDefs).filter((x) => !v.picks.includes(x));
        return { move: { act: "pick", k: pick(k, left) }, wait };
    }
    if (v.phase === "home") {
        if (v.homes[s] || v.spot) return null;
        for (let i = 0; i < 300; i++) {
            const p = { x: 3 + k.rng() * (v.w - 6), y: 2.5 + k.rng() * (v.h - 5) };
            const e = ((p.x - v.w / 2) / (v.w / 2 - 1)) ** 2 + ((p.y - v.h / 2) / (v.h / 2 - 1)) ** 2;
            if (e < 0.65 && v.homes.every((h) => !h || d(h, p) >= 5) && v.scenery.every((x) => d(x, p) > (x.k === "pond" ? 2.6 : 1.6)) && v.dens.every((x) => d(x, p) > 3.2) && v.bushes.every((x) => d(x, p) > 1.2)) return { move: { act: "home", x: p.x, y: p.y }, wait };
        }
        return null;
    }
    if (v.out[s] !== null) return null;
    const home = v.homes[s];
    const pop = v.pops[s];
    // once a day: ring the bell when lots of berries are out, else lure them to a full bush near home
    if (v.phase === "day") {
        if (v.used[s] || k.mem.called === v.day) return null;
        k.mem.called = v.day;
        if (!hard && k.rng() < 0.4) return null;
        const at = hard ? 0.35 + k.rng() * 0.3 : 0.2 + k.rng() * 0.5;
        const when = Date.now() + Math.max(0, (v.dayTicks * at - v.t) * 500);
        const carrying = v.critters.filter((c) => c[1] === s).reduce((a, c) => a + c[6], 0);
        const bush = v.bushes.filter((b) => !b.grow && b.food >= 4 && d(b, home) < 9 && v.homes.every((h, x) => x === s || d(h, b) >= 3)).sort((a, b) => d(a, home) - d(b, home))[0];
        if (carrying >= pop || !bush || (!hard && k.rng() < 0.3)) return { move: { act: "call" }, at: when };
        return { move: { act: "call", x: bush.x, y: bush.y }, at: when };
    }
    if (v.ready[s]) return null;
    if (v.phase === "night") return { move: { act: "ready" }, wait: r(k, 2000, 4000) };
    if (v.phase !== "build") return null;
    const g = G("critters");
    const coins = v.coins[s];
    const stash = v.stash[s];
    const cap = v.caps[s];
    if (k.mem.day !== v.day) {
        k.mem.day = v.day;
        k.mem.buys = 0;
    }
    // somewhere free within a ring around a point
    const near = (c, lo, hi, kind) => {
        for (let i = 0; i < 60; i++) {
            const an = k.rng() * Math.PI * 2;
            const rr = lo + k.rng() * (hi - lo);
            const p = { x: Math.floor(c.x + Math.cos(an) * rr) + 0.5, y: Math.floor(c.y + Math.sin(an) * rr) + 0.5 };
            if (!g.canPlace(k.state, p, kind, s)) return p;
        }
        return null;
    };
    const f = v.forecast || { room: cap - pop, chance: 0 };
    const want = [];
    // a den with no room wastes babies, and a full pantry wastes berries
    if (f.room <= (hard ? 3 : 1) && v.day < v.days - 1) want.push(["den"]);
    if (stash >= v.pantries[s] - (hard ? 6 : 2)) want.push(["pantry"]);
    if (!v.fire[s] && pop >= 4 && stash >= pop + 4 && f.room >= 3) want.push(["fire"]);
    if (pop >= 3 && !v.bushFull && v.day <= v.days - 2) want.push(["seed", near(home, 2.8, hard ? 5 : 8, "seed")]);
    if (!v.owned[s].includes("store") && v.night && v.night[s].robbed >= (hard ? 2 : 4)) want.push(["store"]);
    if (hard && v.day >= v.days - 4 && !v.owned[s].includes("nest")) want.push(["nest"]);
    const rival = v.homes.map((h, x) => x).filter((x) => x !== s && v.out[x] === null)[0];
    // the closest bush to home worth fencing in
    const pen = v.bushes.filter((b) => !b.tree && d(b, home) < 7).sort((a, b) => d(a, home) - d(b, home)).find((b) => g.penFor(k.state, b, s));
    if (hard && pen && v.night && v.night.some((nt, x) => x !== s && nt.stored > (v.night[s].stored || 0))) want.push(["fence", pen]);
    want.push(pick(k, [
        ["scarecrow", near(home, 2.8, 4, "scarecrow")],
        ["spikes", near(home, 2.8, 5, "spikes")],
        ["tower", near(home, 2.4, 3.5, "tower")],
        ["herb", near(home, 2.8, 5, "herb")],
        ["winterberry", near(home, 2.8, 6, "winterberry")],
        ["thorn", near(home, 3, 7, "thorn")],
        ["hive", near(home, 3, 6, "hive")],
        ["tunnel", near(home, 4, 7, "tunnel")],
        ["tree", near(home, 3, 6, "tree")],
        rival !== undefined ? ["snare", near(v.homes[rival], 2.7, 4, "snare")] : ["fence", pen],
        ["fence", pen],
    ]));
    if (k.mem.buys < (hard ? 7 : 4))
        for (const [key, at] of want) {
            const it = v.shop[key];
            const cost = v.prices[key];
            if (!it || !(v.offers.includes(key) || v.home.includes(key)) || coins < cost || stash - (it.food || 0) < pop / 2 || (it.place && !at)) continue;
            if (it.once && v.owned[s].includes(key)) continue;
            k.mem.buys++;
            const move = { act: "buy", k: key };
            if (at) Object.assign(move, { x: at.x, y: at.y });
            return { move, wait };
        }
    return { move: { act: "ready" }, wait };
}

// tally towers: looks for a pair of actions that makes a tower hit one of its targets, else gets a tower close to one
function tallyBot(v, k) {
    if (!v.myTurn) return null;
    const g = G("tallytowers");
    const st = k.state;
    const s = k.seat;
    const hard = k.level === "hard";
    const wait = think(k, [1200, 2800], [800, 1800]);
    const open = st.targets[s].filter((x) => !st.claimed[s].includes(x));
    const score = (towers) => {
        let best = -1e9;
        let sum = 0;
        towers.forEach((tw) => {
            const val = g.value(tw);
            if (val === null) return;
            const gap = Math.min(...open.map((x) => Math.abs(x - val)));
            const sc = gap === 0 ? 1000 : Math.max(0, 30 - gap);
            best = Math.max(best, sc);
            sum += sc;
        });
        return best + sum * 0.05;
    };
    const tryAct = (towers, hand, a) => {
        const tw = towers.map((x) => x.slice());
        const h = hand.slice();
        return g.apply(tw, h, a) ? null : { tw, h };
    };
    if (v.phase === "submit") {
        const t = st.towers.findIndex((tw) => open.includes(g.value(tw)));
        return { move: t >= 0 ? { act: "submit", t } : { act: "skip" }, wait };
    }
    const first = g.actions(st, s);
    if (!first.length) return { move: { act: "pass" }, wait };
    const key = st.moves + ":" + st.turn;
    if (k.mem.key === key && k.mem.plan && k.mem.plan.length) return { move: k.mem.plan.shift(), wait };
    const sample = (list, cap) => (list.length <= cap ? list : list.slice().sort(() => k.rng() - 0.5).slice(0, cap));
    let best = null;
    let bestSc = -1e9;
    for (const a of sample(first, hard ? 260 : 80)) {
        const r = tryAct(st.towers, st.hands[s], a);
        if (!r) continue;
        let sc = score(r.tw);
        let plan = [a];
        if (hard && st.left >= 2) {
            const fake = { towers: r.tw, hands: st.hands.map((h, i) => (i === s ? r.h : h)) };
            for (const b of sample(g.actions(fake, s), 120)) {
                const r2 = tryAct(r.tw, r.h, b);
                if (!r2) continue;
                const s2 = score(r2.tw);
                if (s2 > sc) [sc, plan] = [s2, [a, b]];
            }
        }
        sc += k.rng() * (hard ? 1 : 12);
        if (sc > bestSc) [bestSc, best] = [sc, plan];
    }
    if (!best) return { move: first[0], wait };
    k.mem.key = st.moves + 1 + ":" + st.turn;
    k.mem.plan = best.slice(1);
    return { move: best[0], wait };
}

// hit, stay: counts the cards it can see to know what's left in the deck, hits while the odds of not busting are good,
// bets by how its hand stacks up against everyone's face-up cards (with the odd bluff), and shows off a winning hand now
// and then. Easy plays looser and guesses more; hard counts the deck and reads the table
function hitstayBot(v, k) {
    const s = k.seat;
    const hard = k.level === "hard";
    const wait = think(k, [900, 2200], [600, 1400]);
    const mine = v.cards[s] || [];
    if (v.phase === "show") {
        if (!v.me.canShow) return null;
        // brag about a good hand that won without a showdown, hide a bluff (and nearly always hide a fold)
        const sh = v.show;
        const won = sh && sh.rows.some((r) => r.s === s && r.win);
        const gap = v.limit - v.me.total;
        const brag = won && gap >= 0 && gap <= 2 ? (hard ? 0.35 : 0.6) : won ? (hard ? 0 : 0.1) : 0.08;
        return { move: { act: k.rng() < brag ? "show" : "hide" }, wait };
    }
    if (v.phase === "reveal") {
        if (!v.in[s] || v.picked[s]) return null;
        // hard turns up its lowest card (gives the least away), easy any card
        const i = hard ? mine.reduce((b, c, j) => (c.v < mine[b].v ? j : b), 0) : Math.floor(k.rng() * mine.length);
        return { move: { act: "reveal", i }, wait: r(k, 1500, 4000) };
    }
    if (!v.myTurn) return null;
    const total = v.me.total;
    const gap = v.limit - total;
    // the deck: every card minus the ones it can see (its own, and everyone's face-up or shown cards)
    const left = {};
    G("hitstay").CFG.deck.forEach(([x, c]) => (left[x] = c));
    v.cards.forEach((cs) => cs.forEach((c) => c.v !== null && (left[c.v] = (left[c.v] || 0) - 1)));
    const pool = Object.keys(left).flatMap((x) => Array(Math.max(0, left[x])).fill(Number(x)));
    const odds = (ok) => (pool.length ? pool.filter(ok).length / pool.length : 0);
    const mean = pool.length ? pool.reduce((a, x) => a + x, 0) / pool.length : 2.5;
    // rivals still in: their face-up total, and a guess at the rest
    const rivals = v.in.map((on, o) => (on && o !== s ? v.cards[o] : null)).filter(Boolean).map((cs) => {
        const up = cs.filter((c) => c.v !== null);
        const seen = up.reduce((a, c) => a + c.v, 0);
        return { seen, guess: seen + (cs.length - up.length) * mean, hidden: cs.length - up.length };
    });
    // a rival whose face-up cards alone already beat this total without going over
    const beaten = gap >= 0 && rivals.some((x) => x.seen > total && x.seen <= v.limit);
    const allBust = gap < 0 && rivals.every((x) => x.seen > v.limit);

    if (v.phase === "hit") {
        let hit;
        if (gap === 0) hit = false;
        else if (gap > 0) {
            const safe = hard ? odds((x) => x <= gap) : Math.min(1, Math.max(0, (gap - 0.5) / 4));
            // needs better odds the closer it is; chases harder when a face-up hand already beats it
            const need = (hard ? 0.62 : 0.5 + k.rng() * 0.2) - (beaten ? 0.3 : 0) + (gap <= 2 ? 0.08 : 0);
            hit = safe >= need;
        } else {
            // bust: only a −1 helps (back under, or lower for the all-bust closest rule)
            const minus = odds((x) => x < 0);
            hit = hard ? (gap === -1 && minus > 0.15) || (allBust && minus > 0.35) : gap >= -2 && k.rng() < 0.35;
        }
        return { move: { act: hit ? "hit" : "stay" }, wait };
    }

    // betting: how good the hand looks, 1 sure to win, 0 hopeless
    const late = v.phase === "bet2";
    let good;
    if (gap < 0) {
        // a bust only wins if everyone busts and it's the lowest
        const lowest = rivals.every((x) => x.seen > v.limit && x.guess > total);
        good = late ? (lowest ? 0.55 : 0.03) : gap >= -1 ? 0.25 : 0.1;
    } else if (!late) {
        // early: closeness, plus the room to improve by hitting
        good = gap === 0 ? 0.85 : gap <= 2 ? 0.7 : 0.45 + 0.25 * odds((x) => x > 0 && x <= gap);
    } else {
        good = Math.max(0.1, 1 - gap / Math.max(4, v.limit * 0.6));
        // rivals who look closer pull it down
        const ahead = rivals.filter((x) => x.guess <= v.limit && x.guess > total).length;
        good -= ahead * (hard ? 0.18 : 0.1);
        if (beaten) good = Math.min(good, 0.08);
        if (rivals.every((x) => x.seen > v.limit)) good = 1;
    }
    if (!hard) good += k.rng() * 0.3 - 0.15;
    const owe = v.me.owe;
    const call = { act: "call" };
    const stack = v.chips[s];
    const frac = owe / Math.max(1, stack);
    const canRaise = v.cap > v.high;
    // once the bet is a big part of its stack it only raises with a very strong hand
    const big = v.high >= stack * 0.25 && good < 0.9;
    const bluff = !owe && canRaise && k.rng() < (hard ? 0.12 : 0.07);
    if (canRaise && ((!big && good > 0.72) || bluff)) {
        const size = bluff ? r(k, 0.05, 0.15) : hard ? 0.1 + good * 0.2 : r(k, 0.05, 0.3);
        const to = Math.min(v.cap, v.high + Math.max(1, Math.round(stack * size)));
        return { moves: [{ act: "raise", to }, call], wait };
    }
    if (owe && good < Math.min(0.95, 0.15 + frac * 1.1)) return { move: { act: "fold" }, wait };
    return { move: call, wait };
}

// hex city: hexcity/brain.js values every plot on every spot by what it would score right now
function hexBot(v, k) {
    const m = require("./hexcity/brain").choose(G("hexcity"), k.state, k.seat, k.rng, k.level);
    return m ? { move: m, wait: m.a === "ans" ? think(k, [1200, 2600], [800, 1800]) : think(k, [1500, 4000], [1000, 2600]) } : null;
}

const BOTS = {
    hexcity: hexBot,
    hitstay: hitstayBot,
    tallytowers: tallyBot,
    critters: critterBot,
    recipe: recipeBot,
    neverbet: neverBot,
    townrivals: townBot,
    cardshop: shopBot,
    spacekitchen: kitchenBot,
    shapeshift: shapeBot,
    telesketch: sketchBot,
    drinkdrown: drinkBot,
    casino: casinoBot,
    penguinpush: penguinBot,
    knifethrow: knifeBot,
    ripple: rippleBot,
    hedgerun: hedgeBot,
    lightcycles: cycleBot,
    lavafloor: lavaBot,
    crowd: crowdBot,
    tilt: tiltBot,
    mixtape: mixtapeBot,
    heist: heistBot,
    excuse: excuseBot, traffic: trafficBot, hideout: hideoutBot, monster: monsterBot, blueprint: blueprintBot, zoomout: zoomoutBot, lifeboat: lifeboatBot,
    oddbot: oddbotBot,
    silhouette: silhouetteBot,
    weather: weatherBot,
    ghost: ghostBot,
    twins: twinsBot,
    paintgrab: paintBot,
    airhockey: hockeyBot,
    molesmash: moleBot,
    aimrush: aimBot,
    stack: stackBot,
    simonrace: simonBot,
    pathrecall: pathBot,
    slidepuzzle: slideBot,
    wordladder: wordladderBot,
    wordmine: wordmineBot,
    scramble: scrambleBot,
    typingrace: typingBot,
    spit: spitBot,
    battlelines: battlelinesBot,
    backgammon: backgammonBot,
    rummy500: rummyBot,
    spades: spadesBot,
    groupmind: groupmindBot,
    pricetag: pricetagBot,
    pokerpick: pokerpickBot,
    digittarget: digittargetBot,
    tictactoe: (v, k) => search(G("tictactoe"), k, (st) => range(st.board.length).filter((i) => st.board[i] === null).map((cell) => ({ cell }))),
    connect4: (v, k) => search(G("connect4"), k, (st) => range(st.cols).map((col) => ({ col })), { budget: 300 }),
    reversi: (v, k) => search(G("reversi"), k, (st) => range(64).filter((i) => st.board[i] === null).map((i) => ({ i })), { budget: 300, cap: 70 }),
    dotsboxes: (v, k) => search(G("dotsboxes"), k, (st) => [
        ...st.h.map((x, i) => (x === null ? { t: "h", r: Math.floor(i / st.size), c: i % st.size } : null)),
        ...st.v.map((x, i) => (x === null ? { t: "v", r: Math.floor(i / (st.size + 1)), c: i % (st.size + 1) } : null)),
    ].filter(Boolean), { budget: 260, cap: 70 }),
    mancala: (v, k) => search(G("mancala"), k, () => range(6).map((pit) => ({ pit }))),
    ultimatettt: (v, k) => search(G("ultimatettt"), k, (st) => {
        const out = [];
        for (let b = 0; b < 9; b++) for (let c = 0; c < 9; c++) if (st.board[b * 9 + c] === null && st.small[b] === null) out.push({ b, c });
        return out;
    }, { budget: 300 }),
    checkers: (v, k) => search(G("checkers"), k, (st, s) => G("checkers")._ai.legalMoves(st, s).map((m) => ({ from: m.from, to: m.to })), { budget: 300, cap: 120 }),
    chess: chessBot,

    rps(v, k) {
        if (v.phase !== "pick" || v.myPick || v.over) return null;
        return { move: { pick: pick(k, ["rock", "paper", "scissors"]) }, wait: r(k, 900, 3500) };
    },
    reaction(v, k) {
        const s = k.state;
        if (s.over || s.phase === "done" || s.out[k.seat] || !s.goAt || k.mem.round === s.roundId) return null;
        k.mem.round = s.roundId;
        // a person's reaction time (and the odd jump start on easy)
        const rt = k.level === "hard" ? r(k, 210, 330) : r(k, 300, 520);
        const early = k.level !== "hard" && k.rng() < 0.08;
        return { move: { tap: true }, at: early ? s.goAt - r(k, 200, 600) : s.goAt + rt };
    },
    mathbattle(v, k) {
        const s = k.state;
        if (v.phase !== "ask" || v.myLock || v.myPick !== null || k.mem.done === v.index) return null;
        k.mem.done = v.index;
        const q = s.questions[s.index];
        const good = k.rng() < (k.level === "hard" ? 0.9 : 0.6);
        return { move: { q: v.index, choice: good ? q.answer : pick(k, [0, 1, 2, 3].filter((c) => c !== q.answer)) }, wait: think(k, [2200, 5000], [1000, 2600]) };
    },
    lastone: (v, k) => quiz(v, k, k.state.qs && k.state.qs[k.state.index]),
    nextup: (v, k) => quiz(v, k, k.state.questions && k.state.questions[k.state.index]),
    balloon(v, k) {
        if (v.phase !== "play" || v.status[k.seat] !== "pump") return null;
        if (!k.mem.goal || k.mem.round !== v.round) {
            k.mem.round = v.round;
            k.mem.goal = v.maxPop * (k.level === "hard" ? r(k, 0.5, 0.68) : r(k, 0.3, 0.75));
        }
        if (v.size[k.seat] >= k.mem.goal) return { move: { act: "bank", round: v.round }, wait: r(k, 150, 500) };
        return { move: { act: "pump", round: v.round }, wait: r(k, 140, 320) };
    },
    tugofwar(v, k) {
        if (v.phase !== "play" || k.now() < v.startAt) return null;
        return { move: { taps: k.level === "hard" ? 4 : 3 }, wait: r(k, 280, 360) };
    },
    inkclash(v, k) {
        if (v.phase !== "play" || !v.me.cards.length) return null;
        const card = v.me.cards[0];
        const right = card[2] === 1 ? card[0] : card[1];
        const good = k.rng() < (k.level === "hard" ? 0.95 : 0.82);
        return { move: { i: v.me.pos, pick: good ? right : pick(k, [0, 1, 2, 3].filter((c) => c !== right)) }, wait: think(k, [800, 1300], [480, 760]) };
    },
    // Mixology: serve what it can, spike when the next player is close, then draft toward the best order (hard also denies)
    mixology(v, k) {
        if (v.phase !== "turn" || v.turn !== k.seat) return null;
        const me = k.seat, n = v.hands.length, next = (me + 1) % n;
        const wait = think(k, [1200, 2600], [900, 1800]);
        const missing = (hand, need) => {
            const cnt = {};
            hand.forEach((c) => (cnt[c.k] = (cnt[c.k] || 0) + 1));
            const short = Object.entries(need).reduce((a, [kind, x]) => a + Math.max(0, x - (cnt[kind] || 0)), 0);
            return Math.max(0, short - (cnt.ice || 0));
        };
        // how good a hand is: the best order it's closest to, weighted by points
        const worth = (hand) => Math.max(0, ...v.orders.map((o) => o.points / (1 + missing(hand, o.need)) ** 1.6));
        const gain = (hand, cards) => worth(hand.concat(cards)) - worth(hand);
        const mine = v.hands[me], theirs = v.hands[next];
        const lose = (hand, c) => hand.filter((x) => x !== c);
        if (v.pending === "give" || v.pending === "discard") {
            const score = (c) => (v.pending === "give" ? gain(theirs, [c]) * (k.level === "hard" ? 1.5 : 0.3) : 0) + worth(mine) - worth(lose(mine, c)) + (c.k === "hot" || c.k === "ice" ? 2 : 0);
            const c = mine.slice().sort((a, b) => score(a) - score(b))[0];
            return { move: { act: v.pending, card: c.id }, wait };
        }
        if (!v.drafted) {
            const ready = v.orders.filter((o, i) => v.can[i]).sort((a, b) => b.points - a.points)[0];
            if (ready) return { move: { act: "serve", order: ready.id }, wait };
            const hot = mine.some((c) => c.k === "hot");
            if (hot && theirs.length) {
                const close = v.orders.some((o) => missing(theirs, o.need) <= 1);
                if (close || (k.level !== "hard" && k.rng() < 0.4)) {
                    const c = theirs.slice().sort((a, b) => (worth(theirs) - worth(lose(theirs, b))) - (worth(theirs) - worth(lose(theirs, a))))[0];
                    return { move: { act: "spike", to: next, card: c.id }, wait };
                }
            }
        }
        if (!v.bar.length) return { move: { act: "pass" }, wait };
        const opts = v.bar.map((c) => ({ move: { act: "take", card: c.id }, cards: [c] }));
        [...new Set(v.bar.map((c) => c.k))].forEach((kind) => {
            const cards = v.bar.filter((c) => c.k === kind);
            if (cards.length >= 2 && kind !== "ice" && kind !== "hot") opts.push({ move: { act: "sweep", kind }, cards, sweep: true });
        });
        opts.forEach((o) => {
            o.v = gain(mine, o.cards) + o.cards.filter((c) => c.k === "ice").length * 0.8 + o.cards.filter((c) => c.k === "hot").length * 0.6 - (o.sweep ? 0.5 : 0);
            if (k.level === "hard") o.v += gain(theirs, o.cards) * 0.6;
            else o.v += k.rng() * 1.5;
        });
        opts.sort((a, b) => b.v - a.v);
        return { move: opts[0].move, wait };
    },
    derby(v, k) {
        if (v.phase !== "stable" || v.me.ready) return null;
        // never hold the race up: a bot that has fiddled 8 times this visit just readies
        const n = (k.mem["r" + v.race] = (k.mem["r" + v.race] || 0) + 1);
        const move = n > 8 && v.me.barn.length <= v.me.barnMax ? { act: "ready" } : require("./derby/brain").choose(v, k);
        return { move, wait: think(k, [1500, 4000], [900, 2500]) };
    },
    // Wobble Tower: easy drops a block somewhere over the top, hard tries every block, both ways round, along the top,
    // runs the physics on each and drops the one that stays put and leaves the flattest top
    wobble(v, k) {
        if (v.phase !== "aim" || !v.me.turn || k.mem.no === v.deadline) return null;
        k.mem.no = v.deadline;
        const PH = require("./tower/physics");
        const top = v.blocks.filter((b) => b.y > v.height - 1.6);
        const mid = top.length ? top.reduce((a, b) => a + b.x, 0) / top.length : 0;
        const wait = think(k, [1500, 3500], [1200, 2600]);
        const party = v.mode === "party";
        if (k.level !== "hard") return { move: { act: "drop", pick: party ? (k.rng() < 0.4 ? 0 : k.rng() < 0.6 ? 1 : 2) : Math.floor(k.rng() * v.offers.length), x: Math.round((mid + (k.rng() - 0.5) * 1.6) * 100) / 100, rot: k.rng() < 0.2 ? 1 : 0 }, wait };
        const blocks = v.blocks.map((b) => ({ id: b.id, pts: v.shapes[b.kind].pts, trait: b.trait, stuck: b.stuck, x: b.x, y: b.y, a: b.a }));
        let best = null;
        v.offers.forEach((o, pick) => [0, 1].forEach((rot) => [-1, -0.5, 0, 0.5, 1].forEach((dx) => {
            const a = (rot * Math.PI) / 2, pts = v.shapes[o.kind].pts, c = Math.cos(a), s = Math.sin(a);
            const lo = Math.min(...pts.map((p) => p[0] * s + p[1] * c));
            const x = mid + dx * 0.6;
            const out = PH.drop(blocks, { id: "try", pts, trait: o.trait, x, y: v.height + 1.6 - lo, a });
            const me = out.after.find((b) => b.id === "try");
            const tilt = me ? Math.abs(Math.sin(2 * me.a)) : 9;
            const score = (out.fell.length ? -100 : party ? o.pts * 4 : 0) - tilt * 3 - Math.abs(x) * 0.3 - out.height * 0.15 + k.rng() * 0.2;
            if (!best || score > best.score) best = { score, move: { act: "drop", pick, x: Math.round(x * 100) / 100, rot } };
        })));
        // a steady hand, not a perfect one: it lands a little off where it aimed
        best.move.x = Math.round((best.move.x + (k.rng() - 0.5) * 0.5) * 100) / 100;
        return { move: best.move, wait };
    },
    hushbid(v, k) {
        if (v.phase !== "bid" || v.me.bid !== null || k.mem.lot === v.lot) return null;
        k.mem.lot = v.lot;
        const lot = v.lots[v.lot];
        const left = v.lots.length - v.lot;
        const coins = v.coins[k.seat];
        // a lot of a kind I'm short of brings me closer to a set
        const have = (kind) => v.lots.filter((l) => l.winner === k.seat && l.kind === kind).length;
        const short = have(lot.kind) <= Math.min(...["magic", "gadget", "relic"].map(have));
        const worth = (lot.mystery ? 6 : lot.value) + (short ? v.set / 3 : 0) - (k.level === "hard" ? 0 : r(k, 0, 2));
        const share = coins / Math.max(1, left);
        const amt = Math.max(0, Math.min(coins, Math.round(share * (worth / 7) * (k.level === "hard" ? r(k, 0.8, 1.25) : r(k, 0.4, 1.6)))));
        return { move: { act: "bid", amt }, wait: r(k, 1500, 5000) };
    },
    // split the loot: easy grabs a share of a chest it likes the look of; hard guesses how crowded each chest will be
    // (others lean to the big ones, and take about what they took before) and picks the best chance-weighted haul
    loot(v, k) {
        if (v.phase !== "pick" || v.me.pick !== null || k.mem.round === v.round) return null;
        k.mem.round = v.round;
        const ch = v.chests, n = v.coins.length, wait = r(k, 2000, 7000);
        const weigh = (list) => { let t = list.reduce((a, b) => a + b, 0) * k.rng(); for (let i = 0; i < list.length; i++) if ((t -= list[i]) <= 0) return i; return list.length - 1; };
        if (k.level !== "hard") {
            const i = weigh(ch.map((c) => c.value));
            return { move: { act: "pick", chest: i, amt: Math.max(1, Math.min(ch[i].value, Math.round(ch[i].value * r(k, 0.2, 0.75)))) }, wait };
        }
        // what share of a chest people have been taking, from the reveals so far
        if (v.last && k.mem.seen !== v.last.round) {
            k.mem.seen = v.last.round;
            v.last.picks.forEach((p, s) => { if (p && s !== k.seat) { k.mem.f = (k.mem.f || []).concat(p.amt / v.last.chests[p.chest].value).slice(-12); } });
        }
        const fs = k.mem.f && k.mem.f.length ? k.mem.f : [0.3, 0.45, 0.6];
        const T = 160, sums = ch.map(() => new Float64Array(T));
        for (let t = 0; t < T; t++) for (let o = 1; o < n; o++) {
            const i = weigh(ch.map((c) => c.value ** 0.8));
            sums[i][t] += ch[i].value * fs[Math.floor(k.rng() * fs.length)] * r(k, 0.85, 1.15);
        }
        let best = null;
        ch.forEach((c, i) => { for (let a = 1; a <= c.value; a++) {
            let ok = 0;
            for (let t = 0; t < T; t++) if (sums[i][t] + a <= c.value) ok++;
            const ev = (a * ok) / T + k.rng() * 0.3;
            if (!best || ev > best.ev) best = { ev, move: { act: "pick", chest: i, amt: a } };
        } });
        return { move: best.move, wait };
    },
    // judge's taste: everyone (bots too) leans to the popular order, with their own taste mixed in. Judges rank by it;
    // easy guessers shuffle a lot, hard ones guess close to the popular order and learn each judge's quirks
    judge(v, k) {
        if (v.phase !== "rank" || v.me.pick !== null || k.mem.round === v.round) return null;
        k.mem.round = v.round;
        const T = require("./games/judge.js").TOPICS.find((t) => t[0] === v.topic.name);
        const pop = v.topic.items.map((it) => (T ? T[2].indexOf(it) : 0));
        const noise = v.me.judge ? 2.2 : k.level === "hard" ? 1.2 : 4;
        // a judge's own lean: what they've ranked higher or lower than the crowd before
        const quirk = (k.mem.quirk && k.mem.quirk[v.judge]) || {};
        const key = v.topic.items.map((it, i) => [i, pop[i] + (quirk[it] || 0) + (k.rng() - 0.5) * noise * 2]);
        const order = key.sort((a, b) => a[1] - b[1]).map((x) => x[0]);
        if (v.last && k.mem.seen !== v.last.round && v.last.truth) {
            k.mem.seen = v.last.round;
            const Q = (k.mem.quirk = k.mem.quirk || {}), q = (Q[v.last.judge] = Q[v.last.judge] || {});
            const T2 = require("./games/judge.js").TOPICS.find((t) => t[0] === v.last.topic.name);
            v.last.truth.forEach((it, place) => { const name = v.last.topic.items[it]; const want = T2 ? T2[2].indexOf(name) : place; q[name] = (place - want) * 0.5; });
        }
        return { move: { act: "rank", order }, wait: r(k, 4000, 15000) };
    },
    // pitch meeting: doodles its product (a body, a couple of details), names it off its cards, and backs the pitches
    // that look like the most work went in (hard) or whatever it fancies (easy)
    pitch(v, k) {
        const wait = r(k, 3000, 9000);
        if (v.phase === "make" && !v.me.done && k.mem.made !== v.round) {
            k.mem.made = v.round;
            const [adj, thing] = v.me.cards;
            const R = (a, b) => Math.round(r(k, a, b));
            const loop = (cx, cy, rx, ry, n = 18) => Array.from({ length: n + 1 }, (_, i) => [R(-3, 3) + Math.round(cx + rx * Math.cos((i / n) * 6.283)), R(-3, 3) + Math.round(cy + ry * Math.sin((i / n) * 6.283))]).flat().map((x, i) => Math.max(0, Math.min(i % 2 ? 300 : 400, x)));
            const line = (x0, y0, x1, y1) => [x0, y0, Math.round((x0 + x1) / 2) + R(-6, 6), Math.round((y0 + y1) / 2) + R(-6, 6), x1, y1];
            const cx = R(170, 230), cy = R(130, 170);
            const strokes = [
                { c: 0, s: 1, pts: loop(cx, cy, R(70, 120), R(50, 80)) },
                { c: R(1, 3), s: 2, pts: loop(cx + R(-30, 30), cy + R(-20, 20), R(15, 30), R(15, 30), 12) },
                { c: 0, s: 0, pts: line(cx - 60, cy + 70, cx - 80, cy + 110) },
                { c: 0, s: 0, pts: line(cx + 60, cy + 70, cx + 80, cy + 110) },
                { c: R(1, 3), s: 1, pts: line(cx - 40, cy - 70, cx + 40, cy - 90) },
            ];
            const name = [adj + " " + thing + " " + ["3000", "Pro", "Max", "Deluxe", "Mini", "X", "Plus"][R(0, 6)], "The " + thing + "-o-matic", "i" + thing.replace(/\s/g, "")][R(0, 2)].slice(0, 32);
            const slogan = ["Finally, a " + thing.toLowerCase() + " that's " + adj.toLowerCase() + ".", "Why settle for a normal " + thing.toLowerCase() + "?", "You didn't know you needed it. Now you can't live without it.", "As seen on TV. Probably.", "It's " + adj.toLowerCase() + ". It's a " + thing.toLowerCase() + ". It's the future."][R(0, 4)];
            return { move: { act: "done", strokes, name, slogan }, wait: r(k, 8000, 25000) };
        }
        if (v.phase === "invest" && v.me.chips === null && k.mem.inv !== v.round) {
            k.mem.inv = v.round;
            const ok = v.pitches.map((p, i) => i).filter((i) => i !== v.me.mine);
            const worth = (i) => (k.level === "hard" ? 1 + v.pitches[i].strokes.length * 0.4 + v.pitches[i].slogan.length / 30 : 1);
            const chips = [];
            for (let c = 0; c < v.chipsEach; c++) {
                let t = ok.reduce((a, i) => a + worth(i), 0) * k.rng();
                chips.push(ok.find((i) => (t -= worth(i)) <= 0) ?? ok[ok.length - 1]);
            }
            return { move: { act: "invest", chips }, wait };
        }
        return null;
    },
    liarsdice(v, k) {
        if (v.phase !== "bid" || !v.myTurn) return null;
        const total = v.total;
        const others = total - v.myDice.length;
        const mine = (f) => v.myDice.filter((d) => d === f || (f !== 1 && d === 1)).length;
        const expect = (f) => mine(f) + others * (f === 1 ? 1 / 6 : 1 / 3);
        const b = v.bid;
        const wait = r(k, 1400, 3500);
        if (b && b.q > expect(b.f) + (k.level === "hard" ? 0.6 : 1.4)) return { move: { act: "liar" }, wait };
        // raise: the face I hold most of
        const faces = [2, 3, 4, 5, 6].sort((x, y) => mine(y) - mine(x));
        const tries = [];
        for (const f of faces) {
            const q0 = b ? (f > b.f && b.f !== 1 ? b.q : b.q + 1) : Math.max(1, Math.round(expect(f) * 0.7));
            for (let q = q0; q <= q0 + 2; q++) tries.push({ act: "bid", q, f });
        }
        if (b) tries.push({ act: "liar" });
        return { moves: tries, wait };
    },
    memory(v, k) {
        const s = k.state;
        if (s.turn !== k.seat || s.waiting) return null;
        const cards = s.decks[s.deck];
        // remember cards seen face up (easy forgets half of them)
        const seen = (k.mem.seen = k.mem.seen || {});
        v.cards.forEach((c, i) => {
            if (c.face !== null && c.owner === null && seen[i] === undefined && (k.level === "hard" || k.rng() < 0.5)) seen[i] = cards[i].pair;
        });
        const open = v.cards.map((c, i) => (c.owner === null && !c.up ? i : -1)).filter((i) => i >= 0);
        const up = v.cards.map((c, i) => (c.owner === null && c.up ? i : -1)).filter((i) => i >= 0);
        Object.keys(seen).forEach((i) => v.cards[i].owner !== null && delete seen[i]);
        let choice;
        if (up.length === 1) {
            const want = cards[up[0]].pair;
            const known = open.find((i) => seen[i] === want && i !== up[0]);
            choice = known !== undefined ? known : pick(k, open.filter((i) => seen[i] === undefined).concat(open).slice(0, Math.max(1, open.length)));
        } else {
            const pairs = {};
            let found;
            open.forEach((i) => {
                if (seen[i] === undefined) return;
                if (pairs[seen[i]] !== undefined) found = pairs[seen[i]];
                else pairs[seen[i]] = i;
            });
            const fresh = open.filter((i) => seen[i] === undefined);
            choice = found !== undefined ? found : pick(k, fresh.length ? fresh : open);
        }
        if (choice === undefined) return null;
        return { move: { card: choice }, wait: r(k, 700, 1400) };
    },
    battleship(v, k) {
        if (v.over) return null;
        if (v.phase === "setup") {
            if (v.ready[k.seat]) return null;
            return { move: { fleet: v.fleet.map((s) => ({ i: s.i, v: s.v })) }, wait: r(k, 1500, 4000) };
        }
        if (!v.myTurn) return null;
        const shots = v.myShots;
        const N = 10;
        const free = range(100).filter((i) => shots[i] === null);
        const near = (i) => [i - N, i + N, i % N ? i - 1 : -1, i % N < N - 1 ? i + 1 : -1].filter((j) => j >= 0 && j < 100 && shots[j] === null);
        // hunt around hits; on hard, follow a line of hits and use a checkerboard search
        let targets = [];
        if (k.level === "hard" || k.rng() < 0.6) shots.forEach((x, i) => x === "h" && near(i).forEach((j) => targets.push(j)));
        if (k.level === "hard") {
            const line = targets.filter((j) => shots.some((x, i) => x === "h" && (shots[2 * i - j] === "h")));
            if (line.length) targets = line;
        }
        const parity = free.filter((i) => (Math.floor(i / N) + (i % N)) % 2 === 0);
        const pool = targets.length ? targets : k.level === "hard" && parity.length ? parity : free;
        return { move: { i: pick(k, pool) }, wait: r(k, 900, 2000) };
    },
};

module.exports = { BOTS, search, clone, quiet };
