// Hide in the Picture: the TV shows a busy scene (a garden, a kitchen, a beach, outer space). Each round one player is
// the searcher. Everyone else gets a secret thing to draw that belongs in the scene ("a snail"), drawing with only
// the scene's colours. Then they hide their drawing somewhere in the picture: drag it, turn it, and size it (but not
// too small or too big). The searcher pans and zooms around on their phone (the TV follows along) with a limited
// number of taps to find the drawings. Hiders score for every 10 seconds they stay hidden; the searcher scores for
// each find. Afterwards everyone checks the drawings against their prompts: a drawing most people say isn't really
// its thing scores nothing.
const { seats, ranked } = require("../rank");
const MS = { draw: 90000, hide: 35000, seek: 60000, check: 25000, reveal: 10000 };
const W = 1000, H = 600, FIND = 3, LOST = 8, MIN = 0.6, MAX = 1.6;

const THEMES = [
    {
        id: "garden", name: "Garden", size: 70, items: ["🌹", "🍄", "🌳", "🌲", "🐝", "🦋", "🐌", "🐦", "🐿️", "🪨", "🌼", "🍀", "🐸", "🦔", "🥕", "🐇", "🦆"],
        colors: ["#2f7d32", "#66bb6a", "#a5d6a7", "#8d6e63", "#5d4037", "#ffeb3b", "#ff7043", "#e91e63", "#ffffff", "#212121"],
        prompts: ["a snail", "a ladybug", "a watering can", "a flower pot", "a worm", "a bird", "a mushroom", "a garden gnome", "a leaf", "a butterfly", "a frog", "a carrot", "a rake", "a sunflower", "a bee", "a birdhouse"],
    },
    {
        id: "kitchen", name: "Kitchen", size: 70, items: ["🍎", "🍇", "🍓", "🍞", "🧀", "🥚", "☕", "🍳", "🔪", "🍋", "🥕", "🧁", "🍪", "🍩", "🍰", "🍯", "🫖", "🥐", "🍕"],
        colors: ["#fff3e0", "#ffcc80", "#ff7043", "#d32f2f", "#8d6e63", "#ffeb3b", "#81c784", "#90caf9", "#ffffff", "#212121"],
        prompts: ["a spoon", "a cup", "a banana", "a cookie", "an egg", "an apple", "a fork", "a cooking pot", "a piece of cheese", "a slice of pizza", "a lemon", "a cupcake", "a salt shaker", "a frying pan", "a donut", "a rolling pin"],
    },
    {
        id: "beach", name: "Beach", size: 70, items: ["🦀", "🏖️", "🐟", "🌊", "🦩", "🍉", "🍹", "🕶️", "🐙", "🦑", "🐳", "☀️", "🪣"],
        colors: ["#fff59d", "#ffe0b2", "#4fc3f7", "#0288d1", "#ff8a65", "#e57373", "#81c784", "#ffffff", "#8d6e63", "#212121"],
        prompts: ["a seashell", "a starfish", "a crab", "a bucket", "sunglasses", "a fish", "a beach ball", "a palm tree", "a beach umbrella", "a sandcastle", "a flip-flop", "a seagull", "a sailboat", "an octopus", "a surfboard", "an ice cream cone"],
    },
    {
        id: "space", name: "Outer space", size: 70, items: ["🚀", "🌙", "⭐", "🪐", "☄️", "👽", "🔭", "👾", "🌑"],
        colors: ["#0d1b3d", "#283593", "#7e57c2", "#b39ddb", "#ffeb3b", "#ff7043", "#80deea", "#ffffff", "#9e9e9e", "#212121"],
        prompts: ["a rocket", "a star", "a planet with rings", "an alien", "a comet", "a moon", "a satellite", "an astronaut", "a flying saucer", "a meteor", "a space helmet", "a robot", "a ray gun", "a black hole", "a space dog", "a telescope"],
    },
];

const shuffle = (rng, a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const rnd = (rng, a, b) => a + rng() * (b - a);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// a busy picture: lots of the theme's things, scattered and overlapping
function scene(rng, th) {
    const out = [];
    for (let k = 0; k < 58; k++) out.push({ t: th.items[Math.floor(rng() * th.items.length)], x: Math.round(rnd(rng, 30, W - 30)), y: Math.round(rnd(rng, 40, H - 30)), s: Math.round(rnd(rng, 42, 96)), r: Math.round(rnd(rng, -25, 25)) });
    return out.sort((a, b) => a.y - b.y);
}

// strokes: [{c: colour index, w: 1-3, p: [x,y,x,y...] in 0-100}]
function validStrokes(s, th) {
    if (!Array.isArray(s) || s.length > 80) return false;
    let pts = 0;
    for (const k of s) {
        if (!k || !Number.isInteger(k.c) || k.c < 0 || k.c >= th.colors.length || ![1, 2, 3].includes(k.w) || !Array.isArray(k.p) || k.p.length < 2 || k.p.length % 2) return false;
        if (!k.p.every((x) => Number.isInteger(x) && x >= 0 && x <= 100)) return false;
        pts += k.p.length;
    }
    return pts <= 6000;
}

const hiders = (state) => seats(state.n).filter((s) => s !== state.searcher);

function startRound(state, ctx) {
    state.round++;
    state.searcher = state.order[(state.round - 1) % state.n];
    const th = THEMES[state.themes[(state.round - 1) % THEMES.length]];
    state.theme = th.id;
    state.items = scene(ctx.rng, th);
    const prompts = shuffle(ctx.rng, th.prompts);
    state.prompt = seats(state.n).map((s, k) => (s === state.searcher ? null : prompts[k % prompts.length]));
    state.strokes = seats(state.n).map(() => []);
    state.drawn = seats(state.n).map((s) => s === state.searcher);
    state.place = seats(state.n).map(() => null);
    state.placed = seats(state.n).map((s) => s === state.searcher);
    state.pieces = [];
    state.taps = [];
    state.view = { x: W / 2, y: H / 2, z: 1 };
    state.votes = {};
    phase(state, ctx, "draw");
}

function phase(state, ctx, ph) {
    state.phase = ph;
    state.deadline = ctx.now() + MS[ph];
    if (ph === "seek") state.seekAt = ctx.now();
    const r = state.round;
    ctx.later(MS[ph], () => { if (state.round === r && state.phase === ph) advance(state, ctx); });
}

function advance(state, ctx) {
    const th = THEMES.find((t) => t.id === state.theme);
    if (state.phase === "draw") {
        // anyone who drew something gets a spot picked for them to start (they can move it)
        hiders(state).forEach((s) => {
            if (!state.strokes[s].length) { state.placed[s] = true; return; }
            state.drawn[s] = true;
            state.place[s] = { x: Math.round(rnd(ctx.rng, 80, W - 80)), y: Math.round(rnd(ctx.rng, 80, H - 80)), r: 0, s: th.size };
        });
        if (hiders(state).every((s) => !state.strokes[s].length)) return endRound(state, ctx);
        return phase(state, ctx, "hide");
    }
    if (state.phase === "hide") {
        state.pieces = shuffle(ctx.rng, hiders(state).filter((s) => state.strokes[s].length)).map((s) => ({ seat: s, ...state.place[s], found: null }));
        state.tapsLeft = state.pieces.length + 3;
        return phase(state, ctx, "seek");
    }
    if (state.phase === "seek") return phase(state, ctx, "check");
    if (state.phase === "check") return endRound(state, ctx);
    if (state.phase === "reveal") {
        if (state.round >= state.rounds) { state.phase = "done"; return; }
        return startRound(state, ctx);
    }
}

function endRound(state, ctx) {
    const pts = seats(state.n).map(() => 0), seekMs = MS.seek;
    state.pieces.forEach((p, b) => {
        const votes = Object.entries(state.votes).filter(([k]) => k.startsWith(b + ":")).map(([, v]) => v);
        p.no = votes.filter((v) => !v).length > votes.filter((v) => v).length;
        const hidden = p.found === null ? LOST : Math.floor(p.found / 10000);
        p.pts = p.no ? 0 : hidden;
        pts[p.seat] += p.pts;
        if (p.found !== null) pts[state.searcher] += FIND;
    });
    pts.forEach((p, s) => (state.score[s] += p));
    state.history.push({ round: state.round, searcher: state.searcher, theme: state.theme, found: state.pieces.filter((p) => p.found !== null).length, of: state.pieces.length, pts, seekMs });
    state.last = pts;
    phase(state, ctx, "reveal");
}

function pub(state) {
    const th = THEMES.find((t) => t.id === state.theme);
    const v = {
        phase: state.phase, round: state.round, rounds: state.rounds, searcher: state.searcher, deadline: state.deadline, score: state.score, history: state.history,
        theme: { id: th.id, name: th.name, colors: th.colors, size: th.size }, items: state.items, W, H, MIN, MAX,
        drawn: state.drawn, placed: state.placed, last: state.last,
    };
    if (state.phase === "seek" || state.phase === "check" || state.phase === "reveal") {
        const open = state.phase !== "seek";
        v.pieces = state.pieces.map((p, b) => ({ b, x: p.x, y: p.y, r: p.r, s: p.s, strokes: state.strokes[p.seat], found: p.found, who: p.found !== null || state.phase === "reveal" ? p.seat : null, prompt: open ? state.prompt[p.seat] : null, no: state.phase === "reveal" ? p.no : undefined, pts: state.phase === "reveal" ? p.pts : undefined }));
        v.taps = state.taps;
        v.tapsLeft = state.tapsLeft;
        v.view = state.view;
        v.seekAt = state.seekAt;
    }
    if (state.phase === "check") v.voted = seats(state.n).map((s) => state.pieces.every((p, b) => p.seat === s || state.votes[b + ":" + s] !== undefined));
    return v;
}

module.exports = {
    id: "hideout",
    name: "Hide in the Picture",
    kind: "sim",
    quick: false,
    players: [3, 8],
    options: {
        rounds: { label: "Rounds", values: [3, 4, 6, 8], def: 4, icon: "🔎", say: "How many rounds: the searcher changes every round" },
    },
    THEMES, validStrokes, W, H,
    init({ rng, ctx, options = {}, players = 4 }) {
        rng = rng || ctx.rng;
        const n = Math.max(3, players);
        const state = { n, round: 0, rounds: options.rounds || 4, order: shuffle(rng, seats(n)), themes: shuffle(rng, THEMES.map((_, i) => i)), score: new Array(n).fill(0), history: [], last: null };
        startRound(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.me = { seat, searcher: seat === state.searcher, prompt: state.prompt[seat], strokes: state.strokes[seat], place: state.place[seat] };
        if (state.phase === "check") v.me.votes = state.pieces.map((p, b) => state.votes[b + ":" + seat]);
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (!p || typeof p !== "object") return { error: "Bad move." };
        const th = THEMES.find((t) => t.id === state.theme), me = seat === state.searcher;
        if (state.phase === "draw") {
            if (me) return { error: "You're searching this round. No peeking!" };
            if (p.act === "strokes") { if (!validStrokes(p.s, th)) return { error: "That drawing is too big." }; state.strokes[seat] = p.s; return { ok: true, quiet: true }; }
            if (p.act === "done") {
                if (p.s !== undefined) { if (!validStrokes(p.s, th)) return { error: "That drawing is too big." }; state.strokes[seat] = p.s; }
                if (!state.strokes[seat].length) return { error: "Draw something first!" };
                state.drawn[seat] = true;
                if (hiders(state).every((s) => state.drawn[s])) advance(state, ctx);
                return { ok: true };
            }
            return { error: "Draw your thing." };
        }
        if (state.phase === "hide") {
            if (me || !state.place[seat]) return { error: "Wait for the hiders." };
            if (p.act === "place") {
                const { x, y, r, s } = p;
                if (![x, y, r, s].every(Number.isFinite)) return { error: "Bad spot." };
                state.place[seat] = { x: Math.round(clamp(x, 0, W)), y: Math.round(clamp(y, 0, H)), r: Math.round(((r % 360) + 360) % 360), s: Math.round(clamp(s, th.size * MIN, th.size * MAX)) };
                return { ok: true, quiet: true };
            }
            if (p.act === "done") {
                state.placed[seat] = true;
                if (hiders(state).every((s) => state.placed[s])) advance(state, ctx);
                return { ok: true };
            }
            return { error: "Hide your drawing." };
        }
        if (state.phase === "seek") {
            if (!me) return { error: "Only the searcher can look. Keep a straight face!" };
            if (p.act === "view") {
                if (![p.x, p.y, p.z].every(Number.isFinite)) return { error: "Bad view." };
                state.view = { x: Math.round(clamp(p.x, 0, W)), y: Math.round(clamp(p.y, 0, H)), z: Math.round(clamp(p.z, 1, 4) * 10) / 10 };
                return { ok: true };
            }
            if (p.act === "tap") {
                if (![p.x, p.y].every(Number.isFinite) || state.tapsLeft <= 0) return { error: "No taps left." };
                const t = ctx.now() - state.seekAt;
                let hit = -1, best = Infinity;
                state.pieces.forEach((pc, b) => {
                    if (pc.found !== null) return;
                    const d = Math.hypot(pc.x - p.x, pc.y - p.y);
                    if (d <= pc.s * 0.55 && d < best) { best = d; hit = b; }
                });
                state.tapsLeft--;
                state.taps.push({ x: Math.round(p.x), y: Math.round(p.y), hit });
                if (hit >= 0) state.pieces[hit].found = t;
                if (state.pieces.every((pc) => pc.found !== null) || state.tapsLeft <= 0) advance(state, ctx);
                return { ok: true };
            }
            return { error: "Look around and tap." };
        }
        if (state.phase === "check") {
            if (p.act !== "vote" || !Number.isInteger(p.b) || !state.pieces[p.b] || typeof p.ok !== "boolean") return { error: "Bad vote." };
            if (state.pieces[p.b].seat === seat) return { error: "That's your own drawing." };
            state.votes[p.b + ":" + seat] = p.ok;
            if (seats(state.n).every((s) => state.pieces.every((pc, b) => pc.seat === s || state.votes[b + ":" + s] !== undefined))) advance(state, ctx);
            return { ok: true };
        }
        return { error: "Watch the TV." };
    },
    result(state) {
        if (state.phase !== "done") return null;
        return ranked(state.score, "high", "Top score: " + Math.max(...state.score));
    },
};
