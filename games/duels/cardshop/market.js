// Totally Real Vending Simulator: card catalog, pack opening, card values and the daily news.
const D = require("./sets");
const { TYPES, RARITIES, SETS } = D;

// flat catalog: card index -> { s: set index, r: rarity index, t: type index, c: card }
const CARDS = [];
const BY = SETS.map(() => RARITIES.map(() => []));
SETS.forEach((set, s) =>
    set.cards.forEach((c) => {
        const r = Math.max(0, RARITIES.findIndex((x) => x.id === c.rarity));
        const t = Math.max(0, TYPES.findIndex((x) => x.id === c.type));
        BY[s][r].push(CARDS.length);
        CARDS.push({ s, r, t, c });
    })
);
const TOP = RARITIES.length - 1;

// a held card is a key: card index * 2 + foil
const idxOf = (k) => k >> 1;
const isFoil = (k) => (k & 1) === 1;
const r2 = (x) => Math.round(x * 100) / 100;
const pick = (rng, list) => list[Math.floor(rng() * list.length)];
const gauss = (rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
function shuffle(rng, list) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

// luck evens out: each player draws rarities from their own shuffled stack (cfg.deck counts per rarity, the
// Ultra slot sometimes a Secret) and foils from a stack with one foil in cfg.foil.every, so nobody runs hot all game
function draw(state, rng, s, cfg) {
    if (!state.rdeck[s].length) state.rdeck[s] = shuffle(rng, cfg.deck.flatMap((n, r) => new Array(n).fill(r)));
    if (!state.fdeck[s].length) state.fdeck[s] = shuffle(rng, Array.from({ length: cfg.foil.every }, (_, i) => i === 0));
    let r = state.rdeck[s].pop();
    if (r === TOP - 1 && rng() < cfg.secretP) r = TOP;
    return { r, foil: state.fdeck[s].pop() };
}
function cardOf(rng, s, r) {
    for (let k = r; k >= 0; k--) if (BY[s][k].length) return pick(rng, BY[s][k]);
    return 0;
}
function openPack(state, rng, s, p, cfg) {
    return Array.from({ length: cfg.packSize }, () => {
        const d = draw(state, rng, s, cfg);
        return cardOf(rng, p, d.r) * 2 + (d.foil ? 1 : 0);
    }).sort((a, b) => CARDS[idxOf(a)].r - CARDS[idxOf(b)].r || (a & 1) - (b & 1));
}

const basePack = (s, cfg) => Math.round(SETS[s].packPrice * cfg.priceScale);
const shareOf = (cfg) => {
    const tot = cfg.deck.reduce((t, n) => t + n, 0);
    const sh = cfg.deck.map((n) => n / tot);
    sh.push(sh[TOP - 1] * cfg.secretP);
    sh[TOP - 1] *= 1 - cfg.secretP;
    return sh;
};

// value = pack price x rarity shape x popularity, scaled so a pack's cards are worth cfg.packEV x its price
function initMarket(state, rng, cfg) {
    const sh = shareOf(cfg);
    const fm = 1 + (cfg.foil.mult - 1) / cfg.foil.every;
    state.pop = CARDS.map(() => Math.exp(gauss(rng) * 0.18));
    const raw = SETS.map((set, s) => cfg.packSize * fm * sh.reduce((t, w, r) => t + w * cfg.rarShape[r] * (BY[s][r].reduce((a, i) => a + state.pop[i], 0) / (BY[s][r].length || 1)), 0));
    state.base = CARDS.map((c, i) => Math.max(0.1, (basePack(c.s, cfg) * cfg.packEV * cfg.rarShape[c.r] * state.pop[i]) / raw[c.s]));
    state.lvl = SETS.map(() => 1);
    state.pack = SETS.map((set, s) => basePack(s, cfg));
    state.foilMult = cfg.foil.mult;
}
const price = (state, i) => r2(Math.max(0.1, state.base[i] * state.lvl[CARDS[i].s]));
const value = (state, k) => r2(price(state, idxOf(k)) * (isFoil(k) ? state.foilMult : 1));

// tomorrow's news: what the crowd is after, and what moves prices
function makeNews(rng, day, active) {
    const s = pick(rng, active);
    const set = SETS[s].name;
    const x = day === 1 ? rng() * 0.5 : rng();
    if (x < 0.3) return { id: "hot", icon: "📈", set: s, text: "A big streamer is ripping " + set + ". Everyone wants it, and its cards go up 15%." };
    if (x < 0.5) {
        const t = Math.floor(rng() * TYPES.length);
        return { id: "type", icon: TYPES[t].icon, type: t, text: "Tournament week: " + TYPES[t].name + " cards are in every deck. Fans pay more for them." };
    }
    if (x < 0.62) return { id: "shiny", icon: "✨", text: "Grading craze! Holo Rares, Ultras and foils pay more, and big spenders are out." };
    if (x < 0.74) return { id: "kids", icon: "🧒", text: "School trip! The floor is full of kids with pocket money for cheap cards." };
    if (x < 0.88) return { id: "reprint", icon: "🖨️", set: s, text: "Reprint of " + set + ": its packs are 30% off today, but its cards drop 15%." };
    return { id: "rush", icon: "🏃", text: "Convention weekend: the doors open to a packed floor. Extra customers today." };
}
function applyNews(state, n) {
    if (n.id === "hot") state.lvl[n.set] *= 1.15;
    if (n.id === "reprint") state.lvl[n.set] *= 0.85;
}

module.exports = { D, CARDS, BY, TOP, idxOf, isFoil, r2, pick, gauss, shuffle, openPack, basePack, initMarket, price, value, makeNews, applyNews, shareOf };
