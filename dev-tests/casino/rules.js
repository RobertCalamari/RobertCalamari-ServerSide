// Last Call Casino rules on a fake clock: start options, the surprise Hot Table, Magnet and Bouncer, the 50× cap, X-Ray,
// knockouts, Hecklers, donations and comebacks, once-per-visit buying and Bulk Order, the deals, loans, the reveal show
// and the Last Call finale. node dev-tests/casino/rules.js
const path = require("path");
const G = require(path.join(__dirname, "../../games/duels/games/casino"));
let fails = 0;
let passes = 0;
const ok = (c, m) => {
    if (c) passes++;
    else {
        fails++;
        console.log("FAIL", m);
    }
};
let a = 7;
const rng = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
let now = 1e12;
let timers = [];
const ctx = { rng, now: () => now, later: (ms, fn) => timers.push({ t: now + ms, fn }) };
const host = { ...ctx, host: true };
const run = (ms) => {
    const end = now + ms;
    for (;;) {
        timers.sort((x, y) => x.t - y.t);
        if (!timers.length || timers[0].t > end) break;
        const e = timers.shift();
        now = e.t;
        e.fn(now);
    }
    now = end;
};
const fresh = (n, options = {}) => {
    timers = [];
    const st = G.init({ ctx, players: n, options });
    const mv = (s, p, c = ctx) => G.move(st, s, p, c);
    return { st, mv };
};
// play window over, into the shop
const toShop = (st) => G.move(st, 0, { act: "skip" }, host);
const solo = ["dice", "limbo", "slots", "plinko", "keno", "scratch", "cases", "pack"];

// ---- start options and the night's shape
{
    const { st } = fresh(3);
    ok(st.phase === "play" && st.round === 0 && st.cfg.rounds === 5 && st.cfg.play === 75 && !st.cfg.finale, "starts straight into round 1: 5 rounds, 75s, no finale by default");
    ok(st.open.length === 4, "4 tables a round");
    ok(st.endAt === now + 75000, "75 second play window");
    ok(st.hot === null, "no Hot Table at the start");
    ok(JSON.stringify(G.options) === JSON.stringify({ rounds: [5, 3, 4, 6, 7, 8, 9, 10, 11, 12], finale: [false, true] }), "options: rounds 3–12 (default 5) and the finale (default off)");
    const b = fresh(2, { rounds: 8, finale: true }).st;
    ok(b.cfg.rounds === 8 && b.cfg.finale === true, "host's rounds and finale are used");
}

// ---- the surprise Hot Table, 25 seconds, +10% of the stake
{
    const { st, mv } = fresh(3);
    run(9000);
    ok(st.hot === null, "not hot in the first 10s");
    let when = null;
    for (let t = 0; t < 60 && when === null; t++) {
        run(1000);
        if (st.hot) when = now;
    }
    ok(when !== null && st.shouts.some((x) => x.kind === "hot"), "a table turns hot at a random moment, with a shout");
    ok(st.hotUntil - when > 24000 && st.hotUntil - when <= 25000, "for 25 seconds");
    const g = st.hot;
    st.open[st.open.indexOf(g)] = g; // keep
    if (solo.includes(g) || g === "dice") {
        mv(1, { act: "sit", g });
    }
    // force a dice Hot Table to measure the bonus exactly
    st.open[0] = "dice";
    st.hotRoll = "dice";
    st.hot = "dice";
    st.chips[1] = 1000;
    mv(1, { act: "sit", g: "dice" });
    let won = null;
    for (let i = 0; i < 40 && won === null; i++) {
        mv(1, { act: "bet", amount: 50, sel: { dir: "over", at: 50 } });
        if (st.last[1].won > 0) won = st.last[1];
    }
    ok(won && won.back === Math.floor(50 * 1.96 + 5) && won.hot, "Hot Table win: +10% of the bet (98 + 5 = 103)");
    run(30000);
    ok(st.hot === null, "the Hot Table cools off after its window");
}

// ---- 50× cap
{
    const { st, mv } = fresh(2);
    st.open[0] = "limbo";
    mv(0, { act: "sit", g: "limbo" });
    ok(!!mv(0, { act: "bet", amount: 5, sel: 100 }).error, "Limbo targets over 50× are refused");
    st.open[1] = "keno";
    mv(0, { act: "sit", g: "keno" });
    st.chips[0] = 1000;
    const r0 = rng;
    let hit = false;
    for (let i = 0; i < 3000 && !hit; i++) {
        mv(0, { act: "bet", amount: 5, sel: [1, 2, 3] });
        if (st.last[0].mult > 1) hit = true;
        ok(st.last[0].back <= 250, "no payout over 50×");
    }
    ok(G.tv(st).meta.keno["10"]["10"] === 50 && G.tv(st).meta.cap === 50, "pay tables show the cap");
    void r0;
}

// ---- Magnet drags the Hot Table, Bouncer only bites during the window
{
    const { st, mv } = fresh(3);
    st.chips = [1000, 1000, 1000];
    toShop(st);
    st.specials[0] = ["magnet", "dd", "lucky", "insure", "spy"];
    st.specials[1] = ["magnet", "dd", "lucky", "insure", "spy"];
    st.specials[2] = ["ban", "dd", "lucky", "insure", "spy"];
    st.sale = [null, null, null];
    ok(mv(0, { act: "buy", item: "magnet" }).ok && mv(1, { act: "buy", item: "magnet" }).ok, "two Magnets bought (seat 0 first)");
    ok(mv(2, { act: "buy", item: "ban", to: 1 }).ok, "Bouncer on seat 1");
    [0, 1, 2].forEach((s) => mv(s, { act: "ready" }));
    run(60000);
    [0, 1, 2].forEach((s) => mv(s, { act: "ready" }));
    ok(st.phase === "play" && st.round === 1, "round 2");
    const [g0, g1] = st.open;
    // before the window: seat 1 (bounced) can sit anywhere
    ok(mv(1, { act: "sit", g: g0 }).ok, "Bouncer does nothing before the Hot Table is on");
    mv(1, { act: "leave" });
    mv(0, { act: "sit", g: g1 });
    while (!st.hot) run(1000);
    ok(st.hot === g1 && st.hotBy === 0, "Hot Table jumps to the first Magnet holder's table");
    mv(0, { act: "sit", g: g0 });
    ok(st.hot === g0, "and follows them when they move");
    ok(!!mv(1, { act: "sit", g: g0 }).error, "the bounced player can't sit at the Hot Table during its window");
    // knock the first magnet holder out: the second one is bounced, so it falls back to the rolled table
    st.out[0] = true;
    st.at[0] = null;
    mv(2, { act: "leave" });
    G.move(st, 2, { act: "sit", g: st.open[2] }, ctx);
    ok(st.hot === st.hotRoll && st.hotBy === null, "first holder gone and the second is bounced: back to the rolled table");
    st.now.ban = [];
    mv(1, { act: "sit", g: st.open[3] });
    ok(st.hot === st.open[3] && st.hotBy === 1, "second Magnet takes over when it isn't bounced");
    st.out[0] = false;
    run(26000);
    ok(st.hot === null, "window over");
    st.now.ban = [1];
    ok(mv(1, { act: "sit", g: g0 }).ok, "Bouncer does nothing after the window");
}

// ---- X-Ray: one card, not at one-card tables
{
    const { st, mv } = fresh(2);
    st.now.xray = [0];
    st.chips[0] = 500;
    st.open = ["hilo", "poker", "blackjack", "vpoker"];
    mv(0, { act: "sit", g: "hilo" });
    mv(0, { act: "bet", amount: 10, sel: true });
    const r = mv(0, { act: "xray" });
    ok(r.error && /Hi-Lo only hides one card/.test(r.error), "X-Ray refused at Hi-Lo, saying why");
    mv(0, { act: "hand", m: "hi" });
    st.sess[0] && mv(0, { act: "hand", m: "cash" });
    if (st.sess[0]) st.sess[0] = null;
    mv(0, { act: "sit", g: "poker" });
    mv(0, { act: "bet", amount: 10, sel: true });
    const v0 = G.view(st, 0);
    ok(v0.me.hand.h.dealer === null && !v0.me.hand.peek, "dealer hidden before X-Ray");
    ok(mv(0, { act: "xray" }).ok, "X-Ray works at Three Card Poker");
    const v1 = G.view(st, 0);
    ok(v1.me.hand.peek && v1.me.hand.peek.k === "dealer" && st.sess[0].h.dealer.includes(v1.me.hand.peek.c) && v1.me.hand.h.dealer === null, "shows exactly one random dealer card");
    ok(!!mv(0, { act: "xray" }).error && !G.tv(st).hands[0].peek, "used up, and the TV never sees it");
}

// ---- shop: once per visit, Bulk Order, specials, sale, prices
{
    const { st, mv } = fresh(3);
    st.chips = [1000, 1000, 1000];
    toShop(st);
    ok(st.phase === "shop" && st.endAt === null, "shop has no timer");
    ok(st.specials.every((x) => x.length === 5) && st.sale.every((x) => x.pct >= 10), "5 specials each and one on sale");
    const P = { sip: 5, gulp: 15, table: 25, finish: 150, shot: 200, called: 15, chug: 35, buddy: 10, wild: 45, mystery: 40, hair: 25, loan: 0, jinx: 90, bounty: 25, skim: 60, market: 100, bulk: 40, tally: 30, potato: 20, parlay: 25, copycat: 30, number: 20, faceoff: 40 };
    ok(Object.entries(P).every(([k, c]) => G.ITEMS[k].cost === c), "prices match the spec");
    st.sale = [null, null, null];
    ok(mv(0, { act: "buy", item: "sip", to: 1 }).ok, "buy Two Sips");
    ok(/One of each per visit/.test(mv(0, { act: "buy", item: "sip", to: 2 }).error || ""), "second Two Sips refused");
    st.specials[0] = ["bulk", "dd", "lucky", "insure", "spy"];
    ok(mv(0, { act: "buy", item: "bulk" }).ok, "buy a Bulk Order");
    ok(!!mv(0, { act: "buy", item: "gulp", to: 1 }).ok && !!mv(0, { act: "buy", item: "gulp", to: 1 }).error, "Bulk Order doesn't help the same visit");
    [0, 1, 2].forEach((s) => mv(s, { act: "ready" }));
    ok(st.phase === "resolve", "everyone done shopping starts the reveal");
    ok(st.showEnd > now && st.endAt === null, "the reveal has no timer, just the show");
    ok(!!mv(0, { act: "ready" }).error, "can't tap Done before the show finishes");
    run(st.showEnd - now);
    [0, 1, 2].forEach((s) => mv(s, { act: "ready" }));
    G.move(st, 0, { act: "skip" }, host);
    ok(st.phase === "shop" && st.bulk[0] === 1, "next shop: one Bulk Order to use");
    st.sale = [null, null, null];
    ok(mv(0, { act: "buy", item: "sip", to: 1 }).ok && mv(0, { act: "buy", item: "sip", to: 2 }).ok, "Bulk Order: Two Sips twice");
    ok(!!mv(0, { act: "buy", item: "sip", to: 1 }).error && !!mv(0, { act: "buy", item: "gulp", to: 1 }).ok && !!mv(0, { act: "buy", item: "gulp", to: 1 }).error, "but only one item twice, and never three");
    ok(!!mv(1, { act: "skip" }).error, "only the host can skip");
    G.move(st, 0, { act: "skip" }, host);
    ok(st.phase === "resolve", "host skips the shop");
    G.move(st, 0, { act: "skip" }, host);
    ok(st.phase === "play", "host skips the reveal");
}

// ---- knocked out, Hecklers, donations, comeback at 40
{
    const { st, mv } = fresh(3);
    st.open[0] = "dice";
    st.chips[2] = 10;
    mv(2, { act: "sit", g: "dice" });
    while (!st.out[2]) {
        st.chips[2] = Math.min(st.chips[2], 10);
        mv(2, { act: "bet", amount: Math.max(5, st.chips[2]), sel: { dir: "under", at: 5 } });
    }
    ok(st.out[2] && st.chips[2] < 5, "out of chips: knocked out");
    ok(!!mv(2, { act: "sit", g: "dice" }).error && !!mv(2, { act: "rebuy" }).error, "no tables, no rebuys, no broke shots");
    ok(G.view(st, 0).out[2] === true, "everyone sees who's out");
    st.chips[0] = 500;
    st.chips[1] = 500;
    toShop(st);
    ok(st.heckle[2] === 3 && st.specials[2].length === 0, "a Heckler gets 3 free sips and no shop");
    ok(!!mv(2, { act: "buy", item: "sip", to: 0 }).error, "Hecklers can't buy");
    ok(mv(2, { act: "heckle", to: 0, n: 2 }).ok && mv(2, { act: "heckle", to: 1 }).ok, "split the sips 2 + 1");
    ok(!!mv(2, { act: "heckle", to: 0 }).error, "only 3");
    ok(!!mv(0, { act: "heckle", to: 1 }).error, "players still in can't heckle");
    ok(!!mv(0, { act: "donate", to: 1, amount: 10 }).error, "can only donate to someone who's out");
    ok(mv(0, { act: "donate", to: 2, amount: 25 }).ok && st.pile[2] === 25, "donate 25");
    ok(/only need 15/.test(mv(1, { act: "donate", to: 2, amount: 30 }).error || ""), "can't overfill past 40");
    ok(mv(1, { act: "donate", to: 2, amount: 15 }).ok && st.pile[2] === 40, "pile reaches 40");
    [0, 1, 2].forEach((s) => mv(s, { act: "ready" }));
    const h = st.resolved.filter((e) => e.item === "heckle");
    ok(h.length === 2 && h.find((e) => e.to === 0).sips === 2, "heckler sips land in the reveal");
    const cb = st.resolved.find((e) => e.item === "comeback");
    ok(cb && cb.by === 2 && cb.at && st.resolved.filter((e) => e.at).every((e, i, l) => !i || e.g >= l[i - 1].g), "comeback in the show, after the payoffs, before the purchases");
    ok(G.view(st, 0).me.drinks.sips === 2, "heckled seat drinks 2");
    run(st.showEnd - now);
    [0, 1, 2].forEach((s) => mv(s, { act: "ready" }));
    ok(st.phase === "play" && !st.out[2] && st.chips[2] >= 40 && st.pile[2] === 0, "back in next round with the 40");
}

// ---- payoffs: skim, bounty, tally, face-off, parlay, copycat, lucky number, called shot, hot potato, loan debt
{
    const { st, mv } = fresh(3, { rounds: 4 });
    st.chips = [2000, 2000, 2000];
    toShop(st);
    st.specials[0] = ["skim", "bounty", "tally", "loan", "potato"];
    st.specials[1] = ["faceoff", "parlay", "copycat", "number", "called"];
    st.sale = [null, null, null];
    ok(["skim", "bounty", "tally", "loan", "potato"].every((id) => mv(0, { act: "buy", item: id, to: 1 }).ok), "seat 0 buys skim/bounty/tally/loan/potato");
    ok(!!mv(1, { act: "buy", item: "parlay" }).error, "parlay needs a number");
    ok(mv(1, { act: "buy", item: "parlay", n: 3 }).ok && mv(1, { act: "buy", item: "number", n: 7 }).ok, "parlay 3, lucky number 7");
    ok(["faceoff", "copycat", "called"].every((id) => mv(1, { act: "buy", item: id, to: 2 }).ok), "seat 1 buys faceoff/copycat/called on seat 2");
    ok(st.owed[0] === 170 && st.chips[0] === 2000 - 60 - 25 - 30 - 20 + 100, "loan: +100 now, owe 170");
    [0, 1, 2].forEach((s) => mv(s, { act: "ready" }));
    const loan = st.resolved.find((e) => e.item === "loan");
    ok(loan && loan.g === 1 && G.view(st, 0).me.drinks.big === "finish", "loan: finish your drink");
    run(st.showEnd - now);
    [0, 1, 2].forEach((s) => mv(s, { act: "ready" }));
    ok(st.paused[0] === "finish" && st.open.includes("roulette"), "paused until done; lucky number opens roulette");
    mv(0, { act: "unpause" });
    ok(G.view(st, 0).deals.potato.length === 1, "the potato landed on someone, live on every screen");
    // seat 1 wins a few, seat 2 loses a few
    st.open[0] = "dice";
    ["dice"].forEach((g) => [1, 2].forEach((s) => mv(s, { act: "sit", g })));
    let w = 0;
    while (w < 3) {
        mv(1, { act: "bet", amount: 50, sel: { dir: "under", at: 50 } });
        w = st.wins[1];
    }
    for (let i = 0; i < 6; i++) mv(2, { act: "bet", amount: 100, sel: { dir: "under", at: 5 } });
    const sk = st.now.skim[0];
    const d = G.view(st, 0).deals;
    ok(sk.got > 0 && d.skim[0].got === sk.got, "skim adds up 15% of seat 1's wins, live");
    ok(d.tally[0].n === st.wins[0] - st.losses[0], "tally counts the buyer's wins and losses");
    ok(d.copycat[0].sips === Math.min(10, st.losses[2]) && d.copycat[0].chips === 5 * st.wins[2], "copycat follows seat 2");
    ok(d.parlay[0].wins === st.wins[1], "parlay tracker");
    const c1 = st.chips[0];
    G.move(st, 0, { act: "skip" }, host);
    const r = st.pend.filter((e) => e.g === 1);
    const f = (it) => r.find((e) => e.item === it);
    ok(st.chips[0] >= c1 + sk.got, "skim paid by the house");
    ok(st.chips[1] - st.start[1] >= 0 ? f("bounty").note : f("bounty").sips === 4, "bounty settles on seat 1's profit");
    ok(f("faceoff") && f("parlay") && f("copycat") && f("number") && f("called") && f("potato") && f("tally") && f("skim"), "every deal pays off in the next reveal");
    ok(f("parlay").all === (st.wins[1] === 3), "parlay exact = everyone else drinks");
    ok(f("called").to === (st.chips[2] < st.start[2] ? 2 : 1), "called shot: down = they drink, up = you drink");
    ok(f("potato").sips === 4, "potato holder drinks 4");
}

// ---- finale off and on
{
    const { st, mv } = fresh(2, { rounds: 3 });
    for (let i = 0; i < 3; i++) {
        G.move(st, 0, { act: "skip" }, host);
        if (st.phase === "shop") G.move(st, 0, { act: "skip" }, host);
        if (st.phase === "resolve") G.move(st, 0, { act: "skip" }, host);
    }
    ok(st.phase === "done" && G.result(st).places.length === 2, "finale off: last round, reveal, closing time");
    const b = fresh(3, { rounds: 3, finale: true });
    const s2 = b.st;
    for (let i = 0; i < 2; i++) {
        G.move(s2, 0, { act: "skip" }, host);
        G.move(s2, 0, { act: "skip" }, host);
        G.move(s2, 0, { act: "skip" }, host);
    }
    s2.chips = [200, 100, 30];
    G.move(s2, 0, { act: "skip" }, host);
    ok(s2.phase === "finale" && s2.fin.step === "pick" && s2.endAt === now + 20000, "finale on: Last Call after the last play window, 20s to pick");
    ok(!!b.mv(0, { act: "stake", amount: 40, pick: "safe" }).error, "under a quarter is refused");
    ok(b.mv(0, { act: "stake", amount: 50, pick: "risky" }).ok, "a quarter on Risky");
    ok(b.mv(2, { act: "stake", amount: 30, pick: "jackpot" }).ok, "all-in is fine");
    const tv = G.tv(s2);
    ok(tv.fin.picks[0].locked && !tv.fin.picks[0].pick && G.view(s2, 0).fin.picks[0].pick === "risky", "TV shows who locked in, not what");
    run(20000);
    ok(s2.fin.picks[1].auto && s2.fin.picks[1].amount === 25 && s2.fin.step === "spin", "no pick: a quarter on Safe; the wheel spins");
    run(7000);
    ok(s2.fin.step === "show" && Object.keys(s2.fin.won).length === 3, "results");
    const lc = s2.pend.filter((e) => e.item === "lastcall");
    ok(lc.length >= 1, "biggest loser finishes their drink / biggest winner hands out 5 sips");
    run(9000);
    ok(s2.phase === "resolve", "then the final reveal");
    run(s2.showEnd - now);
    [0, 1, 2].forEach((s) => b.mv(s, { act: "ready" }));
    ok(s2.phase === "done", "then closing time");
}

// ---- solo target
{
    const { st } = fresh(1, { rounds: 3 });
    st.round = 2;
    st.final = true;
    G.move(st, 0, { act: "skip" }, host);
    G.move(st, 0, { act: "skip" }, host);
    st.chips[0] = 1200;
    ok(st.phase === "done" && /Made it to 1000/.test(G.result(st).text) && G.result(st).score === 1200, "solo: target 1,000 by last call");
}

console.log(passes + " passed" + (fails ? ", " + fails + " FAILED" : ""));
process.exit(fails ? 1 : 0);
