// Lifeboat: full bot games, a leak check (no one sees hidden roles, who played what, or tomorrow's event unless
// they're the lookout) and how voyages end
const { play } = require("../simkit");
const games = +process.argv[2] || 20, players = +process.argv[3] || 5;
const st = { v: 0, how: {}, days: 0, over: 0, smug: 0, smugs: 0 };
play("lifeboat", {
    games, players,
    check(v, seat, state) {
        const j = JSON.stringify(v);
        if (v.phase !== "end" && v.phase !== "done" && /"cards"|"noms"|"stash"\s*:\s*\[/.test(j)) throw new Error("hidden plays leaked");
        if (v.open.some((r, s) => s !== seat && (r === "stowaway" || r === "smuggler"))) throw new Error("hidden role shown");
        if (v.phase !== "end" && v.phase !== "done" && v.end) throw new Error("roles revealed early");
        if (v.me.next && (state.role[seat] !== "lookout" || !state.on[seat])) throw new Error("next event leaked");
    },
    after(state) {
        state.history.forEach((h) => { st.v++; st.how[h.how] = (st.how[h.how] || 0) + 1; st.days += h.days; });
        if (state.end) { st.over += state.end.role.length - state.on.filter(Boolean).length; const sm = state.end.role.indexOf("smuggler"); if (sm >= 0) { st.smugs++; if (state.end.stash[sm] >= 3) st.smug++; } }
    },
});
console.log(players + " players: " + JSON.stringify(st.how) + " avg days " + (st.days / st.v).toFixed(1) + ", overboard (last voyage) " + (st.over / games).toFixed(1) + (st.smugs ? ", smuggler got 3: " + st.smug + "/" + st.smugs : ""));
