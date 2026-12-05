// where the money goes in bot games: node dev-tests/hexcity/money.js [base income] [games]
const ROOT = process.cwd() + "/games/duels/";
const g = require(ROOT + "games/hexcity");
const brain = require(ROOT + "hexcity/brain");
const C = require(ROOT + "hexcity/city");
const B = +process.argv[2] || 1, N = +process.argv[3] || 3;
const tally = {};
let rounds = 0;
for (let gi = 0; gi < N; gi++) {
    let now = 0; const timers = [];
    const rng = Math.random;
    const ctx = { rng, now: () => now, later: (ms, fn) => timers.push({ t: now + ms, fn }) };
    const st = g.init({ rng, ctx, players: 2 });
    st.base = B;
    const all = [];
    st.log.push = function (x) { all.push(x); return Array.prototype.push.call(this, x); };
    for (let i = 0; i < 4000 && !st.over; i++) {
        let moved = false;
        for (let p = 0; p < 2 && !moved; p++) {
            const m = brain.choose(g, st, p, rng, "hard");
            if (m && !g.move(st, p, m, ctx).error) moved = true;
        }
        if (!moved) break;
    }
    rounds += st.round;
    for (const l of all) {
        const m = l.match(/^@\d (.*?)(\$\d+|$)/);
        const key = l.replace(/@\d/g, "@").replace(/\$\d+/g, "$").replace(/ (bought|placed|threw away|picked up) .*/, " $1 …");
        tally[key] = (tally[key] || 0) + 1;
        void m;
    }
}
console.log("avg rounds", (rounds / N).toFixed(0));
Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 30).forEach(([k, v]) => console.log(String(v).padStart(5), k));
