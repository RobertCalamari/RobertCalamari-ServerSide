// Last Call Casino offline: whole nights with bots on a fake clock. Checks nothing crashes, chips never go negative and
// hands always settle, and measures balance: win rates by strategy, game length, drinks, knockouts and comebacks.
// node dev-tests/casino/sim.js           strategies, length, drinks
// node dev-tests/casino/sim.js items     chip value of every shop item (paired A/B nights)
const path = require("path");
const M = require(path.join(__dirname, "../../games/duels/games/casino"));
const C = require(path.join(__dirname, "../../games/duels/casino/games"));
const G = C.GAMES;
let fails = 0;
const ok = (c, m) => {
    if (!c) {
        fails++;
        if (fails < 20) console.log("FAIL", m);
    }
};
const mkRng = (seed) => () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const SEL = {
    safe: { dice: { dir: "over", at: 50 }, limbo: 2, roulette: { t: "red" }, baccarat: "b", plinko: "low", keno: [1], horses: 0, craps: "pass", crash: 2, mines: 3, tower: "easy", road: "easy" },
    long: { dice: { dir: "under", at: 5 }, limbo: 50, roulette: { t: "n", n: 17 }, baccarat: "t", plinko: "high", keno: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], horses: 5, craps: "field", crash: 10, mines: 10, tower: "hard", road: "hard" },
};
// grind: small even bets, never spends. balanced: medium bets, a cheap drink or two, donates. party: spends a quarter on drinks.
// yolo: the old winner, max bets on long shots and the High Roller room. hotstack: the other old winner, chases the Hot
// Table with long shots and buys every bonus item it sees
const STYLE = {
    grind: { sel: "safe", frac: 0.08 },
    balanced: { sel: "safe", frac: 0.1, drinks: ["sip", "table"], donate: true },
    party: { sel: "safe", frac: 0.1, spend: 0.25 },
    yolo: { sel: "long", max: true, high: true },
    hotstack: { sel: "long", frac: 0.15, stack: ["lucky", "horse", "double", "magnet", "xray"] },
};
function handMove(x, sty) {
    const h = x.h;
    if (x.g === "blackjack") {
        const t = C.bjTotal(h.me);
        const up = C.bjTotal([h.dealer[0]]);
        if (h.me.length === 2 && (t === 11 || (t === 10 && up < 10))) return { m: "double" };
        return { m: t >= 17 || (t >= 13 && up <= 6) ? "stand" : "hit" };
    }
    if (x.g === "poker") {
        const r = h.me.map((c) => c % 13).sort((a, b) => b - a);
        return { m: C.poker3(h.me)[0] > 0 || r[0] >= 10 ? "play" : "fold" };
    }
    if (x.g === "vpoker") {
        const r = h.me.map((c) => c % 13);
        let hold = [0, 1, 2, 3, 4].filter((i) => r.filter((q) => q === r[i]).length > 1);
        if (!hold.length) hold = [0, 1, 2, 3, 4].filter((i) => r[i] >= 9);
        return { m: "draw", hold };
    }
    const stop = sty === "long" ? { mines: 4, hilo: 5, tower: 5, road: 8 }[x.g] : { mines: 2, hilo: 2, tower: 2, road: 3 }[x.g];
    const steps = x.g === "mines" ? h.open.length : x.g === "hilo" ? h.cards.length - 1 : x.g === "tower" ? h.path.length : h.lanes;
    if (steps >= stop) return { m: "cash" };
    if (x.g === "mines") for (let i = 0; i < 25; i++) if (!h.open.includes(i)) return { m: "tile", i };
    if (x.g === "hilo") return { m: h.cards[h.cards.length - 1] % 13 <= 5 ? "hi" : "lo" };
    if (x.g === "tower") return { m: "door", i: 0 };
    return { m: "step" };
}

// one night. strats: a style per seat. opt: { seed, rounds, finale, force: { seat, item } (buy it every shop) }
function night(n, strats, opt = {}) {
    const rng = mkRng(opt.seed || 1);
    let T = 0;
    const q = [];
    const ctx = { now: () => T, rng, later: (ms, fn) => q.push({ at: T + ms, fn }), host: false };
    const host = { ...ctx, host: true };
    const st = M.init({ players: n, options: { rounds: opt.rounds || 5, finale: !!opt.finale }, ctx });
    const mv = (s, p, h) => M.move(st, s, p, h ? host : ctx);
    const next = new Array(n).fill(0);
    const pauseAt = new Array(n).fill(null);
    const z = () => new Array(n).fill(0);
    const stat = { sipsIn: z(), sipsOut: z(), bigIn: z(), spent: z(), outs: z(), backs: z(), buys: 0, shopMs: 0, showMs: 0 };
    let wall = 0;
    let lastPhase = st.phase;
    const net = (s) => st.chips[s] - st.owed[s];
    const others = (s) => [...Array(n).keys()].filter((x) => x !== s);
    const leader = (s) => others(s).sort((a, b) => net(b) - net(a))[0];
    while (st.phase !== "done" && T < 4e7) {
        q.sort((a, b) => a.at - b.at);
        while (q.length && q[0].at <= T) q.shift().fn(T);
        if (st.phase !== lastPhase) lastPhase = st.phase;
        ok(st.chips.every((c) => c >= 0 && Number.isFinite(c)), "chips never go negative");
        if (st.phase === "play") {
            for (let s = 0; s < n; s++) {
                if (st.paused[s]) {
                    if (pauseAt[s] === null) pauseAt[s] = T + 10000;
                    if (T >= pauseAt[s]) {
                        mv(s, { act: "unpause" });
                        pauseAt[s] = null;
                    }
                    continue;
                }
                if (st.out[s] || next[s] > T) continue;
                const S = STYLE[strats[s]];
                const x = st.sess[s];
                if (x) {
                    if (st.now.xray.includes(s) && (x.g === "poker" || x.g === "vpoker")) mv(s, { act: "xray" });
                    mv(s, { act: "hand", ...handMove(x, S.sel) });
                    next[s] = T + 1500;
                    continue;
                }
                if (Object.values(st.tables).some((t) => t.bets && t.bets[s] && t.phase !== "closed" && t.phase !== "show")) continue;
                // chase the Hot Table when it's on (unless bounced); otherwise drift between tables
                let want = st.at[s] && st.open.includes(st.at[s]) && rng() > 0.1 ? st.at[s] : st.open[Math.floor(rng() * st.open.length)];
                if (st.hot && !st.now.ban.includes(s)) want = st.hot;
                if (want === st.hot && st.now.ban.includes(s)) want = st.open.find((g) => g !== st.hot);
                if (st.at[s] !== want) {
                    mv(s, { act: "sit", g: want });
                    next[s] = T + 1500;
                    continue;
                }
                const g = st.at[s];
                if (G[g].shared && (!st.tables[g] || st.tables[g].phase !== "bet")) continue;
                if (S.high && st.chips[s] >= 500 && st.room[s] !== "high") {
                    mv(s, { act: "room", room: "high" });
                    continue;
                }
                const lim = { min: st.room[s] === "high" ? 250 : 5, max: M.ITEMS && Math.min(500, 50 * (st.round + 1)) };
                if (st.room[s] === "high") lim.max = 10000;
                if (st.now.market.some((b) => b !== s)) lim.max = Math.max(lim.min, Math.floor(lim.max / 2));
                const keep = ["blackjack", "poker", "wheel"].includes(g) ? 2 : g === "slots" ? 3 : 1;
                let amount = S.max ? (st.room[s] === "high" ? Math.max(250, Math.floor(st.chips[s] / 2)) : lim.max) : Math.max(5, Math.floor(st.chips[s] * S.frac));
                amount = Math.min(amount, lim.max, Math.floor(st.chips[s] / keep));
                if (amount < lim.min) {
                    if (st.room[s] === "high") mv(s, { act: "room", room: "main" });
                    else if (st.chips[s] >= 5) amount = st.chips[s];
                    if (amount < lim.min) {
                        next[s] = T + 1000;
                        continue;
                    }
                }
                const sel = SEL[S.sel][g];
                mv(s, { act: "bet", amount, sel: sel === undefined ? true : sel });
                next[s] = T + (G[g].shared ? 1000 : G[g].kind === "hand" ? 1500 : 3000);
            }
            T += 250;
            wall += 250;
            continue;
        }
        if (st.phase === "shop") {
            for (let s = 0; s < n; s++) {
                if (st.paused[s]) mv(s, { act: "unpause" });
                const S = STYLE[strats[s]];
                const tgt = leader(s);
                if (st.out[s]) {
                    while (st.heckle[s] > 0 && mv(s, { act: "heckle", to: tgt, n: 1 }).ok);
                    mv(s, { act: "ready" });
                    continue;
                }
                const buy = (item, extra = {}) => {
                    const c0 = st.chips[s];
                    const r = mv(s, { act: "buy", item, to: tgt, n: item === "parlay" ? 4 : 17, ...extra });
                    if (r.ok) {
                        stat.spent[s] += c0 - st.chips[s];
                        stat.buys++;
                    }
                    return r.ok;
                };
                if (opt.force && opt.force.seat === s) {
                    const id = opt.force.item;
                    if (!st.specials[s].includes(id) && !["sip", "gulp", "table", "finish", "shot"].includes(id)) st.specials[s][0] = id;
                    st.sale[s] = null;
                    if (opt.force.on) {
                        const c0 = st.chips[s];
                        if (buy(id)) opt.force.buys = (opt.force.buys || 0) + 1, (opt.force.paid = (opt.force.paid || 0) + c0 - st.chips[s]);
                    }
                }
                if (S.drinks) S.drinks.forEach((id) => net(s) > 120 && buy(id));
                if (S.spend) {
                    let budget = Math.floor(net(s) * S.spend);
                    for (const id of ["shot", "finish", "table", "gulp", "sip"]) if (M.ITEMS[id].cost <= budget && buy(id)) budget -= M.ITEMS[id].cost;
                }
                if (S.stack) S.stack.forEach((id) => st.specials[s].includes(id) && st.chips[s] - M.ITEMS[id].cost >= 50 && buy(id));
                if (S.donate) others(s).forEach((o) => st.out[o] && st.chips[s] > 150 && mv(s, { act: "donate", to: o, amount: Math.min(40 - st.pile[o], st.chips[s] - 150) }));
                mv(s, { act: "ready" });
            }
            ok(st.phase === "resolve", "shop closes when everyone is done");
            stat.shopMs += 40000;
            wall += 40000;
            continue;
        }
        if (st.phase === "resolve") {
            for (let s = 0; s < n; s++) {
                const d = (() => {
                    const v = M.view(st, s);
                    return v.me.drinks;
                })();
                st.resolved.forEach((e) => {
                    if (e.to === s && e.by !== s && !e.note && !e.all && st.inv[s].dd > 0 && ["finish", "shot"].includes(e.item)) mv(s, { act: "block", id: e.id });
                });
                stat.sipsIn[s] += d.sips;
                if (d.big) stat.bigIn[s]++;
            }
            st.resolved.forEach((e) => {
                if (e.blocked || !e.sips || e.by === e.to) return;
                stat.sipsOut[e.by] += e.all ? e.sips * (n - 1) : e.sips;
            });
            ok(!!mv(0, { act: "ready" }).error || st.showEnd <= T, "can't skip the show with Done");
            stat.showMs += st.showEnd - T + 6000;
            wall += st.showEnd - T + 6000;
            T = Math.max(T, st.showEnd);
            for (let s = 0; s < n; s++) mv(s, { act: "ready" });
            continue;
        }
        if (st.phase === "finale") {
            const f = st.fin;
            if (f.step === "pick")
                f.who.forEach((s) => {
                    const S = strats[s];
                    const c = st.chips[s];
                    if (!f.picks[s]) mv(s, { act: "stake", amount: S === "yolo" ? c : Math.ceil(c * 0.25), pick: S === "yolo" ? "jackpot" : S === "party" ? "risky" : "safe" });
                });
            T += 250;
            wall += 250;
            continue;
        }
        T += 250;
    }
    ok(st.phase === "done", "night finished");
    ok(st.sess.every((x) => !x), "no hand left open");
    const res = M.result(st);
    ok(res && res.places.length === n, "result");
    JSON.stringify(M.view(st, 0));
    JSON.stringify(M.tv(st));
    for (let s = 0; s < n; s++) {
        stat.outs[s] = st.stats[s].back + (st.out[s] ? 1 : 0);
        stat.backs[s] = st.stats[s].back;
    }
    const final = [...Array(n).keys()].map(net);
    const best = Math.max(...final);
    return { final, winners: final.map((v, i) => (v === best ? i : -1)).filter((i) => i >= 0), wall, stat, rounds: st.round + 1 };
}
module.exports = { night };

const med = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
function table(n, strats, N, opt = {}) {
    const k = [...new Set(strats)];
    const agg = Object.fromEntries(k.map((s) => [s, { cnt: strats.filter((x) => x === s).length, wins: 0, hit: 0, fin: [], out: 0, back: 0, sipsIn: 0, sipsOut: 0, big: 0, spent: 0 }]));
    let wall = 0;
    let shopMs = 0;
    let showMs = 0;
    let maxBig = 0;
    for (let i = 0; i < N; i++) {
        const r = night(n, strats, { ...opt, seed: 1000 + i * 7919 + n });
        wall += r.wall;
        shopMs += r.stat.shopMs;
        showMs += r.stat.showMs;
        r.winners.forEach((w) => (agg[strats[w]].wins += 1 / r.winners.length));
        r.final.forEach((v, s) => {
            const a = agg[strats[s]];
            a.fin.push(v);
            if (v >= 1000) a.hit++;
            a.out += r.stat.outs[s] ? 1 : 0;
            a.back += r.stat.backs[s];
            a.sipsIn += r.stat.sipsIn[s];
            a.sipsOut += r.stat.sipsOut[s];
            a.big += r.stat.bigIn[s];
            a.spent += r.stat.spent[s];
            maxBig = Math.max(maxBig, r.stat.bigIn[s]);
        });
    }
    console.log("\n== " + n + " players [" + strats.join(",") + "] x" + N + (opt.finale ? " with Last Call" : "") + ": about " + (wall / N / 60000).toFixed(1) + " min (play " + ((opt.rounds || 5) * 75) / 60 + ", shop ~" + (shopMs / N / 60000).toFixed(1) + " at 40s each, reveal shows " + (showMs / N / 60000).toFixed(1) + ")" + "; most finishes/shots any one player got in a night: " + maxBig);
    k.forEach((s) => {
        const a = agg[s];
        const per = N * a.cnt;
        console.log("  " + s.padEnd(9) + "win " + ((a.wins / N) * 100).toFixed(0).padStart(3) + "% (fair " + ((a.cnt / n) * 100).toFixed(0) + "%)  median " + String(med(a.fin)).padStart(5) + "  knocked out " + ((a.out / per) * 100).toFixed(0).padStart(3) + "%  comebacks/night " + (a.back / per).toFixed(2) + "  spent " + (a.spent / per).toFixed(0).padStart(4) + "  sips in " + (a.sipsIn / per).toFixed(1).padStart(5) + " out " + (a.sipsOut / per).toFixed(1).padStart(5) + "  finishes/shots in " + (a.big / per).toFixed(2) + (n === 1 ? "  reached 1,000: " + ((a.hit / per) * 100).toFixed(1) + "%" : ""));
    });
}

if (require.main === module) {
    const args = process.argv.slice(2);
    if (args[0] === "items") {
        // seat 0 plays "grind" and buys one item every shop (B) or nothing (A), same seeds. EV = chip difference per buy
        const N = +(args[1] || 300);
        const strats = ["grind", "balanced", "party", "yolo"];
        const ids = Object.keys(M.ITEMS);
        console.log("item".padEnd(18), "price", " chip EV per buy (net of price)  ±2se");
        for (const id of ids) {
            const d = [];
            let buys = 0;
            for (let i = 0; i < N; i++) {
                const seed = 5000 + i * 104729;
                const a = night(4, strats, { seed, force: { seat: 0, item: id, on: false } });
                const fb = { seat: 0, item: id, on: true };
                const b = night(4, strats, { seed, force: fb });
                buys += fb.buys || 0;
                d.push(b.final[0] - a.final[0]);
            }
            const m = d.reduce((x, y) => x + y, 0) / buys;
            const sd = Math.sqrt(d.reduce((x, y) => x + (y - (m * buys) / N) ** 2, 0) / N);
            console.log(M.ITEMS[id].name.padEnd(18), String(M.ITEMS[id].cost).padStart(5), (m >= 0 ? " +" : " ") + m.toFixed(1).padStart(6), "  ±" + ((2 * sd * N) / buys / Math.sqrt(N)).toFixed(1), " (" + (buys / N).toFixed(1) + " buys/night)");
        }
    } else {
        const N = +(args[0] || 200);
        for (const n of [3, 6, 10]) table(n, Array.from({ length: n }, (_, i) => ["balanced", "grind", "party", "yolo", "hotstack"][i % 5]), n === 10 ? Math.ceil(N / 2) : N);
        table(4, ["balanced", "balanced", "yolo", "yolo"], N);
        table(4, ["balanced", "balanced", "hotstack", "hotstack"], N);
        table(4, ["balanced", "balanced", "party", "party"], N);
        table(4, ["grind", "grind", "party", "party"], N);
        table(4, ["balanced", "balanced", "grind", "grind"], N);
        ["balanced", "yolo", "hotstack"].forEach((x) => table(1, [x], N));
        table(6, ["balanced", "grind", "party", "yolo", "hotstack", "balanced"], N, { finale: true });
    }
    console.log(fails ? "\n" + fails + " invariant FAILS" : "\ninvariants: all pass");
    process.exit(fails ? 1 : 0);
}
