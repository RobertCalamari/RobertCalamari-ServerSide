// Judge's Taste: a new judge every round. Five things on a topic come up; the judge secretly ranks them best to worst,
// and everyone else guesses the judge's order. A guesser scores a point for every thing in the right spot and 3 more
// for the whole order; the judge scores a point for every guesser who got their number one right. Everyone judges
// once (or twice), and the most points wins.
const { ranked, seats } = require("../rank");
const FIRST_MS = 60000;
const PICK_MS = 45000;
const REVEAL_MS = 10000;
const ITEMS = 5;
const PERFECT = 3;

// each topic's things are listed roughly in the order most people would rank them, which only the bots peek at
const TOPICS = [
    ["Pizza toppings", "🍕", ["Pepperoni", "Extra cheese", "Sausage", "Mushrooms", "Bacon", "Peppers", "Onions", "Pineapple", "Olives", "Anchovies"]],
    ["Breakfast foods", "🥞", ["Pancakes", "Bacon", "Waffles", "Eggs", "French toast", "Breakfast burrito", "Cereal", "Oatmeal", "Yogurt"]],
    ["Desserts", "🍰", ["Ice cream", "Brownies", "Cheesecake", "Chocolate cake", "Cookies", "Apple pie", "Donuts", "Pudding", "Fruit salad"]],
    ["Superpowers", "⚡", ["Flying", "Teleporting", "Time travel", "Invisibility", "Reading minds", "Healing", "Super strength", "Talking to animals", "Breathing underwater"]],
    ["Pets", "🐶", ["Dog", "Cat", "Rabbit", "Fish", "Hamster", "Parrot", "Turtle", "Lizard", "Snake"]],
    ["Scariest things", "😱", ["Sharks", "Spiders", "Heights", "Snakes", "Clowns", "Public speaking", "The dark", "Needles", "Bees"]],
    ["Worst chores", "🧽", ["Cleaning the toilet", "Scrubbing the oven", "Doing dishes", "Folding laundry", "Taking out the trash", "Vacuuming", "Mowing the lawn", "Making the bed"]],
    ["Snacks", "🍿", ["Chips", "Popcorn", "Chocolate", "Pretzels", "Cheese and crackers", "Nachos", "Gummy candy", "Trail mix", "Rice cakes"]],
    ["Holidays", "🎉", ["Christmas", "Halloween", "Thanksgiving", "Your birthday", "New Year's Eve", "Fourth of July", "Valentine's Day", "Easter", "Groundhog Day"]],
    ["Seasons and weather", "🌈", ["Sunny spring day", "Warm summer night", "Crisp fall morning", "First snow", "Thunderstorm", "Foggy morning", "Heat wave", "Freezing rain"]],
    ["Vacation spots", "🏖️", ["Tropical beach", "Theme park", "Big city", "Mountain cabin", "Cruise ship", "Camping in the woods", "Ski resort", "Desert road trip"]],
    ["Fast food orders", "🍔", ["Burger", "Fries", "Chicken nuggets", "Tacos", "Pizza slice", "Milkshake", "Hot dog", "Onion rings", "Salad"]],
    ["Ways to spend a Saturday", "🎮", ["Sleeping in", "Day trip", "Movie marathon", "Party with friends", "Video games", "Hiking", "Shopping", "Cleaning the house"]],
    ["Ice cream flavors", "🍨", ["Cookies and cream", "Chocolate", "Mint chip", "Vanilla", "Cookie dough", "Strawberry", "Rocky road", "Pistachio", "Rum raisin"]],
    ["Board game moments", "🎲", ["Winning on the last turn", "A huge comeback", "Rolling doubles", "Stealing the lead", "Trading well", "Reading the rules", "Setting up", "Cleaning up"]],
    ["Animals to be for a day", "🦅", ["Eagle", "Dolphin", "House cat", "Lion", "Dog", "Elephant", "Sloth", "Penguin", "Pigeon"]],
    ["Drinks", "🥤", ["Water", "Coffee", "Soda", "Lemonade", "Iced tea", "Hot chocolate", "Orange juice", "Milk", "Energy drink"]],
    ["Jobs", "💼", ["Astronaut", "Chef", "Doctor", "Game designer", "Pilot", "Teacher", "Firefighter", "Zookeeper", "Accountant"]],
    ["Sounds", "🔊", ["Rain on a roof", "Ocean waves", "A cat purring", "Laughter", "Campfire crackling", "Birds singing", "Thunder", "An alarm clock", "Nails on a chalkboard"]],
    ["Smells", "☕", ["Fresh bread", "Coffee", "Rain", "Cookies baking", "Campfire", "New car", "Cut grass", "Gasoline", "Wet dog"]],
    ["Sports to watch", "🏀", ["Football", "Basketball", "Soccer", "Baseball", "Hockey", "Tennis", "Golf", "Bowling", "Curling"]],
    ["Inventions", "⚙️", ["The internet", "Electricity", "The wheel", "Phones", "Air conditioning", "Pizza delivery", "Video games", "Microwaves", "Selfie sticks"]],
    ["School subjects", "🏫", ["Lunch", "Recess", "Art", "Gym", "Science", "History", "English", "Math", "Detention"]],
    ["Movie genres", "🎬", ["Comedy", "Action", "Animated", "Sci-fi", "Horror", "Mystery", "Fantasy", "Romance", "Documentary"]],
    ["Sandwiches", "🍞", ["Grilled cheese", "BLT", "Club", "Peanut butter and jelly", "Meatball sub", "Turkey", "Tuna", "Egg salad", "Plain bread"]],
    ["Things to find in your pocket", "🪙", ["Money", "A gift card", "Candy", "Your keys", "A lottery ticket", "A note", "Lint", "A used tissue"]],
    ["Ways to travel", "🚀", ["Teleporter", "Private jet", "Sports car", "Train", "Hot air balloon", "Bicycle", "Bus", "Walking", "Unicycle"]],
    ["Party games", "🎈", ["Charades", "Karaoke", "Truth or dare", "Musical chairs", "Pictionary", "Trivia", "Twister", "Hide and seek", "Pin the tail"]],
    ["Fruits", "🍓", ["Strawberries", "Watermelon", "Mango", "Grapes", "Pineapple", "Apples", "Bananas", "Oranges", "Grapefruit"]],
    ["Veggies", "🥕", ["Corn", "Potatoes", "Carrots", "Broccoli", "Green beans", "Peas", "Spinach", "Brussels sprouts", "Beets"]],
    ["Annoying things", "🥵", ["Slow wifi", "Stubbing your toe", "Loud chewing", "Traffic jams", "Phone at 1%", "Wet socks", "Long lines", "Spoilers", "Paper cuts"]],
    ["Gifts", "🎁", ["Cash", "A trip", "New phone", "Concert tickets", "A puppy", "Video game", "Clothes", "Gift card", "Socks"]],
    ["Pasta dishes", "🍜", ["Mac and cheese", "Lasagna", "Spaghetti and meatballs", "Fettuccine alfredo", "Ravioli", "Pesto pasta", "Pasta salad", "Plain noodles"]],
    ["Ways to wake up", "⏰", ["Naturally, well rested", "Smell of breakfast", "Sunlight", "A pet cuddle", "Soft music", "Alarm clock", "Someone yelling", "Cold water"]],
    ["Magical creatures", "🐉", ["Dragon", "Phoenix", "Unicorn", "Griffin", "Mermaid", "Werewolf", "Fairy", "Troll", "Goblin"]],
    ["Things to do on a rainy day", "🌧️", ["Nap", "Movie", "Board games", "Bake something", "Read a book", "Video games", "Puddle jumping", "Clean the house"]],
];

const shuffle = (rng, a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const okOrder = (o) => Array.isArray(o) && o.length === ITEMS && o.every((x) => Number.isInteger(x) && x >= 0 && x < ITEMS) && new Set(o).size === ITEMS;

function startRound(state, ctx) {
    state.round++;
    state.phase = "rank";
    const t = state.deck[(state.round - 1) % state.deck.length];
    const [name, icon, list] = TOPICS[t];
    // the items come out shuffled, so nobody can read the popular order off the screen
    const pick = shuffle(ctx.rng, list.map((x, i) => i)).slice(0, ITEMS);
    state.topic = { name, icon, items: pick.map((i) => list[i]), pop: pick };
    state.judge = state.order[(state.round - 1) % state.order.length];
    state.picks = state.score.map(() => null);
    state.deadline = ctx.now() + (state.round === 1 ? FIRST_MS : PICK_MS);
    const r = state.round;
    ctx.later(state.deadline - ctx.now(), () => {
        if (state.round === r && state.phase === "rank") resolve(state, ctx);
    });
}

function resolve(state, ctx) {
    const J = state.judge, truth = state.picks[J];
    const gain = state.score.map(() => 0), hits = state.score.map(() => null);
    if (truth) {
        for (const s of seats(gain.length)) {
            if (s === J || !state.picks[s]) continue;
            const h = state.picks[s].filter((x, k) => x === truth[k]).length;
            hits[s] = h;
            gain[s] = h + (h === ITEMS ? PERFECT : 0);
            if (state.picks[s][0] === truth[0]) gain[J]++;
        }
    }
    gain.forEach((g, s) => (state.score[s] += g));
    state.last = { round: state.round, judge: J, truth, picks: state.picks.slice(), gain, hits, topic: { name: state.topic.name, icon: state.topic.icon, items: state.topic.items } };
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
    return {
        phase: state.phase,
        round: state.round,
        rounds: state.rounds,
        judge: state.judge,
        topic: state.topic ? { name: state.topic.name, icon: state.topic.icon, items: state.topic.items } : null,
        deadline: state.deadline,
        score: state.score,
        in: state.phase === "rank" ? state.picks.map((p) => p !== null) : state.score.map(() => false),
        last: state.phase === "rank" ? null : state.last,
        perfect: PERFECT,
    };
}

module.exports = {
    id: "judge",
    name: "Judge's Taste",
    kind: "sim",
    quick: true,
    players: [3, 10],
    options: {
        laps: { label: "Turns judging", values: [1, 2], def: 1, icon: "👑", unit: ["time each", "times each"], say: "Everyone takes a turn as the judge" },
    },
    TOPICS,
    init({ rng, ctx, options = {}, players = 3 }) {
        const laps = options.laps || 1;
        const state = { rounds: players * laps, round: 0, order: seats(players).concat(laps > 1 ? seats(players) : []), deck: shuffle(rng, TOPICS.map((_, i) => i)), score: new Array(players).fill(0), picks: [], topic: null, judge: 0, last: null };
        startRound(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.me = { pick: state.phase === "rank" ? state.picks[seat] : null, judge: state.judge === seat };
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (state.phase !== "rank") return { error: "Wait for the next topic." };
        if (!p || typeof p !== "object") return { error: "Bad move." };
        if (p.act === "unrank") {
            if (state.picks[seat] === null) return { ok: true, quiet: true };
            state.picks[seat] = null;
            return { ok: true };
        }
        if (p.act !== "rank" || !okOrder(p.order)) return { error: "Put all five in order." };
        state.picks[seat] = p.order.slice();
        if (state.picks.every((x) => x !== null)) resolve(state, ctx);
        return { ok: true };
    },
    result(state) {
        if (state.phase !== "done") return null;
        const best = Math.max(...state.score);
        return ranked(state.score, "high", "Best mind reader " + best + " points");
    },
};
