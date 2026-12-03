// one hand by hand over sockets: secrecy, bad moves, the bet cap, hit after stay, show-or-hide, and real timeouts
const { wait, T, check, until, room, mv, V, TV, leaks } = require("./common");
const seatOf = (ps, s) => ps.find((p) => p.last.match.me === s);

(async () => {
  const { ps, tv } = await room(3);
  ps[0].emit("duel:start", { game: "hitstay", options: { chips: 50 } });
  await until(() => ps.every((p) => p.last.match && p.last.match.game === "hitstay"));
  let v = V(ps[0]);
  check("50 chips -> ante 2", v.start === 50 && v.ante === 2 && v.pot === 6 && v.phase === "reveal");
  check("die rolled 5..12, roll shown", v.limit >= 5 && v.limit <= 12 && v.roll && v.roll.n === v.limit);
  const me0 = ps[0].last.match.me;
  check("own cards: 3 with values; others: 3 backs", V(ps[0]).cards[me0].every((c) => c.v !== null) && V(ps[0]).cards.every((cs, s) => s === me0 || cs.every((c) => c.v === null)));
  check("tv: all backs", TV(tv).cards.every((cs) => cs.length === 3 && cs.every((c) => c.v === null)) && !TV(tv).me);
  check("own total on the phone", V(ps[0]).me.total === V(ps[0]).cards[me0].reduce((a, c) => a + c.v, 0));
  check("bet before betting refused", !!(await mv(ps[0], { act: "call" })).error);
  for (const p of ps) await mv(p, { act: "reveal", i: 2 });
  await until(() => V(ps[0]).phase === "bet1");
  v = V(ps[0]);
  check("after reveal: one face-up card each visible on tv", TV(tv).cards.every((cs) => cs.filter((c) => c.v !== null).length === 1 && cs[2].up));
  const first = v.turn;
  check("first to act is left of the dealer", first === (v.dealer + 1) % 3);
  const pf = seatOf(ps, first), p2 = seatOf(ps, (first + 1) % 3), p3 = seatOf(ps, (first + 2) % 3);
  check("out of turn refused", /not your turn/.test((await mv(p2, { act: "call" })).error || ""));
  const cap = V(pf).cap;
  check("cap = smallest stack", cap === Math.min(...v.chips), cap);
  check("over the cap refused", /smallest stack/.test((await mv(pf, { act: "raise", to: cap + 1 })).error || ""));
  check("bad raises refused", !!(await mv(pf, { act: "raise", to: -3 })).error && !!(await mv(pf, { act: "raise", to: 1.5 })).error && !!(await mv(pf, { act: "raise", to: "9" })).error && !!(await mv(pf, { act: "raise", to: 0 })).error);
  check("garbage refused", !!(await mv(pf, null)).error && !!(await mv(pf, { act: "nope" })).error);
  check("any raise up to the cap ok", (await mv(pf, { act: "raise", to: 7 })).ok);
  await wait(100);
  check("owe shown to next player", V(p2).me.owe === 7 && V(p2).high === 7);
  check("call ok", (await mv(p2, { act: "call" })).ok);
  check("re-raise ok", (await mv(p3, { act: "raise", to: 9 })).ok);
  check("first must act again", (await mv(pf, { act: "call" })).ok);
  await wait(100);
  check("still bet1 until all matched", V(ps[0]).phase === "bet1" && V(ps[0]).turn === p2.last.match.me);
  await mv(p2, { act: "call" });
  await until(() => V(ps[0]).phase === "hit");
  check("hit phase, pot right", V(ps[0]).pot === 6 + 27);
  const h = seatOf(ps, V(ps[0]).turn);
  check("stay", (await mv(h, { act: "stay" })).ok);
  check("hit after staying refused", /stayed/.test((await mv(h, { act: "hit" })).error || ""));
  const h2 = seatOf(ps, V(ps[0]).turn);
  const n2 = h2.last.match.me;
  await mv(h2, { act: "hit" });
  await wait(100);
  check("hit card face up for everyone", TV(tv).cards[n2].length === 4 && TV(tv).cards[n2][3].v !== null && TV(tv).cards[n2][3].up);
  // let the hit/stay turn time out (30s): the player stays
  const idle = V(ps[0]).turn;
  const t0 = Date.now();
  await until(() => V(ps[0]).stayed[idle], 40000);
  check("hit/stay timeout -> stays (~30s)", V(ps[0]).stayed[idle] && Math.abs(Date.now() - t0 - 30000) < 2500, (Date.now() - t0) + "ms");
  while (V(ps[0]).phase === "hit") { await mv(seatOf(ps, V(ps[0]).turn), { act: "stay" }); await wait(80); }
  check("bet2", V(ps[0]).phase === "bet2");
  // betting timeout facing a bet folds
  const b1 = seatOf(ps, V(ps[0]).turn);
  await mv(b1, { act: "raise", to: 3 });
  await wait(100);
  const folder = V(ps[0]).turn;
  const t1 = Date.now();
  await until(() => V(ps[0]).folded[folder], 40000);
  check("bet timeout facing a bet -> fold (~30s)", V(ps[0]).folded[folder] && Math.abs(Date.now() - t1 - 30000) < 2500, (Date.now() - t1) + "ms");
  while (V(ps[0]).phase === "bet2") { await mv(seatOf(ps, V(ps[0]).turn), { act: "call" }); await wait(80); }
  await until(() => V(ps[0]).phase === "show");
  v = TV(tv);
  check("showdown: contenders shown, folder hidden", v.show && !v.show.fold && v.show.rows.length === 2 && v.show.rows.every((r) => v.shown[r.s]) && !v.shown[folder] && v.cards[folder].filter((c) => c.v === null).length === 2);
  check("folder may choose; contenders may not", V(seatOf(ps, folder)).me.canShow && !V(seatOf(ps, v.show.rows[0].s)).me.canShow);
  check("contender can't show again", !!(await mv(seatOf(ps, v.show.rows[0].s), { act: "show" })).error);
  check("folder shows", (await mv(seatOf(ps, folder), { act: "show" })).ok);
  await wait(100);
  check("folder's cards now on the tv", TV(tv).cards[folder].every((c) => c.v !== null));
  await until(() => V(ps[0]).hand === 2, 6000);
  check("next hand soon after everyone chose", V(ps[0]).hand === 2 && V(ps[0]).phase === "reveal");
  // reveal timeout: nobody picks (20s + roll)
  const t2 = Date.now();
  await until(() => V(ps[0]).phase === "bet1", 30000);
  check("reveal timeout turns a card up for everyone (~22s)", V(ps[0]).phase === "bet1" && TV(tv).cards.every((cs) => cs.filter((c) => c.up).length === 1) && Math.abs(Date.now() - t2 - 22200) < 2500, (Date.now() - t2) + "ms");
  // bet timeout with nothing to call checks
  const ck = V(ps[0]).turn;
  await until(() => V(ps[0]).turn !== ck, 40000);
  check("bet timeout, nothing owed -> check", !V(ps[0]).folded[ck]);
  check("no leaks so far (" + leaks.seen + " updates)", leaks.n === 0, leaks.where);
  [...ps, tv].forEach((p) => p.disconnect());

  // everyone else folds over sockets
  const r2 = await room(3);
  r2.ps[0].emit("duel:start", { game: "hitstay", options: { timer: false } });
  await until(() => r2.ps.every((p) => p.last.match && p.last.match.game === "hitstay"));
  check("timer off: no deadline", V(r2.ps[0]).deadline === null);
  for (const p of r2.ps) await mv(p, { act: "reveal", i: 0 });
  await until(() => V(r2.ps[0]).phase === "bet1");
  const a = seatOf(r2.ps, V(r2.ps[0]).turn);
  await mv(a, { act: "raise", to: 5 });
  await mv(seatOf(r2.ps, V(r2.ps[0]).turn), { act: "fold" });
  await mv(seatOf(r2.ps, V(r2.ps[0]).turn), { act: "fold" });
  await wait(150);
  const t = TV(r2.tv);
  const w = a.last.match.me;
  check("last player in wins at once", t.phase === "show" && t.show.fold && t.show.rows[0].s === w && t.chips[w] === 30 - 1 - 5 + 8);
  check("winner's hidden cards not shown", t.cards[w].filter((c) => c.v === null).length === 2);
  check("winner may show", V(a).me.canShow);
  check("show window still timed with the timer off", t.deadline !== null);
  await mv(a, { act: "hide" });
  await wait(100);
  check("hide keeps them hidden", TV(r2.tv).cards[w].filter((c) => c.v === null).length === 2 && !V(a).me.canShow);
  check("no leaks (" + leaks.seen + " updates)", leaks.n === 0, leaks.where);
  [...r2.ps, r2.tv].forEach((p) => p.disconnect());
  console.log(T.fails ? T.fails + " FAILED" : "ALL PASS");
  process.exit(T.fails ? 1 : 0);
})();
