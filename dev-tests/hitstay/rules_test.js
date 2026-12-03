// rule checks on rigged hands, engine only
const { g, check, T, game } = require("./unit");
const mv = (G, s, p) => g.move(G.st, s, p, G.ctx);
const ord = (G) => Array.from({ length: G.st.n }, (_, k) => (G.st.dealer + 1 + k) % G.st.n);
const rig = (G, hands, limit) => { G.st.limit = limit; hands.forEach((h, s) => (G.st.cards[s] = h.map((v, i) => ({ id: 900 + s * 10 + i, v, up: false })))); };
const revealAll = (G) => { for (let s = 0; s < G.st.n; s++) if (G.st.in[s]) mv(G, s, { act: "reveal", i: 0 }); };
const callRound = (G) => { let k = 0; while ((G.st.phase === "bet1" || G.st.phase === "bet2") && k++ < 50) mv(G, G.st.turn, { act: "call" }); };
const stayAll = (G) => { let k = 0; while (G.st.phase === "hit" && k++ < 50) mv(G, G.st.turn, { act: "stay" }); };
const toShow = (G) => { revealAll(G); callRound(G); stayAll(G); callRound(G); };

// defaults
let G = game(3, 1, {});
check("defaults: 30 chips, ante 1, limit 5..12", G.st.start === 30 && G.st.ante === 1 && G.st.chips.every((c) => c === 29) && G.st.limit >= 5 && G.st.limit <= 12 && G.st.pot === 3);
check("3 cards each, none up, deck 35-9", G.st.cards.every((c) => c.length === 3 && c.every((x) => !x.up)) && G.st.deck.length === 26);
const d = {};
g.CFG.deck.forEach(([v, c]) => (d[v] = c));
check("deck is 35 cards with the right counts", Object.values(d).reduce((a, b) => a + b) === 35 && d[-1] === 7 && d[1] === 7 && d[2] === 6 && d[3] === 5 && d[4] === 4 && d[5] === 3 && d[6] === 2 && d[7] === 1);
const lims = new Set();
for (let i = 0; i < 400; i++) lims.add(game(2, 500 + i, {}).st.limit);
check("limit die hits all of 5..12 and nothing else", lims.size === 8 && Math.min(...lims) === 5 && Math.max(...lims) === 12);
G = game(2, 2, { chips: 100 });
check("100 chips -> ante 3", G.st.ante === 3 && G.st.chips[0] === 97);
G = game(2, 2, { chips: 50 });
check("50 chips -> ante 2", G.st.ante === 2);
G = game(2, 2, { chips: 20 });
check("20 chips -> ante 1", G.st.ante === 1 && G.st.chips[0] === 19);
G = game(2, 2, { chips: 77 });
check("bad chips option -> default", G.st.start === 30);

// reveal
G = game(3, 3, {});
check("reveal bad index refused", !!mv(G, 0, { act: "reveal", i: 5 }).error && !!mv(G, 0, { act: "reveal", i: "1" }).error);
check("reveal ok, twice refused", mv(G, 0, { act: "reveal", i: 1 }).ok && !!mv(G, 0, { act: "reveal", i: 2 }).error && G.st.cards[0][1].up);
const v1 = g.view(G.st, 1);
check("others see one value of P0, two backs", v1.cards[0].filter((c) => c.v !== null).length === 1 && v1.cards[0][0].v === null && v1.cards[0][2].v === null);
check("betting before reveals done refused", !!mv(G, G.st.dealer, { act: "call" }).error);
revealAll(G);
check("all revealed -> bet1, first left of dealer", G.st.phase === "bet1" && G.st.turn === (G.st.dealer + 1) % 3);

// bet cap / illegal bets / out of turn
G = game(3, 4, {});
G.st.chips = [5, 20, 29];
revealAll(G);
const o = ord(G);
const cap = 5;
check("cap = smallest stack still in", g.view(G.st, 0).cap === cap, "cap " + g.view(G.st, 0).cap);
check("raise above cap refused", /smallest stack/.test(mv(G, o[0], { act: "raise", to: cap + 1 }).error || ""));
check("raise not integer / not above high / missing refused", !!mv(G, o[0], { act: "raise", to: 2.5 }).error && !!mv(G, o[0], { act: "raise", to: 0 }).error && !!mv(G, o[0], { act: "raise" }).error && !!mv(G, o[0], { act: "raise", to: "3" }).error);
check("out of turn refused", /not your turn/.test(mv(G, o[1], { act: "call" }).error || "") && !!mv(G, o[1], { act: "fold" }).error);
check("hit during betting refused", !!mv(G, o[0], { act: "hit" }).error);
check("garbage refused", !!mv(G, o[0], null).error && !!mv(G, o[0], { act: "zap" }).error);
check("raise to cap ok", mv(G, o[0], { act: "raise", to: cap }).ok && G.st.high === cap);
check("re-raise above cap refused", !!mv(G, o[1], { act: "raise", to: cap + 1 }).error);
mv(G, o[1], { act: "call" });
mv(G, o[2], { act: "call" });
check("everyone matched -> hit phase, smallest stack is all in", G.st.phase === "hit" && G.st.chips[0] === 0, G.st.phase);
// folding lifts the cap
G = game(3, 4, {});
G.st.chips = [5, 20, 29];
revealAll(G);
while (G.st.turn !== 0) mv(G, G.st.turn, { act: "call" });
mv(G, 0, { act: "fold" });
check("with the short stack folded, the cap is the next smallest", G.st.phase !== "bet1" || g.view(G.st, 1).cap === 20, String(g.view(G.st, 1).cap));
// raise reopens action
G = game(3, 5, {});
revealAll(G);
const p = ord(G);
mv(G, p[0], { act: "call" });
mv(G, p[1], { act: "raise", to: 4 });
check("after a raise, earlier checker must act again", G.st.phase === "bet1" && G.st.turn === p[2]);
mv(G, p[2], { act: "call" });
check("then back to the first", G.st.turn === p[0]);
mv(G, p[0], { act: "call" });
check("round over when all matched", G.st.phase === "hit" && G.st.pot === 3 + 12);
// hit / stay
const h = G.st.turn;
check("stay then hit refused", mv(G, h, { act: "stay" }).ok && /stayed/.test(mv(G, h, { act: "hit" }).error || ""));
const h2 = G.st.turn;
const before = G.st.cards[h2].length;
check("hit gives a face-up card", mv(G, h2, { act: "hit" }).ok && G.st.cards[h2].length === before + 1 && G.st.cards[h2][before].up);
check("hit card visible to others", g.view(G.st, h).cards[h2][before].v === G.st.cards[h2][before].v);
stayAll(G);
check("everyone stayed -> bet2", G.st.phase === "bet2");

// deck exhaustion
G = game(8, 6, {});
revealAll(G);
callRound(G);
check("8p: 11 hits left", G.st.deck.length === 11 && G.st.phase === "hit");
let hits = 0;
while (G.st.phase === "hit" && hits < 40) {
    mv(G, G.st.turn, { act: "hit" });
    hits++;
}
check("deck runs out after 11 hits -> bet2", hits === 11 && G.st.deck.length === 0 && G.st.phase === "bet2" && G.st.stayed.every((x, s) => x || !G.st.in[s]));

// showdown: closest wins
G = game(3, 7, {});
rig(G, [[3, 4, 2], [5, 4, 1], [6, 6, 1]], 10);
toShow(G);
let sh = G.st.show;
check("closest under wins, over busts", G.st.phase === "show" && sh.how === "best" && sh.rows[0].s === 1 && sh.rows[0].win && sh.rows.find((r) => r.s === 2).bust, JSON.stringify(sh));
check("winner got the pot", G.st.chips[1] === 29 + 3);
// tie -> more cards
G = game(3, 8, {});
rig(G, [[3, 4, 2], [5, 4, 1], [6, 1, -1]], 10);
revealAll(G);
callRound(G);
while (G.st.phase === "hit") {
    const s = G.st.turn;
    if (s === 0 && G.st.cards[0].length === 3) {
        G.st.deck.push(1);
        mv(G, 0, { act: "hit" });
    } else mv(G, s, { act: "stay" });
}
callRound(G);
sh = G.st.show;
check("tie on 10: more cards (hits count) wins", sh.how === "cards" && sh.rows[0].s === 0 && sh.rows[0].total === 10 && sh.rows[0].count === 4 && G.st.chips[0] === 29 + 3, JSON.stringify(sh));
// split with odd chip
G = game(3, 9, {});
rig(G, [[3, 4, 2], [5, 4, 0], [6, 6, 6]], 9);
revealAll(G);
const pp = ord(G);
mv(G, pp[0], { act: "raise", to: 2 });
mv(G, pp[1], { act: "call" });
mv(G, pp[2], { act: "call" });
stayAll(G);
callRound(G);
sh = G.st.show;
const firstAfter = ord(G).find((s) => s === 0 || s === 1);
check("split: pot 9 -> 5/4, odd chip to first after dealer", sh.how === "split" && G.st.chips[firstAfter] === 27 + 5 && G.st.chips[1 - firstAfter] === 27 + 4, JSON.stringify([G.st.chips, G.st.dealer]));
// all bust -> the lowest total is closest and wins
G = game(3, 10, {});
rig(G, [[7, 6, 5], [6, 6, 5], [5, 5, 5]], 5);
toShow(G);
sh = G.st.show;
check("all bust: lowest total wins the pot", sh.how === "closest" && sh.rows.every((r) => r.bust) && sh.rows[0].s === 2 && sh.rows[0].win && sh.rows[0].got === 3 && sh.rows.filter((r) => r.win).length === 1 && G.st.chips[2] === 29 + 3 && G.st.chips[0] === 29 && G.st.chips[1] === 29, JSON.stringify(sh));
check("all bust: the log says closest wins", G.st.log.some((l) => /Everyone bust! Closest to 5/.test(l.text)) && G.st.log.some((l) => l.s === 2 && /won 3 with 15/.test(l.text)));
// all bust with a folded player: only showdown players can win
G = game(3, 11, {});
rig(G, [[7, 6, 5], [6, 6, 5], [5, 5, 5]], 5);
revealAll(G);
const q = ord(G);
mv(G, q[0], { act: "fold" });
callRound(G);
stayAll(G);
callRound(G);
sh = G.st.show;
const low = q.slice(1).reduce((b, s) => (G.st.cards[s].length && g.sum(G.st.cards[s]) < g.sum(G.st.cards[b]) ? s : b), q[1]);
check("all bust: folded player can't take it, lowest showdown total does", sh.how === "closest" && sh.rows.length === 2 && G.st.chips[q[0]] === 29 && sh.rows.find((r) => r.win).s === low && G.st.chips[low] === 32, JSON.stringify(sh));
// all bust, tied lowest: more cards wins
G = game(3, 21, {});
rig(G, [[5, 4, 1], [6, 4, 1], [6, 6, 6]], 5);
revealAll(G);
callRound(G);
while (G.st.phase === "hit") {
    const s = G.st.turn;
    if (s === 0 && G.st.cards[0].length === 3) {
        G.st.deck.push(1);
        mv(G, 0, { act: "hit" });
    } else mv(G, s, { act: "stay" });
}
callRound(G);
sh = G.st.show;
check("all bust tie on 11: more cards wins", sh.how === "cards" && sh.rows.every((r) => r.bust) && sh.rows[0].s === 0 && sh.rows[0].total === 11 && sh.rows[0].count === 4 && sh.rows[0].win && !sh.rows[1].win && G.st.chips[0] === 29 + 3, JSON.stringify(sh));
// all bust, same lowest total and cards: split
G = game(3, 22, {});
rig(G, [[6, 4, 1], [5, 5, 1], [7, 7, 7]], 5);
toShow(G);
sh = G.st.show;
const first2 = ord(G).find((s) => s === 0 || s === 1);
check("all bust exact tie: split, odd chip to first after dealer", sh.how === "split" && sh.rows.every((r) => r.bust) && sh.rows.filter((r) => r.win).length === 2 && !sh.rows.find((r) => r.s === 2).win && G.st.chips[first2] === 29 + 2 && G.st.chips[1 - first2] === 29 + 1 && G.st.chips[2] === 29, JSON.stringify([G.st.chips, sh]));
// minus one rescues
G = game(2, 12, {});
rig(G, [[7, 5, -1], [5, 5, 1]], 11);
toShow(G);
check("-1 card counts", G.st.show.rows[0].s === 0 && G.st.show.rows[0].total === 11);

// fold win, last player in, no show
G = game(3, 13, {});
revealAll(G);
const f = ord(G);
mv(G, f[0], { act: "raise", to: 3 });
mv(G, f[1], { act: "fold" });
mv(G, f[2], { act: "fold" });
check("everyone else folds: last one wins at once", G.st.phase === "show" && G.st.show.fold && G.st.show.rows[0].s === f[0] && G.st.chips[f[0]] === 26 + 6);
check("winner's hidden cards stay hidden", g.view(G.st, f[1]).cards[f[0]].filter((c) => c.v === null).length === 2);
check("winner and folders may choose to show", g.view(G.st, f[0]).me.canShow && g.view(G.st, f[1]).me.canShow);
check("show ok, then visible to all", mv(G, f[0], { act: "show" }).ok && g.view(G.st, f[1]).cards[f[0]].every((c) => c.v !== null) && g.tv(G.st).cards[f[0]].every((c) => c.v !== null));
check("show twice refused", !!mv(G, f[0], { act: "show" }).error);
check("folded player keeps hidden", mv(G, f[1], { act: "hide" }).ok && g.tv(G.st).cards[f[1]].filter((c) => c.v === null).length === 2);
const t0 = G.now;
mv(G, f[2], { act: "hide" });
check("everyone chose -> short wait", G.st.deadline - t0 <= 2500);
G.tick(2600);
check("next hand starts, dealer button moves on", G.st.hand === 2 && G.st.phase === "reveal" && G.st.dealer === f[0]);
// nobody chooses: hidden by default after the timer
G = game(3, 13, {});
revealAll(G);
const f2 = ord(G);
mv(G, f2[0], { act: "fold" });
mv(G, f2[1], { act: "fold" });
check("show window lasts 10s", G.st.deadline - G.now === 10000);
G.tick(10100);
check("timer: next hand, nothing was shown", G.st.hand === 2 && !G.st.shown.some(Boolean));
// showdown players already shown, can't choose
G = game(2, 14, {});
toShow(G);
check("showdown players are already shown", !g.view(G.st, 0).me.canShow && G.st.shown.every(Boolean));
check("show during play refused", /after a hand/.test(mv(game(2, 1, {}), 0, { act: "show" }).error || ""));

// elimination + game end
G = game(2, 15, {});
G.st.chips = [0, 59];
rig(G, [[1, 1, 1], [3, 3, 3]], 12);
toShow(G);
check("all in from the ante: no betting, straight to showdown", G.st.phase === "show");
G.tick(11000);
check("0 chips -> out, last with chips wins", G.st.over && g.result(G.st).winner === 1 && /Last one/.test(g.result(G.st).text));
G = game(3, 16, {});
G.st.chips = [0, 29, 29];
rig(G, [[1, 1, 1], [3, 3, 3], [2, 2, 2]], 12);
toShow(G);
G.tick(11000);
check("3p: one out, game goes on", !G.st.over && G.st.out[0] === 1 && !G.st.in[0] && G.st.cards[0].length === 0);
check("out player can't move", /out of chips/.test(mv(G, 0, { act: "reveal", i: 0 }).error || ""));
check("dealer skips out players", G.st.out[G.st.dealer] === null);
G.st.chips[1] = 0;
rig(G, [[], [3, 3, 3], [4, 4, 4]], 12);
toShow(G);
G.tick(11000);
const r3 = g.result(G.st);
check("places: survivor 1st, later knockout above earlier", r3 && r3.places[2] === 1 && r3.places[1] === 2 && r3.places[0] === 3, JSON.stringify(r3));

// fixed rounds
G = game(3, 17, { length: "short" });
for (let i = 0; i < 10 && !G.st.over; i++) {
    toShow(G);
    G.tick(11000);
}
const res = g.result(G.st);
check("short: ends after 10 hands, ranked by chips", G.st.over && G.st.hand === 10 && /10 hands/.test(res.text) && res.places[G.st.chips.indexOf(Math.max(...G.st.chips))] === 1, JSON.stringify([G.st.chips, res]));

// timeouts
G = game(3, 18, {});
G.tick(22300);
check("reveal timeout turns a random card up", G.st.phase === "bet1" && G.st.cards.every((c) => c.filter((x) => x.up).length === 1));
const s0 = G.st.turn;
G.tick(30100);
check("bet timeout with nothing to call checks", G.st.acted[s0] && !G.st.folded[s0]);
mv(G, G.st.turn, { act: "raise", to: 2 });
const s2 = G.st.turn;
G.tick(30100);
check("bet timeout facing a bet folds", G.st.folded[s2]);
while (G.st.phase === "bet1") mv(G, G.st.turn, { act: "call" });
const s3 = G.st.turn;
G.tick(30100);
check("hit timeout stays", G.st.stayed[s3]);
G = game(3, 19, { timer: false });
G.tick(120000);
check("timer off: no deadline, waits", G.st.phase === "reveal" && G.st.deadline === null);

// tv never has hidden values before the showdown
G = game(4, 20, {});
revealAll(G);
const leak = (tv) => tv.cards.some((cs) => cs.some((c) => !c.up && c.v !== null));
check("tv: no hidden values", !leak(g.tv(G.st)) && g.tv(G.st).shownTotal.every((x) => x === null));
console.log(T.fails ? T.fails + " FAILED" : "ALL PASS");
process.exit(T.fails ? 1 : 0);
