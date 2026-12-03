// Town Rivals bot brain. Values every building on every open lot for one seat: its points now, what it does to rivals,
// room to grow, coins, the round goal. Then it bids by rule of thumb. It only reads what everyone can see (the map,
// coins, scores, goals), never the other picks.
// w: { spite, coin, room (future neighbours), goal, noise, starBid (coins on a ⭐ lot), gap (bid when the best lot beats the next by this), endAll }
const T = require("./tiles");
const { KINDS, GOALS } = T;
const range = (n) => Array.from({ length: n }, (_, i) => i);
const or = (x, d) => (x === undefined ? d : x);

// what a coin is worth in points right now: nothing after the last round, and less when there's more than it can spend
function coinValue(st, s, w) {
    const left = st.rounds - st.round;
    const glut = (st.coins[s] + T.income(st, s) * left) / ((left + 1) * 3.5);
    return or(w.coin, 0.7) * Math.min(1, left / 3) * Math.max(0.15, Math.min(1, 1.5 - glut));
}

// every option for seat s, best first: { t, i, val }
function values(game, st, s, w, rng) {
    const n = st.coins.length;
    const g = game.gainsAll(st);
    const left = st.rounds - st.round;
    const cv = coinValue(st, s, w);
    const totals = range(n).map((x) => T.score(st, x).total);
    const lead = Math.max(...range(n).filter((x) => x !== s).map((x) => totals[x]));
    // hurting a rival is worth a share of a point, more if they're leading
    const spite = range(n).map((x) => (x === s ? 0 : or(w.spite, 0.5) * (1 / Math.max(1, n - 1) + (totals[x] === lead ? 0.3 : 0))));
    const key = st.goals[st.round - 1];
    const others = Math.max(...range(n).filter((x) => x !== s).map((x) => GOALS[key].f(st, x)));
    // how likely an open lot is to be built on before the end
    const open = st.cells.filter((x) => !x).length;
    const fill = or(w.room, 1) * Math.min(1, (left * n) / Math.max(1, open - n));
    const out = [];
    Object.keys(KINDS).forEach((t) => {
        const d = KINDS[t];
        if (d.cost > st.coins[s]) return;
        g[t].forEach((row, i) => {
            if (!row) return;
            const ds = row[s];
            let val = ds[s] - ds.reduce((a, x, r) => a + x * spite[r], 0) + cv * ((d.income || 0) * left - d.cost);
            // the round goal, if this would put it on top
            st.cells[i] = { t, o: s };
            st.coins[s] -= d.cost;
            const mine = GOALS[key].f(st, s);
            st.coins[s] += d.cost;
            st.cells[i] = null;
            val += or(w.goal, 1) * T.CFG.goal * (mine > others ? 0.7 : mine === others && mine > 0 ? 0.35 : 0);
            // room to grow: open lots round a tower, and next to a shop or park, will likely fill up
            if (t === "tower") val += fill * 0.8 * T.ring(st, i).filter((j) => !st.cells[j] && j !== i).length;
            else if (t === "shop" || t === "park") val += fill * 0.3 * T.around(st, i).filter((j) => !st.cells[j]).length;
            if (w.noise) val += (rng() - 0.5) * w.noise;
            out.push({ t, i, val });
        });
    });
    return out.sort((a, b) => b.val - a.val);
}

function choose(game, st, s, w, rng) {
    const opts = values(game, st, s, w, rng);
    if (!opts.length) return { act: "skip" };
    const best = opts[0];
    const spare = st.coins[s] - KINDS[best.t].cost;
    let bid = 0;
    if (w.starBid && st.star[best.i]) bid = Math.min(spare, w.starBid);
    // a lot far better than anywhere else is worth protecting
    const alt = opts.find((o) => o.i !== best.i);
    if (w.gap && alt && best.val - alt.val > w.gap) bid = Math.max(bid, Math.min(spare, Math.floor((best.val - alt.val) / Math.max(0.35, coinValue(st, s, w)) / 2)));
    if (w.endAll && st.round >= st.rounds) bid = spare;
    return { act: "build", t: best.t, cell: best.i, bid };
}

module.exports = { values, choose, coinValue };
