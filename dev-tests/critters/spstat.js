// per-species: final pop, born, hunger, beast deaths, stored (all hard bots)
const { run } = require("./sim.js");
const n = +process.argv[2] || 4, N = +process.argv[3] || 100;
const A = {};
for (let g = 0; g < N; g++) {
  const { st, res } = run(n, 1000 + g * 7, Array(n).fill("hard"));
  st.picks.forEach((k, s) => {
    const a = (A[k] = A[k] || { g: 0, pop: 0, w: 0, stash: 0, up: 0 });
    a.g++; a.pop += st.critters.filter((c) => c.s === s).length; a.stash += st.stash[s]; a.up += st.up[s].den;
    if (res.winner === s) a.w++;
  });
}
for (const [k, a] of Object.entries(A).sort((x, y) => y[1].w / y[1].g - x[1].w / x[1].g)) console.log(k.padEnd(9), "win", ((100 * a.w) / a.g).toFixed(0), "finalPop", (a.pop / a.g).toFixed(1), "stash", (a.stash / a.g).toFixed(1), "denUps", (a.up / a.g).toFixed(1));
