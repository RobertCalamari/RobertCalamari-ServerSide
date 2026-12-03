// Town Rivals: the five buildings, the round goals and how a town scores. Pure functions on the game state
// ({ size, cells, star, coins, goalPts }) so the game, the bots and the sims all score the same way.
// A cell is null (open) or { t, o } (o = owner seat; the town square has o: null).
const KINDS = {
    house: { icon: "🏠", name: "House", cost: 1, pts: 2, text: "2 points. +1 for each park (or the ⛲ square) next to it, −1 for each factory or tower next to it, whoever owns them." },
    park: { icon: "🌳", name: "Park", cost: 2, pts: 2, text: "2 points, and every house next to it scores +1, even a rival's." },
    shop: { icon: "🏪", name: "Shop", cost: 3, pts: 2, text: "2 points, +1 for each house next to it, even a rival's." },
    factory: { icon: "🏭", name: "Factory", cost: 2, income: 1, text: "No points, but +1 coin every round. Houses next to it score −1, even yours." },
    tower: { icon: "🏙️", name: "Tower", cost: 7, pts: 0, text: "1 point for every building around it, corners too. Houses next to it score −1." },
};
// start: coins to begin with. base: everyone's coins each round, before factories. star: what a ⭐ lot adds.
// goal: points for a round goal. loser: coins for losing a fight over a lot
const CFG = { start: 3, base: 2, star: 2, goal: 2, loser: 2 };
const count = (t) => (st, s) => st.cells.filter((x) => x && x.o === s && x.t === t).length;
const GOALS = {
    homes: { icon: "🏠", name: "Most houses", f: count("house") },
    parks: { icon: "🌳", name: "Most parks", f: count("park") },
    shops: { icon: "🏪", name: "Most shops", f: count("shop") },
    works: { icon: "🏭", name: "Most factories", f: count("factory") },
    towers: { icon: "🏙️", name: "Most towers", f: count("tower") },
    district: { icon: "🧩", name: "Biggest district", f: (st, s) => district(st, s).length },
    rich: { icon: "💰", name: "Most coins left", f: (st, s) => st.coins[s] },
    stars: { icon: "⭐", name: "Most ⭐ lots", f: (st, s) => st.cells.filter((x, i) => x && x.o === s && st.star[i]).length },
    friends: { icon: "🤝", name: "Most buildings touching a rival's", f: (st, s) => st.cells.filter((x, i) => x && x.o === s && around(st, i).some((j) => st.cells[j] && st.cells[j].o !== null && st.cells[j].o !== s)).length },
    square: { icon: "⛲", name: "Most buildings near the square", f: (st, s) => st.cells.filter((x, i) => x && x.o === s && near(st, i)).length },
};
// lots within two steps of the square
function near(st, i) {
    const m = Math.floor(st.size / 2);
    return Math.abs(Math.floor(i / st.size) - m) + Math.abs((i % st.size) - m) <= 2;
}
function around(st, i) {
    const n = st.size, r = Math.floor(i / n), c = i % n;
    const out = [];
    if (r > 0) out.push(i - n);
    if (r < n - 1) out.push(i + n);
    if (c > 0) out.push(i - 1);
    if (c < n - 1) out.push(i + 1);
    return out;
}
// the 8 lots around one, corners too
function ring(st, i) {
    const n = st.size, r = Math.floor(i / n), c = i % n;
    const out = [];
    for (let y = r - 1; y <= r + 1; y++) for (let x = c - 1; x <= c + 1; x++) if ((y !== r || x !== c) && y >= 0 && x >= 0 && y < n && x < n) out.push(y * n + x);
    return out;
}
// points one building scores where it stands, without the ⭐ bonus
function cellPts(st, i) {
    const x = st.cells[i];
    if (!x || x.o === null) return 0;
    let p = 0;
    if (x.t === "house") {
        p = KINDS.house.pts;
        around(st, i).forEach((j) => {
            const y = st.cells[j];
            if (y && (y.t === "park" || y.t === "square")) p++;
            else if (y && (y.t === "factory" || y.t === "tower")) p--;
        });
    } else if (x.t === "park") p = KINDS.park.pts;
    else if (x.t === "shop") p = KINDS.shop.pts + around(st, i).filter((j) => st.cells[j] && st.cells[j].t === "house").length;
    else if (x.t === "tower") p = KINDS.tower.pts + ring(st, i).filter((j) => st.cells[j]).length;
    return p;
}
// the cells of a player's biggest connected group of buildings
function district(st, s) {
    const seen = new Set();
    let best = [];
    st.cells.forEach((x, i) => {
        if (!x || x.o !== s || seen.has(i)) return;
        const group = [i];
        seen.add(i);
        for (let k = 0; k < group.length; k++) around(st, group[k]).forEach((j) => {
            if (!seen.has(j) && st.cells[j] && st.cells[j].o === s) {
                seen.add(j);
                group.push(j);
            }
        });
        if (group.length > best.length) best = group;
    });
    return best;
}
function score(st, s) {
    let build = 0, stars = 0;
    st.cells.forEach((x, i) => {
        if (!x || x.o !== s) return;
        build += cellPts(st, i);
        if (st.star[i]) stars += CFG.star;
    });
    const dist = district(st, s).length;
    const goals = st.goalPts ? st.goalPts[s] : 0;
    return { build, stars, district: dist, goals, total: build + stars + dist + goals };
}
const income = (st, s) => CFG.base + KINDS.factory.income * count("factory")(st, s);

module.exports = { KINDS, GOALS, CFG, around, ring, near, cellPts, district, score, income };
