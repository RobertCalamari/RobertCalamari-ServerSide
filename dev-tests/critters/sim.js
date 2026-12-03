// Critter Island balance sim: plays whole games with the real bots (hard/easy) or simple scripted players.
// node sim.js species <n> [games]      species win rates (all hard bots), growth, peaks, day-7 leader
// node sim.js strats <n> [games] [list] strategy win rates (list: hard,easy,idle,farmer,random,upgrader)
// sim_before.js / traj_before.js / critters_before.js are the old rules and the review's sim, for before numbers
const G = require(process.env.CRIT || "../../games/duels/games/critters.js");
const { BOTS } = require("../../games/duels/bots.js");
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

function run(n, seed, strats) {
  const rng = mulberry(seed);
  let now = 0;
  const q = [];
  const ctx = { rng, now: () => now, later: (ms, f) => q.push({ t: now + ms, f, o: q.length }) };
  const st = G.init({ rng, ctx, players: n });
  const mem = strats.map(() => ({}));
  const pend = strats.map(() => null);
  const peak = { critters: 0, preds: 0, berries: 0, things: 0, colony: 0 };
  const S = { lost: {}, pops: [], half: null, buys: {}, calls: 0, spilled: 0, full: 0, dayMs: 0 };
  const bot = (s) => BOTS.critters(G.view(st, s), { seat: s, state: st, n, rng, level: strats[s] === "easy" ? "easy" : "hard", mem: mem[s] });
  const isBot = (s) => strats[s] === "hard" || strats[s] === "easy";
  const doMove = (s, p) => { const r = G.move(st, s, p, ctx); if (r && r.ok && p.act === "buy") S.buys[p.k] = (S.buys[p.k] || 0) + 1; if (r && r.ok && p.act === "call") S.calls++; return r; };
  const near = (s, lo, hi, k) => { const h = st.homes[s]; for (let i = 0; i < 80; i++) { const a = rng() * 6.283, r = lo + rng() * (hi - lo); const p = { x: Math.floor(h.x + Math.cos(a) * r) + 0.5, y: Math.floor(h.y + Math.sin(a) * r) + 0.5 }; if (k === "fence") { const b = st.bushes.filter((b) => !b.tree && Math.hypot(b.x - h.x, b.y - h.y) < 7).sort(() => rng() - 0.5).find((b) => G.penFor(st, b, s)); return b || null; } if (!G.canPlace(st, p, k, s)) return p; } return null; };
  function scripted(s) {
    const strat = strats[s];
    if (strat === "idle") return;
    for (let guard = 0; guard < 12; guard++) {
      const v = G.view(st, s);
      const opts = v.offers.concat(v.home).filter((k) => v.coins[s] >= v.prices[k] && v.stash[s] >= (v.shop[k].food || 0) && !(v.shop[k].once && v.owned[s].includes(k)));
      if (!opts.length) return;
      let k = null;
      if (strat === "farmer") k = opts.includes("seed") ? "seed" : null;
      if (strat === "random") k = opts[Math.floor(rng() * opts.length)];
      // u+tower etc: an upgrader that also buys that item once a day when it can
      const extra = strat.startsWith("u+") && strat.slice(2);
      if (extra && opts.includes(extra) && mem[s].x !== st.day && !(extra === "fire" && (st.fire[s] > 0 || v.stash[s] < v.pops[s] + 4 || v.forecast.room < 3))) { k = extra; mem[s].x = st.day; }
      if (!k && (strat === "upgrader" || extra)) k = v.forecast.room <= 4 && opts.includes("den") ? "den" : v.stash[s] >= v.pantries[s] - 5 && opts.includes("pantry") ? "pantry" : opts.includes("seed") ? "seed" : null;
      if (!k) return;
      const pl = v.shop[k].place;
      const p = pl ? near(s, 2.3, 6, k) : null;
      if (pl && !p) return;
      if (!doMove(s, { act: "buy", k, x: p && p.x, y: p && p.y }).ok) return;
    }
  }
  const counts = () => {
    peak.critters = Math.max(peak.critters, st.critters.length);
    peak.preds = Math.max(peak.preds, st.preds.length);
    peak.berries = Math.max(peak.berries, st.pickups.length);
    peak.things = Math.max(peak.things, st.items.length + st.bushes.length);
    for (let s = 0; s < n; s++) peak.colony = Math.max(peak.colony, st.critters.filter((c) => c.s === s).length);
  };
  let seen = "";
  function act() {
    const key = st.phase + st.day + ":" + (st.phase === "day" ? st.t : "");
    if (st.phase === "pick" || st.phase === "home") {
      let moved = false;
      for (let s = 0; s < n; s++) { const a = bot(s); if (a) { doMove(s, a.move); moved = true; } }
      return moved;
    }
    if (key === seen) return false;
    seen = key;
    if (st.phase === "build") {
      if (st.day === 7 && !S.half) S.half = st.critters.reduce((a, c) => (a[c.s]++, a), new Array(n).fill(0)).map((v, s) => (st.out[s] === null ? v * 1000 + st.stash[s] : -1));
      for (let s = 0; s < n; s++) {
        if (st.out[s] !== null) continue;
        if (isBot(s)) for (let g = 0; g < 12; g++) { const a = bot(s); if (!a) break; if (a.move.act === "ready") break; if (doMove(s, a.move).error) break; }
        else scripted(s);
      }
      for (let s = 0; s < n; s++) if (st.out[s] === null && st.phase === "build") G.move(st, s, { act: "ready" }, ctx);
      return true;
    }
    if (st.phase === "day") {
      counts();
      for (let s = 0; s < n; s++) {
        if (!isBot(s) || st.out[s] !== null) continue;
        if (!pend[s]) { const a = bot(s); if (a && a.move.act === "call") pend[s] = { at: st.t + Math.max(0, Math.round(((a.at || Date.now()) - Date.now()) / 500)), move: a.move }; }
        if (pend[s] && st.t >= pend[s].at) { doMove(s, pend[s].move); pend[s] = { at: Infinity }; }
      }
      return false;
    }
    if (st.phase === "night") {
      pend.fill(null);
      if (process.env.BUSHDBG) { const bs = st.bushes.filter((b) => !b.tree && b.ready <= st.day); console.log("day", st.day, "bushes", bs.length, "food left", bs.reduce((a, b) => a + b.food, 0), "critters", st.critters.length); }
      S.pops.push(st.critters.reduce((a, c) => (a[c.s]++, a), new Array(n).fill(0)));
      st.night.forEach((nt) => { S.spilled += nt.spilled; S.full += nt.full ? 1 : 0; S.stored = (S.stored || 0) + nt.stored; (S.byDay = S.byDay || [])[st.day] = ((S.byDay || [])[st.day] || 0) + (nt.lost.hunger || 0) + 1000 * (nt.lost.beast || 0); S.ate = (S.ate || 0) + nt.ate; S.born = (S.born || 0) + nt.born; for (const k in nt.lost) S.lost[k] = (S.lost[k] || 0) + nt.lost[k]; });
      for (let s = 0; s < n; s++) if (st.out[s] === null) G.move(st, s, { act: "ready" }, ctx);
      return true;
    }
    return false;
  }
  for (let guard = 0; guard < 400000 && st.phase !== "done"; guard++) {
    if (act()) continue;
    q.sort((a, b) => a.t - b.t || a.o - b.o);
    const e = q.shift();
    if (!e) break;
    if (st.phase === "day") S.dayMs += e.t - now;
    now = e.t;
    e.f();
  }
  return { res: G.result(st), st, S, peak };
}
module.exports = { run };

if (require.main === module) {
  const mode = process.argv[2] || "species";
  const n = +process.argv[3] || 4;
  const N = +process.argv[4] || 300;
  const list = (process.argv[5] || "hard,easy,idle,farmer,random,upgrader").split(",");
  const wins = {}, plays = {}, avg = [], mx = [], cnt = [], pk = { critters: [], preds: [], berries: [], things: [], colony: [] }, buys = {};
  const byDay = [], lost = {}, flow = { stored: 0, ate: 0, born: 0 };
  let days = 0, early = 0, halfOk = 0, halfN = 0, ties = 0, outs = 0, calls = 0, spilled = 0, full = 0, dayMs = 0;
  for (let g = 0; g < N; g++) {
    const strats = mode === "species" ? Array(n).fill("hard") : Array.from({ length: n }, (_, i) => list[(i + g) % list.length]);
    const { res, st, S, peak } = run(n, 1000 + g * 7, strats);
    days += st.day; if (st.day < 12) early++; dayMs += S.dayMs; calls += S.calls; spilled += S.spilled; full += S.full;
    const key = (s) => (mode === "species" ? st.picks[s] : strats[s]);
    for (let s = 0; s < n; s++) plays[key(s)] = (plays[key(s)] || 0) + 1;
    if (res.winner !== null) wins[key(res.winner)] = (wins[key(res.winner)] || 0) + 1; else ties++;
    if (S.half && res.winner !== null) { halfN++; if (S.half.indexOf(Math.max(...S.half)) === res.winner) halfOk++; }
    S.pops.forEach((p, d) => { avg[d] = (avg[d] || 0) + p.reduce((a, b) => a + b, 0) / n; mx[d] = (mx[d] || 0) + Math.max(...p); cnt[d] = (cnt[d] || 0) + 1; });
    for (const k in pk) pk[k].push(peak[k]);
    for (const k in S.buys) buys[k] = (buys[k] || 0) + S.buys[k];
    (S.byDay || []).forEach((v, d) => { byDay[d] = (byDay[d] || [0, 0]); byDay[d][0] += v % 1000; byDay[d][1] += Math.floor(v / 1000); });
    for (const k in S.lost) lost[k] = (lost[k] || 0) + S.lost[k];
    for (const k in flow) flow[k] += S[k] || 0;
    outs += st.out.filter((o) => o !== null).length;
  }
  const f = (x) => x.toFixed(1);
  console.log(mode, "n", n, "games", N, "avgDays", (days / N).toFixed(2), "early ends", early, "ties", ties, "outs/game", (outs / N).toFixed(2), "day sec/game", (dayMs / N / 1000).toFixed(0));
  console.log("win% (fair " + f(100 / n) + "):", Object.keys(plays).sort((a, b) => (wins[b] || 0) / plays[b] - (wins[a] || 0) / plays[a]).map((k) => k + " " + ((100 * (wins[k] || 0)) / plays[k]).toFixed(0)).join(", "));
  console.log("avg pop by night:", avg.map((v, d) => f(v / cnt[d])).join(" "));
  console.log("leader pop by night:", mx.map((v, d) => f(v / cnt[d])).join(" "));
  console.log("day-7 leader wins", ((100 * halfOk) / halfN).toFixed(0) + "%");
  const pc = (a) => { a.sort((x, y) => x - y); return "avg " + f(a.reduce((x, y) => x + y, 0) / a.length) + " p95 " + a[Math.floor(a.length * 0.95)] + " max " + a[a.length - 1]; };
  for (const k in pk) console.log("peak", k.padEnd(8), pc(pk[k]));
  const tb = Object.values(buys).reduce((a, b) => a + b, 0);
  console.log("buys %:", Object.entries(buys).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + " " + ((100 * v) / tb).toFixed(0)).join(", "));
  console.log("per game: lost", Object.entries(lost).map(([k, v]) => k + " " + f(v / N)).join(", "), "| stored", f(flow.stored / N), "ate", f(flow.ate / N), "born", f(flow.born / N));
  console.log("hunger/beast deaths by night:", byDay.map((v, d) => d + ":" + f(v[0] / N) + "/" + f(v[1] / N)).filter(Boolean).join(" "));
  console.log("calls/game", f(calls / N), "spilled berries/game", f(spilled / N), "den-full nights/game", f(full / N));
}
