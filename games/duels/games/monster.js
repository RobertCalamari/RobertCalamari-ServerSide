// Monster Mash: everyone draws monster parts on their phone, one at a time: a head, a torso, two arms, two legs and
// an accessory. Then everyone is dealt a random hand of other people's parts (never their own) and builds a monster
// to fit the TV's brief ("a monster that lives under your bed"): drag, turn, flip and size the parts, use each one up
// to 3 times, and give it a name. The monsters stomp onto the TV one by one, then everyone votes for their favourite.
// Each vote is 3 points for the builder and 1 for every artist whose parts are in that monster. Two rounds by
// default; round 2's hands can mix in parts from round 1 too.
const { seats, ranked } = require("../rank");
const KINDS = ["head", "torso", "left arm", "right arm", "left leg", "right leg", "accessory"];
const COLORS = ["#212121", "#ffffff", "#e53935", "#fb8c00", "#fdd835", "#43a047", "#26c6da", "#1e88e5", "#8e24aa", "#ec407a", "#8d6e63", "#9ccc65"];
const PART_MS = 25000, MS = { build: 120000, vote: 35000, reveal: 12000 }, SHOW_MS = 6500;
const HAND = 12, REUSE = 3, MAX_PIECES = 30, VOTE = 3, ART = 1, BOARD = 400;
const BRIEFS = ["a monster that lives under your bed", "a monster that guards a candy factory", "the world's friendliest monster", "a monster that eats socks",
    "a monster from the bottom of the ocean", "a monster that's terrible at hide and seek", "a monster that wants to be a pop star", "a monster that runs a bakery",
    "a monster that's scared of everything", "a monster that hides in the school cafeteria", "a monster that delivers the mail", "the fanciest monster in town",
    "a monster that won a dance contest", "a monster that's always sleepy", "a monster that lives in a volcano", "a monster you'd want as a pet"];

const shuffle = (rng, a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

function validStrokes(s) {
    if (!Array.isArray(s) || s.length > 60) return false;
    let pts = 0;
    for (const k of s) {
        if (!k || !Number.isInteger(k.c) || k.c < 0 || k.c >= COLORS.length || ![1, 2, 3].includes(k.w) || !Array.isArray(k.p) || k.p.length < 2 || k.p.length % 2) return false;
        if (!k.p.every((x) => Number.isInteger(x) && x >= 0 && x <= 100)) return false;
        pts += k.p.length;
    }
    return pts <= 4000;
}

function startRound(state, ctx) {
    state.round++;
    state.brief = state.briefs[(state.round - 1) % state.briefs.length];
    state.drawing = seats(state.n).map(() => 0);
    state.phase = "draw";
    state.deadline = ctx.now() + PART_MS * KINDS.length;
    const r = state.round;
    ctx.later(PART_MS * KINDS.length, () => { if (state.round === r && state.phase === "draw") startBuild(state, ctx); });
}

// a hand: one of each kind first if possible, then anything, never your own
function deal(state, ctx, seat) {
    const pool = shuffle(ctx.rng, state.parts.filter((p) => p.by !== seat));
    const hand = [];
    KINDS.forEach((k) => { const p = pool.find((x) => x.kind === k && !hand.includes(x)); if (p) hand.push(p); });
    pool.forEach((p) => { if (hand.length < HAND && !hand.includes(p)) hand.push(p); });
    return shuffle(ctx.rng, hand).map((p) => p.id);
}

function startBuild(state, ctx) {
    state.phase = "build";
    state.hands = seats(state.n).map((s) => deal(state, ctx, s));
    state.builds = seats(state.n).map(() => ({ pieces: [], name: "" }));
    state.built = seats(state.n).map(() => false);
    state.deadline = ctx.now() + MS.build;
    const r = state.round;
    ctx.later(MS.build, () => { if (state.round === r && state.phase === "build") startShow(state, ctx); });
}

function startShow(state, ctx) {
    state.order = shuffle(ctx.rng, seats(state.n).filter((s) => state.builds[s].pieces.length));
    if (!state.order.length) return endRound(state, ctx);
    state.order.forEach((s) => { if (!state.builds[s].name.trim()) state.builds[s].name = "The Nameless One"; });
    state.phase = "show";
    state.showAt = ctx.now() + 800;
    state.deadline = state.showAt + state.order.length * SHOW_MS;
    const r = state.round;
    ctx.later(state.deadline - ctx.now(), () => {
        if (state.round !== r || state.phase !== "show") return;
        state.phase = "vote";
        state.votes = seats(state.n).map(() => null);
        state.deadline = ctx.now() + MS.vote;
        ctx.later(MS.vote, () => { if (state.round === r && state.phase === "vote") endRound(state, ctx); });
    });
}

function endRound(state, ctx) {
    const pts = seats(state.n).map(() => 0), got = (state.order || []).map(() => 0);
    (state.votes || []).forEach((b, s) => {
        if (b === null || b === undefined) return;
        got[b]++;
        const builder = state.order[b];
        pts[builder] += VOTE;
        artists(state, builder).forEach((a) => { if (a !== builder) pts[a] += ART; });
    });
    pts.forEach((p, s) => (state.score[s] += p));
    const best = got.length ? Math.max(...got) : 0;
    state.history.push({
        round: state.round, brief: state.brief, got, pts,
        monsters: (state.order || []).map((s, b) => ({ by: s, name: state.builds[s].name, pieces: state.builds[s].pieces, votes: got[b], artists: artists(state, s) })),
        winners: got.map((g, b) => (g === best && best > 0 ? b : -1)).filter((b) => b >= 0),
    });
    state.phase = "reveal";
    state.deadline = ctx.now() + MS.reveal;
    const r = state.round;
    ctx.later(MS.reveal, () => {
        if (state.round !== r || state.phase !== "reveal") return;
        if (state.round >= state.rounds) state.phase = "done";
        else startRound(state, ctx);
    });
}
const artists = (state, s) => [...new Set(state.builds[s].pieces.map((pc) => state.parts[pc.p].by))];
const partView = (state, id) => ({ id, kind: state.parts[id].kind, strokes: state.parts[id].strokes });

function pub(state) {
    const v = {
        phase: state.phase, round: state.round, rounds: state.rounds, deadline: state.deadline, brief: state.brief, colors: COLORS, kinds: KINDS, board: BOARD, partMs: PART_MS,
        score: state.score, drawing: state.drawing, built: state.built, reuse: REUSE,
        history: state.history.map((h) => ({ ...h, monsters: h.monsters.map((m) => ({ ...m, pieces: m.pieces.map((pc) => ({ ...pc, ...partView(state, pc.p) })) })) })),
    };
    if (state.phase === "show" || state.phase === "vote") {
        v.monsters = state.order.map((s) => ({ name: state.builds[s].name, pieces: state.builds[s].pieces.map((pc) => ({ ...pc, ...partView(state, pc.p) })) }));
        v.showAt = state.showAt;
        v.showMs = SHOW_MS;
    }
    if (state.phase === "vote") v.voted = state.votes.map((x) => x !== null);
    return v;
}

module.exports = {
    id: "monster",
    name: "Monster Mash",
    kind: "sim",
    quick: false,
    players: [3, 8],
    options: {
        rounds: { label: "Rounds", values: [1, 2, 3], def: 2, icon: "👹", say: "How many times you draw parts and build a monster" },
    },
    KINDS, COLORS, BRIEFS, validStrokes,
    init({ rng, ctx, options = {}, players = 4 }) {
        rng = rng || ctx.rng;
        const n = Math.max(3, players);
        const state = { n, round: 0, rounds: options.rounds || 2, parts: [], briefs: shuffle(rng, BRIEFS), score: new Array(n).fill(0), history: [], drawing: [], built: [], order: [], votes: [] };
        startRound(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.me = { seat };
        if (state.phase === "draw") v.me.part = state.drawing[seat];
        if (state.phase === "build") { v.me.hand = state.hands[seat].map((id) => partView(state, id)); v.me.build = state.builds[seat]; }
        if (state.phase === "show" || state.phase === "vote") { v.me.mine = state.order.indexOf(seat); v.me.vote = state.votes ? state.votes[seat] : null; }
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (!p || typeof p !== "object") return { error: "Bad move." };
        if (state.phase === "draw") {
            const k = state.drawing[seat];
            if (k >= KINDS.length) return { error: "All your parts are done!" };
            if (p.act !== "part" || p.k !== k) return { error: "Draw your " + KINDS[k] + "." };
            if (Array.isArray(p.s) && p.s.length) {
                if (!validStrokes(p.s)) return { error: "That drawing is too big." };
                state.parts.push({ id: state.parts.length, by: seat, kind: KINDS[k], strokes: p.s, round: state.round });
            }
            state.drawing[seat] = k + 1;
            if (state.drawing.every((x) => x >= KINDS.length)) startBuild(state, ctx);
            return { ok: true };
        }
        if (state.phase === "build") {
            if (p.act === "build") {
                const b = p.b || {};
                if (!Array.isArray(b.pieces) || b.pieces.length > MAX_PIECES) return { error: "Too many pieces." };
                const hand = state.hands[seat], used = {};
                const pieces = [];
                for (const pc of b.pieces) {
                    if (!pc || !hand.includes(pc.p) || ![pc.x, pc.y, pc.r, pc.s].every(Number.isFinite)) return { error: "Bad piece." };
                    used[pc.p] = (used[pc.p] || 0) + 1;
                    if (used[pc.p] > REUSE) return { error: "Each part can be used " + REUSE + " times." };
                    pieces.push({ p: pc.p, x: Math.round(clamp(pc.x, 0, BOARD)), y: Math.round(clamp(pc.y, 0, BOARD)), r: Math.round(((pc.r % 360) + 360) % 360), s: Math.round(clamp(pc.s, 0.3, 2.5) * 100) / 100, f: !!pc.f });
                }
                state.builds[seat] = { pieces, name: String(b.name || "").replace(/\s+/g, " ").slice(0, 30) };
                return { ok: true, quiet: true };
            }
            if (p.act === "done") {
                if (!state.builds[seat].pieces.length) return { error: "Add some parts first!" };
                state.built[seat] = true;
                if (state.built.every(Boolean)) startShow(state, ctx);
                return { ok: true };
            }
            return { error: "Build your monster." };
        }
        if (state.phase === "vote") {
            if (p.act !== "vote" || !Number.isInteger(p.b) || p.b < 0 || p.b >= state.order.length) return { error: "Pick a monster." };
            if (state.order[p.b] === seat) return { error: "You can't vote for your own monster." };
            state.votes[seat] = p.b;
            const voters = seats(state.n).filter((s) => state.order.some((o) => o !== s));
            if (voters.every((s) => state.votes[s] !== null)) endRound(state, ctx);
            return { ok: true };
        }
        return { error: "Watch the TV." };
    },
    result(state) {
        if (state.phase !== "done") return null;
        return ranked(state.score, "high", "Top score: " + Math.max(...state.score));
    },
};
