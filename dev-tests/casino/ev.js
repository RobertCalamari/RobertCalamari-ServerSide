// Last Call Casino: return per chip bet for every bet type (1.00 = break even), with the 50× cap, plus what the Hot Table
// (+10% of the bet on a win) and Lucky Charm (another +10%) do to it, next to the old Hot Table (+20% of the profit, no cap).
// node dev-tests/casino/ev.js
const path = require("path");
const C = require(path.join(__dirname, "../../games/duels/casino/games"));
const M = require(path.join(__dirname, "../../games/duels/games/casino"));
const G = C.GAMES;
const CAP = M.CAP;
const rand = Math.random;
const rows = [];
function ev(name, f, N = 300000) {
    let s = 0, hot = 0, both = 0, win = 0, old = 0;
    for (let i = 0; i < N; i++) {
        const raw = f();
        const r = Math.min(raw, CAP);
        s += r;
        old += raw > 1 ? 1 + (raw - 1) * 1.2 : raw;
        if (r > 1) {
            win++;
            hot += Math.min(CAP, r + 0.1);
            both += Math.min(CAP, r + 0.2);
        } else {
            hot += r;
            both += r;
        }
    }
    rows.push([name, s / N, hot / N, both / N, old / N, win / N]);
}
const inst = (g, sel) => () => G[g].run(rand, sel).mult;
ev("dice over 50", inst("dice", { dir: "over", at: 50 }));
ev("dice under 5", inst("dice", { dir: "under", at: 5 }));
ev("limbo 2", inst("limbo", 2));
ev("limbo 50", inst("limbo", 50));
ev("roulette red", inst("roulette", { t: "red" }));
ev("roulette number", inst("roulette", { t: "n", n: 7 }));
ev("baccarat banker", inst("baccarat", "b"));
ev("baccarat tie", inst("baccarat", "t"));
for (const r of ["low", "med", "high"]) ev("plinko " + r, inst("plinko", r));
ev("money wheel", inst("wheel", true));
ev("slots", inst("slots", true));
ev("pack rip", inst("pack", true));
ev("loot case", inst("cases", true), 1000000);
ev("scratch", inst("scratch", true), 1000000);
ev("keno 1", inst("keno", [1]));
ev("keno 4", inst("keno", [1, 2, 3, 4]));
ev("keno 7", inst("keno", [1, 2, 3, 4, 5, 6, 7]), 1000000);
ev("keno 10", inst("keno", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), 1000000);
ev("jackpot slots (no pot)", inst("jackpot", true));
for (let h = 0; h < 6; h++) ev("horse " + h, inst("horses", h));
for (const b of ["pass", "dont", "field"]) ev("craps " + b, inst("craps", b));
for (const m of [1.5, 2, 10, 50]) ev("crash @" + m, () => (G.crash.point(rand) >= m ? m : 0));
const steps = (g, sel, k, mv) => () => {
    let h = G[g].start(rand, sel);
    let i = 0;
    while (!h.done && (h.open || h.path || []).length + (h.lanes || 0) < k) h = G[g].act(h, mv(i++, h), rand);
    if (!h.done) h = G[g].act(h, { m: "cash" }, rand);
    return h.mult;
};
ev("mines 3 x3", steps("mines", 3, 3, (i) => ({ m: "tile", i })));
ev("mines 10 x6", steps("mines", 10, 6, (i) => ({ m: "tile", i })));
ev("tower hard 6", steps("tower", "hard", 6, () => ({ m: "door", i: 0 })));
ev("road hard 10", steps("road", "hard", 10, () => ({ m: "step" })));
ev("hilo 3 guesses", () => { let h = G.hilo.start(rand); while (!h.done && h.cards.length < 4) { const c = h.cards[h.cards.length - 1] % 13; h = G.hilo.act(h, { m: c <= 5 ? "hi" : "lo" }, rand); } if (!h.done) h = G.hilo.act(h, { m: "cash" }); return h.mult; });
ev("video poker", () => { const h = G.vpoker.start(rand); const r = h.me.map((c) => c % 13); let hold = [0, 1, 2, 3, 4].filter((i) => r.filter((x) => x === r[i]).length > 1); const now = C.vpHand(h.me); if (now >= 0 && now <= 5) hold = [0, 1, 2, 3, 4]; if (!hold.length) hold = [0, 1, 2, 3, 4].filter((i) => r[i] >= 9); return G.vpoker.act(h, { m: "draw", hold }).mult; });
console.log("bet".padEnd(24), "  RTP  +Hot  +Hot+Lucky  old Hot  win%");
for (const [n, a, b, c, d, w] of rows) console.log(n.padEnd(24), [a, b, c, d].map((x) => x.toFixed(3).padStart(6)).join("  "), (w * 100).toFixed(1).padStart(6));
const longs = rows.filter((r) => r[5] < 0.1);
const span = (k) => Math.min(...longs.map((r) => r[k])).toFixed(3) + "–" + Math.max(...longs.map((r) => r[k])).toFixed(3);
console.log("\nlong shots (win under 10%, " + longs.length + " bets): at the Hot Table now " + span(2) + ", with Lucky Charm too " + span(3) + " | the old Hot Table " + span(4));

const box = [-50, -50, -25, -25, 0, 0, 0, 20, 20, 20, 20, 40, 40, 40, 60, 60, 60, 100, 100, 150];
const I = M.ITEMS;
const avg = box.reduce((a, b) => a + b) / box.length;
console.log("\nMystery Box: averages " + avg.toFixed(1) + " for " + I.mystery.cost + " -> " + (avg - I.mystery.cost).toFixed(1) + " (old box: +22)");
console.log("Hair of the Dog: +30 for " + I.hair.cost + " -> +" + (30 - I.hair.cost) + " and 2 sips (old: +25)");
console.log("Payday Loan: +100 now, owe 170 -> −70 by the end, and a finished drink");
console.log("Last Call return per chip: safe " + (0.6 * 1.5).toFixed(2) + ", risky " + (0.3 * 3).toFixed(2) + ", jackpot " + (0.08 * 10).toFixed(2));
