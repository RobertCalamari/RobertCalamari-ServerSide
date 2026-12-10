// Zoom Out: everyone picks a secret thing from 3 and draws it on their phone, then taps where the zoom should start.
// The drawings go up on the TV one at a time, starting zoomed right in on that spot and pulling out over 6 steps
// (or in Blur mode, starting blurry and sharpening). Everyone else gets one guess per step; wrong guesses show on
// the TV. Guessing early scores more, but the artist scores most when people get it in the middle steps: not so
// easy it's obvious up close, not so hard nobody gets it.
const { seats, ranked } = require("../rank");
const COLORS = ["#1b1b1b", "#ffffff", "#e53935", "#fb8c00", "#fdd835", "#43a047", "#1e88e5", "#8e24aa", "#ec407a", "#8d6e63"];
const LEVELS = 6, ZOOM = [7, 4.5, 3, 2, 1.4, 1], BLUR = [9, 6, 4, 2.5, 1.2, 0];
const GUESS = [6, 5, 4, 3, 2, 1], ART = [1, 2, 4, 4, 2, 1], DETAIL_HALF = true;
const MS = { draw: 80000, level: 7000, answer: 5000, done: 0 }, START = 1500;
const THINGS = ["cat", "dog", "fish", "bird", "horse", "pig", "cow", "snake", "turtle", "frog", "rabbit", "duck", "owl", "lion", "elephant", "giraffe", "spider",
    "snail", "bee", "butterfly", "shark", "octopus", "crab", "penguin", "house", "castle", "tent", "bridge", "lighthouse", "car", "bus", "train", "bike", "boat",
    "rocket", "plane", "helicopter", "tractor", "tree", "flower", "cactus", "mushroom", "apple", "banana", "pizza", "burger", "ice cream", "cake", "donut",
    "carrot", "pineapple", "cheese", "egg", "teapot", "cup", "fork", "spoon", "chair", "bed", "lamp", "clock", "phone", "guitar", "drum", "piano", "camera",
    "glasses", "hat", "shoe", "sock", "crown", "umbrella", "key", "lock", "scissors", "pencil", "book", "envelope", "balloon", "kite", "robot", "ghost",
    "snowman", "sun", "moon", "star", "cloud", "rainbow", "volcano", "mountain", "island", "anchor", "sword", "shield", "dragon", "unicorn", "mermaid",
    "pirate", "wizard", "astronaut", "skeleton", "candle", "trophy", "bell", "toothbrush", "ladder", "bucket", "magnet", "hammer", "light bulb", "spaceship"];
const DETAILS = ["wearing a hat", "with sunglasses", "on fire", "in the rain", "with wings", "with a mustache", "on a skateboard", "made of cheese", "at the beach",
    "in space", "with a crown", "that's sleeping", "with three eyes", "in a box", "on a cloud"];
const ALIAS = { bike: ["bicycle"], plane: ["airplane", "aeroplane", "jet"], phone: ["telephone", "cellphone", "mobile"], "light bulb": ["lightbulb", "bulb"], spaceship: ["ufo", "flying saucer"],
    rabbit: ["bunny"], car: ["automobile"], "ice cream": ["icecream", "ice cream cone"], burger: ["hamburger", "cheeseburger"], cup: ["mug"], glasses: ["spectacles"], boat: ["ship"], ship: ["boat"] };

const shuffle = (rng, a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const norm = (t) => String(t || "").toLowerCase().replace(/[^a-z ]/g, " ").replace(/\b(a|an|the|its|it s|some)\b/g, " ").replace(/\s+/g, " ").trim();
const sing = (w) => w.replace(/(ies)$/, "y").replace(/(es)$/, "").replace(/s$/, "");
function near(a, b) {
    if (a === b) return true;
    if (Math.abs(a.length - b.length) > 1 || a.length < 5) return false;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length] <= 1;
}
// does a guess name the thing? (any of its names, singular or plural, one typo allowed on longer words)
function names(guess, thing) {
    const g = norm(guess), words = g.split(" ").map(sing).join(" ");
    // a guess that is exactly some other thing ("horse" for house) never counts as a typo
    if (THINGS.some((t) => t !== thing && norm(t).split(" ").map(sing).join(" ") === words)) return false;
    return [thing].concat(ALIAS[thing] || []).some((t) => { const n = norm(t), s = n.split(" ").map(sing).join(" "); return (" " + words + " ").includes(" " + s + " ") || near(words, s) || g.split(" ").some((w) => near(sing(w), s)); });
}
// the detail counts if its main word is in the guess
const detailWord = (d) => d.split(" ").filter((w) => w.length > 3 && !["wearing", "with", "made", "that's", "in", "on", "at"].includes(w)).pop() || d;
const hasDetail = (guess, d) => norm(guess).split(" ").some((w) => near(sing(w), sing(detailWord(d))) || w.startsWith(detailWord(d).slice(0, 4)));

function validStrokes(s) {
    if (!Array.isArray(s) || s.length > 120) return false;
    let pts = 0;
    for (const k of s) {
        if (!k || !Number.isInteger(k.c) || k.c < 0 || k.c >= COLORS.length || ![1, 2, 3].includes(k.w) || !Array.isArray(k.p) || k.p.length < 2 || k.p.length % 2) return false;
        if (!k.p.every((x) => Number.isInteger(x) && x >= 0 && x <= 100)) return false;
        pts += k.p.length;
    }
    return pts <= 8000;
}

function startRound(state, ctx) {
    state.round++;
    const pool = shuffle(ctx.rng, THINGS.filter((t) => !state.used.includes(t)));
    state.choices = seats(state.n).map((s) => pool.slice(s * 3, s * 3 + 3));
    state.details = seats(state.n).map(() => (state.mode === "detail" ? DETAILS[Math.floor(ctx.rng() * DETAILS.length)] : null));
    state.thing = seats(state.n).map(() => null);
    state.strokes = seats(state.n).map(() => []);
    state.spot = seats(state.n).map(() => null);
    state.drawn = seats(state.n).map(() => false);
    state.phase = "draw";
    state.deadline = ctx.now() + MS.draw;
    const r = state.round;
    ctx.later(MS.draw, () => { if (state.round === r && state.phase === "draw") startShow(state, ctx); });
}

function startShow(state, ctx) {
    state.queue = shuffle(ctx.rng, seats(state.n).filter((s) => state.strokes[s].length));
    seats(state.n).forEach((s) => { if (!state.thing[s]) state.thing[s] = state.choices[s][0]; if (!state.spot[s]) state.spot[s] = [50, 50]; });
    state.queue.forEach((s) => state.used.push(state.thing[s]));
    state.qi = -1;
    nextDrawing(state, ctx);
}

function nextDrawing(state, ctx) {
    state.qi++;
    if (state.qi >= state.queue.length) {
        if (state.round >= state.rounds) { state.phase = "done"; return; }
        return startRound(state, ctx);
    }
    state.artist = state.queue[state.qi];
    state.level = 0;
    state.got = seats(state.n).map(() => null);
    state.guessed = seats(state.n).map(() => -1);
    state.wrong = [];
    state.pts = seats(state.n).map(() => 0);
    state.phase = "guess";
    state.levelAt = ctx.now() + START;
    state.deadline = state.levelAt + LEVELS * MS.level;
    const key = state.round + ":" + state.qi;
    state.key = key;
    for (let l = 1; l < LEVELS; l++) ctx.later(START + l * MS.level, () => { if (state.key === key && state.phase === "guess") state.level = l; });
    ctx.later(START + LEVELS * MS.level, () => { if (state.key === key && state.phase === "guess") answer(state, ctx); });
}

const guessers = (state) => seats(state.n).filter((s) => s !== state.artist);

function answer(state, ctx) {
    state.score.forEach((_, s) => (state.score[s] += state.pts[s]));
    state.history.push({ round: state.round, artist: state.artist, thing: state.thing[state.artist], detail: state.details[state.artist], got: state.got, pts: state.pts });
    state.phase = "answer";
    state.deadline = ctx.now() + MS.answer;
    const key = state.key;
    ctx.later(MS.answer, () => { if (state.key === key && state.phase === "answer") nextDrawing(state, ctx); });
}

function pub(state) {
    const v = { phase: state.phase, round: state.round, rounds: state.rounds, deadline: state.deadline, mode: state.mode, colors: COLORS, levels: LEVELS, zoom: ZOOM, blur: BLUR, guessPts: GUESS, artPts: ART, score: state.score, history: state.history, drawn: state.drawn };
    if (state.phase === "guess" || state.phase === "answer") {
        Object.assign(v, { artist: state.artist, level: state.level, levelAt: state.levelAt, levelMs: MS.level, spot: state.spot[state.artist], got: state.got, guessed: state.guessed, wrong: state.wrong, left: state.queue.length - state.qi - 1 });
    }
    if (state.phase === "answer") Object.assign(v, { thing: state.thing[state.artist], detail: state.details[state.artist], pts: state.pts, strokes: state.strokes[state.artist] });
    return v;
}

module.exports = {
    id: "zoomout",
    name: "Zoom Out",
    kind: "sim",
    quick: false,
    players: [3, 10],
    options: {
        mode: { label: "Mode", values: ["zoom", "blur", "detail"], def: "zoom", icon: "🔎", say: "Start zoomed in, start blurry, or add a secret detail to every drawing", names: { zoom: "Zoom out", blur: "Blurry", detail: "Hidden detail" } },
        rounds: { label: "Rounds", values: [1, 2, 3], def: 2, icon: "✏️", say: "How many drawings each" },
    },
    THINGS, names, hasDetail, validStrokes,
    init({ rng, ctx, options = {}, players = 4 }) {
        const n = Math.max(3, players);
        const state = { n, round: 0, rounds: options.rounds || 2, mode: options.mode || "zoom", used: [], score: new Array(n).fill(0), history: [] };
        startRound(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.me = { seat };
        if (state.phase === "draw") Object.assign(v.me, { choices: state.choices[seat], thing: state.thing[seat], detail: state.details[seat], strokes: state.strokes[seat], spot: state.spot[seat] });
        if (state.phase === "guess" && seat === state.artist) Object.assign(v.me, { artist: true, thing: state.thing[seat], detail: state.details[seat], strokes: state.strokes[seat] });
        return v;
    },
    tv(state) {
        const v = pub(state);
        if (state.phase === "guess") v.strokes = state.strokes[state.artist];
        return v;
    },
    move(state, seat, p, ctx) {
        if (!p || typeof p !== "object") return { error: "Bad move." };
        if (state.phase === "draw") {
            if (state.drawn[seat]) return { error: "You're done! Wait for the others." };
            if (p.act === "pick") { if (!state.choices[seat].includes(p.t)) return { error: "Pick one of yours." }; state.thing[seat] = p.t; return { ok: true }; }
            if (!state.thing[seat]) return { error: "Pick what to draw first." };
            if (p.act === "strokes") { if (!validStrokes(p.s)) return { error: "That drawing is too big." }; state.strokes[seat] = p.s; return { ok: true, quiet: true }; }
            if (p.act === "done") {
                if (p.s !== undefined) { if (!validStrokes(p.s)) return { error: "That drawing is too big." }; state.strokes[seat] = p.s; }
                if (!state.strokes[seat].length) return { error: "Draw something first!" };
                if (!Array.isArray(p.spot) || p.spot.length !== 2 || !p.spot.every((x) => Number.isFinite(x) && x >= 0 && x <= 100)) return { error: "Tap where the zoom should start." };
                state.spot[seat] = p.spot.map(Math.round);
                state.drawn[seat] = true;
                if (state.drawn.every(Boolean)) startShow(state, ctx);
                return { ok: true };
            }
            return { error: "Draw your thing." };
        }
        if (state.phase === "guess") {
            if (seat === state.artist) return { error: "It's your drawing! Watch them squirm." };
            if (p.act !== "guess") return { error: "Type a guess." };
            if (state.got[seat] !== null) return { error: "You already got it!" };
            if (state.guessed[seat] >= state.level) return { error: "One guess per zoom. Wait for the next one!" };
            const t = String(p.t || "").replace(/\s+/g, " ").trim().slice(0, 40);
            if (!t) return { error: "Type a guess." };
            state.guessed[seat] = state.level;
            const thing = state.thing[state.artist], d = state.details[state.artist];
            if (names(t, thing)) {
                const full = !d || hasDetail(t, d);
                state.got[seat] = state.level;
                state.pts[seat] += full || !DETAIL_HALF ? GUESS[state.level] : Math.ceil(GUESS[state.level] / 2);
                state.pts[state.artist] += ART[state.level];
                if (guessers(state).every((s) => state.got[s] !== null)) answer(state, ctx);
            } else state.wrong.push({ s: seat, t, l: state.level });
            return { ok: true };
        }
        return { error: "Watch the TV." };
    },
    result(state) {
        if (state.phase !== "done") return null;
        return ranked(state.score, "high", "Top score: " + Math.max(...state.score));
    },
};
