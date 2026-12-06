// Secret Twins: everyone is secretly paired with a twin (a trio if the numbers are odd), but nobody knows who. Each
// round there's a quick pick-one question; try to pick what your twin will pick. Everyone's picks go up on the TV, and
// your phone tells you (only you) whether your twin matched you: 2 points each when you do (scores stay hidden). Use the picks to work out
// who your twin is. At the end everyone names their twin: 5 points for getting it, and 3 more each if you both find
// each other.
const { ranked, seats } = require("../rank");
const MS = { first: 30000, pick: 20000, reveal: 8000, guess: 40000 };
const ROUNDS = 6, MATCH = 2, FOUND = 5, BOTH = 3;

const QUESTIONS = [
    ["Best pizza topping", ["Pepperoni", "Pineapple", "Mushrooms", "Plain cheese"]],
    ["Pick a pet", ["Dog", "Cat", "Fish", "Lizard"]],
    ["Best time of day", ["Early morning", "Lunchtime", "Sunset", "Midnight"]],
    ["Dream vacation", ["Beach", "Mountains", "Big city", "Stay home"]],
    ["Pick a superpower", ["Flying", "Invisible", "Super strength", "Mind reading"]],
    ["Best breakfast", ["Pancakes", "Eggs and bacon", "Cereal", "Just coffee"]],
    ["Pick a season", ["Spring", "Summer", "Fall", "Winter"]],
    ["Worst chore", ["Dishes", "Laundry", "Vacuuming", "Taking out trash"]],
    ["Best movie snack", ["Popcorn", "Candy", "Nachos", "Nothing"]],
    ["Pick a color", ["Red", "Blue", "Green", "Purple"]],
    ["Best way to spend $100", ["Food", "Clothes", "Games", "Save it"]],
    ["Pick a drink", ["Coffee", "Tea", "Soda", "Water"]],
    ["Scariest thing", ["Spiders", "Heights", "Clowns", "Public speaking"]],
    ["Pick a sport to watch", ["Football", "Basketball", "Soccer", "None, thanks"]],
    ["Best ice cream", ["Chocolate", "Vanilla", "Mint chip", "Cookie dough"]],
    ["Pick a number", ["3", "7", "13", "42"]],
    ["Best kind of party", ["Big house party", "Dinner with friends", "Game night", "No party"]],
    ["Pick a planet", ["Mars", "Saturn", "Jupiter", "Earth, obviously"]],
    ["Best road trip snack", ["Chips", "Jerky", "Gummy bears", "Gas station hot dog"]],
    ["Pick a door", ["Door 1", "Door 2", "Door 3", "Door 4"]],
    ["Best sandwich", ["Grilled cheese", "BLT", "PB and J", "Sub"]],
    ["Pick a card suit", ["Hearts", "Spades", "Diamonds", "Clubs"]],
    ["Worst weather", ["Rain", "Snow", "Heat wave", "Wind"]],
    ["Pick a fruit", ["Apple", "Banana", "Strawberry", "Mango"]],
    ["Pick a zoo animal", ["Lion", "Penguin", "Giraffe", "Monkey"]],
    ["Best way to relax", ["Nap", "TV", "Long walk", "Hot bath"]],
    ["Pick a decade", ["70s", "80s", "90s", "2000s"]],
    ["Best potato", ["Fries", "Mashed", "Baked", "Chips"]],
    ["Pick a shape", ["Circle", "Square", "Triangle", "Star"]],
    ["Best board game move", ["Play it safe", "Go all in", "Make a deal", "Flip the table"]],
    ["Pick a dinosaur", ["T. rex", "Triceratops", "Raptor", "The long-neck one"]],
    ["Worst sound", ["Nails on a chalkboard", "Alarm clock", "Loud chewing", "Crying baby on a plane"]],
    ["Pick a holiday", ["Halloween", "Christmas", "Thanksgiving", "Fourth of July"]],
    ["Best topping for fries", ["Ketchup", "Cheese", "Gravy", "Plain"]],
    ["Pick a transport", ["Car", "Bike", "Train", "Teleport"]],
    ["Pick a music style", ["Rock", "Hip hop", "Country", "Pop"]],
    ["Best burger add-on", ["Bacon", "Cheese", "Avocado", "Fried egg"]],
    ["Pick a letter", ["A", "M", "X", "Z"]],
    ["Ideal Friday night", ["Out dancing", "Movie at home", "Video games", "Asleep by 9"]],
    ["Pick a mythical creature", ["Dragon", "Unicorn", "Mermaid", "Bigfoot"]],
];

const shuffle = (rng, a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// pair everyone up; with an odd count the last pair becomes a trio
function pairUp(rng, n) {
    const order = shuffle(rng, seats(n));
    const group = new Array(n);
    let g = 0;
    for (let i = 0; i < n; i += 2) {
        const last = n - i === 3;
        for (const s of order.slice(i, last ? i + 3 : i + 2)) group[s] = g;
        g++;
        if (last) break;
    }
    return group;
}
const twinsOf = (state, s) => seats(state.n).filter((o) => o !== s && state.group[o] === state.group[s]);

function startRound(state, ctx) {
    state.round++;
    state.phase = "pick";
    state.q = state.deck[(state.round - 1) % state.deck.length];
    state.picks = seats(state.n).map(() => null);
    state.deadline = ctx.now() + (state.round === 1 ? MS.first : MS.pick);
    const r = state.round;
    ctx.later(state.deadline - ctx.now(), () => { if (state.round === r && state.phase === "pick") reveal(state, ctx); });
}

function reveal(state, ctx) {
    // you match when you picked the same as (one of) your twin(s)
    const matched = seats(state.n).map((s) => state.picks[s] !== null && twinsOf(state, s).some((o) => state.picks[o] === state.picks[s]));
    matched.forEach((m, s) => { if (m) state.score[s] += MATCH; state.matches[s].push(m); });
    state.history.push({ round: state.round, q: QUESTIONS[state.q][0], options: QUESTIONS[state.q][1], picks: state.picks.slice() });
    state.phase = "reveal";
    state.deadline = ctx.now() + MS.reveal;
    const r = state.round;
    ctx.later(MS.reveal, () => {
        if (state.round !== r || state.phase !== "reveal") return;
        if (state.round >= state.rounds) startGuess(state, ctx);
        else startRound(state, ctx);
    });
}

function startGuess(state, ctx) {
    state.phase = "guess";
    state.guess = seats(state.n).map(() => null);
    state.deadline = ctx.now() + MS.guess;
    ctx.later(MS.guess, () => { if (state.phase === "guess") finish(state); });
}

function finish(state) {
    const found = seats(state.n).map((s) => state.guess[s] !== null && twinsOf(state, s).includes(state.guess[s]));
    const both = seats(state.n).map((s) => found[s] && found[state.guess[s]] && state.guess[state.guess[s]] === s);
    seats(state.n).forEach((s) => (state.score[s] += (found[s] ? FOUND : 0) + (both[s] ? BOTH : 0)));
    state.end = { group: state.group.slice(), guess: state.guess.slice(), found, both };
    state.phase = "done";
}

function pub(state) {
    // scores stay hidden until the end: a +2 would tell everyone who matched their twin
    const v = { phase: state.phase, round: state.round, rounds: state.rounds, deadline: state.deadline, history: state.history, trio: state.n % 2 === 1 };
    if (state.phase === "pick") { v.q = QUESTIONS[state.q][0]; v.options = QUESTIONS[state.q][1]; v.in = state.picks.map((p) => p !== null); }
    if (state.phase === "guess") v.in = state.guess.map((g) => g !== null);
    if (state.phase === "done") { v.end = state.end; v.score = state.score; }
    return v;
}

module.exports = {
    id: "twins",
    name: "Secret Twins",
    kind: "sim",
    quick: true,
    players: [4, 10],
    options: {
        rounds: { label: "Rounds", values: [4, 6, 8], def: ROUNDS, icon: "🔁", say: "How many questions before you name your twin" },
    },
    QUESTIONS,
    init({ rng, ctx, options = {}, players = 4 }) {
        rng = rng || ctx.rng;
        const state = { n: players, rounds: options.rounds || ROUNDS, round: 0, group: pairUp(rng, players), score: new Array(players).fill(0), matches: seats(players).map(() => []), history: [], deck: shuffle(rng, QUESTIONS.map((_, i) => i)), picks: [], guess: [], end: null };
        startRound(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.me = { pick: state.phase === "pick" ? state.picks[seat] : null, matches: state.matches[seat], score: state.score[seat], guess: state.phase === "guess" ? state.guess[seat] : null };
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (!p || typeof p !== "object") return { error: "Bad move." };
        if (state.phase === "pick") {
            if (p.act !== "pick" || !Number.isInteger(p.k) || p.k < 0 || p.k >= QUESTIONS[state.q][1].length) return { error: "Pick one." };
            state.picks[seat] = p.k;
            if (state.picks.every((x) => x !== null)) reveal(state, ctx);
            return { ok: true };
        }
        if (state.phase === "guess") {
            if (p.act === "unguess") { state.guess[seat] = null; return { ok: true }; }
            if (p.act !== "guess" || !Number.isInteger(p.s) || p.s < 0 || p.s >= state.n || p.s === seat) return { error: "Pick someone else." };
            state.guess[seat] = p.s;
            if (state.guess.every((g) => g !== null)) finish(state);
            return { ok: true };
        }
        return { error: "Hang on a moment." };
    },
    result(state) {
        if (state.phase !== "done") return null;
        return ranked(state.score, "high", "Top score: " + Math.max(...state.score));
    },
};
