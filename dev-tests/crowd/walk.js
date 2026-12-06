// one course with bots, printing the robot every second (debugging the walk)
const G = require("../../games/duels/games/crowd.js");
const { BOTS } = require("../../games/duels/bots.js");
const n = +process.argv[2] || 2, secs = +process.argv[3] || 30, flat = process.argv[4] === "flat";
let now = 0; const q = [];
const rng = (() => { let a = 5; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; })();
const ctx = { rng, now: () => now, later: (ms, f) => q.push({ t: now + ms, f }) };
const s = G.init({ rng, ctx, players: n });
if (flat) s.course.boxes = [[-5, 100, 0]];
const mem = Array.from({ length: n }, () => ({})), due = mem.map(() => 0);
let lastP = -1;
while (now < secs * 1000 + 3500) {
    q.sort((a, b) => a.t - b.t); const nx = q.shift(); if (!nx) break;
    for (let seat = 0; seat < n; seat++) { if (due[seat] > nx.t) continue; now = Math.max(now, due[seat]); const v = G.view(s, seat); const r = BOTS.crowd(v, { seat, n, rng, level: "hard", mem: mem[seat], now: () => now }); due[seat] = now + (r ? r.wait : 100); if (r) G.move(s, seat, r.move, ctx); }
    now = nx.t; nx.f(now);
    const sec = Math.floor(now / 1000);
    if (sec !== lastP && s.phase === "play") { lastP = sec; const p = s.bot.p; console.log(sec, "hip", p[0].map((x) => x.toFixed(2)).join(","), "neck", p[1].map((x) => x.toFixed(2)).join(","), "feet", p[3][0].toFixed(2), p[5][0].toFixed(2), "on", s.bot.on.map(Number).join(""), "falls", s.falls, s.fallAt !== null ? "FALLEN" : ""); }
}
if (process.argv[5]) console.log(JSON.stringify(s.bot), s.input, s.part, s.level, JSON.stringify(s.course.boxes.filter((b) => b[1] > s.bot.p[0][0] - 2 && b[0] < s.bot.p[0][0] + 2)));
