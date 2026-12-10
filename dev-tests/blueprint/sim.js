// Blueprint: full bot games in each mode, a leak check (only the architect and saboteur see a blueprint, nobody
// sees anyone else's build before the reveal) and a scoring summary
const { play } = require("../simkit");
const games = +process.argv[2] || 10, players = +process.argv[3] || 5;
for (const options of [{}, { mode: "team" }, { saboteur: true }, { size: 6, twists: false }, { size: 10, saboteur: true }]) {
    const st = { n: 0, arch: 0, sab: 0, sabs: 0, acc: 0, accN: 0 };
    play("blueprint", {
        games, players, options,
        check(v, seat, state) {
            const live = v.phase === "card" || v.phase === "build";
            if (live && (v.bp || v.builds || v.target)) throw new Error("blueprint on the TV during " + v.phase);
            if (live && v.me && v.me.bp && seat !== state.architect && seat !== state.sab) throw new Error("builder sees the blueprint");
            if (live && v.me && v.me.sab && seat !== state.sab) throw new Error("wrong saboteur");
            if (v.phase === "vote" && v.sab !== undefined) throw new Error("saboteur shown before the vote");
            if (v.phase === "build" && state.mode === "solo" && v.me && v.me.grid && v.me.grid !== undefined && JSON.stringify(v).includes(JSON.stringify(state.grids.filter((_, s) => s !== seat && state.grids[s].some((c) => c >= 0))[0] || ["x"]))) {
                const other = state.grids.find((g, s) => s !== seat && g.some((c) => c >= 0) && JSON.stringify(g) !== JSON.stringify(state.grids[seat]));
                if (other && JSON.stringify(v).includes(JSON.stringify(other))) throw new Error("other build leaked");
            }
        },
        after(state) {
            st.n++;
            state.history.forEach((h) => {
                st.arch += h.pts[h.architect];
                h.acc.forEach((a, s) => { if (a !== null && s !== h.sab) { st.acc += a; st.accN++; } });
                if (h.sab >= 0) { st.sabs++; st.sab += h.pts[h.sab]; }
            });
        },
    });
    console.log(JSON.stringify(options), "avg accuracy " + Math.round(st.acc / st.accN) + "%, architect avg " + (st.arch / (st.n * players)).toFixed(1) + (st.sabs ? ", saboteur avg " + (st.sab / st.sabs).toFixed(1) + " (" + st.sabs + " rounds)" : ""));
}
