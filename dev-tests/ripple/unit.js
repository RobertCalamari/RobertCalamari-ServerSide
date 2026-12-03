// engine-only checks on a fake clock: caps, a buy that can't be paid for, a bell nobody trades in, the closing bell
const g = require("../../games/duels/games/ripple");
let fails = 0;
const check = (l, ok, x = "") => { console.log((ok ? "PASS " : "FAIL ") + l + (x ? "  " + x : "")); if (!ok) fails++; };
function game(n) {
  let now = 0, a = 7;
  const q = [];
  const rng = () => ((a = (a * 16807) % 2147483647) / 2147483647);
  const ctx = { now: () => now, rng, later: (ms, fn) => q.push({ at: now + ms, fn }) };
  const st = g.init({ rng, ctx, players: n });
  return { st, ctx, tick(ms) { now += ms; q.sort((x, y) => x.at - y.at); while (q.length && q[0].at <= now) q.shift().fn(now); } };
}
const G = game(2);
const { st, ctx } = G;
st.pos[0][0] = 8;
check("own at most 10", /at most 10/.test(g.move(st, 0, { act: "order", co: 0, qty: 3 }, ctx).error || ""));
check("8 + 2 is fine", g.move(st, 0, { act: "order", co: 0, qty: 2 }, ctx).ok);
st.pos[1][1] = -4;
check("short at most 5", /short at most 5/.test(g.move(st, 1, { act: "order", co: 1, qty: -2 }, ctx).error || ""));
st.cash[1] = 50;
g.move(st, 1, { act: "order", co: 2, qty: 3 }, ctx);
const p2 = st.price[2];
const quietPrice = st.price[3];
g.move(st, 0, { act: "ready" }, ctx);
g.move(st, 1, { act: "ready" }, ctx);
check("a buy you can't afford fills what you can", st.last.fills[1][2] === Math.min(3, Math.floor(50 / st.last.clear[2])) && st.cash[1] >= 0, JSON.stringify({ fill: st.last.fills[1][2], clear: st.last.clear[2], p2 }));
check("a company nobody trades has no hype", st.last.clear[3] === quietPrice && st.hype[3] === 0);
while (st.phase !== "done") { G.tick(1000); if (st.phase === "trade") { g.move(st, 0, { act: "ready" }, ctx); g.move(st, 1, { act: "ready" }, ctx); } }
check("closing bell: prices are real value", st.hype.every((h) => h === 0) && st.price.every((p, c) => p === Math.max(1, Math.round(st.val[c]))));
check("result ranks both", g.result(st).places.length === 2);
console.log(fails ? fails + " FAILED" : "ALL PASS");
