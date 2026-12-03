// full games over sockets: scripted players for 2, 4 and 8, the short option, and the server's own bots
const { wait, call, T, check, until, room, mv, V, TV, autoplay, leaks } = require("./common");

async function full(n, options, label) {
  const { ps, tv } = await room(n);
  ps[0].emit("duel:start", { game: "hitstay", options });
  await until(() => ps.every((p) => p.last.match && p.last.match.game === "hitstay"));
  const v0 = V(ps[0]);
  const start = options.chips || 30;
  check(label + ": started, " + start + " chips each less the ante", v0.n === n && v0.start === start && v0.chips.every((c) => c === start - v0.ante) && v0.pot === n * v0.ante);
  const tried = {};
  const folds = new Set();
  let total = true, outs = 0, outErr = false, hands = 0, foldShowOk = true;
  tv.onUpdate = (r) => {
    const t = r.match && r.match.tv;
    if (!t) return;
    if (t.chips.reduce((a, b) => a + b, 0) + t.pot !== n * start) total = false;
    if (t.show && t.show.fold && t.phase === "show") {
      folds.add(t.show.k);
      const w = t.show.rows[0].s;
      if (!t.shown[w] && t.cards[w].some((c) => !c.up && c.v !== null)) foldShowOk = false;
    }
    hands = Math.max(hands, t.hand);
    t.out.forEach((o, s) => {
      if (!o || tried[s] || r.match.result) return;
      tried[s] = true;
      const p = ps.find((x) => x.last.match.me === s);
      mv(p, { act: "reveal", i: 0 }).then((res) => { if (!/out of chips/.test(res.error || "")) outErr = true; });
    });
  };
  ps.forEach((p, i) => autoplay(p, i % 3));
  const done = await until(() => ps[0].last.match.result && tv.last.match.result, 15 * 60000);
  const res = ps[0].last.match.result;
  const t = TV(tv);
  check(label + ": game finished", done, JSON.stringify(res));
  if (!done) { [...ps, tv].forEach((p) => p.disconnect()); return; }
  outs = t.out.filter(Boolean).length;
  check(label + ": chips always add up", total);
  check(label + ": places for everyone, one winner", res.places.length === n && res.places.filter((x) => x === 1).length >= 1, JSON.stringify(res));
  if (options.length === "short") check(label + ": short game stops by hand 10", t.hand <= 10 && (t.hand === 10 || t.alive === 1), "hands " + t.hand);
  else check(label + ": last one with chips", t.alive === 1 && res.winner !== null && t.chips[res.winner] === n * start && /Last one/.test(res.text), JSON.stringify(t.chips));
  check(label + ": knocked-out players can't move (" + Object.keys(tried).length + " tried)", !outErr);
  check(label + ": fold wins don't show the winner's hidden cards", foldShowOk);
  console.log("   ", label, "hands", hands, "fold wins", folds.size, "out", outs, "move errors", ps.reduce((a, p) => a + (p.errors || 0), 0));
  [...ps, tv].forEach((p) => p.disconnect());
}

async function withBots() {
  const { ps, tv } = await room(1);
  for (const level of ["hard", "easy", "hard"]) ps[0].emit("duel:addbot", { level });
  await wait(300);
  ps[0].emit("duel:start", { game: "hitstay", options: { length: "short", chips: 20 } });
  await until(() => ps[0].last.match && ps[0].last.match.game === "hitstay");
  check("server bots: 4 seats", V(ps[0]).n === 4);
  autoplay(ps[0]);
  const done = await until(() => ps[0].last.match.result, 15 * 60000);
  check("server bots: short game with 3 bots finishes", done, JSON.stringify(ps[0].last.match.result));
  [...ps, tv].forEach((p) => p.disconnect());
}

(async () => {
  const which = process.argv[2] || "all";
  if (which === "all" || which === "2") await full(2, { chips: 20 }, "2p");
  if (which === "all" || which === "4") await full(4, { chips: 20 }, "4p");
  if (which === "all" || which === "8") await full(8, { chips: 20 }, "8p");
  if (which === "all" || which === "short") await full(3, { length: "short", chips: 50 }, "3p short");
  if (which === "all" || which === "bots") await withBots();
  check("no hidden card ever reached another phone or the TV (" + leaks.seen + " updates)", leaks.n === 0, leaks.where);
  console.log(T.fails ? T.fails + " FAILED" : "ALL PASS");
  process.exit(T.fails ? 1 : 0);
})();
