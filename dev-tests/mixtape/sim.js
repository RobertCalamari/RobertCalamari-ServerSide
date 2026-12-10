// Mixtape: full bot games, a leak check (nobody sees another bar while making, and the song has no names on it until
// the reveal), and how often the hard bot (a tidy groove) wins. node dev-tests/mixtape/sim.js [games] [players]
const { play } = require("../simkit");
const games = +process.argv[2] || 150, players = +process.argv[3] || 5;
let hard = 0, decided = 0;
play("mixtape", {
    games, players,
    check(v, seat, s) {
        if (v.phase === "make" && v.bars) return "bars shown while making";
        if ((v.phase === "play" || v.phase === "vote") && (v.order || v.from || /"from"|"order"/.test(JSON.stringify(v)))) return "song shows who made what";
        if (v.phase === "play" && v.me.mine >= 0 && s.order[v.me.mine] !== seat) return "wrong bar marked as mine";
    },
    after(s, r, levels) { if (r.winner !== null) { decided++; if (levels[r.winner] === "hard") hard++; } },
});
console.log("hard bot won " + hard + "/" + decided);
