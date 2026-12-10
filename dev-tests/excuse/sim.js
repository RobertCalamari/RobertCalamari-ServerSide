// Excuse Machine: full bot games, a leak check (nobody sees another hand or excuse before voting, and excuses carry
// no names until the reveal), and how points split between votes and spotting. node dev-tests/excuse/sim.js [games] [players]
const { play } = require("../simkit");
const games = +process.argv[2] || 100, players = +process.argv[3] || 5;
let bossRounds = 0;
play("excuse", {
    games, players,
    check(v, seat, s) {
        const j = JSON.stringify({ ...v, me: null });
        if (/"(hand|sent|words|spots|votes|order)":/.test(j) && v.phase !== "reveal" && v.phase !== "done") return "hidden info in the shared view (" + v.phase + ")";
        if (v.phase === "write" && v.texts) return "excuses shown while writing";
    },
    after(s) { if (s.last && s.last.boss !== null) bossRounds++; },
});
console.log("boss rounds: " + bossRounds + "/" + games);
