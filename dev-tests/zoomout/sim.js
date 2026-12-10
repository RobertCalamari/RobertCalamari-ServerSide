// Zoom Out: full bot games in each mode, a leak check (nobody sees a secret thing or someone else's drawing on
// their phone before the answer) and a guesser/artist points split
const { play } = require("../simkit");
const games = +process.argv[2] || 10, players = +process.argv[3] || 5;
for (const options of [{}, { mode: "blur" }, { mode: "detail", rounds: 1 }]) {
    const st = { n: 0, g: 0, a: 0, miss: 0, draws: 0 };
    play("zoomout", {
        games, players, options,
        check(v, seat, state) {
            const j = JSON.stringify(v);
            if (v.phase === "draw" && v.me && state.thing.some((t, s) => t && s !== seat && j.includes('"' + t + '"') && !(v.me.choices || []).includes(t))) throw new Error("someone else's thing leaked");
            if (v.phase === "guess") {
                if (v.thing || v.detail) throw new Error("answer shown while guessing");
                if (v.me && !v.me.artist && (v.strokes || v.me.strokes)) throw new Error("drawing sent to a guesser's phone");
                if (v.me && !v.me.artist && v.me.thing) throw new Error("thing sent to a guesser");
            }
        },
        after(state) {
            st.n++;
            state.history.forEach((h) => { st.draws++; h.pts.forEach((p, s) => (s === h.artist ? (st.a += p) : (st.g += p))); if (h.got.every((x, s) => s === h.artist || x === null)) st.miss++; });
        },
    });
    console.log(JSON.stringify(options), "per drawing: guessers " + (st.g / st.draws).toFixed(1) + " pts, artist " + (st.a / st.draws).toFixed(1) + ", nobody got it " + st.miss + "/" + st.draws);
}
