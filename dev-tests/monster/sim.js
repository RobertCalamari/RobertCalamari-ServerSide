// Monster Mash: full bot games, plus a leak check (no one sees anyone's parts or builds before the show)
const { play } = require("../simkit");
const games = +process.argv[2] || 20, players = +process.argv[3] || 5;
const st = { n: 0, pts: 0 };
play("monster", {
    games, players,
    check(v, seat, state) {
        const j = JSON.stringify(v);
        if ((v.phase === "draw" || v.phase === "build") && v.monsters) throw new Error("monsters shown before the show");
        if (v.phase === "draw" && (v.me && v.me.hand)) throw new Error("parts shown while drawing");
        if (v.phase === "build" && v.me) {
            if (v.me.hand.some((h) => state.parts[h.id].by === seat)) throw new Error("own part in hand");
            const others = JSON.stringify(state.builds.filter((_, s) => s !== seat));
            if (state.builds.some((b, s) => s !== seat && b.pieces.length) && j.includes(others)) throw new Error("other builds leaked");
        }
    },
    after(state) { st.n++; st.pts += state.score.reduce((a, b) => a + b, 0); },
});
console.log("games " + st.n + ", avg total points " + Math.round(st.pts / st.n));
