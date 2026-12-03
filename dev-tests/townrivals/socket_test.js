// Town Rivals over sockets against a running server (TR_PORT, default 4022): secrets, bad moves, a lot fight,
// undo, the timer, full games at 2, 4 and 6 with scripted players, and a room of server bots.
// PORT=4022 node index.js   then   node dev-tests/townrivals/socket_test.js
const { io } = require("socket.io-client");
const URL = "http://localhost:" + (process.env.TR_PORT || 4022) + "/duels";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const call = (s, ev, d) => new Promise((r) => s.emit(ev, d, r));
let fails = 0;
const check = (l, ok, x = "") => { console.log((ok ? "PASS " : "FAIL ") + l + (x ? "  " + x : "")); if (!ok) fails++; };
const leaks = { n: 0, seen: 0 };
const open = async () => {
  const s = io(URL, { transports: ["websocket"], forceNew: true });
  await new Promise((r) => s.on("connect", r));
  s.last = null;
  s.on("room", (v) => {
    s.last = v.lite && s.last ? { ...s.last, ...v } : v;
    const m = s.last.match;
    if (m && m.game === "townrivals") {
      const x = m.view || m.tv;
      if (x) { leaks.seen++; if (x.picks || (m.tv && (m.tv.pick || m.tv.gains)) || (x.reveal && x.phase === "plan" && x.reveal.picks)) leaks.n++; }
    }
    if (s.onUpdate) s.onUpdate(s.last);
  });
  return s;
};
const until = async (fn, ms = 60000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (fn()) return true; } catch (e) {} await wait(40); } return false; };
async function room(n) {
  const ps = [await open()];
  const c = await call(ps[0], "duel:create", { name: "P0", group: true });
  for (let i = 1; i < n; i++) { const s = await open(); await call(s, "duel:join", { code: c.code, name: "P" + i, group: true }); ps.push(s); }
  const tv = await open(); await call(tv, "duel:tv", { code: c.code });
  await wait(200);
  return { ps, tv };
}
const mv = (p, d) => call(p, "duel:move", d);
const V = (p) => p.last.match.view;
const close = (list) => list.forEach((p) => p.disconnect());
// a scripted player: best lot for a rotating building from its own view's hints
function autoplay(p, style) {
  let busy = false;
  const act = async () => {
    const m = p.last && p.last.match;
    if (busy || !m || !m.view || m.result || m.game !== "townrivals") return;
    const v = m.view;
    if (v.phase !== "plan" || v.pick || v.over) return;
    const me = m.me;
    const ks = ["house", "park", "shop", "factory", "tower"].filter((t) => v.kinds[t].cost <= v.coins[me]);
    const t = ks[(v.round + style) % ks.length];
    let best = -1;
    v.gains[t].forEach((g, i) => g && (best < 0 || g[0] > v.gains[t][best][0]) && (best = i));
    busy = true;
    const res = await mv(p, { act: "build", t, cell: best, bid: style % 2 ? Math.min(1, v.coins[me] - v.kinds[t].cost) : 0 });
    busy = false;
    if (res && res.error) p.errors = (p.errors || 0) + 1;
  };
  p.onUpdate = () => setTimeout(act, 5);
  act();
}

async function rulesTest() {
  const { ps, tv } = await room(3);
  ps[0].emit("duel:start", { game: "townrivals", options: { timer: false, rounds: 6 } });
  await until(() => ps.every((p) => p.last.match && p.last.match.view));
  const v = V(ps[0]);
  check("starts: 6 rounds, 3 coins each, plan phase, no deadline", v.rounds === 6 && v.coins.every((c) => c === 3) && v.phase === "plan" && !v.deadline && v.round === 1, JSON.stringify({ r: v.rounds, c: v.coins }));
  check("map has the square and players+1 star lots", v.cells.filter((x) => x && x.t === "square").length === 1 && v.star.filter(Boolean).length === 4);
  const T = tv.last.match.tv;
  check("TV has no picks or hints", T && !T.gains && T.pick === undefined && T.locked.length === 3);
  const open = v.cells.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
  const sq = v.cells.findIndex((x) => x && x.t === "square");
  const bad = [
    [{ act: "build", t: "castle", cell: open[0], bid: 0 }, "unknown building"],
    [{ act: "build", t: "toString", cell: open[0], bid: 0 }, "prototype key"],
    [{ act: "build", t: "house", cell: sq, bid: 0 }, "taken lot"],
    [{ act: "build", t: "house", cell: 9999, bid: 0 }, "off the map"],
    [{ act: "build", t: "house", cell: 1.5, bid: 0 }, "not a whole lot"],
    [{ act: "build", t: "house", cell: open[0], bid: -1 }, "negative bid"],
    [{ act: "build", t: "house", cell: open[0], bid: 3 }, "bid over budget"],
    [{ act: "build", t: "tower", cell: open[0], bid: 0 }, "can't afford"],
    [{ act: "dance" }, "bad act"],
    [null, "no payload"],
  ];
  for (const [p, l] of bad) { const r = await mv(ps[0], p); check("rejects " + l, r && r.error, r && r.error); }
  // a fight: P0 and P1 on the same lot, P1 bids more
  const lot = open[Math.floor(open.length / 2)];
  await mv(ps[0], { act: "build", t: "house", cell: lot, bid: 1 });
  await until(() => V(ps[0]).pick);
  check("my pick shows only to me", V(ps[0]).pick && V(ps[0]).pick.cell === lot && !V(ps[1]).pick && V(ps[1]).locked[0]);
  await mv(ps[0], { act: "undo" });
  await until(() => !V(ps[0]).pick);
  check("undo clears the pick", !V(ps[0]).pick && !V(ps[1]).locked[0]);
  await mv(ps[0], { act: "build", t: "house", cell: lot, bid: 1 });
  await mv(ps[1], { act: "build", t: "house", cell: lot, bid: 2 });
  const lot2 = open.find((i) => i !== lot);
  await mv(ps[2], { act: "skip" });
  await until(() => V(ps[0]).phase === "reveal");
  const r = V(ps[0]).reveal;
  const after = V(ps[0]);
  check("reveal once everyone's in", after.phase === "reveal" && r.round === 1);
  check("top bid builds and pays cost + bid", after.cells[lot] && after.cells[lot].o === 1 && after.cells[lot].t === "house" && r.fights.length === 1 && r.fights[0].w === 1);
  check("loser pays nothing and gets 2, skipper keeps coins, everyone earns 2", after.coins[0] === 3 + 2 + 2 && after.coins[1] === 3 - 3 + 2 && after.coins[2] === 3 + 2, JSON.stringify(after.coins));
  check("reveal lists the skipper and score changes", r.skipped.includes(2) && r.delta.length === 3 && r.builds.length === 1 && r.builds[0].gain.length === 3);
  check("moves wait during the reveal", (await mv(ps[0], { act: "build", t: "house", cell: lot2, bid: 0 })).error);
  await until(() => V(ps[0]).phase === "plan" && V(ps[0]).round === 2, 15000);
  check("next round starts by itself", V(ps[0]).round === 2 && V(ps[0]).phase === "plan");
  close([...ps, tv]);
}

async function full(n, label, options) {
  const { ps, tv } = await room(n);
  ps[0].emit("duel:start", { game: "townrivals", options });
  await until(() => ps.every((p) => p.last.match && p.last.match.view));
  let neg = false, tvReveals = 0, last = 0;
  tv.onUpdate = (rm) => {
    const t = rm.match && rm.match.tv;
    if (!t) return;
    if (t.coins.some((c) => c < 0)) neg = true;
    if (t.phase === "reveal" && t.round !== last) { last = t.round; tvReveals++; }
  };
  ps.forEach((p, i) => autoplay(p, i));
  const done = await until(() => ps[0].last.match.result && tv.last.match.result, 10 * 60000);
  const res = ps[0].last.match.result;
  const t = tv.last.match.tv;
  check(label + ": finished", done, JSON.stringify(res));
  if (done) {
    check(label + ": places for everyone", res.places.length === n && res.places.includes(1));
    check(label + ": every round revealed on the TV, final count shown", tvReveals === t.rounds && t.over && t.phase === "over" && t.districts.length === n, tvReveals + "/" + t.rounds);
    check(label + ": winner has the top score", t.scores[res.places.indexOf(1)].total === Math.max(...t.scores.map((x) => x.total)));
    check(label + ": coins never negative, no refused moves", !neg && ps.every((p) => !p.errors), ps.map((p) => p.errors || 0).join(","));
  }
  close([...ps, tv]);
}

async function timerTest() {
  const { ps, tv } = await room(2);
  ps[0].emit("duel:start", { game: "townrivals", options: { rounds: 6 } });
  await until(() => ps.every((p) => p.last.match && p.last.match.view));
  const v = V(ps[0]);
  check("timer on: a 45 s deadline", v.deadline && Math.abs(v.deadline - Date.now() - 45000) < 3000);
  const i = v.cells.findIndex((x) => !x);
  await mv(ps[0], { act: "build", t: "house", cell: i, bid: 0 });
  const ok = await until(() => V(ps[0]).phase === "reveal", 50000);
  const r = V(ps[0]).reveal;
  check("time's up: the round resolves without the slow player", ok && r.skipped.includes(1) && r.builds.length === 1);
  close([...ps, tv]);
}

async function botTest() {
  const host = await open();
  const c = await call(host, "duel:create", { name: "Host", group: true });
  for (const level of ["hard", "easy", "hard", "easy", "hard"]) { host.emit("duel:addbot", { level }); await wait(100); }
  const tv = await open(); await call(tv, "duel:tv", { code: c.code });
  host.emit("duel:start", { game: "townrivals", options: { timer: false, rounds: 6 } });
  await until(() => host.last.match && host.last.match.view);
  check("6 seats with 5 bots", host.last.match.view.coins.length === 6);
  autoplay(host, 0);
  const done = await until(() => host.last.match.result, 6 * 60000);
  const res = host.last.match.result;
  check("bots finish a 6-player game", done && res.places.length === 6, JSON.stringify(res));
  close([host, tv]);
}

(async () => {
  const t0 = Date.now();
  await rulesTest();
  await full(2, "2p", { timer: false, rounds: 6 });
  await full(4, "4p", { timer: false });
  await full(6, "6p", { timer: false, rounds: 8 });
  await timerTest();
  await botTest();
  check("no secrets in any update", leaks.n === 0, leaks.seen + " updates checked");
  console.log((fails ? fails + " FAILED" : "ALL PASS") + " in " + Math.round((Date.now() - t0) / 1000) + "s");
  process.exit(fails ? 1 : 0);
})();
