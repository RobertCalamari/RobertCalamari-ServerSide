// Heist Crew: full bot games (crew bots flash danger, the thief bot dodges it), a leak check (the TV and thief never
// see guards or cameras before the replay; each crew phone sees only what it holds), and how often heists succeed.
// node dev-tests/heist/sim.js [games] [players]
const { play } = require("../simkit");
const games = +process.argv[2] || 40, players = +process.argv[3] || 4;
const st = { heists: 0, made: 0, loot: 0, alarm: 0, dawn: 0 };
for (const pace of [0, 12]) {
    play("heist", {
        games, players, options: { pace },
        check(v, seat, s) {
            if (v.phase === "heist" || v.phase === "brief") {
                if (v.reveal || /"route"/.test(JSON.stringify({ ...v, me: null }))) return "guards shown outside the replay";
                const held = s.hold[seat].length, got = v.me.guards.length + v.me.cams.length;
                if (got !== held) return "phone shows " + got + " items, holds " + held;
                if (v.me.thief && got) return "thief holds schedules";
            }
        },
        after(s) { s.results.forEach((r) => { st.heists++; if (r.made) { st.made++; st.loot += r.pts; } else if (/alarm/.test(r.why)) st.alarm++; else if (/sun/.test(r.why)) st.dawn++; }); },
    });
}
console.log(st.heists + " heists: " + st.made + " got out (avg $" + Math.round(st.loot / Math.max(1, st.made)) + "), " + st.alarm + " lockdowns, " + st.dawn + " caught at dawn");
