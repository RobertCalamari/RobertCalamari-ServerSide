// Hide in the Picture: each round is a famous busy painting (Bruegel, Renoir, Seurat, Rousseau...) that the searcher
// hasn't seen: the TV keeps it covered until the search. Everyone else gets a secret thing to draw that fits the
// painting ("a dog" for Hunters in the Snow), drawing with only colours picked from the painting. Then they hide their drawing somewhere in the picture: drag it, turn it, and size it (but not
// too small or too big). The searcher pans and zooms around on their phone (the TV follows along) with a limited
// number of taps to find the drawings. Hiders score for every 10 seconds they stay hidden; the searcher scores for
// each find. Afterwards everyone checks the drawings against their prompts: a drawing most people say isn't really
// its thing scores nothing.
const { seats, ranked } = require("../rank");
const MS = { draw: 90000, hide: 35000, seek: 60000, check: 25000, reveal: 10000 };
const PICK = 4, W = 1000, FIND = 3, LOST = 8, MIN = 0.6, MAX = 1.6, SIZE = 80;
const ART = require("./hideout-art").filter((a) => a.w && a.colors);

const THEMES = ART.map((a) => ({ ...a, img: "/hideout/" + a.id + ".jpg", size: SIZE, H: Math.round((W * a.h) / a.w) }));

const shuffle = (rng, a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const rnd = (rng, a, b) => a + rng() * (b - a);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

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
    // each hider picks what to draw from 4 things, different from everyone else's where there are enough
    const prompts = shuffle(ctx.rng, th.prompts);
    state.choices = seats(state.n).map((s) => (s === state.searcher ? null : []));
    hiders(state).forEach((s, k) => { for (let j = 0; j < PICK; j++) state.choices[s].push(prompts[(k * PICK + j) % prompts.length]); });
    state.prompt = seats(state.n).map(() => null);
    state.strokes = seats(state.n).map(() => []);
    state.drawn = seats(state.n).map((s) => s === state.searcher);
    state.place = seats(state.n).map(() => null);
    state.placed = seats(state.n).map((s) => s === state.searcher);
    state.pieces = [];
    state.taps = [];
    state.view = { x: W / 2, y: th.H / 2, z: 1 };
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
            if (!state.prompt[s]) state.prompt[s] = state.choices[s][0];
            if (!state.strokes[s].length) { state.placed[s] = true; return; }
            state.drawn[s] = true;
            state.place[s] = { x: Math.round(rnd(ctx.rng, 80, W - 80)), y: Math.round(rnd(ctx.rng, 80, th.H - 80)), r: 0, s: th.size };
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

const secret = (state) => state.phase === "draw" || state.phase === "hide";
const paint = (th) => ({ id: th.id, name: th.name, artist: th.artist, year: th.year, img: th.img, colors: th.colors, size: th.size });
function pub(state) {
    const th = THEMES.find((t) => t.id === state.theme);
    const v = {
        phase: state.phase, round: state.round, rounds: state.rounds, searcher: state.searcher, deadline: state.deadline, score: state.score, history: state.history,
        theme: secret(state) ? { colors: th.colors, size: th.size } : { id: th.id, name: th.name, artist: th.artist, year: th.year, img: th.img, colors: th.colors, size: th.size }, W, H: th.H, MIN, MAX,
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
    THEMES, validStrokes, W,
    init({ rng, ctx, options = {}, players = 4 }) {
        rng = rng || ctx.rng;
        const n = Math.max(3, players);
        const state = { n, round: 0, rounds: options.rounds || 4, order: shuffle(rng, seats(n)), themes: shuffle(rng, THEMES.map((_, i) => i)), score: new Array(n).fill(0), history: [], last: null };
        startRound(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.me = { seat, searcher: seat === state.searcher, prompt: state.prompt[seat], choices: state.phase === "draw" ? state.choices[seat] : null, strokes: state.strokes[seat], place: state.place[seat] };
        if (seat !== state.searcher) v.theme = paint(THEMES.find((t) => t.id === state.theme));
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
            if (p.act === "pick") { if (!state.choices[seat].includes(p.t)) return { error: "Pick one of your things." }; state.prompt[seat] = p.t; return { ok: true }; }
            if (!state.prompt[seat]) return { error: "Pick what to draw first." };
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
                state.place[seat] = { x: Math.round(clamp(x, 0, W)), y: Math.round(clamp(y, 0, th.H)), r: Math.round(((r % 360) + 360) % 360), s: Math.round(clamp(s, th.size * MIN, th.size * MAX)) };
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
                state.view = { x: Math.round(clamp(p.x, 0, W)), y: Math.round(clamp(p.y, 0, th.H)), z: Math.round(clamp(p.z, 1, 4) * 10) / 10 };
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
