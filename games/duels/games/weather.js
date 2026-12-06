// Weather Makers: everyone controls one kind of weather (sun, rain, wind, snow, storm) over the same little village on
// the TV, and everyone has a secret goal: the farmer needs rain on the farm, the skier needs snow on the mountain. You
// can't make the weather you need yourself (your goal is always someone else's weather), so you have to talk people
// into it without giving yourself away. Each day you drop 10 clouds of your weather on the four places; whatever
// weather has the most clouds somewhere is that place's weather today. A goal met scores 3 a day. After the last day
// everyone guesses everyone else's goal: 2 points for each right guess, and 1 for each person who guessed yours wrong
// (4 at most).
const { ranked, seats } = require("../rank");
const DAYS = 5, CLOUDS = 10;
const MS = { first: 35000, day: 25000, night: 7000, guess: 50000 };
const WEATHER = ["sun", "rain", "wind", "snow", "storm"];
const SPOTS = ["farm", "mountain", "beach", "park"];
// [who, place, the weather they need]
const ROLES = [
    ["Farmer", "farm", "rain"], ["Gardener", "farm", "sun"], ["Scarecrow", "farm", "wind"], ["Pumpkin grower", "farm", "storm"], ["Snow farmer", "farm", "snow"],
    ["Skier", "mountain", "snow"], ["Hiker", "mountain", "sun"], ["Storm chaser", "mountain", "storm"], ["Glider pilot", "mountain", "wind"], ["Waterfall guide", "mountain", "rain"],
    ["Sunbather", "beach", "sun"], ["Surfer", "beach", "wind"], ["Umbrella seller", "beach", "rain"], ["Lifeguard on a day off", "beach", "storm"], ["Ice sculptor", "beach", "snow"],
    ["Kite flyer", "park", "wind"], ["Snowman builder", "park", "snow"], ["Picnicker", "park", "sun"], ["Duck feeder", "park", "rain"], ["Ghost tour guide", "park", "storm"],
];
const MET = 3, RIGHT = 2, HID = 1, HID_MAX = 4;

const shuffle = (rng, a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// each place's weather: the one with the most clouds there; a tie (or no clouds) is a calm day
function skyOf(state) {
    return SPOTS.map((_, i) => {
        const c = state.clouds[i];
        const top = Math.max(0, ...WEATHER.map((w) => c[w] || 0));
        const lead = WEATHER.filter((w) => (c[w] || 0) === top);
        return top > 0 && lead.length === 1 ? lead[0] : null;
    });
}

function startDay(state, ctx) {
    state.day++;
    state.phase = "day";
    state.clouds = SPOTS.map(() => ({}));
    state.left = seats(state.n).map(() => CLOUDS);
    state.deadline = ctx.now() + (state.day === 1 ? MS.first : MS.day);
    const d = state.day;
    ctx.later(state.deadline - ctx.now(), () => { if (state.day === d && state.phase === "day") endDay(state, ctx); });
}

function endDay(state, ctx) {
    const sky = skyOf(state);
    const met = seats(state.n).map((s) => { const g = ROLES[state.goal[s]]; return sky[SPOTS.indexOf(g[1])] === g[2]; });
    met.forEach((m, s) => { if (m) { state.score[s] += MET; state.metDays[s]++; } });
    // the TV only says how many people were happy, never who
    state.days.push({ day: state.day, sky, clouds: state.clouds, happy: met.filter(Boolean).length });
    state.met = met;
    state.phase = "night";
    state.deadline = ctx.now() + MS.night;
    const d = state.day;
    ctx.later(MS.night, () => {
        if (state.day !== d || state.phase !== "night") return;
        if (state.day >= state.daysTotal) startGuess(state, ctx);
        else startDay(state, ctx);
    });
}

function startGuess(state, ctx) {
    state.phase = "guess";
    state.list = shuffle(ctx.rng, state.goal.slice());
    state.guesses = seats(state.n).map(() => null);
    state.deadline = ctx.now() + MS.guess;
    ctx.later(MS.guess, () => { if (state.phase === "guess") finish(state); });
}

function finish(state) {
    const right = seats(state.n).map(() => 0), hid = seats(state.n).map(() => 0);
    state.guesses.forEach((g, s) => {
        seats(state.n).forEach((o) => {
            if (o === s) return;
            const ok = g && state.list[g[o]] === state.goal[o];
            if (ok) right[s]++;
            else hid[o]++;
        });
    });
    seats(state.n).forEach((s) => (state.score[s] += right[s] * RIGHT + Math.min(HID_MAX, hid[s] * HID)));
    state.end = { right, hid, goals: state.goal.map((g) => ROLES[g]), metDays: state.metDays.slice(), guesses: state.guesses.slice() };
    state.phase = "done";
}

const roleOut = (r) => ({ who: r[0], spot: r[1], weather: r[2] });

function pub(state) {
    const v = { phase: state.phase, day: state.day, days: state.daysTotal, deadline: state.deadline, power: state.power, spots: SPOTS, clouds: state.clouds, sky: skyOf(state), history: state.days };
    if (state.phase === "day") v.left = state.left;
    if (state.phase === "guess") { v.list = state.list.map((g) => roleOut(ROLES[g])); v.in = state.guesses.map((g) => g !== null); }
    // scores stay hidden until the end: they'd give the goals away
    if (state.phase === "done") { v.score = state.score; v.end = { ...state.end, goals: state.end.goals.map(roleOut) }; }
    return v;
}

module.exports = {
    id: "weather",
    name: "Weather Makers",
    kind: "sim",
    quick: false,
    players: [3, 8],
    options: {
        days: { label: "Days", values: [4, 5, 6], def: DAYS, icon: "☀️", say: "How many days of weather" },
    },
    ROLES,
    SPOTS,
    WEATHER,
    init({ rng, ctx, options = {}, players = 3 }) {
        rng = rng || ctx.rng;
        // powers: every weather once before any repeats
        const power = shuffle(rng, seats(players).map((s) => WEATHER[s % WEATHER.length]));
        // goals: someone else's weather, never your own, and no two people after the same thing
        let goal = null;
        for (let tries = 0; tries < 200 && !goal; tries++) {
            const used = new Set(), out = [];
            for (const s of seats(players)) {
                const ok = shuffle(rng, ROLES.map((_, i) => i)).find((i) => ROLES[i][2] !== power[s] && power.includes(ROLES[i][2]) && !used.has(i) && !out.some((j) => ROLES[j][1] === ROLES[i][1] && ROLES[j][2] === ROLES[i][2]));
                if (ok === undefined) break;
                used.add(ok);
                out.push(ok);
            }
            if (out.length === players) goal = out;
        }
        const state = { n: players, daysTotal: options.days || DAYS, day: 0, power, goal, score: new Array(players).fill(0), metDays: new Array(players).fill(0), days: [], clouds: SPOTS.map(() => ({})), left: [], list: [], guesses: [], end: null };
        startDay(state, ctx);
        return state;
    },
    view(state, seat) {
        const v = pub(state);
        v.me = { goal: roleOut(ROLES[state.goal[seat]]), score: state.score[seat], met: state.phase === "night" ? state.met[seat] : null, guess: state.phase === "guess" ? state.guesses[seat] : null, mine: state.phase === "guess" ? state.list.indexOf(state.goal[seat]) : -1 };
        return v;
    },
    tv(state) {
        return pub(state);
    },
    move(state, seat, p, ctx) {
        if (!p || typeof p !== "object") return { error: "Bad move." };
        if (state.phase === "day") {
            if (p.act !== "drop" || !Number.isInteger(p.spot) || p.spot < 0 || p.spot >= SPOTS.length) return { error: "Pick a place." };
            if (state.left[seat] <= 0) return { error: "No clouds left today." };
            const w = state.power[seat];
            state.left[seat]--;
            state.clouds[p.spot][w] = (state.clouds[p.spot][w] || 0) + 1;
            if (state.left.every((x) => x === 0)) endDay(state, ctx);
            return { ok: true };
        }
        if (state.phase === "guess") {
            if (p.act === "unguess") { state.guesses[seat] = null; return { ok: true }; }
            if (p.act !== "guess" || !p.picks || typeof p.picks !== "object") return { error: "Bad move." };
            const picks = {};
            for (const o of seats(state.n)) {
                if (o === seat) continue;
                const k = p.picks[o];
                if (!Number.isInteger(k) || k < 0 || k >= state.list.length) return { error: "Guess everyone's goal." };
                picks[o] = k;
            }
            state.guesses[seat] = picks;
            if (state.guesses.every(Boolean)) finish(state);
            return { ok: true };
        }
        return { error: "Wait for the next day." };
    },
    result(state) {
        if (state.phase !== "done") return null;
        return ranked(state.score, "high", "Top score: " + Math.max(...state.score));
    },
};
