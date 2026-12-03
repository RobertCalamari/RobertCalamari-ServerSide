// where the money comes from: averages per player for identical hard bots
const path = require("path");
process.env.ONLY = "none";
const G = require("../../games/duels/games/cardshop");
Object.assign(G.CFG, JSON.parse(process.env.CFG || "{}"));
const { run } = require("./sim");
const n = Number(process.argv[3] || 4), games = Number(process.argv[2] || 100);
const sum = {};
let inv = 0, packsLeft = 0;
for (let g = 0; g < games; g++) {
  const { st } = run(5000 + g, Array.from({ length: n }, () => ({})));
  st.stats.forEach((x) => Object.entries(x).forEach(([k, v]) => (sum[k] = (sum[k] || 0) + v / games / n)));
  st.own.forEach((o, s) => (inv += (G.worth(st, s) - st.cash[s]) / games / n));
}
Object.entries(sum).forEach(([k, v]) => console.log(k.padEnd(12), v.toFixed(1)));
console.log("end inventory (half value)", inv.toFixed(1));
