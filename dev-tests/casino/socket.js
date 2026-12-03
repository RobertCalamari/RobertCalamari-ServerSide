// Last Call Casino over real sockets: start options, no timers in the shop or reveal, host skip, once-per-visit and Bulk
// Order, Payday Loan debt, knockouts, Heckler sips, donations and the comeback at 40, Magnet dragging the Hot Table,
// the Bouncer only during the window, X-Ray refusals, and the Last Call finale on and off.
// Start a server first: PORT=4019 node index.js, then CA_PORT=4019 node dev-tests/casino/socket.js
process.env.HS_PORT = process.env.CA_PORT || "4019";
const { wait, T, check, until, room, mv } = require("../hitstay/common");
const V = (p) => p.last.match.view;
const TV = (t) => t.last.match.tv;
const me = (p) => p.last.match.me;
// a bet that almost always loses, for each table
const LOSE = { dice: { dir: "under", at: 5 }, limbo: 50, plinko: "high", keno: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], roulette: { t: "n", n: 0 }, horses: 5, baccarat: "t", craps: "field", crash: 50, mines: 10, tower: "hard", road: "hard" };
const INSTANT = ["dice", "limbo", "plinko", "keno", "slots", "scratch", "cases", "pack", "jackpot"];

async function finishReveal(ps) {
    await until(() => V(ps[0]).phase === "resolve");
    await until(() => Date.now() > V(ps[0]).showEnd + 300, 120000);
    for (const p of ps) await mv(p, { act: "ready" });
    await until(() => V(ps[0]).phase !== "resolve");
    for (const p of ps) if (V(p).paused[me(p)]) await mv(p, { act: "unpause" });
}

(async () => {
    const { ps, tv } = await room(5);
    ps[0].emit("duel:start", { game: "casino", options: { rounds: 12, finale: false } });
    await until(() => ps.every((p) => p.last.match && p.last.match.game === "casino" && V(p)));
    let v = V(ps[0]);
    check("starts in round 1, 12 rounds, finale off, 4 tables, 75s", v.phase === "play" && v.cfg.rounds === 12 && !v.cfg.finale && v.open.length === 4 && Math.abs(v.endAt - Date.now() - 75000) < 3000);
    check("no Hot Table at the start", v.hot === null);
    check("only the host can skip", !!(await mv(ps[1], { act: "skip" })).error);
    check("host skip -> shop", (await mv(ps[0], { act: "skip" })).ok && (await until(() => V(ps[0]).phase === "shop")));
    check("the shop has no timer", V(ps[0]).endAt === null && TV(tv).endAt === null);
    await wait(2500);
    check("and doesn't close on its own", V(ps[0]).phase === "shop");
    check("TV shows who's still shopping", TV(tv).shop.done.length === 5 && TV(tv).shop.done.every((x) => !x));
    const t1 = me(ps[2]);
    check("buy Two Sips", (await mv(ps[1], { act: "buy", item: "sip", to: t1 })).ok);
    check("once per visit: a second Two Sips is refused", /One of each per visit/.test((await mv(ps[1], { act: "buy", item: "sip", to: t1 })).error || ""));
    for (const p of ps) await mv(p, { act: "ready" });
    await until(() => V(ps[0]).phase === "resolve");
    check("the reveal has no timer, just a show", V(ps[0]).endAt === null && V(ps[0]).showEnd > Date.now());
    check("can't tap Done during the show", !!(await mv(ps[1], { act: "ready" })).error);
    check("the sip plays in the show", V(ps[2]).resolve.some((e) => e.item === "sip" && e.at && e.to === t1));
    await until(() => Date.now() > V(ps[0]).showEnd + 300);
    await mv(ps[1], { act: "ready" });
    await wait(2500);
    check("the reveal waits for everyone", V(ps[0]).phase === "resolve" && TV(tv).resolveDone.filter(Boolean).length === 1);
    check("host skips the reveal", (await mv(ps[0], { act: "skip" })).ok && (await until(() => V(ps[0]).phase === "play")));

    // knock seat 4 out: lose everything
    const pk = ps[4];
    const sk = me(pk);
    let tries = 0;
    while (!V(pk).out[sk] && tries++ < 400) {
        const vv = V(pk);
        if (vv.phase !== "play") {
            await mv(ps[0], { act: "skip" });
            await until(() => V(ps[0]).phase === "shop");
            await mv(ps[0], { act: "skip" });
            await until(() => V(ps[0]).phase === "resolve");
            await mv(ps[0], { act: "skip" });
            await until(() => V(ps[0]).phase === "play");
            continue;
        }
        const g = vv.open.find((x) => INSTANT.includes(x)) || vv.open.find((x) => LOSE[x] !== undefined && !["mines", "tower", "road"].includes(x));
        if (!g) {
            await mv(ps[0], { act: "skip" });
            continue;
        }
        if (vv.at[sk] !== g) await mv(pk, { act: "sit", g });
        const amount = Math.max(5, Math.min(vv.chips[sk], vv.me.max, g === "slots" ? Math.floor(vv.chips[sk] / 3) : vv.chips[sk]));
        if (amount > vv.chips[sk] || (g === "slots" && vv.chips[sk] < 15)) {
            // too poor for slots: anything else will do next round
            await mv(ps[0], { act: "skip" });
            continue;
        }
        const r = await mv(pk, { act: "bet", amount, sel: LOSE[g] === undefined ? true : LOSE[g] });
        if (r.error && /closed|next rocket/.test(r.error)) await wait(1500);
        else await wait(150);
        if (vv.tables[g]) await until(() => !V(pk).tables[g] || !V(pk).tables[g].bets[sk], 40000);
    }
    check("out of chips: knocked out", V(pk).out[sk] && V(pk).chips[sk] < 5, "after " + tries + " tries");
    check("no rebuys, no broke shots, no tables", !!(await mv(pk, { act: "rebuy" })).error && !!(await mv(pk, { act: "sit", g: V(pk).open[0] })).error);
    check("TV shows the Heckler", TV(tv).out[sk] === true);
    if (V(ps[0]).phase === "play") await mv(ps[0], { act: "skip" });
    await until(() => V(ps[0]).phase === "shop");
    check("a Heckler gets 3 free sips, no specials", V(pk).shop.heckle[sk] === 3 && V(pk).shop.specials.length === 0);
    const [a, b] = [me(ps[1]), me(ps[2])];
    check("heckle 2 + 1", (await mv(pk, { act: "heckle", to: a, n: 2 })).ok && (await mv(pk, { act: "heckle", to: b, n: 1 })).ok);
    check("not a 4th", !!(await mv(pk, { act: "heckle", to: a, n: 1 })).error);
    const c1 = V(ps[1]).chips[a];
    check("donate 25", (await mv(ps[1], { act: "donate", to: sk, amount: Math.min(25, c1) })).ok);
    const need = 40 - V(ps[2]).pile[sk];
    check("can't overfill the pile", !!(await mv(ps[2], { act: "donate", to: sk, amount: need + 1 })).error);
    check("donate the rest", (await mv(ps[2], { act: "donate", to: sk, amount: need })).ok && V(ps[0]).pile[sk] === 40);
    for (const p of ps) await mv(p, { act: "ready" });
    await until(() => V(ps[0]).phase === "resolve");
    const res = V(ps[1]).resolve;
    check("Heckler sips land in the show", res.filter((e) => e.item === "heckle").map((e) => e.sips).sort().join() === "1,2" && V(ps[1]).me.drinks.sips >= 2);
    check("comeback in the show", res.some((e) => e.item === "comeback" && e.by === sk && e.at));
    await finishReveal(ps);
    check("back in next round with the 40", !V(pk).out[sk] && V(pk).chips[sk] >= 40);

    // loans, bulk orders, magnets, bouncers and x-ray specs: skip ahead until they show up in someone's specials, then
    // play the round they work in
    const tested = {};
    let bulkFrom = null;
    const free = (p) => !V(p).out[me(p)];
    for (let r = 0; r < 8 && !V(ps[0]).final && !["loan", "bulk", "magnet", "ban", "xray"].every((k) => tested[k]); r++) {
        if (V(ps[0]).phase === "play") await mv(ps[0], { act: "skip" });
        if (!(await until(() => V(ps[0]).phase === "shop", 5000))) break;
        if (bulkFrom) {
            const p = bulkFrom;
            const to = me(ps.find((x) => x !== p));
            check("Bulk Order: Two Sips twice", (await mv(p, { act: "buy", item: "sip", to })).ok && (await mv(p, { act: "buy", item: "sip", to })).ok);
            check("but only one item twice", (await mv(p, { act: "buy", item: "gulp", to })).ok && !!(await mv(p, { act: "buy", item: "gulp", to })).error);
            tested.bulk = true;
            bulkFrom = null;
        }
        const now = {};
        for (const id of ["loan", "bulk", "magnet", "ban", "xray"]) {
            if (tested[id]) continue;
            const p = ps.find((x) => free(x) && V(x).shop.specials.includes(id) && !Object.values(now).includes(x));
            if (!p) continue;
            const tgt = ps.find((x) => x !== p && x !== now.magnet && x !== ps[0] && free(x));
            if (id === "ban" && !tgt) continue;
            if ((await mv(p, { act: "buy", item: id, to: id === "ban" ? me(tgt) : undefined })).ok) now[id] = p;
        }
        if (now.loan) check("loan: +100 now, owe 170", V(now.loan).owed[me(now.loan)] >= 170);
        await mv(ps[0], { act: "skip" });
        await until(() => V(ps[0]).phase === "resolve");
        if (now.loan) {
            check("loan in the show: finish your drink", V(now.loan).resolve.some((e) => e.item === "loan" && e.at) && V(now.loan).me.drinks.big === "finish");
            tested.loan = true;
        }
        await finishReveal(ps);
        if (now.bulk) bulkFrom = now.bulk;
        if (!now.magnet && !now.ban && !now.xray) continue;
        // a round with them in play
        const open = V(ps[0]).open;
        const m = now.magnet;
        const bp = ps.find((p) => V(p).banned.includes(me(p)));
        if (bp) check("Bouncer does nothing before the Hot Table", (await mv(bp, { act: "sit", g: open[1] })).ok);
        if (m) await mv(m, { act: "sit", g: open[0] });
        if (now.xray) {
            const x = now.xray;
            check("X-Ray needs a hand", /Start a hand/.test((await mv(x, { act: "xray" })).error || ""));
            const one = open.find((g) => g === "hilo" || g === "blackjack");
            const two = open.find((g) => g === "poker" || g === "vpoker");
            if (one && V(x).chips[me(x)] >= 10) {
                await mv(x, { act: "sit", g: one });
                await mv(x, { act: "bet", amount: 5, sel: true });
                if (V(x).me.hand) check("X-Ray refused at " + one + ", saying why", /only hides one/.test((await mv(x, { act: "xray" })).error || ""));
            } else if (two && V(x).chips[me(x)] >= 10) {
                await mv(x, { act: "sit", g: two });
                await mv(x, { act: "bet", amount: 5, sel: true });
                if (V(x).me.hand) check("X-Ray shows one hidden card at " + two, (await mv(x, { act: "xray" })).ok && !!V(x).me.hand.peek);
            } else check("X-Ray refused away from the card tables", !!(await mv(x, { act: "xray" })).error);
            tested.xray = true;
            if (V(x).me.hand) await mv(x, { act: "hand", m: V(x).me.hand.g === "blackjack" ? "stand" : V(x).me.hand.g === "poker" ? "fold" : V(x).me.hand.g === "vpoker" ? "draw" : "cash", hold: [] });
        }
        if (!m && !bp) continue;
        const okHot = await until(() => V(ps[0]).hot, 60000);
        check("the surprise Hot Table appeared, for 25s", okHot && V(ps[0]).hotUntil - Date.now() <= 25500);
        if (m && !V(m).banned.includes(me(m))) {
            check("it's at the Magnet holder's table", V(m).hot === V(m).at[me(m)] && V(m).hotBy === me(m));
            await mv(m, { act: "sit", g: open[2] });
            check("and follows them when they move (TV agrees)", await until(() => TV(tv).hot === open[2], 3000));
            tested.magnet = true;
        }
        if (bp) {
            const hotG = V(bp).hot;
            check("Bouncer: not at the Hot Table, and can't sit there while it's on", V(bp).at[me(bp)] !== hotG && !!(await mv(bp, { act: "sit", g: hotG })).error);
            await until(() => !V(bp).hot, 30000);
            check("Bouncer does nothing after the window", (await mv(bp, { act: "sit", g: hotG })).ok);
            tested.ban = true;
        }
    }
    check("tested loan, Bulk Order, Magnet, Bouncer and X-Ray", ["loan", "bulk", "magnet", "ban", "xray"].every((k) => tested[k]), JSON.stringify(tested));
    // finale off: this 12-round room ends without one (skip it to the end)
    let guard = 0;
    let sawFinale = false;
    while (ps[0].last.match && !ps[0].last.match.result && guard++ < 60) {
        if (V(ps[0]).phase === "finale") sawFinale = true;
        await mv(ps[0], { act: "skip" });
        await wait(150);
    }
    check("finale off: the night ends with no Last Call", !!ps[0].last.match.result && !sawFinale);

    // finale on
    const r2 = await room(3);
    r2.ps[0].emit("duel:start", { game: "casino", options: { rounds: 3, finale: true } });
    await until(() => r2.ps.every((p) => p.last.match && p.last.match.game === "casino" && V(p)));
    check("finale on, 3 rounds", V(r2.ps[0]).cfg.finale === true && V(r2.ps[0]).cfg.rounds === 3);
    for (let i = 0; i < 7 && V(r2.ps[0]).phase !== "finale"; i++) {
        await mv(r2.ps[0], { act: "skip" });
        await wait(150);
    }
    check("Last Call after the final round", V(r2.ps[0]).phase === "finale" && V(r2.ps[0]).fin.step === "pick" && Math.abs(V(r2.ps[0]).endAt - Date.now() - 20000) < 3000);
    const f0 = r2.ps[0];
    const c0 = V(f0).chips[me(f0)];
    check("under a quarter refused", !!(await mv(f0, { act: "stake", amount: Math.max(1, Math.floor(c0 / 4) - 1), pick: "safe" })).error);
    check("lock in a quarter on Risky", (await mv(f0, { act: "stake", amount: Math.ceil(c0 / 4), pick: "risky" })).ok);
    check("TV sees the lock, not the pick", TV(r2.tv).fin.picks[me(f0)].locked && !TV(r2.tv).fin.picks[me(f0)].pick);
    for (const p of r2.ps.slice(1)) await mv(p, { act: "stake", amount: V(p).chips[me(p)], pick: "jackpot" });
    check("everyone locked in: the wheel spins", await until(() => V(f0).fin && V(f0).fin.step === "spin", 3000));
    check("then the results", await until(() => V(f0).fin && V(f0).fin.step === "show", 10000));
    check("then the final reveal with the Last Call drinks", (await until(() => V(f0).phase === "resolve", 15000)) && V(f0).resolve.some((e) => e.item === "lastcall"));
    await finishReveal(r2.ps);
    check("then closing time", await until(() => !!r2.ps[0].last.match.result, 5000));

    console.log(T.fails ? T.fails + " FAILED" : "ALL PASS");
    process.exit(T.fails ? 1 : 0);
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
