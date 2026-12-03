const { io } = require("socket.io-client");
const URL = "http://localhost:" + (process.env.HS_PORT || 4018) + "/duels";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const call = (s, ev, d) => new Promise((r) => s.emit(ev, d, r));
const T = { fails: 0 };
const check = (l, ok, x = "") => { console.log((ok ? "PASS " : "FAIL ") + l + (x ? "  " + x : "")); if (!ok) T.fails++; };
// every update is checked for leaks: a seat may only see other seats' face-down values once they're shown
const leaks = { n: 0, seen: 0, where: "" };
const leaky = (m, seat) => {
  const v = m.view || m.tv;
  if (!v || !v.cards) return;
  leaks.seen++;
  v.cards.forEach((cs, s) => {
    if (s === seat) return;
    cs.forEach((c) => { if (!c.up && c.v !== null && !v.shown[s]) { leaks.n++; leaks.where = "seat " + seat + " saw seat " + s + " in " + v.phase; } });
    if (!v.shown[s] && v.shownTotal[s] !== null) leaks.n++;
  });
};
const open = async (seat) => {
  const s = io(URL, { transports: ["websocket"], forceNew: true });
  await new Promise((r) => s.on("connect", r));
  s.last = null;
  s.on("room", (v) => {
    s.last = v.lite && s.last ? { ...s.last, ...v } : v;
    const m = s.last.match;
    if (m && m.game === "hitstay") leaky(m, m.view ? m.me : -1);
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
  return { ps, tv, code: c.code };
}
const mv = (p, d) => call(p, "duel:move", d);
const V = (p) => p.last.match.view;
const TV = (t) => t.last.match.tv;
// a quick scripted player: plays straight from its own view
function autoplay(p, style = 0) {
  let busy = false;
  const act = async () => {
    const m = p.last && p.last.match;
    if (busy || !m || !m.view || m.result || m.game !== "hitstay") return;
    const v = m.view;
    const me = m.me;
    let move = null;
    if (v.phase === "show" && v.me.canShow) move = { act: (v.hand + me) % 3 ? "hide" : "show" };
    else if (v.phase === "reveal" && v.in[me] && !v.picked[me]) move = { act: "reveal", i: (v.hand + me) % 3 };
    else if (v.myTurn && v.phase === "hit") move = { act: v.limit - v.me.total >= 3 ? "hit" : "stay" };
    else if (v.myTurn) {
      const gap = v.limit - v.me.total;
      const r = (v.hand * 7 + me * 3 + v.high) % 10;
      if (v.cap > v.high && r < 2 + style) move = { act: "raise", to: Math.min(v.cap, v.high + 1 + (r % 4)) };
      else if (v.me.owe && (gap < -1 || r === 9)) move = { act: "fold" };
      else move = { act: "call" };
    }
    if (!move) return;
    busy = true;
    const res = await mv(p, move);
    busy = false;
    if (res && res.error) p.errors = (p.errors || 0) + 1;
    setTimeout(act, 5);
  };
  p.onUpdate = () => setTimeout(act, 5);
  act();
}
module.exports = { wait, call, T, check, open, until, room, mv, V, TV, autoplay, leaks };
