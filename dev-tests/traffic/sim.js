// Traffic Jam: full bot games at every size, and how often the city survives rush hour.
// node dev-tests/traffic/sim.js [games]
const { play } = require("../simkit");
const games = +process.argv[2] || 20;
for (const players of [1, 2, 4, 6, 8]) for (const busy of [0.8, 1, 1.25]) {
    const st = { won: 0, cars: 0, strikes: 0, n: 0 };
    play("traffic", {
        games, players, options: { busy, mins: 3 }, tick: 300,
        after(s) { st.n++; if (s.survived) st.won++; st.cars += s.delivered; st.strikes += s.strikes; },
    });
    console.log(players + "p " + busy + ": survived " + st.won + "/" + st.n + ", avg cars " + Math.round(st.cars / st.n) + ", avg gridlocks " + (st.strikes / st.n).toFixed(1));
}
