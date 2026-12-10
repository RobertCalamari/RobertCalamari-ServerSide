// Hide in the Picture: full bot games, a leak check (nobody sees other players' prompts, drawings or hiding spots
// before the search, and owners stay hidden until found), and how scores split between searchers and hiders.
// node dev-tests/hideout/sim.js [games] [players]
const { play } = require("../simkit");
const games = +process.argv[2] || 30, players = +process.argv[3] || 5;
const st = { found: 0, of: 0, seekPts: 0, hidePts: 0 };
play("hideout", {
    games, players,
    check(v, seat, s) {
        const pub = JSON.stringify({ ...v, me: null });
        if ((v.phase === "draw" || v.phase === "hide") && (/"strokes"|"prompt"/.test(pub) || v.pieces)) return "drawings or prompts shown before the search";
        if (v.phase === "draw" && v.me.searcher && v.me.prompt) return "searcher has a prompt";
        if (v.pieces && v.phase !== "reveal" && v.pieces.some((p) => p.who !== null && p.found === null)) return "owner shown before found";
        if (v.phase === "seek" && v.pieces.some((p) => p.prompt)) return "prompts shown during the search";
    },
    after(s) { s.history.forEach((h) => { st.found += h.found; st.of += h.of; st.seekPts += h.pts[h.searcher]; st.hidePts += h.pts.reduce((a, b) => a + b, 0) - h.pts[h.searcher]; }); },
});
console.log("found " + st.found + "/" + st.of + "; searcher pts " + st.seekPts + ", hider pts " + st.hidePts);
