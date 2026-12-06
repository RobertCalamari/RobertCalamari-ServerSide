// Ghost Writer: every round everyone is secretly handed someone else in the room and answers a prompt ("Your go-to
// karaoke song") AS that person. The answers come up on the TV one at a time with no names, and everyone guesses two
// things: who it's supposed to be, and who wrote it. A right guess is a point each. The writer scores a point for every
// person who recognised who it was meant to be (a good impression), and 2 more if nobody worked out it was them.
const { ranked, seats } = require("../rank");
const MS = { first: 80000, write: 60000, guess: 20000, reveal: 6000 };
const MAX = 80, HIDDEN = 2;

// [prompt, answers the bots write when they don't know anyone]
const PROMPTS = [
    ["Your go-to karaoke song", ["Bohemian Rhapsody, all six minutes", "Anything with a key change", "Total Eclipse of the Heart, eyes closed"]],
    ["What you'd do with a free Saturday", ["Sleep till noon, then nap", "Reorganize the garage for fun", "Three different brunches"]],
    ["Your dream job as a kid", ["Dinosaur dentist", "Professional Lego builder", "Astronaut cowboy"]],
    ["The first thing you'd buy with a million dollars", ["A hot tub, obviously", "A second fridge just for snacks", "A llama"]],
    ["Your guilty-pleasure snack", ["Cereal at midnight", "Cold pizza for breakfast", "Frosting straight from the tub"]],
    ["What you're like when you're hungry", ["A gremlin after midnight", "Quiet, then suddenly very loud", "Everyone's problem"]],
    ["Your catchphrase", ["It is what it is", "Let's gooo", "I'm not even mad"]],
    ["How you'd survive a zombie apocalypse", ["Hide in a Costco", "Make friends with the zombies", "I wouldn't, honestly"]],
    ["Your perfect pizza", ["Pineapple and jalapeño, fight me", "Extra cheese, nothing else", "Whatever's on sale"]],
    ["Your hidden talent", ["I can sleep anywhere", "Parallel parking first try", "Remembering every song lyric"]],
    ["Your ideal vacation", ["A beach and zero emails", "A road trip with too many snacks", "A cabin with no Wi-Fi"]],
    ["What you'd be famous for", ["The world's longest nap", "Cooking show disasters", "Viral dance fails"]],
    ["Your morning routine in a few words", ["Snooze, snooze, panic", "Coffee before words", "Gym at 5, smug all day"]],
    ["Your worst habit", ["Leaving one sip in every cup", "Replying to texts in my head", "Buying plants and forgetting them"]],
    ["The movie you'd watch on repeat", ["Shrek 2", "Anything with a heist", "The same rom-com every winter"]],
    ["What you'd bring to a desert island", ["A phone charger and hope", "Hot sauce", "My dog"]],
    ["Your dream car", ["A minivan with a fridge", "Something loud and impractical", "An old pickup truck"]],
    ["Your go-to excuse for being late", ["Traffic, every time", "My cat sat on my keys", "I was here, just invisible"]],
    ["How you text", ["All caps and no punctuation", "One word at a time", "Paragraphs, with emojis"]],
    ["Your last meal", ["Grandma's lasagna", "A giant cheeseburger and fries", "All you can eat sushi"]],
    ["Your biggest pet peeve", ["Slow walkers", "People who chew loudly", "Reply-all emails"]],
    ["What you'd do if you were invisible for a day", ["Eat free samples all day", "Sit in on a celebrity's meeting", "Nap at work"]],
    ["Your signature dance move", ["The shopping cart", "Aggressive finger guns", "Just the shoulders"]],
    ["What you'd yell on a rollercoaster", ["I WANT MY MOM", "NEVER AGAIN", "AGAIN AGAIN AGAIN"]],
    ["What your fridge always has", ["Ketchup and regret", "Six kinds of hot sauce", "Leftovers from last week"]],
    ["Your first move in a zombie movie", ["Go check out the noise", "Lock the doors and eat snacks", "Grab a bat and a buddy"]],
    ["What you'd name your pet goldfish", ["Sir Swims-a-Lot", "Gary", "Captain Bubbles"]],
    ["Your idea of a fancy dinner", ["Chicken nuggets on a real plate", "A steak and a candle", "Takeout with cloth napkins"]],
    ["The thing you'd grab in a fire", ["My phone, sorry", "The dog, then the snacks", "My grandma's ring"]],
    ["Your plan if you won the lottery", ["Quit dramatically", "Tell nobody, buy a boat", "Buy the house next door for friends"]],
];

const shuffle = (rng, a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const clean = (t) => (typeof t === "string" ? t.replace(/\s+/g, " ").trim().slice(0, MAX) : "");

// who writes as whom: a shuffle where nobody gets themselves
function targets(rng, n) {
    for (;;) {
        const t = shuffle(rng, seats(n));
        if (t.every((x, i) => x !== i)) return t;
    }
}

function startRound(state, ctx) {
    state.round++;
    state.phase = "write";
    state.prompt = state.deck[(state.round - 1) % state.deck.length];
    state.target = targets(ctx.rng, state.n);
    state.answers = seats(state.n).map(() => null);
    state.order = [];
    state.k = 0;
    state.deadline = ctx.now() + (state.round === 1 ? MS.first : MS.write);
    const r = state.round;
    ctx.later(state.deadline - ctx.now(), () => { if (state.round === r && state.phase === "write") startGuess(state, ctx); });
}

function startGuess(state, ctx) {
    state.order = shuffle(ctx.rng, seats(state.n).filter((s) => state.answers[s]).map((s) => ({ by: s, about: state.target[s], text: state.answers[s] })));
    state.k = -1;
    if (!state.order.length) return nextRound(state, ctx);
    nextAnswer(state, ctx);
}

function nextAnswer(state, ctx) {
    state.k++;
    if (state.k >= state.order.length) return nextRound(state, ctx);
    state.phase = "guess";
    state.picks = seats(state.n).map(() => ({ about: null, by: null }));
    state.deadline = ctx.now() + MS.guess;
    const r = state.round, k = state.k;
    ctx.later(MS.guess, () => { if (state.round === r && state.k === k && state.phase === "guess") reveal(state, ctx); });
}

const voters = (state) => seats(state.n).filter((s) => s !== state.order[state.k].by);

function reveal(state, ctx) {
    const a = state.order[state.k];
    const gain = seats(state.n).map(() => 0);
    let spotted = 0;
    for (const s of voters(state)) {
        const p = state.picks[s];
        if (p.about === a.about) { gain[s]++; gain[a.by]++; }
        if (p.by === a.by) { gain[s]++; spotted++; }
    }
    if (!spotted) gain[a.by] += HIDDEN;
    seats(state.n).forEach((s) => (state.score[s] += gain[s]));
    state.last = { round: state.round, k: state.k, ...a, picks: state.picks.map((p) => ({ ...p })), gain, hidden: !spotted };
    state.phase = "reveal";
    state.deadline = ctx.now() + MS.reveal;
    const r = state.round, k = state.k;
    ctx.later(MS.reveal, () => { if (state.round === r && state.k === k && state.phase === "reveal") nextAnswer(state, ctx); });
}

function nextRound(state, ctx) {
    if (state.round >= state.rounds) state.phase = "done";
    else startRound(state, ctx);
}

function pub(state) {
    const v = { phase: state.phase, round: state.round, rounds: state.rounds, deadline: state.deadline, score: state.score, prompt: PROMPTS[state.prompt][0] };
    if (state.phase === "write") v.in = state.answers.map((a) => a !== null);
    if (state.phase === "guess") {
        v.text = state.order[state.k].text;
        v.k = state.k;
        v.count = state.order.length;
        // only a count: a per-player list would give the writer away (they're the one who never votes)
        v.ready = voters(state).filter((s) => state.picks[s].about !== null && state.picks[s].by !== null).length;
        v.voters = state.n - 1;
    }
    if (state.phase === "reveal" || state.phase === "done") { v.last = state.last; v.count = state.order.length; }
    return v;
}

module.exports = {
    id: "ghost",
    name: "Ghost Writer",
    kind: "sim",
    quick: false,
    players: [3, 10],
    options: {
        rounds: { label: "Rounds", values: [2, 3, 4], def: 3, icon: "🔁", say: "A new prompt and a new person to play every round" },
    },
    PROMPTS,
    init({ rng, ctx, options = {}, players = 3 }) {
        const state = { n: players, rounds: options.rounds || 3, round: 0, score: new Array(players).fill(0), deck: shuffle(rng || ctx.rng, PROMPTS.map((_, i) => i)), target: [], answers: [], order: [], k: 0, picks: [], last: null };
        startRound(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        const mineNow = state.phase === "guess" && state.order[state.k].by === seat;
        v.me = { target: state.phase === "write" ? state.target[seat] : null, answer: state.phase === "write" ? state.answers[seat] : null, mine: mineNow, pick: state.phase === "guess" ? state.picks[seat] : null };
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (!p || typeof p !== "object") return { error: "Bad move." };
        if (state.phase === "write") {
            if (p.act === "unanswer") { state.answers[seat] = null; return { ok: true }; }
            if (p.act !== "answer") return { error: "Bad move." };
            const t = clean(p.text);
            if (!t) return { error: "Write something first." };
            state.answers[seat] = t;
            if (state.answers.every((a) => a !== null)) startGuess(state, ctx);
            return { ok: true };
        }
        if (state.phase === "guess") {
            if (state.order[state.k].by === seat) return { error: "Sit tight, this one's yours." };
            if (p.act !== "pick" || !["about", "by"].includes(p.what) || !Number.isInteger(p.s) || p.s < 0 || p.s >= state.n) return { error: "Pick someone." };
            if (p.what === "by" && p.s === seat) return { error: "You didn't write this one." };
            state.picks[seat][p.what] = p.s;
            if (voters(state).every((s) => state.picks[s].about !== null && state.picks[s].by !== null)) reveal(state, ctx);
            return { ok: true };
        }
        return { error: "Hang on a moment." };
    },
    result(state) {
        if (state.phase !== "done") return null;
        return ranked(state.score, "high", "Top score: " + Math.max(...state.score));
    },
};
