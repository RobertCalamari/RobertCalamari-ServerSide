// Excuse Machine: the TV shows a disaster ("You crashed your boss's car"). At the start everyone types 4 words into
// a pool. Each round your phone deals you 4 of them: send one to the player on your left and one to your right
// (pick the hardest to fit in). Then write an excuse that uses the 2 words you were sent plus 1 wild card. Everyone
// votes for the excuse they'd believe (3 points a vote), and taps the one word in each excuse they think was forced:
// right guesses score 1, and every wrong guess scores 1 for the writer. The last round is the Boss round: the TV
// names one player as the person you wronged, and they alone pick the excuse they'd accept (5 points).
const { ranked, seats } = require("../rank");
const MS = { words: 70000, pass: 30000, write: 90000, vote: 60000, reveal: 12000 };
const VOTE = 3, SPOT = 1, BOSS = 5, MISS = 3, LEN = 220;

const DISASTERS = [
    "You're 2 hours late to your own wedding.", "You crashed your boss's car.", "You missed your flight. Again.", "You forgot your best friend's birthday party. It was at your house.",
    "The cake you baked for the bake sale is on fire.", "You accidentally sent a text about your boss to your boss.", "You showed up to a job interview in pajamas.",
    "The fish you were pet-sitting is gone.", "You fell asleep during your own presentation.", "There's a hole in the wall and you're holding a hammer.",
    "You turned in someone else's homework with your name on it.", "Your neighbor's garden gnome is in your car.", "You ate the last slice. It had a name on it.",
    "You set off the fire alarm at the library.", "You locked yourself out on the roof.", "You were caught sleeping in a furniture store bed.",
    "The rental car is now purple.", "You brought a goat to a dinner party.", "You missed the first day of your new job.", "You dropped your phone in the soup. At a fancy restaurant.",
    "The couch you borrowed is in the pool.", "You lost the TV remote. Inside the TV.", "You're wearing the same outfit as the bride.", "You ordered 400 pizzas by mistake.",
    "You got stuck in a revolving door for an hour.", "The class hamster is now in charge of the class.", "You flooded the bathroom at a friend's house.", "You forgot to pick up your kid. From the zoo.",
];
const BOSSES = [
    "{name} just found you wearing their clothes.", "You ate {name}'s birthday cake before the party.", "You broke {name}'s TV.", "You lost {name}'s dog. Briefly.",
    "You read {name}'s diary out loud.", "You gave {name}'s car keys to a stranger.", "You sold {name}'s couch online.", "You forgot to feed {name}'s cat for a week.",
    "You sat on {name}'s glasses.", "You told everyone {name}'s secret.", "You borrowed {name}'s phone and it came back sticky.", "You spoiled {name}'s favorite show.",
];
// words for bots, and to top up a small pool
const SPARE = ["my nana", "a canoe", "the Olive Garden", "a raccoon", "jazz", "a wizard", "spaghetti", "the moon", "a parking ticket", "my ex", "a leaf blower", "glitter", "a llama",
    "the mayor", "a hot tub", "bagpipes", "a magician", "taxes", "a ghost", "my dentist", "a trampoline", "pickles", "a hurricane", "the cops", "a pirate", "my landlord", "a karaoke machine",
    "a swarm of bees", "the neighbors", "a sword", "a submarine", "my cousin Steve", "cheese", "a time machine", "a goose", "yoga", "the internet", "a clown", "a banana", "a boat"];
const TEMPLATES = [
    "Okay, so {0} showed up out of nowhere, and then {1} got involved, and honestly you should blame {2}.",
    "I was on my way, I swear, but {0} blocked the road, so I called {1}, and that's when {2} happened.",
    "Long story. It involves {0}, {1}, and a lot of {2}. I'd rather not talk about it.",
    "Look, I had a plan. Then {0} said something about {1}, and before I knew it, {2}.",
    "Blame {2}. I was just trying to help {0} with {1}, like a good person.",
    "My horoscope said to avoid {0}, so naturally I ran straight into {1}, which led me to {2}.",
];

const shuffle = (rng, a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const clean = (w) => String(w || "").replace(/\s+/g, " ").trim().slice(0, 24);
const has = (text, w) => text.toLowerCase().includes(w.toLowerCase());

function startRound(state, ctx) {
    state.round++;
    state.phase = "pass";
    const last = state.round === state.rounds && state.n >= 4;
    state.boss = last ? Math.floor(ctx.rng() * state.n) : null;
    const pool = state.disasters;
    state.disaster = last ? state.bosses[state.round % state.bosses.length] : pool[(state.round - 1) % pool.length];
    // deal 4 words each, never your own
    state.hand = seats(state.n).map((s) => shuffle(ctx.rng, state.pool.filter((w) => w.by !== s)).slice(0, 4).map((w) => w.t));
    state.sent = seats(state.n).map(() => ({ l: null, r: null }));
    state.text = seats(state.n).map(() => "");
    state.done = seats(state.n).map(() => false);
    state.deadline = ctx.now() + MS.pass;
    const r = state.round;
    ctx.later(MS.pass, () => { if (state.round === r && state.phase === "pass") write(state, ctx); });
}

const writers = (state) => seats(state.n).filter((s) => s !== state.boss);
const left = (state, s) => (s + 1) % state.n, right = (state, s) => (s + state.n - 1) % state.n;

function write(state, ctx) {
    // anyone who didn't pick sends their first two words
    seats(state.n).forEach((s) => {
        const h = state.hand[s], x = state.sent[s];
        if (x.l === null) x.l = h.find((w) => w !== x.r);
        if (x.r === null) x.r = h.find((w) => w !== x.l);
    });
    state.words = seats(state.n).map((s) => {
        const got = [state.sent[right(state, s)].l, state.sent[left(state, s)].r];
        if (got[0].toLowerCase() === got[1].toLowerCase()) got[1] = shuffle(ctx.rng, state.pool.map((w) => w.t)).find((w) => w.toLowerCase() !== got[0].toLowerCase());
        const wild = shuffle(ctx.rng, state.pool.map((w) => w.t)).find((w) => !got.some((g) => g.toLowerCase() === w.toLowerCase()));
        return got.concat(wild);
    });
    state.phase = "write";
    state.deadline = ctx.now() + MS.write;
    const r = state.round;
    ctx.later(MS.write, () => { if (state.round === r && state.phase === "write") vote(state, ctx); });
}

function vote(state, ctx) {
    state.phase = "vote";
    // the excuses in a shuffled order, no names
    state.order = shuffle(ctx.rng, writers(state));
    state.order.forEach((s) => { if (!state.text[s].trim()) state.text[s] = "Uh. I've got nothing. " + state.words[s].join(", ") + "."; });
    state.votes = seats(state.n).map(() => null);
    state.spots = seats(state.n).map(() => state.order.map(() => null));
    state.deadline = ctx.now() + MS.vote;
    const r = state.round;
    ctx.later(MS.vote, () => { if (state.round === r && state.phase === "vote") reveal(state, ctx); });
}

const voters = (state) => (state.boss !== null ? [state.boss] : seats(state.n));

function reveal(state, ctx) {
    const pts = seats(state.n).map(() => 0), got = state.order.map(() => 0), fooled = state.order.map(() => 0), missing = state.order.map((s) => state.words[s].filter((w) => !has(state.text[s], w)));
    seats(state.n).forEach((s) => {
        const b = state.votes[s];
        if (b !== null && voters(state).includes(s)) { got[b]++; pts[state.order[b]] += state.boss !== null ? BOSS : VOTE; }
        state.spots[s].forEach((w, b) => {
            if (!w) return;
            const forced = state.words[state.order[b]].some((x) => x.toLowerCase().split(" ").includes(w.toLowerCase()) || x.toLowerCase() === w.toLowerCase());
            if (forced) pts[s] += SPOT; else { pts[state.order[b]] += SPOT; fooled[b]++; }
        });
    });
    state.order.forEach((s, b) => (pts[s] -= missing[b].length * MISS));
    pts.forEach((p, s) => (state.score[s] += p));
    state.last = { round: state.round, disaster: state.disaster, boss: state.boss, order: state.order.slice(), texts: state.order.map((s) => state.text[s]), words: state.order.map((s) => state.words[s]), got, fooled, missing, pts };
    state.phase = "reveal";
    state.deadline = ctx.now() + MS.reveal;
    const r = state.round;
    ctx.later(MS.reveal, () => {
        if (state.round !== r || state.phase !== "reveal") return;
        if (state.round >= state.rounds) state.phase = "done";
        else startRound(state, ctx);
    });
}

function begin(state, ctx) {
    // top the pool up so everyone always has words to pass
    const need = Math.max(0, state.n * 5 + 4 - state.pool.length);
    shuffle(ctx.rng, SPARE).filter((w) => !state.pool.some((p) => p.t.toLowerCase() === w)).slice(0, need).forEach((t) => state.pool.push({ t, by: -1 }));
    startRound(state, ctx);
}

function pub(state) {
    const v = { phase: state.phase, round: state.round, rounds: state.rounds, deadline: state.deadline, score: state.score };
    v.disaster = state.phase === "words" ? null : state.disaster;
    v.boss = state.boss;
    if (state.phase === "words") v.in = state.entered.map((e) => e.length >= 4);
    if (state.phase === "pass") v.in = state.sent.map((x) => x.l !== null && x.r !== null);
    if (state.phase === "write") v.in = state.done.slice();
    if (state.phase === "vote") { v.texts = state.order.map((s) => state.text[s]); v.in = seats(state.n).map((s) => state.votes[s] !== null); }
    if (state.phase === "reveal" || state.phase === "done") v.last = state.last;
    return v;
}

module.exports = {
    id: "excuse",
    name: "Excuse Machine",
    kind: "sim",
    quick: true,
    players: [3, 10],
    options: {
        rounds: { label: "Rounds", values: [2, 3, 4], def: 3, icon: "🔁", say: "How many disasters (the last one is the Boss round with 4+ players)" },
    },
    DISASTERS, SPARE, TEMPLATES, has, LEN,
    init({ rng, ctx, options = {}, players = 4 }) {
        rng = rng || ctx.rng;
        const state = { n: players, rounds: options.rounds || 3, round: 0, phase: "words", score: new Array(players).fill(0), pool: [], entered: seats(players).map(() => []), disasters: shuffle(rng, DISASTERS), bosses: shuffle(rng, BOSSES), boss: null, deadline: ctx.now() + MS.words };
        ctx.later(MS.words, () => { if (state.phase === "words") begin(state, ctx); });
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.me = { seat, entered: state.entered[seat] };
        if (state.phase === "pass") { v.me.hand = state.hand[seat]; v.me.sent = state.sent[seat]; v.me.leftName = left(state, seat); v.me.rightName = right(state, seat); }
        if (state.phase === "write") { v.me.words = state.words[seat]; v.me.text = state.text[seat]; v.me.done = state.done[seat]; v.me.writing = seat !== state.boss; }
        if (state.phase === "vote") { v.me.mine = state.order.indexOf(seat); v.me.vote = state.votes[seat]; v.me.spots = state.spots[seat]; v.me.voter = voters(state).includes(seat); }
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (!p || typeof p !== "object") return { error: "Bad move." };
        if (state.phase === "words") {
            if (p.act !== "word") return { error: "Type a word." };
            const t = clean(p.t);
            if (t.length < 2) return { error: "Too short." };
            if (state.entered[seat].length >= 4) return { error: "That's 4 already." };
            if (state.pool.some((w) => w.t.toLowerCase() === t.toLowerCase())) return { error: "Someone already put that in." };
            state.pool.push({ t, by: seat });
            state.entered[seat].push(t);
            if (state.entered.every((e) => e.length >= 4)) begin(state, ctx);
            return { ok: true };
        }
        if (state.phase === "pass") {
            const side = p.side === "l" ? "l" : p.side === "r" ? "r" : null;
            if (p.act !== "send" || !side || !state.hand[seat].includes(p.w)) return { error: "Pick a word to send." };
            const x = state.sent[seat], other = side === "l" ? "r" : "l";
            if (x[other] === p.w) x[other] = null;
            x[side] = p.w;
            if (state.sent.every((y) => y.l !== null && y.r !== null)) write(state, ctx);
            return { ok: true };
        }
        if (state.phase === "write") {
            if (seat === state.boss) return { error: "You're the boss this round. Sit back." };
            if (p.act === "text") { state.text[seat] = String(p.t || "").slice(0, LEN); state.done[seat] = false; return { ok: true, quiet: true }; }
            if (p.act === "done") {
                const t = String(p.t !== undefined ? p.t : state.text[seat]).slice(0, LEN);
                if (t.trim().length < 10) return { error: "Write a little more." };
                state.text[seat] = t;
                state.done[seat] = true;
                if (writers(state).every((s) => state.done[s])) vote(state, ctx);
                return { ok: true };
            }
            return { error: "Write your excuse." };
        }
        if (state.phase === "vote") {
            if (p.act === "vote") {
                if (!voters(state).includes(seat)) return { error: "The boss decides this round." };
                if (!Number.isInteger(p.b) || p.b < 0 || p.b >= state.order.length || state.order[p.b] === seat) return { error: "Pick someone else's." };
                state.votes[seat] = p.b;
            } else if (p.act === "spot") {
                if (!Number.isInteger(p.b) || p.b < 0 || p.b >= state.order.length || state.order[p.b] === seat) return { error: "Not your own." };
                const w = String(p.w || "").toLowerCase().replace(/[^a-z0-9' -]/g, "");
                if (!w || !state.text[state.order[p.b]].toLowerCase().includes(w)) return { error: "Tap a word in it." };
                state.spots[seat][p.b] = w;
            } else return { error: "Vote." };
            // everyone voted (or the boss did) and spotted every excuse: move on
            const doneSpot = (s) => state.order.every((o, b) => o === s || state.spots[s][b] !== null);
            if (voters(state).every((s) => state.votes[s] !== null) && seats(state.n).every(doneSpot)) reveal(state, ctx);
            return { ok: true };
        }
        return { error: "Hang on." };
    },
    result(state) {
        if (state.phase !== "done") return null;
        return ranked(state.score, "high", "Top score: " + Math.max(...state.score));
    },
};
