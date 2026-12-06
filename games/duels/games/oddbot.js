// Odd Bot Out: everyone answers the same prompt on their phone, and the game slips in one answer written by "the
// bot". All the answers go up on the TV with no names. Everyone votes for the one they think the bot wrote. Catch the
// bot for 2 points; every vote your own answer gets (people thought YOU were the bot) is worth 1. Most points wins.
const { ranked, seats } = require("../rank");
const WRITE_MS = 60000, FIRST_MS = 75000, VOTE_MS = 35000, REVEAL_MS = 10000;
const CATCH = 2, FOOL = 1, MAX = 60;

// [prompt, the bot's answers (a little too literal, too earnest or slightly off), answers the bot players use]
const PROMPTS = [
    ["A terrible name for a boat", ["The Boat", "Floating Vehicle 1", "Water Car"], ["Unsinkable II", "Sir Leaks-a-Lot", "Knot Today", "The Loan Approved"]],
    ["The worst thing to say on a first date", ["I have read about dates", "Please rate this date from 1 to 10", "I am enjoying the food and you"], ["My ex loved this place", "So when's the wedding", "I forgot my wallet again", "Do you want to meet my mom tonight"]],
    ["What your pet secretly thinks of you", ["You are my food provider", "I appreciate the shelter", "Your face is large"], ["Why do you leave every day", "The vacuum is your fault", "I could do your job", "You smell like other dogs"]],
    ["A rejected flavor of ice cream", ["Cold Water", "Beige", "Salt and Ice"], ["Toothpaste Swirl", "Gas Station Sushi", "Grandma's Purse", "Wet Dog"]],
    ["The real reason you were late", ["Time moved faster than expected", "The road was long", "I was doing other things"], ["A goose blocked the door", "I was early for tomorrow", "My car is emotionally unavailable", "I took a wrong turn on purpose"]],
    ["A bad slogan for a dentist", ["We look at teeth", "Teeth are important to us", "Open your mouth for business"], ["You'll never smile again", "We'll get to the root of your wallet", "Drill baby drill", "Floss? Never heard of her"]],
    ["What aliens would think is weird about us", ["Humans sleep for hours each night", "You put water on your bodies", "Your heads have hair"], ["We pay to sit in hot rooms and sweat", "We let birds run the mornings", "Toilets in the same room as baths", "We cheer when a man kicks a ball"]],
    ["The worst superpower", ["Being slightly warm", "Knowing the time", "Normal strength"], ["Turning into a chair, only when sitting", "Super speed but only backwards", "Smelling every fridge in town", "Flying but only 2 inches up"]],
    ["A text you never want from your boss", ["Hello. This is your boss.", "Please come to work tomorrow as normal", "I am thinking about your job"], ["We need to talk. Bring snacks.", "Who ate my lunch? I have cameras", "Do you know CPR? Asking for me", "Reply all fixed it, right?"]],
    ["What the dog is barking about", ["A sound happened", "There is a dog nearby", "It is time for barking"], ["The mailman knows what he did", "A leaf looked at me", "I heard the cheese drawer", "Someone said the W word"]],
    ["A rejected Olympic sport", ["Standing", "Walking at normal speed", "Long sitting"], ["Synchronized napping", "Competitive parallel parking", "Extreme couch flipping", "The 100m stumble"]],
    ["The worst thing to find in your burger", ["A different burger", "Too much burger", "A lettuce that is warm"], ["A tiny wedding ring", "Your own receipt", "A second, smaller burger with a note", "The chef's phone number"]],
    ["What babies are thinking", ["I am small", "Everything is new to me", "I would like milk now"], ["Nice try with the airplane spoon", "Who are all these giants", "I'll walk when I'm ready, Karen", "Diaper status: classified"]],
    ["A bad name for a hair salon", ["Hair Place", "We Cut Hair", "The Head Store"], ["Shear Panic", "Mullet Over", "Hair Today Gone Tomorrow", "Bald Ambition"]],
    ["The worst thing to yell in a library", ["THIS IS A BOOK", "HELLO READERS", "I AM IN THE LIBRARY"], ["SPOILER ALERT: HE DIES", "WHO TOOK MY SANDWICH", "FREE PIZZA OUTSIDE", "SHHHHHHHHHH"]],
    ["A sign you're getting old", ["My age number is larger", "Time has passed for me", "I am older than yesterday"], ["Excited about a new sponge", "Asking the waiter to turn music down", "My back has a weather app", "8pm is late night"]],
    ["What's really in the hot dog", ["Meat and other contents", "The inside of the hot dog", "Food ingredients"], ["Don't ask, just chew", "Last week's hot dogs", "A small amount of regret", "Mystery and mustard"]],
    ["The worst gift to give your in-laws", ["A box", "An empty envelope", "A photo of a gift"], ["A DNA test", "Couples therapy coupons", "A framed photo of my ex", "A gym membership, wink"]],
    ["A rejected kids' TV show", ["Children Watch Things", "The Learning Show About Learning", "Sit Quietly With Bob"], ["Tax Time With Timmy", "Grandpa's Scary Basement", "Toddlers in Traffic", "Mister Rogers' Mortgage"]],
    ["A terrible name for a rock band", ["Loud Music People", "The Instruments", "Rock Group"], ["Gluten for Punishment", "Mom's Minivan", "The Unpaid Interns", "Deadline Approaching"]],
    ["The worst place to fall asleep", ["A place without beds", "Outside in the outdoors", "On something hard"], ["During your own wedding", "On the drummer", "At the wheel of a bumper car", "In the lion exhibit"]],
    ["What cats do when you're not home", ["Sit in the house", "Wait for you to return", "Cat activities"], ["Run an online business", "Practice knocking things off shelves", "Call the dog's lawyer", "Host a fish dinner"]],
    ["The worst wedding speech opener", ["Hello to the married people", "Today two people got married", "I am giving a speech now"], ["I'm not sure this will last but", "First, an apology to the bride", "Okay so I lost a bet", "Who here has dated the groom?"]],
    ["A rejected crayon color", ["Normal Color", "Light Dark", "Crayon"], ["Dentist Office Beige", "Bruise", "Burnt Toast", "Sad Ham"]],
    ["What the GPS lady really wants to say", ["Please follow the road", "You have arrived at a location", "I am a map"], ["Oh, NOW you listen to me?", "Turn around. Life choices too.", "We've been here three times", "I'm not mad, just recalculating"]],
    ["The worst thing to say at a job interview", ["I would like to work and get money", "I have done jobs before", "This is an interview"], ["What do you guys actually do here?", "I'll need Fridays off. And Mondays.", "My mom said I should come", "Can I bring my snake?"]],
    ["A bad name for a cereal", ["Breakfast Pieces", "Morning Food", "Bowl Bits"], ["Frosted Regrets", "Lucky Lawsuits", "Cinnamon Toast Burns", "Raisin Bland"]],
    ["What the fish is thinking", ["I am in water", "Swimming is my job", "Blub means hello"], ["Is that the same castle again", "Tap the glass one more time, buddy", "I've seen what you eat", "Three second memory, best life"]],
    ["The worst ringtone for a funeral", ["A loud ringtone", "Default phone ringing", "A happy song"], ["Celebration by Kool and the Gang", "Another One Bites the Dust", "Ding dong the witch is dead", "A party horn"]],
    ["A terrible theme for a kid's birthday party", ["Birthday", "Being One Year Older", "Cake Day"], ["Taxes and Paperwork", "Grown-up Divorces", "Retirement Planning", "The Dentist"]],
    ["What your fridge would say if it could talk", ["Please close my door", "I keep things cold", "There is food inside me"], ["That yogurt has a family now", "Stop opening me when you're bored", "I know what you did at 2am", "The mustard is from 2019"]],
    ["The worst thing to hear from the pilot", ["We are flying now", "This is an airplane", "I am the pilot of this plane"], ["Has anyone seen my glasses?", "So, which one's the brake?", "Hold my drink", "I've always wanted to try this"]],
    ["A bad name for a gym", ["Exercise Building", "The Muscle Room", "Lift Things Here"], ["Planet Sweaty", "Sore Losers", "Pain & Gain & Pain", "Couch to Cry"]],
    ["What the moon does all day", ["Orbits the Earth", "Waits for night", "Is round in space"], ["Stalks people's road trips", "Pulls the ocean's leg", "Waits for werewolf drama", "Photobombs sunsets"]],
    ["A rejected holiday", ["Tuesday", "Normal Day Off", "Holiday Day"], ["National Leave Me Alone Day", "Return Your Shopping Carts Day", "Talk Like a Toaster Day", "Pretend to Work Day"]],
    ["The worst thing to bring to a picnic", ["Indoor food", "A table", "A picnic"], ["A tuba", "Your landlord", "Ants, pre-installed", "A live chicken"]],
    ["A bad tagline for a car", ["It has wheels", "Drive this vehicle", "A car for driving"], ["Brakes sold separately", "Zero to sixty, eventually", "It probably won't explode", "Smells new for a week"]],
    ["What grandma's really knitting", ["A sweater made of yarn", "Knitting", "A long string"], ["A tiny sweater for her cat's ex", "Your college fund", "Evidence", "A scarf as long as her grudges"]],
    ["The worst name for a fancy restaurant", ["Expensive Food", "The Eating Room", "Fancy Place"], ["Mouth Feed", "The Soggy Fork", "Chez Microwave", "Le Gas Station"]],
    ["A sign your house is haunted", ["There is a ghost", "The house is scary", "Things are spooky"], ["The toaster keeps saying your name", "Netflix asks if YOU'RE still watching", "Your socks come back matched", "The cat pays rent now"]],
];

const shuffle = (rng, a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const clean = (t) => (typeof t === "string" ? t.replace(/\s+/g, " ").trim().slice(0, MAX) : "");
const same = (a, b) => a.toLowerCase().replace(/[^a-z0-9]/g, "") === b.toLowerCase().replace(/[^a-z0-9]/g, "");

function startRound(state, ctx) {
    state.round++;
    state.phase = "write";
    state.prompt = state.deck[(state.round - 1) % state.deck.length];
    state.answers = seats(state.n).map(() => null);
    state.votes = seats(state.n).map(() => null);
    state.list = [];
    state.deadline = ctx.now() + (state.round === 1 ? FIRST_MS : WRITE_MS);
    const r = state.round;
    ctx.later(state.deadline - ctx.now(), () => { if (state.round === r && state.phase === "write") startVote(state, ctx); });
}

// the answers in a shuffled order, the bot's tucked in somewhere; a blank answer just doesn't show
function startVote(state, ctx) {
    const P = PROMPTS[state.prompt];
    let bot = P[1][Math.floor(ctx.rng() * P[1].length)];
    // if a player happened to write the bot's line word for word, the bot picks another
    const alt = P[1].filter((b) => !state.answers.some((a) => a && same(a, b)));
    if (alt.length) bot = alt[Math.floor(ctx.rng() * alt.length)];
    state.list = shuffle(ctx.rng, [{ by: -1, text: bot }, ...seats(state.n).filter((s) => state.answers[s]).map((s) => ({ by: s, text: state.answers[s] }))]);
    state.phase = "vote";
    state.deadline = ctx.now() + VOTE_MS;
    const r = state.round;
    ctx.later(VOTE_MS, () => { if (state.round === r && state.phase === "vote") resolve(state, ctx); });
}

function resolve(state, ctx) {
    const gain = seats(state.n).map(() => 0);
    const got = state.list.map(() => 0);
    state.votes.forEach((k, s) => {
        if (k === null) return;
        got[k]++;
        const who = state.list[k].by;
        if (who === -1) gain[s] += CATCH;
        else gain[who] += FOOL;
    });
    seats(state.n).forEach((s) => (state.score[s] += gain[s]));
    const botAt = state.list.findIndex((x) => x.by === -1);
    state.last = { round: state.round, list: state.list, votes: state.votes.slice(), got, gain, bot: botAt, caught: seats(state.n).filter((s) => state.votes[s] === botAt) };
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
    const v = { phase: state.phase, round: state.round, rounds: state.rounds, deadline: state.deadline, score: state.score, prompt: PROMPTS[state.prompt][0] };
    if (state.phase === "write") v.in = state.answers.map((a) => a !== null);
    // during the vote the answers carry no names
    if (state.phase === "vote") { v.list = state.list.map((x) => x.text); v.in = state.votes.map((x) => x !== null); }
    if (state.phase === "reveal" || state.phase === "done") v.last = state.last;
    return v;
}

module.exports = {
    id: "oddbot",
    name: "Odd Bot Out",
    kind: "sim",
    quick: true,
    players: [3, 10],
    options: {
        rounds: { label: "Rounds", values: [3, 5, 7], def: 5, icon: "🔁", say: "A new prompt every round" },
    },
    PROMPTS,
    init({ rng, ctx, options = {}, players = 3 }) {
        const state = { n: players, rounds: options.rounds || 5, round: 0, score: new Array(players).fill(0), deck: shuffle(rng || ctx.rng, PROMPTS.map((_, i) => i)), answers: [], votes: [], list: [], last: null };
        startRound(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.me = { answer: state.answers[seat], vote: state.phase === "vote" ? state.votes[seat] : null, mine: state.phase === "vote" ? state.list.findIndex((x) => x.by === seat) : -1 };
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
            if (state.answers.every((a) => a !== null)) startVote(state, ctx);
            return { ok: true };
        }
        if (state.phase === "vote") {
            if (p.act === "unvote") { state.votes[seat] = null; return { ok: true }; }
            if (p.act !== "vote" || !Number.isInteger(p.k) || p.k < 0 || p.k >= state.list.length) return { error: "Pick an answer." };
            if (state.list[p.k].by === seat) return { error: "That one's yours." };
            state.votes[seat] = p.k;
            if (state.votes.every((x) => x !== null)) resolve(state, ctx);
            return { ok: true };
        }
        return { error: "Hang on a moment." };
    },
    result(state) {
        if (state.phase !== "done") return null;
        return ranked(state.score, "high", "Top score: " + Math.max(...state.score));
    },
};
