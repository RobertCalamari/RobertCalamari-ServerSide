// Wobble Tower: everyone builds one tower together, one block at a time. On your turn you get three blocks to choose
// from; pick one, turn it, slide it where you want and drop it. The tower is real physics: if your block, or anything
// it knocks off, falls off the platform, you lose a life for every block that fell. Out of lives, you're out;
// the last one standing wins. Playing alone, build as high as you can before your lives run out.
// Party mode: the three blocks are worth 1, 2 and 3 points, harder ones (tippy shapes, icy, bouncy, heavy, feather) worth
// more and sticky ones easier. Everyone drops once a round; a drop scores its points if nothing falls. Most points wins.
const { places, winnerOf, seats } = require("../rank");
const PH = require("../tower/physics");
const { SHAPES, BAG, PASTELS, TRAITS, CHOICES } = require("../tower/pieces");

const LIVES = 5;
const AIM_MS = 30000;
const FIRST_MS = 40000;
const AFTER_MS = 1300;
const OFFERS = 3;
const MAX_DROPS = 80;
const ROUNDS = 5;
const REACH = 4; // how far left or right of the middle a block can be dropped

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const round = (x, k = 1000) => Math.round(x * k) / k;

const colour = (rng) => PASTELS[Math.floor(rng() * PASTELS.length)];
function weighted(rng, list) { let r = rng() * list.reduce((n, c) => n + c.w, 0); for (const c of list) if ((r -= c.w) < 0) return c; return list[list.length - 1]; }
function offer(state, rng) {
    if (state.mode === "party") return [1, 2, 3].map((tier) => { const c = weighted(rng, CHOICES.filter((x) => x.tier === tier)); return { kind: c.kind, trait: c.trait, pts: tier, color: colour(rng) }; });
    return Array.from({ length: OFFERS }, () => ({ kind: BAG[Math.floor(rng() * BAG.length)], trait: "plain", color: colour(rng) }));
}
const alive = (state) => seats(state.lives.length).filter((s) => state.lives[s] > 0);

function startTurn(state, ctx, first) {
    const n = state.lives.length;
    if (!first) {
        let s = state.turn;
        if (state.mode === "party") { s = (s + 1) % n; if (s === 0) state.round++; }
        else for (let k = 0; k < n; k++) { s = (s + 1) % n; if (state.lives[s] > 0) break; }
        state.turn = s;
    }
    state.phase = "aim";
    state.offers = offer(state, ctx.rng);
    state.deadline = ctx.now() + (first ? FIRST_MS : AIM_MS);
    const no = ++state.no;
    ctx.later(state.deadline - ctx.now(), () => {
        if (state.no !== no || state.phase !== "aim") return;
        // out of time: the first block goes down the middle
        dropBlock(state, state.turn, { pick: 0, x: 0, rot: 0 }, ctx);
    });
}

// where a block starts: above the top of the tower, so it always falls a little way
const spawnY = (state, pts) => state.height + 1.6 - Math.min(...pts.map((p) => p[1]));
const turned = (pts, a) => { const c = Math.cos(a), s = Math.sin(a); return pts.map((p) => [p[0] * c - p[1] * s, p[0] * s + p[1] * c]); };

function dropBlock(state, seat, p, ctx) {
    const o = state.offers[p.pick];
    const a = ((p.rot || 0) * Math.PI) / 2, pts = SHAPES[o.kind].pts;
    const id = "b" + ++state.uid;
    const piece = { id, pts, trait: o.trait, x: clamp(+p.x || 0, -REACH, REACH), y: spawnY(state, turned(pts, a)), a };
    const blocks = state.blocks.map((b) => ({ id: b.id, pts: SHAPES[b.kind].pts, trait: b.trait, stuck: b.stuck, x: b.x, y: b.y, a: b.a }));
    const out = PH.drop(blocks, piece);
    const kinds = Object.fromEntries(state.blocks.map((b) => [b.id, b]).concat([[id, { kind: o.kind, trait: o.trait, color: o.color, by: seat }]]));
    const before = state.blocks.map((b) => ({ ...b }));
    state.blocks = out.after.map((b) => ({ id: b.id, kind: kinds[b.id].kind, trait: kinds[b.id].trait, color: kinds[b.id].color, by: kinds[b.id].by, stuck: b.stuck || undefined, x: round(b.x), y: round(b.y), a: round(b.a) }));
    const party = state.mode === "party";
    const lost = party ? 0 : Math.min(state.lives[seat], out.fell.length);
    // hard party: every block that falls costs a point too
    const got = !party ? 0 : out.fell.length ? (state.hard ? -out.fell.length : 0) : o.pts;
    state.lives[seat] -= lost;
    state.score[seat] += got;
    state.height = round(out.height, 100);
    state.drops++;
    if (state.height > state.best) { state.best = state.height; state.bestBy = seat; }
    if (state.lives[seat] <= 0) state.outAt[seat] = state.drops;
    state.phase = "drop";
    state.startAt = ctx.now() + 400;
    const ms = Math.round((out.rec.frames.length / out.rec.fps) * 1000);
    state.deadline = state.startAt + ms + AFTER_MS;
    // what every screen plays: the tower as it was, the new block, and how everything that moved went
    state.last = { seat, kind: o.kind, trait: o.trait, pts: o.pts || 0, got, color: o.color, id, fell: out.fell.length, lost, height: state.height, before, piece: { id, kind: o.kind, trait: o.trait, color: o.color, by: seat, x: round(piece.x), y: round(piece.y), a: round(a) }, rec: pack(out.rec), fps: out.rec.fps, ids: out.rec.ids, frames: out.rec.frames.length };
    const no = ++state.no;
    ctx.later(state.deadline - ctx.now(), () => {
        if (state.no !== no) return;
        const left = alive(state);
        const over = party ? state.drops >= state.rounds * state.lives.length : state.drops >= MAX_DROPS || (state.lives.length > 1 ? left.length <= 1 : left.length === 0);
        if (over) { state.phase = "done"; return; }
        startTurn(state, ctx, false);
    });
}

// the recording as whole numbers in base64: every frame, [x, y, angle] for each block that moved
function pack(rec) {
    const a = new Int16Array(rec.frames.length * rec.ids.length * 3);
    let k = 0;
    for (const f of rec.frames) for (const p of f) { a[k++] = clamp(Math.round(p[0] * 400), -32767, 32767); a[k++] = clamp(Math.round(p[1] * 400), -32767, 32767); a[k++] = clamp(Math.round(p[2] * 2000), -32767, 32767); }
    return Buffer.from(a.buffer).toString("base64");
}

function pub(state) {
    return {
        mode: state.mode, hard: state.hard, round: state.round, rounds: state.rounds, score: state.score,
        traits: Object.fromEntries(Object.entries(TRAITS).map(([k, t]) => [k, t.name])),
        phase: state.phase, turn: state.turn, deadline: state.deadline, startAt: state.startAt || null,
        lives: state.lives, max: state.max, offers: state.phase === "aim" ? state.offers : null,
        blocks: state.phase === "drop" ? state.last.before : state.blocks, after: state.blocks,
        height: state.height, best: state.best, bestBy: state.bestBy, drops: state.drops, last: state.last, reach: REACH,
        shapes: Object.fromEntries(Object.entries(SHAPES).map(([k, s]) => [k, { name: s.name, pts: s.pts }])), platform: PH.PLATFORM,
    };
}

module.exports = {
    id: "wobble",
    name: "Wobble Tower",
    kind: "turn",
    quick: true,
    players: [1, 8],
    options: {
        mode: { label: "Mode", values: ["classic", "party"], def: "classic", names: { classic: "Classic", party: "Party" }, icon: "🧱", say: { classic: "Lose a life for every block that falls. Last one standing wins", party: "Harder blocks score more. Most points after the last round wins" } },
        lives: { label: "Lives", values: [3, 5, 7], def: LIVES, icon: "❤️", say: "Classic: lose one for every block that falls off" },
        rounds: { label: "Rounds", values: [3, 5, 8], def: ROUNDS, icon: "🔁", say: "Party: everyone drops once a round" },
        hard: { label: "Hard mode", values: [false, true], def: false, icon: "💥", say: "Party: every block that falls costs a point" },
    },
    init({ rng, ctx, options = {}, players = 2 }) {
        const max = options.lives || LIVES;
        const mode = options.mode === "party" ? "party" : "classic";
        const state = { mode, hard: options.hard === true, rounds: options.rounds || ROUNDS, round: 1, score: new Array(players).fill(0), lives: new Array(players).fill(max), max, outAt: new Array(players).fill(null), turn: 0, offers: [], blocks: [], height: 0, best: 0, bestBy: null, drops: 0, uid: 0, no: 0, last: null, phase: "aim" };
        startTurn(state, ctx, true);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.me = { turn: state.phase === "aim" && state.turn === seat, lives: state.lives[seat] };
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (!p || p.act !== "drop") return { error: "Bad move." };
        if (state.phase !== "aim") return { error: "Wait for the tower to settle." };
        if (state.turn !== seat) return { error: "It's not your turn." };
        if (!Number.isInteger(p.pick) || p.pick < 0 || p.pick >= state.offers.length) return { error: "Pick a block." };
        if (typeof p.x !== "number" || !Number.isFinite(p.x)) return { error: "Bad spot." };
        if (!Number.isInteger(p.rot || 0) || (p.rot || 0) < 0 || (p.rot || 0) > 3) return { error: "Bad turn." };
        dropBlock(state, seat, p, ctx);
        return { ok: true };
    },
    result(state) {
        if (state.phase !== "done") return null;
        const n = state.lives.length, h = state.best.toFixed(1);
        if (state.mode === "party") {
            const pl = places(state.score, "high"), w = winnerOf(pl);
            return { winner: n === 1 ? 0 : w, places: pl, text: (n === 1 ? "You scored " + state.score[0] : (w === null ? "A tie on " : "Top score ") + Math.max(...state.score)) + " points. Tower reached " + h + " m" };
        }
        if (n === 1) return { winner: 0, places: [1], text: "Tower reached " + h + " m with " + state.drops + " blocks" };
        // still standing beats out; out later beats out sooner
        const pl = places(seats(n).map((s) => (state.lives[s] > 0 ? 1e6 + state.lives[s] : state.outAt[s] || 0)), "high");
        return { winner: winnerOf(pl), places: pl, text: "Tower reached " + h + " m with " + state.drops + " blocks" };
    },
};
