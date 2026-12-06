// Silhouette: a picture appears on the TV as a zoomed-in black shape and slowly pulls back, sharpens and fills with
// colour. Type what it is on your phone. The sooner you get it, the more it's worth (10 points down to 2), and the
// first one to get it takes 2 more. Halfway through, the phones show how many letters it has; later, the first letter.
// Most points after the last picture wins.
const { ranked, seats } = require("../rank");
const SHOW_MS = 30000, REVEAL_MS = 5000, GAP_MS = 1500;
const FIRST = 2, MAXGUESS = 40;

// [emoji, answer, other answers that count]
const PICS = [
    ["🍕", "pizza"], ["🍔", "burger", "hamburger", "cheeseburger"], ["🌭", "hot dog", "hotdog"], ["🌮", "taco"], ["🍩", "donut", "doughnut"], ["🍪", "cookie", "biscuit"],
    ["🍰", "cake", "cheesecake", "slice of cake"], ["🍓", "strawberry"], ["🍉", "watermelon", "melon"], ["🍋", "lemon"], ["🍒", "cherries", "cherry"], ["🍇", "grapes", "grape"],
    ["🥑", "avocado"], ["🥕", "carrot"], ["🥐", "croissant"], ["🥨", "pretzel"], ["🧀", "cheese"], ["🥚", "egg"], ["🍄", "mushroom"], ["🍎", "apple"],
    ["🍿", "popcorn"], ["🧁", "cupcake", "muffin"], ["🍟", "fries", "french fries", "chips"], ["🍦", "ice cream", "soft serve", "cone"], ["🥓", "bacon"], ["☕", "coffee", "mug", "cup", "tea"],
    ["🐕", "dog", "puppy"], ["🐷", "pig"], ["🐧", "penguin"], ["🐳", "whale"], ["🦈", "shark"], ["🐙", "octopus"], ["🦀", "crab"], ["🐌", "snail"],
    ["🦋", "butterfly"], ["🦁", "lion"], ["🦄", "unicorn"], ["🦖", "dinosaur", "t rex", "trex"], ["🦩", "flamingo"], ["🐉", "dragon"], ["🐄", "cow"], ["🦉", "owl"],
    ["🐼", "panda"], ["🐨", "koala"], ["🐢", "turtle", "tortoise"], ["🦔", "hedgehog"], ["🦊", "fox"], ["🐸", "frog"], ["🐍", "snake"], ["🐿️", "squirrel", "chipmunk"],
    ["🦑", "squid"], ["🐝", "bee", "bumblebee"], ["🦆", "duck"], ["🐎", "horse"], ["👻", "ghost"], ["👽", "alien"], ["🤖", "robot"], ["🧠", "brain"],
    ["👑", "crown"], ["👠", "high heel", "heel", "shoe", "stiletto"], ["💍", "ring", "diamond ring"], ["🏆", "trophy", "cup"], ["🎤", "microphone", "mic"], ["🎸", "guitar"], ["🎺", "trumpet"],
    ["🥁", "drum"], ["🎮", "controller", "game pad", "gamepad", "game controller"], ["🎯", "target", "dartboard", "bullseye"], ["🎱", "eight ball", "8 ball", "pool ball"], ["🏀", "basketball"], ["⚽", "soccer ball", "football", "soccer"],
    ["🔨", "hammer"], ["✂️", "scissors"], ["✏️", "pencil"], ["🔦", "flashlight", "torch"], ["🧲", "magnet"], ["🔭", "telescope"], ["🔬", "microscope"],
    ["⏰", "alarm clock", "clock"], ["🎈", "balloon"], ["🪁", "kite"], ["🧸", "teddy bear", "teddy", "bear"], ["🪑", "chair"], ["🛁", "bathtub", "bath", "tub"], ["🪜", "ladder"],
    ["🚀", "rocket"], ["🚚", "truck", "lorry"], ["🚢", "ship", "boat"], ["🏍️", "motorbike", "motorcycle"], ["🏰", "castle"], ["🗽", "statue of liberty", "statue"], ["🌋", "volcano"], ["🎃", "pumpkin", "jack o lantern"],
    ["🌵", "cactus"], ["🌈", "rainbow"], ["🕶️", "sunglasses", "glasses"], ["🎩", "top hat", "hat"], ["🧦", "socks", "sock"], ["🪥", "toothbrush"], ["🧯", "fire extinguisher", "extinguisher"],
    ["🫖", "teapot"], ["🎧", "headphones"], ["🧩", "puzzle piece", "puzzle", "jigsaw"], ["🪞", "mirror"], ["🔮", "crystal ball"], ["🧭", "compass"], ["🛼", "roller skate", "skate"], ["💣", "bomb"],
];

const shuffle = (rng, a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const norm = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\b(a|an|the)\b/g, "").replace(/\s+/g, " ").trim();
const solid = (t) => norm(t).replace(/ /g, "");
function edits(a, b) {
    if (Math.abs(a.length - b.length) > 1) return 2;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
}
// right if it matches any answer, allowing a plural and one typo in longer words
function right(pic, guess) {
    const g = solid(guess);
    if (!g) return false;
    return pic.slice(1).some((ans) => { const a = solid(ans); return g === a || g === a + "s" || g + "s" === a || (a.length >= 5 && edits(g, a) <= 1); });
}
// "_ _ _ _ _" for the letter count, then the first letter filled in
const hintOf = (ans, level) => ans.split(" ").map((w, i) => [...w].map((c, j) => (level >= 2 && i === 0 && j === 0 ? c.toUpperCase() : "_")).join(" ")).join("   ");

function startRound(state, ctx) {
    state.round++;
    state.phase = "show";
    state.pic = state.deck[(state.round - 1) % state.deck.length];
    state.got = seats(state.n).map(() => null);
    state.tries = seats(state.n).map(() => []);
    state.startAt = ctx.now() + GAP_MS;
    state.deadline = state.startAt + SHOW_MS;
    const r = state.round;
    ctx.later(state.deadline - ctx.now(), () => { if (state.round === r && state.phase === "show") endRound(state, ctx); });
    // the hints land 40% and 70% of the way in
    state.hintLv = 0;
    ctx.later(GAP_MS + SHOW_MS * 0.4, () => { if (state.round === r && state.phase === "show") state.hintLv = 1; });
    ctx.later(GAP_MS + SHOW_MS * 0.7, () => { if (state.round === r && state.phase === "show") state.hintLv = 2; });
}

function endRound(state, ctx) {
    const gain = seats(state.n).map((s) => (state.got[s] ? state.got[s].pts : 0));
    seats(state.n).forEach((s) => (state.score[s] += gain[s]));
    state.last = { round: state.round, pic: PICS[state.pic][0], answer: PICS[state.pic][1], got: state.got.slice(), gain };
    state.phase = "reveal";
    state.deadline = ctx.now() + REVEAL_MS;
    const r = state.round;
    ctx.later(REVEAL_MS, () => {
        if (state.round !== r || state.phase !== "reveal") return;
        if (state.round >= state.rounds) state.phase = "done";
        else startRound(state, ctx);
    });
}

function pub(state) {
    const v = { phase: state.phase, round: state.round, rounds: state.rounds, startAt: state.startAt, deadline: state.deadline, showMs: SHOW_MS, score: state.score };
    if (state.phase === "show") {
        const h = state.hintLv;
        v.hint = h ? hintOf(PICS[state.pic][1], h) : null;
        v.got = state.got.map((g) => (g ? g.ms : null));
    }
    if (state.phase === "reveal" || state.phase === "done") v.last = state.last;
    return v;
}

module.exports = {
    id: "silhouette",
    name: "Silhouette",
    kind: "sim",
    quick: true,
    players: [2, 10],
    options: {
        rounds: { label: "Pictures", values: [6, 8, 12], def: 8, icon: "🖼️", say: "How many pictures in a game" },
    },
    PICS,
    right,
    init({ rng, ctx, options = {}, players = 2 }) {
        const state = { n: players, rounds: options.rounds || 8, round: 0, score: new Array(players).fill(0), deck: shuffle(rng || ctx.rng, PICS.map((_, i) => i)), got: [], tries: [], last: null };
        startRound(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.me = { got: state.phase === "show" ? state.got[seat] : null, tries: state.phase === "show" ? state.tries[seat] : [] };
        return v;
    },
    // only the TV gets the picture while it's being guessed
    tv(state) {
        const v = pub(state);
        if (state.phase === "show") v.pic = PICS[state.pic][0];
        return v;
    },
    move(state, seat, p, ctx) {
        if (!p || typeof p !== "object" || p.act !== "guess" || typeof p.text !== "string") return { error: "Bad move." };
        if (state.phase !== "show") return { error: "Wait for the next picture." };
        const now = ctx.now();
        if (now < state.startAt) return { error: "Not yet!" };
        if (state.got[seat]) return { error: "You already got it." };
        const text = p.text.replace(/\s+/g, " ").trim().slice(0, MAXGUESS);
        if (!text) return { error: "Type a guess." };
        if (state.tries[seat].length >= 30) return { error: "That's a lot of guesses." };
        if (!right(PICS[state.pic], text)) { state.tries[seat].push(text); return { ok: true }; }
        const ms = now - state.startAt;
        const first = !state.got.some(Boolean);
        state.got[seat] = { ms, pts: Math.max(2, 10 - Math.floor((ms / SHOW_MS) * 10)) + (first ? FIRST : 0), first };
        if (state.got.every(Boolean)) endRound(state, ctx);
        return { ok: true };
    },
    result(state) {
        if (state.phase !== "done") return null;
        return ranked(state.score, "high", "Top score: " + Math.max(...state.score));
    },
};
