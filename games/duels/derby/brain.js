// Patchwork Derby bot: tries each option on a copy of its creature and races the copy on the next track (hard) or a
// practice track (easy), then takes the best gain for the coins. One move per call: tidy the barn, swap in spares, act, ready.
const P = require("./parts");
const R = require("./race");

function mulberry(a) { return function () { a |= 0; a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const inner = (p) => ({ uid: p.uid, slot: p.slot, id: p.id, r: { ...p.r }, q: p.qs / 100, ...(p.j !== undefined ? { j: p.j } : {}), ...(p.z !== undefined ? { z: p.z } : {}) });
const PRACTICE = R.makeTrack(mulberry(4242), "grand");

function speed(build, traits, track, runs) {
    let sum = 0;
    for (let i = 0; i < runs; i++) sum += track.len / R.runRace(mulberry(31 + i), [{ build, traits }], track).time[0];
    return sum / runs;
}

function choose(v, k) {
    const me = v.runners.find((r) => r.seat === k.seat);
    const hard = k.level === "hard";
    const track = hard && v.track ? v.track : PRACTICE;
    const runs = hard ? 4 : 2;
    const build = Object.fromEntries(P.SLOTS.map((s) => [s, inner(me.build[s])]));
    const traits = me.traits.map((t) => t.id);
    const base = speed(build, traits, track, runs);
    const coins = v.coins[k.seat];
    const left = v.of - v.race;
    const with_ = (slot, part) => ({ ...build, [slot]: part });

    // the barn first: too full means sell the least useful, a spare that beats what's on means swap it in
    const barn = v.me.barn;
    if (barn.length > v.me.barnMax) return { act: "sell", uid: barn.slice().sort((a, b) => a.price - b.price)[0].uid };
    if (hard || k.rng() < 0.5) {
        for (const b of barn) {
            if (speed(with_(b.slot, inner(b)), traits, track, runs) > base * 1.01) return { act: "equip", uid: b.uid };
        }
    }
    if (v.me.did && v.me.did !== "buy") return { act: "ready" };
    const shopping = v.me.did === "buy";

    // every action, scored as speed gained minus what it costs (coins matter less near the end)
    const coinW = 0.02 * Math.min(1, left / 4);
    const opts = [shopping ? { move: { act: "ready" }, score: 0.1 } : { move: { act: "rest" }, score: (5 + Math.floor(coins * 0.15)) * coinW * 0.6 }];
    v.me.offers.forEach((o, i) => {
        if (o.sold || o.price > coins) return;
        let g = 0;
        if (o.kind === "part") g = speed(with_(o.part.slot, inner(o.part)), traits, track, runs) - base;
        else if (o.kind === "lesson") g = traits.includes(o.trait) || traits.length >= 6 ? -9 : speed(build, traits.concat([o.trait]), track, runs) - base + 0.2;
        else { const bad = me.traits.filter((t) => !t.good); g = bad.length ? speed(build, traits.filter((t) => t !== bad[0].id), track, runs) - base + 0.3 : -9; }
        // a part also counts for the races after this one, judged on the practice track too
        if (o.kind === "part" && hard) g = g * 0.6 + (speed(with_(o.part.slot, inner(o.part)), traits, PRACTICE, 2) - speed(build, traits, PRACTICE, 2)) * 0.4;
        opts.push({ move: { act: "buy", offer: i }, score: g - o.price * coinW });
    });
    for (const s of shopping ? [] : P.SLOTS) {
        if (build[s].id === "none") continue;
        const t = { ...build[s], r: { ...build[s].r } };
        P.train(t);
        opts.push({ move: { act: "train", slot: s }, score: speed(with_(s, t), traits, track, runs) - base });
    }
    // a whole new creature is a gamble: worth it when this one is far behind the field and there's time to build it up
    const field = v.runners.filter((r) => r.seat !== k.seat).map((r) => r.points);
    if (!shopping && coins >= v.me.newHorse && left > v.of / 2 && me.points < Math.max(0, ...field) - 4 && k.rng() < (hard ? 0.5 : 0.25)) opts.push({ move: { act: "newhorse" }, score: 0.8 });
    if (!hard) opts.forEach((o) => { o.score += (k.rng() - 0.5) * 0.8; });
    // a reroll when the shop is bad and coins are plenty
    const best = opts.sort((a, b) => b.score - a.score)[0];
    if (hard && !v.me.rerolled && best.score < 0.15 && coins > 40 && !shopping) return { act: "reroll" };
    return best.move;
}

module.exports = { choose };
