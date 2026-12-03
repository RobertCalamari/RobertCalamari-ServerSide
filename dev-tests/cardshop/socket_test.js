// full games over sockets on CS_PORT (default 4024): scripted phones, a TV, then the server's own bots
const { io } = require("socket.io-client");
const URL = "http://localhost:" + (process.env.CS_PORT || 4024) + "/duels";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const call = (s, ev, d) => new Promise((r) => s.emit(ev, d, r));
let fails = 0;
const check = (l, ok, x = "") => { console.log((ok ? "PASS " : "FAIL ") + l + (x ? "  " + x : "")); if (!ok) fails++; };
const open = async () => {
  const s = io(URL, { transports: ["websocket"], forceNew: true });
  await new Promise((r) => s.on("connect", r));
  s.on("room", (v) => { s.last = v.lite && s.last ? { ...s.last, ...v } : v; if (s.onUpdate) s.onUpdate(s.last); });
  return s;
};
const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (fn()) return true; } catch (e) {} await wait(50); } return false; };
const mv = (p, d) => call(p, "duel:move", d);
async function room(n) {
  const ps = [await open()];
  const c = await call(ps[0], "duel:create", { name: "P0", group: true });
  for (let i = 1; i < n; i++) { const s = await open(); await call(s, "duel:join", { code: c.code, name: "P" + i, group: true }); ps.push(s); }
  const tv = await open(); await call(tv, "duel:tv", { code: c.code });
  await wait(200);
  return { ps, tv };
}
const errs = {};
function autoplay(p, i, stats) {
  let busy = false;
  p.tried = new Set();
  const act = async () => {
    const m = p.last && p.last.match;
    if (busy || !m || !m.view || m.result || m.game !== "cardshop") return;
    const v = m.view, me = v.me;
    let move = null;
    if (v.phase === "prep" && !v.ready[m.me]) {
      const can = me.can.findIndex((x, j) => x && !p.tried.has(v.wanted[j].id));
      const sealed = me.packs.findIndex((x) => x > 0);
      const empty = v.tables[m.me].findIndex((d) => !d);
      const spare = me.own.filter(([k, n]) => n - v.tables[m.me].filter((d) => d && d.k === k).length > 0);
      if (me.fish && !me.fish.done) { await wait(3200); move = { act: "fish", progress: i % 2 ? 1 : 0.4 }; stats.fished++; }
      else if (me.canFish && i === 0) move = { act: "fish", start: true };
      else if (sealed >= 0) move = { act: "rip", p: sealed };
      else if (can >= 0) { move = { act: "wanted", id: v.wanted[can].id }; p.tried.add(move.id); }
      else if (me.bought < (i === 0 ? 3 : 1) && v.stock.some((x) => x.q && x.price <= me.cash)) move = { act: "buy", p: v.stock.find((x) => x.q && x.price <= me.cash).p };
      else if (empty >= 0 && spare.length) move = { act: "slot", i: empty, k: spare[0][0], tier: ["fair", "high", "steep"][i % 3] };
      else move = { act: "ready" };
    } else if (v.phase === "rush" && me.offer) {
      const o = me.offer;
      move = o.opts.length && o.rounds === 0 && i !== 2 ? { act: "counter", id: o.id, c: o.opts[0].id } : { act: i === 2 && o.cash < o.m * 0.5 ? "no" : "deal", id: o.id };
      stats.offers++;
    } else if (v.phase === "night" && !v.ready[m.me]) move = { act: "ready" };
    if (!move) return;
    busy = true;
    const res = await mv(p, move);
    busy = false;
    if (res && res.error) errs[res.error] = (errs[res.error] || 0) + 1;
    setTimeout(act, res && res.error ? 400 : 20);
  };
  p.onUpdate = () => setTimeout(act, 20);
  act();
}
(async () => {
  const { ps, tv } = await room(3);
  ps[0].emit("duel:start", { game: "cardshop", options: { timer: false } });
  check("started", await until(() => ps.every((p) => p.last.match && p.last.match.game === "cardshop"), 8000));
  const v0 = ps[0].last.match.view;
  check("phones see only their own hand", !!v0.me && !("own" in (tv.last.match.tv || {})) && v0.tables.length === 3);
  check("4 table spots, 4 packs on sale, a Wanted board", v0.tables[0].length === 4 && v0.stock.length === 4 && v0.wanted.length >= 3);
  check("TV has no player's private view", !tv.last.match.tv.me);
  const bad = await mv(ps[1], { act: "buy", p: 99 });
  check("bad pack refused", !!bad.error);
  const fishEarly = await mv(ps[1], { act: "fish", start: true });
  check("can't fish with cash", /afford/.test(fishEarly.error || ""), fishEarly.error);
  const stats = { offers: 0, fished: 0 };
  let sawRush = false, sawWalk = false, worthOk = true;
  tv.onUpdate = (r) => { const t = r.match && r.match.tv; if (!t) return; if (t.phase === "rush") sawRush = true; if (t.walk && t.walk.length) sawWalk = true; if (t.worth.some((w) => !(w >= 0))) worthOk = false; };
  ps.forEach((p, i) => autoplay(p, i, stats));
  const done = await until(() => ps[0].last.match.result, 12 * 60000);
  check("5-day game finished", done, JSON.stringify(ps[0].last.match.result));
  const t = tv.last.match.tv;
  check("TV saw the floor and walkers", sawRush && sawWalk);
  check("scores always numbers", worthOk);
  check("customers made offers that got answered", stats.offers > 5, "offers " + stats.offers);
  check("worth history has every day", t.worthHist.every((h) => h.length === 6), JSON.stringify(t.worthHist.map((h) => h.length)));
  check("end stats shown", !!t.stats && t.stats.length === 3);
  console.log("    scores", t.worth, "move errors", JSON.stringify(errs), "fish tries", stats.fished);
  [...ps, tv].forEach((p) => p.disconnect());

  const b = await room(1);
  for (const level of ["hard", "easy", "hard"]) b.ps[0].emit("duel:addbot", { level });
  await wait(300);
  b.ps[0].emit("duel:start", { game: "cardshop", options: { timer: true } });
  await until(() => b.ps[0].last.match && b.ps[0].last.match.game === "cardshop", 5000);
  check("server bots: 4 seats", b.ps[0].last.match.view.tables.length === 4);
  autoplay(b.ps[0], 1, stats);
  const d2 = await until(() => b.ps[0].last.match.result, 15 * 60000);
  const tb = b.tv.last.match.tv;
  check("timed game with 3 bots finishes", d2, JSON.stringify(b.ps[0].last.match.result));
  check("bots sold cards and filled requests", tb.stats && tb.stats.slice(1).every((x) => x.sold > 0) && tb.stats.slice(1).some((x) => x.wanted > 0), JSON.stringify(tb.stats && tb.stats.map((x) => [x.sold, x.wanted, x.cwin])));
  [...b.ps, b.tv].forEach((p) => p.disconnect());
  console.log(fails ? fails + " FAILED" : "ALL PASS");
  process.exit(fails ? 1 : 0);
})();
