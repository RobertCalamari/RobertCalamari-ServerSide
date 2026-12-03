// Bot sim for Totally Real Vending Simulator: the real game module and the real bot, on a fake clock.
// node dev-tests/cardshop/sim.js [games]   (CFG='{"cash":200}' overrides the game's numbers)
const G = require("../../games/duels/games/cardshop");
const { BOTS } = require("../../games/duels/bots");
Object.assign(G.CFG, JSON.parse(process.env.CFG || "{}"));
const bot = BOTS.cardshop;
const N = Number(process.argv[2] || 300);
function mulberry32(a) { return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function run(seed, styles, levels) {
  const rng = mulberry32(seed), br = mulberry32(seed * 7 + 3);
  let now = 1e12, seq = 0;
  let timers = [];
  const ctx = { rng, now: () => now, later: (ms, fn) => timers.push({ t: now + ms, fn, q: seq++ }), host: true };
  const n = styles.length;
  const st = G.init({ rng, ctx, players: n, options: {} });
  const ks = styles.map((style, s) => ({ game: "cardshop", state: st, seat: s, n, rng: br, now: () => now, level: (levels && levels[s]) || "hard", mem: {}, style }));
  const pend = new Array(n).fill(null);
  const t0 = now;
  const acts = new Array(n).fill(0), errs = {};
  const prepT = [];
  let prepStart = now, guard = 0;
  const wall = Date.now();
  while (!G.result(st) && guard++ < 200000 && Date.now() - wall < 3000) {
    for (let s = 0; s < n; s++) if (!pend[s]) {
      const a = bot(null, ks[s]);
      if (a) pend[s] = { t: a.at ? Math.max(now, a.at) : now + (a.wait || 600), list: a.moves || [a.move] };
    }
    let best = Infinity, who = -1;
    pend.forEach((p, s) => p && p.t < best && ((best = p.t), (who = s)));
    timers.sort((a, b) => a.t - b.t || a.q - b.q);
    if (timers.length && timers[0].t <= best) { const tm = timers.shift(); now = Math.max(now, tm.t); tm.fn(); continue; }
    if (who < 0) break;
    now = Math.max(now, best);
    const p = pend[who]; pend[who] = null;
    const ph = st.phase;
    for (const m of p.list) { const res = G.move(st, who, m, { ...ctx, host: false }); if (res && !res.error) { acts[who]++; break; } errs[res.error] = (errs[res.error] || 0) + 1; }
    if (ph === "prep" && st.phase === "rush") { prepT.push(now - prepStart); }
    if (ph === "night" && st.phase === "prep") prepStart = now;
  }
  const res = G.result(st);
  if (!res) console.log("  stuck game: seed", seed, styles.map((x) => JSON.stringify(x)).join(" "), st.phase, st.day, JSON.stringify(errs).slice(0, 200));
  return { st, res, ms: now - t0, acts, errs, prepT };
}

const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 + "%" : "-");
function table(label, games, n, mk, opts = {}) {
  const wins = {}, seen = {}, worthSum = {};
  let bestPull = 0, half2 = 0, half3 = 0, len = 0, lenH = 0, offers = 0, sold = 0, wanted = 0, fish = 0, hag = 0, cw = 0, dealer = 0, errs = {}, end = 0, walked = 0;
  for (let g = 0; g < games; g++) {
    const styles = mk(g);
    const names = styles.map((x) => x.name || "std");
    const r = run(1000 + g * 31 + n * 7, styles.map((x) => x.style || {}), styles.map((x) => x.level));
    const { st, res } = r;
    const w = st.worthHist.map((h) => h[h.length - 1]);
    const win = w.indexOf(Math.max(...w));
    names.forEach((nm, s) => { seen[nm] = (seen[nm] || 0) + 1; worthSum[nm] = (worthSum[nm] || 0) + w[s]; });
    wins[names[win]] = (wins[names[win]] || 0) + 1;
    const luck = st.stats.map((x) => (x.spent ? x.pulled / x.spent : 0));
    if (luck.indexOf(Math.max(...luck)) === win) bestPull++;
    const at = (d) => st.worthHist.map((h) => h[d]);
    const lead2 = at(2), lead3 = at(3);
    if (lead2.indexOf(Math.max(...lead2)) === win) half2++;
    if (lead3.indexOf(Math.max(...lead3)) === win) half3++;
    len += r.ms;
    // a person: about 3s a prep action instead of the bot's ~1.3, the rush is a fixed 45s
    lenH += r.prepT.reduce((t, x) => t + x * 2.2, 0) + G.CFG.days * (G.CFG.ms.rush + 15000);
    st.stats.forEach((x) => { sold += x.sold; wanted += x.wanted; fish += x.fish; hag += x.counters; cw += x.cwin; dealer += x.dealer; });
    offers += st.stats.reduce((t, x) => t + x.counters, 0);
    end += w.reduce((a, b) => a + b, 0) / n;
    walked += st.missed || 0;
    Object.entries(r.errs).forEach(([e, c]) => (errs[e] = (errs[e] || 0) + c));
  }
  console.log("\n== " + label + " (" + n + " players, " + games + " games)");
  Object.keys(seen).forEach((nm) => console.log("  " + nm.padEnd(12) + " win " + pct(wins[nm] || 0, games).padStart(6) + "  (fair share " + pct(seen[nm] / n, games) + ")  avg worth $" + Math.round(worthSum[nm] / seen[nm])));
  if (opts.luck) console.log("  best puller wins " + pct(bestPull, games) + " (1 in " + n + " = " + pct(1, n) + ")");
  if (opts.luck) console.log("  leader after day 2 wins " + pct(half2, games) + ", after day 3 " + pct(half3, games));
  if (opts.luck) console.log("  sim clock " + Math.round(len / games / 60000 * 10) / 10 + " min, a person ~" + Math.round(lenH / games / 60000 * 10) / 10 + " min; avg final worth $" + Math.round(end / games) + "; per player per game: " + (sold / games / n).toFixed(1) + " sold, " + (wanted / games / n).toFixed(1) + " requests, " + (hag / games / n).toFixed(1) + " counters (" + pct(cw, hag) + " won), fish " + (fish / games / n).toFixed(2) + ", dealer $" + Math.round(dealer / games / n) + ", customers who found nothing " + (walked / games).toFixed(1) + "/game");
  if (Object.keys(errs).length) console.log("  move errors", JSON.stringify(errs));
}

const same = (n, extra = {}) => () => Array.from({ length: n }, () => ({ name: "std", ...extra }));
const mix = (list) => (g) => { const a = list.slice(); const k = g % a.length; return a.slice(k).concat(a.slice(0, k)); };
const S = {
  std: { name: "std" },
  pricey: { name: "ripPricey", style: { buy: "pricey" } },
  cheap: { name: "ripCheap", style: { buy: "cheap" } },
  max: { name: "max3aDay", style: { packs: [3, 3, 3, 3, 3] } },
  few: { name: "few", style: { packs: [2, 1, 1, 1, 0] } },
  hoard: { name: "hoard", style: { packs: [3, 3, 3, 3, 3], tier: "steep", floor: 9, haggle: 0, wanted: false } },
  noHag: { name: "noHaggle", style: { haggle: 0, floor: 0.6 } },
  lastSteep: { name: "steepLastDay", style: { last: "high" } },
  fair: { name: "allFair", style: { tier: "fair" } },
  high: { name: "allHigh", style: { tier: "high" } },
  steep: { name: "allSteep", style: { tier: "steep" } },
  noWant: { name: "noWanted", style: { wanted: false } },
  easy: { name: "easyBot", level: "easy" },
};
module.exports = { run };
const which = process.env.ONLY;
const games = N;
if (!which || which === "luck") for (const n of [2, 4, 6]) table("identical hard bots", games, n, same(n), { luck: true });
if (!which || which === "strat") {
  table("pack choice", games, 4, mix([S.std, S.pricey, S.cheap, S.std]));
  table("how many packs", games, 4, mix([S.std, S.max, S.few, S.hoard]));
  table("haggling", games, 4, mix([S.std, S.noHag, S.std, S.noHag]));
  table("price tiers", games, 4, mix([S.std, S.fair, S.high, S.steep]));
  table("steep on the last day too", games, 4, mix([S.std, S.lastSteep, S.std, S.lastSteep]));
  table("wanted board", games, 4, mix([S.std, S.noWant, S.std, S.noWant]));
  table("easy vs hard", games, 4, mix([S.std, S.easy, S.std, S.easy]));
}
