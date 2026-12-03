// Ripple Market over sockets (own server: PORT=4023 node index.js). One scripted bell checked to the dollar, rule errors,
// full games for 2, 4 and 8 players and with the server's bots, and a leak check on every update: nobody (and no TV)
// ever sees someone else's orders, moves or insider tips, or a headline before its round.
const { io } = require("socket.io-client");
const URL = "http://localhost:" + (process.env.RL_PORT || 4023) + "/duels";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const call = (s, ev, d) => new Promise((r) => s.emit(ev, d, r));
let fails = 0;
const check = (l, ok, x = "") => { console.log((ok ? "PASS " : "FAIL ") + l + (x ? "  " + x : "")); if (!ok) fails++; };
const BAD = ["order", "play", "tips", "val", "used", "news"];
let leaks = 0, updates = 0;
const leakWhere = [];
// public part of a view or the TV: only the hint of this round's headline, nothing pending, nothing private
function pubOk(v, label) {
  const bad = Object.keys(v).filter((k) => BAD.includes(k) && k !== "news");
  if (bad.length) return leakWhere.push(label + " has " + bad), false;
  if (v.news && v.news.eff.some((e) => "v" in e)) return leakWhere.push(label + " news has its exact move"), false;
  if (v.phase !== "done" && v.moments) return leakWhere.push(label + " moments early"), false;
  if (v.last && v.last.plays.some((p) => p.type === "insider" && ("text" in p || p.co !== null))) return leakWhere.push(label + " insider tip shown"), false;
  return true;
}
const open = async () => {
  const s = io(URL, { transports: ["websocket"], forceNew: true });
  await new Promise((r) => s.on("connect", r));
  s.last = null;
  s.log = [];
  s.on("room", (v) => {
    s.last = v.lite && s.last ? { ...s.last, ...v } : v;
    const m = s.last.match;
    if (!m || m.game !== "ripple") return;
    updates++;
    const x = m.view || m.tv;
    if (!x) return;
    const { me, ...pub } = x;
    if (!pubOk(pub, m.view ? "seat " + m.me : "tv")) leaks++;
    if (m.tv && me) { leaks++; leakWhere.push("tv has me"); }
    if (me && Object.keys(me).some((k) => !["order", "play", "tips"].includes(k))) { leaks++; leakWhere.push("me has extra keys"); }
    s.log.push({ round: x.round, phase: x.phase, seat: m.view ? m.me : -1, json: JSON.stringify(x) });
  });
  return s;
};
const until = async (fn, ms = 60000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (fn()) return true; } catch (e) { } await wait(40); } return false; };
async function room(n) {
  const ps = [await open()];
  const c = await call(ps[0], "duel:create", { name: "P0", group: true });
  for (let i = 1; i < n; i++) { const s = await open(); await call(s, "duel:join", { code: c.code, name: "P" + i, group: true }); ps.push(s); }
  const tv = await open();
  await call(tv, "duel:tv", { code: c.code });
  await wait(200);
  return { ps, tv };
}
const mv = (p, d) => call(p, "duel:move", d);
const V = (p) => p.last.match.view;
const seatOf = (p) => p.last.match.me;
// after a game: no headline text reached anyone before its round, except the one seat whose insider tip it was
function headlineLeaks(socks, tv) {
  const t = tv.last.match.tv;
  const plays = {};
  tv.log.forEach((l) => { const x = JSON.parse(l.json); if (x.last) x.last.plays.forEach((p) => p.type === "insider" && (plays[x.last.round + 1] = (plays[x.last.round + 1] || new Set()).add(p.seat))); });
  let bad = 0;
  t.newsLog.forEach((nws, k) => {
    const r = k + 1;
    if (t.newsLog.slice(0, k).some((x) => x.text === nws.text)) return;
    [...socks, tv].forEach((s) => s.log.forEach((l) => {
      if (l.round >= r || !l.json.includes(JSON.stringify(nws.text))) return;
      const ok = l.seat >= 0 && plays[r] && plays[r].has(l.seat) && l.round === r - 1;
      if (!ok) { bad++; if (bad < 4) console.log("   leak: round " + r + " headline seen by seat " + l.seat + " in round " + l.round + " " + l.phase); }
    }));
  });
  return bad;
}

async function scripted() {
  const { ps, tv } = await room(3);
  ps[0].emit("duel:start", { game: "ripple" });
  await until(() => ps.every((p) => p.last.match && p.last.match.game === "ripple"));
  const [A, B, C] = ps.slice().sort((x, y) => seatOf(x) - seatOf(y));
  let v = V(A);
  check("3p: start $1,000 each, 4 companies at $40-120, all moves, 10 rounds", v.cash.every((c) => c === 1000) && v.companies.length === 4 && v.price.every((p) => p >= 40 && p <= 120) && v.left.every((l) => l.length === 4) && v.rounds === 10);
  check("3p: the headline shows its size, not its exact move", v.news && v.news.eff.every((e) => (e.dir === 1 || e.dir === -1) && typeof e.big === "boolean" && !("v" in e)));
  const err = async (p, d, re, label) => { const r = await mv(p, d); check(label, r && r.error && re.test(r.error), r && r.error); };
  await err(A, { act: "order", co: 0, qty: 4 }, /up to 3/, "error: more than 3 in a round");
  await err(A, { act: "order", co: 4, qty: 1 }, /up to 3/, "error: no such company");
  await err(A, { act: "order", co: 0, qty: 1.5 }, /up to 3/, "error: half a share");
  await err(A, { act: "play", type: "deal" }, /company/, "error: a deal needs a company");
  await err(A, { act: "play", type: "nuke", co: 0 }, /Pick a move/, "error: unknown move");
  await err(A, { act: "hack" }, /Bad move/, "error: unknown act");
  const p0 = v.price[0], p1 = v.price[1];
  await mv(A, { act: "order", co: 0, qty: 3 });
  await mv(A, { act: "play", type: "deal", co: 0 });
  await mv(B, { act: "order", co: 0, qty: 2 });
  await mv(B, { act: "play", type: "insider" });
  check("insider: read right away, by its owner only", V(B).me.tips.length === 1 && V(B).me.tips[0].round === 2 && V(A).me.tips.length === 0 && V(B).left[seatOf(B)].includes("insider"));
  await err(B, { act: "play", type: null }, /already read/, "error: an insider tip can't be taken back");
  await mv(C, { act: "order", co: 1, qty: -1 });
  await mv(C, { act: "play", type: "audit", co: 0 });
  await wait(150);
  check("pending orders and moves stay on their own phone", V(A).me.order[0] === 3 && V(B).me.order[0] === 2 && V(B).me.play.type === "insider" && V(C).me.order[0] === 0 && V(C).me.order[1] === -1 && !tv.last.match.tv.me);
  check("nobody's worth or cash moves before the bell", V(C).cash.every((c) => c === 1000));
  await mv(A, { act: "ready" });
  await err(A, { act: "order", co: 2, qty: 1 }, /ready/, "error: orders locked once you're ready");
  const r1 = await mv(A, { act: "ready", on: false });
  check("un-ready to change orders", r1 && r1.ok && !V(A).ready[seatOf(A)]);
  for (const p of [A, B, C]) await mv(p, { act: "ready" });
  await until(() => V(A).phase === "bell");
  v = V(A);
  const L = v.last;
  const sa = seatOf(A), sb = seatOf(B), sc = seatOf(C);
  const imp = v.rules.impact;
  const clear0 = Math.round(p0 * (1 + imp * 5)), clear1 = Math.round(p1 * (1 - imp));
  check("bell: everyone trades at the pushed price", L.clear[0] === clear0 && L.clear[1] === clear1, JSON.stringify({ clear: L.clear, want: [clear0, clear1] }));
  const f0 = Math.round(3 * clear0 * 0.25), f1 = Math.round(2 * clear0 * 0.25);
  check("bell: fills", L.fills[sa][0] === 3 && L.fills[sb][0] === 2 && L.fills[sc][1] === -1);
  check("bell: the audit fines both GLOW buyers 25% and pays the auditor", L.fines.length === 2 && L.fines.some((f) => f.seat === sa && f.amt === f0) && L.fines.some((f) => f.seat === sb && f.amt === f1) && L.fines.every((f) => f.by === sc));
  check("bell: cash adds up", v.cash[sa] === 1000 - 3 * clear0 - f0 && v.cash[sb] === 1000 - 2 * clear0 - f1 && v.cash[sc] === 1000 + clear1 + f0 + f1, JSON.stringify(v.cash));
  const news0 = L.news.eff.filter((e) => e.co === 0).reduce((t, e) => t + e.v, 0);
  check("bell: the offshore deal adds 20% to its company's move", L.move[0] === 20 + news0, L.move[0] + " vs news " + news0);
  check("bell: the pushers keep only half their push (hype halves at the bell)", v.hype[0] > 0 && Math.abs(v.hype[0] - Math.round((clear0 - p0) * (1 + L.move[0] / 100) / 2)) <= 3, v.hype[0] + " vs push " + (clear0 - p0));
  check("bell: moves are used up and shown by name (insider without its news)", !v.left[sa].includes("deal") && !v.left[sb].includes("insider") && !v.left[sc].includes("audit") && L.plays.length === 3 && L.plays.find((p) => p.type === "insider").co === null);
  check("bell: positions are public", v.pos[sa][0] === 3 && v.pos[sb][0] === 2 && v.pos[sc][1] === -1);
  check("insider: only its owner has next round's headline", V(B).me.tips.length === 1 && V(B).me.tips[0].round === 2 && V(A).me.tips.length === 0 && V(C).me.tips.length === 0);
  const tipText = V(B).me.tips[0].text;
  await err(A, { act: "order", co: 0, qty: 1 }, /next round/, "error: no orders during the bell");
  await until(() => V(A).phase === "trade" && V(A).round === 2, 20000);
  check("insider: the tip was next round's headline", V(A).news.text === tipText);
  await err(A, { act: "play", type: "deal", co: 1 }, /used/, "error: each move once");
  await mv(A, { act: "order", co: 0, qty: 3 });
  for (const p of [A, B, C]) await mv(p, { act: "ready" });
  await until(() => V(A).round === 3 && V(A).phase === "trade", 25000);
  await mv(A, { act: "order", co: 0, qty: 3 });
  for (const p of [A, B, C]) await mv(p, { act: "ready" });
  await until(() => V(A).round === 4 && V(A).phase === "trade", 25000);
  if (V(A).pos[sa][0] >= 8) await err(A, { act: "order", co: 0, qty: 3 }, /at most 10/, "error: own at most 10 (" + V(A).pos[sa][0] + " held)");
  await mv(C, { act: "order", co: 1, qty: -3 });
  for (const p of [A, B, C]) await mv(p, { act: "ready" });
  await until(() => V(A).round === 5 && V(A).phase === "trade", 25000);
  await err(C, { act: "order", co: 1, qty: -2 }, /short at most 5/, "error: short at most 5 (" + V(C).pos[sc][1] + " now)");
  // play it out: everyone ready each round, insider not allowed in the last round
  let lastErr = null;
  while (!A.last.match.result) {
    const x = V(A);
    if (x.phase === "trade" && x.round === 10 && !lastErr) lastErr = await mv(B, { act: "play", type: "deal", co: 2 }).then(() => mv(C, { act: "play", type: "insider" }));
    if (x.phase === "trade") for (const p of [A, B, C]) if (!V(p).ready[seatOf(p)]) await mv(p, { act: "ready" });
    await wait(100);
  }
  check("error: no insider tip in the last round", lastErr && /no news after/.test(lastErr.error || ""), lastErr && lastErr.error);
  const t = tv.last.match.tv;
  const res = A.last.match.result;
  check("3p: finished after 10 bells, hype gone at the close", t.phase === "done" && t.hist[0].length === 11 && t.hype.every((h) => h === 0));
  check("3p: places by worth, moments for the TV", res.places.length === 3 && t.worth.every((w, s) => res.places[s] === 1 + t.worth.filter((x) => x > w).length) && t.moments.length >= 2);
  const hl = headlineLeaks([A, B, C], tv);
  check("3p: no headline seen before its round (except by its insider)", hl === 0, hl + " leaks");
  [...ps, tv].forEach((p) => p.disconnect());
}

// a scripted player that trades a bit every round from its own view
function autoplay(p, style) {
  let busy = false;
  const act = async () => {
    const m = p.last && p.last.match;
    if (busy || !m || !m.view || m.result || m.game !== "ripple") return;
    const v = m.view, s = m.me;
    if (v.phase !== "trade" || v.ready[s]) return;
    busy = true;
    const k = (v.round * 7 + s * 3 + style) % 4;
    const e = v.news.eff[0];
    const q = Math.max(v.rules.min - v.pos[s][e.co], Math.min(v.rules.max - v.pos[s][e.co], e.dir * (1 + ((s + v.round) % 3))));
    if (q && Math.abs(q) <= 3) await mv(p, { act: "order", co: e.co, qty: q });
    if (v.pos[s][k] > 0) await mv(p, { act: "order", co: k, qty: -1 });
    const t = v.left[s][(s + v.round) % Math.max(1, v.left[s].length)];
    if (t && (v.round + s) % 3 === 0) { const r = await mv(p, { act: "play", type: t, co: k }); if (r.error) p.errors = (p.errors || 0) + 1; }
    await mv(p, { act: "ready" });
    busy = false;
  };
  p.on("room", () => setTimeout(act, 20));
  act();
}
async function full(n) {
  const { ps, tv } = await room(n);
  ps[0].emit("duel:start", { game: "ripple" });
  await until(() => ps.every((p) => p.last.match && p.last.match.game === "ripple"));
  let sums = true;
  tv.on("room", () => { const t = tv.last.match && tv.last.match.tv; if (t && t.worth.some((w, s) => Math.abs(w - (t.cash[s] + t.pos[s].reduce((a, q, c) => a + q * t.price[c], 0))) > 0.5)) sums = false; });
  ps.forEach((p, i) => autoplay(p, i));
  const done = await until(() => ps[0].last.match.result && tv.last.match.result, 8 * 60000);
  check(n + "p: game finished", done, JSON.stringify(ps[0].last.match.result));
  if (done) {
    const t = tv.last.match.tv;
    check(n + "p: worth = cash + shares at every update, positions in range", sums && t.pos.every((p) => p.every((q) => q >= -5 && q <= 10)));
    check(n + "p: places for everyone", ps[0].last.match.result.places.length === n);
    const hl = headlineLeaks(ps, tv);
    check(n + "p: no headline seen before its round (except by its insider)", hl === 0, hl + " leaks");
    console.log("    " + n + "p worth", t.worth.join(", "), "· move errors", ps.reduce((a, p) => a + (p.errors || 0), 0));
  }
  [...ps, tv].forEach((p) => p.disconnect());
}
async function withBots() {
  const { ps, tv } = await room(1);
  for (const level of ["hard", "easy", "hard", "easy", "hard"]) ps[0].emit("duel:addbot", { level });
  await wait(300);
  const t0 = Date.now();
  ps[0].emit("duel:start", { game: "ripple" });
  await until(() => ps[0].last.match && ps[0].last.match.game === "ripple");
  check("server bots: 6 seats", V(ps[0]).pos.length === 6);
  autoplay(ps[0], 0);
  let moved = false, played = 0;
  tv.on("room", () => { const t = tv.last.match && tv.last.match.tv; if (t && t.last) { if (t.last.fills.some((f, s) => s && f.some(Boolean))) moved = true; played = Math.max(played, t.left.filter((l, s) => s && l.length < 4).length); } });
  const done = await until(() => ps[0].last.match.result, 12 * 60000);
  check("server bots: game with 5 bots finishes", done, JSON.stringify(ps[0].last.match.result));
  check("server bots: bots trade and play moves", moved && played >= 3, "bots with moves used " + played);
  console.log("    bots game took " + ((Date.now() - t0) / 60000).toFixed(1) + " min, worth " + tv.last.match.tv.worth.join(", "));
  [...ps, tv].forEach((p) => p.disconnect());
}

(async () => {
  const which = process.argv[2] || "all";
  if (which === "all" || which === "bell") await scripted();
  if (which === "all" || which === "2") await full(2);
  if (which === "all" || which === "4") await full(4);
  if (which === "all" || which === "8") await full(8);
  if (which === "all" || which === "bots") await withBots();
  check("no private info in any update (" + updates + " updates)", leaks === 0, leakWhere.slice(0, 3).join(" | "));
  console.log(fails ? fails + " FAILED" : "ALL PASS");
  process.exit(fails ? 1 : 0);
})();
