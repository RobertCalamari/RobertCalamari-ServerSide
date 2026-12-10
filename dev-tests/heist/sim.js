// Heist Crew: full bot games, a leak check (nobody sees guards or cameras before the route plays out, and each phone
// sees only its own notes), and how often heists succeed. node dev-tests/heist/sim.js [games] [players]
const { play } = require("../simkit");
const games = +process.argv[2] || 40, players = +process.argv[3] || 4;
const st = { heists: 0, made: 0, loot: 0, alarm: 0, dawn: 0, door: 0, other: 0 };
for (const mole of [false, true]) {
    play("heist", {
        games, players, options: { mole },
        check(v, seat, s) {
            const pub = JSON.stringify({ ...v, me: null });
            if (v.phase === "plan" && (v.reveal || /"route"|"guards"|"cams"|"dirs"/.test(pub))) return "guards shown before the run";
            if (JSON.stringify(v.me.notes) !== JSON.stringify(s.notes[seat])) return "wrong notes";
            if (v.me.mole && seat !== s.mole) return "wrong mole";
        },
        after(s) { s.results.forEach((r) => { st.heists++; if (r.made) { st.made++; st.loot += r.pts; } else if (/alarm/.test(r.why)) st.alarm++; else if (/Time ran/.test(r.why)) st.dawn++; else if (/door/.test(r.why)) st.door++; else st.other++; }); },
    });
}
console.log(st.heists + " heists: " + st.made + " got out (avg $" + Math.round(st.loot / Math.max(1, st.made)) + "), " + st.alarm + " lockdowns, " + st.dawn + " dawn, " + st.door + " locked doors, " + st.other + " other");
