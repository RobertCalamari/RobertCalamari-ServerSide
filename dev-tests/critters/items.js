// item value: 2 plain upgraders vs 2 upgraders that also buy one item whenever it's offered. 50% = no better, no worse
const { run } = require("./sim.js");
const N = +process.argv[2] || 200;
const list = (process.argv[3] || "tower,tunnel,store,wall,gate,spikes,scarecrow,snare,herb,hive,thorn,winterberry,tree,nest,fire").split(",");
for (const it of list) {
  let w = 0, t = 0;
  for (let g = 0; g < N; g++) {
    const strats = g % 2 ? ["upgrader", "u+" + it, "upgrader", "u+" + it] : ["u+" + it, "upgrader", "u+" + it, "upgrader"];
    const { res } = run(4, 7000 + g * 11, strats);
    if (res.winner === null) continue;
    t++;
    if (strats[res.winner] !== "upgrader") w++;
  }
  console.log(it.padEnd(12), "with-item share of wins", ((100 * w) / t).toFixed(0) + "%");
}
