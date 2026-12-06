// Patchwork Derby race sim: runs a whole race up front from the runners' parts, traits and the track, and hands the TV a
// timeline (positions every FRAME seconds plus events like falls and rocket boosts) to play back.
// Each runner moves on its two legs: every leg pushes on its own stride, so mismatched legs surge and lurch, and a long leg
// on one end tips the body (good uphill when the front is longer, good downhill when the back is).
const { SLOTS, def, totals, valueOf } = require("./parts");

const LEN = 470;
const DT = 0.1;
const FRAME = 0.2;
const CAP = 60;
const TRACKS = {
    mud: { name: "Mud Flats", icon: "🥾" },
    hill: { name: "Hill Climb", icon: "🏔️" },
    hurdle: { name: "Hurdle Dash", icon: "🚧" },
    water: { name: "River Run", icon: "🌊" },
    ice: { name: "Ice Rink", icon: "🧊" },
    wind: { name: "Windy Cliffs", icon: "🌬️" },
    curve: { name: "Twisty Canyon", icon: "🌀" },
    down: { name: "Downhill Derby", icon: "📉" },
    grand: { name: "Grand Prix", icon: "🏆" },
};
const KINDS = ["mud", "hill", "hurdle", "water", "ice", "wind", "curve", "down"];
const FALL = { flat: 0.022, mud: 0.045, hill: 0.03, down: 0.09, hurdle: 0.036, water: 0.012, ice: 0.17, wind: 0.055, curve: 0.07 };
// joints: a stiff leg clonks and lurches, a floppy one folds and wobbles
const J_AMP = [1.5, 1, 1.3, 1.7];
const J_FALL = [1.25, 1, 1.2, 1.5];
const zz = (p) => (p && p.z) || 1;
const jn = (p) => (p && p.j !== undefined ? p.j : 1);
// how hard each gait pushes in pulses: 0 is smooth (wheels), bigger is lurchier
const AMP = { step: 0.16, hop: 0.32, roll: 0, rock: 0.26, waddle: 0.22, slither: 0.1, skitter: 0.07 };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// a leg's shove: what it adds to tipping the body
const shove = (p) => (p ? ["spd", "acc", "jump"].reduce((n, k) => n + Math.max(0, valueOf(p, k) || 0), 0) : 0);
const ROLLS = ["roll", "slither", "skitter"];
// the TV's physics decides these itself
const TV_DECIDES = ["fall", "flip", "faceplant", "topple", "trip", "hurdle", "stumble", "finish", "lead", "wobble", "lucky", "droptail", "bumped"];

// a track: mostly its theme, with flats and a bit of something else; the Grand Prix is a bit of everything
function makeTrack(rng, theme) {
    const segs = [];
    let x = 0;
    while (x < LEN) {
        const r = rng();
        const type = theme === "grand" ? (r < 0.25 ? "flat" : KINDS[Math.floor(rng() * KINDS.length)]) : r < 0.55 ? theme : r < 0.85 ? "flat" : KINDS[Math.floor(rng() * KINDS.length)];
        const len = Math.min(LEN - x, 50 + Math.floor(rng() * 70));
        if (segs.length && segs[segs.length - 1].type === type) segs[segs.length - 1].len += len;
        else segs.push({ type, x, len });
        x += len;
    }
    // the first stretch is always flat so everyone gets going
    if (segs[0].type !== "flat") { segs[0].x = 40; segs[0].len -= 40; segs.unshift({ type: "flat", x: 0, len: 40 }); }
    const hurdles = [];
    for (const s of segs) if (s.type === "hurdle") for (let h = s.x + 20; h < s.x + s.len - 5; h += 45) hurdles.push(h);
    return { theme, name: TRACKS[theme].name, icon: TRACKS[theme].icon, len: LEN, segs, hurdles };
}
const segAt = (t, x) => { for (let i = t.segs.length - 1; i >= 0; i--) if (x >= t.segs[i].x) return t.segs[i].type; return "flat"; };

// runner in: { build, traits: [ids], trained, rested, grudge (index of a runner), fav, hate, final }
function setup(r, i) {
    const T = totals(r.build);
    const q = {};
    for (const slot of SLOTS) {
        const p = r.build[slot];
        const d = p && def(slot, p.id);
        if (d && d.q && !(slot === "shoes" && !(def("front", r.build.front.id).foot || def("back", r.build.back.id).foot))) q[d.q] = Math.max(q[d.q] || 0, 0.4 + p.q * 0.6);
    }
    const F = def("front", r.build.front.id), B = def("back", r.build.back.id);
    const junk = SLOTS.filter((s) => r.build[s] && def(s, r.build[s].id).a === "junk").length;
    const animals = {};
    for (const s of SLOTS) if (r.build[s] && r.build[s].id !== "none") { const a = def(s, r.build[s].id).a; if (a !== "junk") animals[a] = (animals[a] || 0) + 1; }
    const pure = Math.max(0, ...Object.values(animals));
    return {
        i, T, q, t: new Set(r.traits || []), r,
        legs: [{ stride: 6 + F.len * zz(r.build.front) * 2.5, amp: AMP[F.gait] * J_AMP[jn(r.build.front)], ph: 0 }, { stride: 6 + B.len * zz(r.build.back) * 2.5, amp: AMP[B.gait] * J_AMP[jn(r.build.back)], ph: Math.PI * 0.7 }],
        jfall: J_FALL[jn(r.build.front)] * J_FALL[jn(r.build.back)], floppy: jn(r.build.front) === 3 || jn(r.build.back) === 3,
        tilt: F.len * zz(r.build.front) - B.len * zz(r.build.back), junk, pure,
        // long legs stride faster but wobble more, a long tail steadies, a long neck stretches for the line
        long: (zz(r.build.front) + zz(r.build.back)) / 2, tailZ: zz(r.build.tail), neckZ: zz(r.build.neck),
        // pitch: each leg's shove tips the body, weight carries the swing, gravity and balance pull it back
        pf: ROLLS.includes(F.gait) ? shove(r.build.front) * 0.3 : shove(r.build.front), pb: ROLLS.includes(B.gait) ? shove(r.build.back) * 0.3 : shove(r.build.back),
        mass: clamp(1 + 0.07 * T.wt, 0.6, 1.9), th: 0, om: 0,
        x: 0, v: 0, stun: 0, boost: 0, boostM: 1, noise: 0, prop: 0, falls: 0, done: null,
        once: { rocket: 1, fire: 1, jet: 2, lucky: 1, drop: 1, honk: 1, loud: 1, roar: 1, jinx: 1 },
        moody: 1, popped: false, back: 0, met: {},
    };
}

function runRace(rng, runners, track) {
    const hs = runners.map(setup);
    const ev = [];
    const frames = [], pitch = [], pace = [];
    const say = (t, h, e) => { if (ev.length < 160) ev.push({ t: Math.round(t * 10) / 10, r: h.i, e }); };
    const has = (h, q) => h.q[q] || 0;
    const tr = (h, t) => h.t.has(t);
    for (const h of hs) {
        if (tr(h, "moody")) { h.moody = rng() < 0.5 ? 1.08 : 0.94; say(0, h, h.moody > 1 ? "goodday" : "badday"); }
        if (has(h, "nap") && rng() < 0.3 * has(h, "nap")) { h.stun = 1 + rng() * 2; say(0, h, "nap"); }
        if (tr(h, "sleepy") && rng() < 0.3) { h.stun = Math.max(h.stun, 1 + rng() * 2); say(0, h, "nap"); }
        if (has(h, "early")) h.x = 2 + 3 * has(h, "early");
    }
    const scare = (t, h, why) => { if (tr(h, "calm") || has(h, "stomp") || has(h, "autopilot")) return; h.stun = Math.max(h.stun, 0.6); say(t, h, why); };
    const fall = (t, h, why) => {
        if (h.once.lucky && (tr(h, "lucky") || has(h, "lucky"))) { h.once.lucky = 0; say(t, h, "lucky"); return; }
        if (h.once.drop && has(h, "drop")) { h.once.drop = 0; say(t, h, "droptail"); return; }
        let d = why === "flip" ? 1.4 : why === "faceplant" ? 1.9 : why === "topple" ? 2.6 : 1.6;
        if (has(h, "shell")) d *= 0.25;
        if (has(h, "squish") || has(h, "padded") || tr(h, "rubber")) d *= 0.5;
        if (has(h, "getup") || has(h, "tuck")) d *= 0.6;
        if (tr(h, "fragile")) d *= 2;
        h.stun = Math.max(h.stun, d);
        h.fell = true;
        h.falls++;
        if (has(h, "float") && !h.popped && rng() < 0.3) { h.popped = true; say(t, h, "pop"); }
        else say(t, h, why || "fall");
        for (const o of hs) if (o !== h && tr(o, "scaredy") && Math.abs(o.x - h.x) < 25 && !o.done) scare(t, o, "scared");
    };

    // how well this runner goes on a kind of ground
    const terr = (h, seg) => {
        const T = h.T;
        let f = 1;
        if (seg === "mud") f = has(h, "mudlark") || tr(h, "mudder") ? 1 : clamp(0.35 + 0.07 * T.grip + (has(h, "sweep") ? 0.1 : 0), 0.3, 1.05);
        else if (seg === "hill") f = clamp(0.38 + 0.07 * T.climb + 0.04 * h.tilt + (tr(h, "mountain") ? 0.12 : 0), 0.3, 1.15);
        else if (seg === "down") f = 1.12 - 0.03 * h.tilt + (tr(h, "demon") ? 0.12 : 0) + (has(h, "glide") ? 0.1 : 0) + (has(h, "roll") ? 0.25 : 0) + (has(h, "umbrella") ? 0.08 : 0);
        else if (seg === "water") f = clamp(0.3 + 0.08 * T.swim, 0.3, 1.2) * (tr(h, "waterbaby") ? 1.15 : 1) * (tr(h, "hydrophobe") ? 0.7 : 1) * (has(h, "frenzy") ? 1.25 : 1) * (has(h, "boat") ? 1.2 : 1) * (has(h, "outboard") ? 1.6 : 1) * (has(h, "soggy") ? 0.75 : 1) * (has(h, "quack") ? 1.05 : 1) * (has(h, "graceful") ? 1.06 : 1);
        else if (seg === "ice") f = has(h, "skate") || has(h, "iceskate") ? 1.25 : clamp(0.55 + 0.04 * T.grip + (has(h, "snowshoe") ? 0.25 : 0), 0.5, 1.05);
        else if (seg === "wind") f = has(h, "sail") ? 1.35 : tr(h, "bigbones") ? 1 : clamp(0.55 + 0.07 * T.wt - (has(h, "umbrella") ? 0.15 : 0) - (has(h, "float") ? 0.1 : 0), 0.35, 1);
        else if (seg === "curve") f = clamp(0.5 + 0.06 * T.bal + (has(h, "corner") ? 0.15 : 0) + (tr(h, "cutter") ? 0.12 : 0) + (has(h, "sideways") ? 0.15 : 0) + (has(h, "graceful") ? 0.06 : 0) - (has(h, "long") ? 0.12 : 0), 0.4, 1.1);
        if (seg === "mud" && has(h, "boing")) f *= 0.6;
        if (has(h, "wheel") || has(h, "unicycle")) f *= seg === "flat" || seg === "down" ? 1.2 : seg === "mud" || seg === "water" ? 0.5 : 1;
        if (has(h, "tread") || has(h, "skitter")) f = Math.max(f, has(h, "tread") ? 0.8 : 0.7);
        if (has(h, "outboard") && seg !== "water") f *= 0.92;
        if (has(h, "sail") && seg !== "wind") f *= 0.95;
        if (has(h, "strut")) f *= seg === "flat" ? 1.1 : 0.93;
        if (has(h, "sideways") && seg === "flat") f *= 0.94;
        return f;
    };
    let t = 0, lastAll = null;
    let order = hs.map((h) => h.i);
    while (t < CAP + 3) {
        const lead = Math.max(...hs.map((h) => h.x));
        const lastX = Math.min(...hs.filter((h) => !h.done).map((h) => h.x).concat([lead]));
        for (const h of hs) {
            const T = h.T;
            const seg = segAt(track, h.x);
            const p = clamp(h.x / track.len, 0, 1);
            if (h.stun > 0) { if (!h.fell) h.pace = 0; h.th *= 0.7; h.om = 0; h.stun -= DT; h.v = Math.max(0, h.v - 30 * DT); h.x += h.v * DT; continue; }
            h.fell = false;
            let f = terr(h, seg);

            // stamina fades the second half
            let drain = clamp(0.32 - 0.035 * T.stam, 0, 0.32) * (has(h, "sprinter") ? 2 : 1) * (tr(h, "lungs") ? 0.5 : 1) * (has(h, "whip") ? 1.4 : 1) * (has(h, "saggy") ? 1.3 : 1);
            if (tr(h, "oldtimer")) drain = 0;
            let m = 1 - drain * Math.max(0, (p - 0.35) / 0.65);

            // the runner's mood this moment
            const place = hs.filter((o) => o.x > h.x).length;
            const ahead = hs.filter((o) => o !== h && o.x > h.x).sort((a, b) => a.x - b.x)[0];
            const gap = ahead ? ahead.x - h.x : 999;
            m *= h.moody * (has(h, "sparkle") ? 1.04 : 1) * (h.popped ? 0.85 : 1);
            if (tr(h, "showoff") && place === 0) m *= 1.08;
            if (tr(h, "underdog") && h.x <= lastX + 0.01) m *= 1.1;
            if (tr(h, "lazy") && place === 0 && h.x - Math.max(...hs.filter((o) => o !== h).map((o) => o.x)) > 40) m *= 0.85;
            if (tr(h, "closer") && p > 0.75) m *= 1.1;
            if (tr(h, "frontrunner")) m *= p < 0.3 ? 1.1 : p > 0.7 ? 0.95 : 1;
            if (tr(h, "drafter") && gap > 3 && gap < 15) m *= 1.08;
            if (has(h, "magnet") && gap > 3 && gap < 20) m *= 1 + 0.1 * has(h, "magnet");
            if ((tr(h, "copycat") || has(h, "follow")) && lead - h.x < 30 && lead - h.x > 3) m *= 1.06;
            if (has(h, "charge") && place >= 2) m *= 1 + 0.1 * has(h, "charge");
            if (tr(h, "heart") && p > 0.8 && lead - h.x < 20 && place > 0) m *= 1.15;
            if (tr(h, "grudge") && h.r.grudge !== undefined && hs[h.r.grudge] && hs[h.r.grudge].x > h.x) m *= 1.1;
            if (tr(h, "spoiled")) m *= h.r.trained ? 1.08 : 0.95;
            if (tr(h, "snacky") && h.r.rested) m *= 1.07;
            if (tr(h, "gearhead")) m *= 1 + 0.02 * h.junk;
            if (tr(h, "oldtimer")) m *= 0.95;
            if (tr(h, "homebody") && h.r.fav === track.theme) m *= 1.1;
            if (tr(h, "picky") && h.r.hate === track.theme) m *= 0.9;
            if (tr(h, "stage") && h.r.final) m *= 0.93;
            if (tr(h, "clutch") && h.r.final) m *= 1.08;
            if (tr(h, "confident")) m *= 1.04;
            if (tr(h, "nervous") && t < 2) m *= 0.5;
            if ((tr(h, "quickstart") || has(h, "early")) && t < 3) m *= 1.3;
            if (has(h, "dozy") && t < 2) m *= 0.6;
            if (has(h, "showy")) m *= 0.97;
            if (h.pure >= 5) m *= 1.1; else if (h.pure >= 3) m *= 1.05;
            if (h.junk >= 4 && seg === "flat") m *= 1.08;
            if (has(h, "breeze") && seg === "flat") m *= 1.04;
            for (const o of hs) if (has(o, "boombox") && Math.abs(o.x - h.x) < 20) m *= o === h ? 1.06 : 1.03;
            if (has(h, "propeller")) { h.prop = seg === "flat" || seg === "down" ? Math.min(0.3 * has(h, "propeller"), h.prop + 0.012) : Math.max(0, h.prop - 0.03); m *= 1 + h.prop; }

            // random moments
            const roll = rng();
            if (has(h, "stubborn") && roll < 0.006 * has(h, "stubborn")) { h.stun = 1 + rng(); say(t, h, "stop"); }
            else if (tr(h, "stubborn") && roll < 0.005) { h.stun = 1; say(t, h, "stop"); }
            else if (has(h, "forgetful") && roll < 0.004) { h.back = 1.2; say(t, h, "uturn"); }
            else if (has(h, "squirrel") && roll < 0.005) { h.stun = 0.8; say(t, h, "squirrel"); }
            else if (has(h, "creaky") && roll < 0.002) { h.stun = 0.5; say(t, h, "creak"); }
            else if (has(h, "veer") && roll < 0.02) { h.boost = 1; h.boostM = 0.8; }
            else if (has(h, "glitch") && roll < 0.008) { if (rng() < 0.5) { h.stun = 1; say(t, h, "reboot"); } else { h.boost = 2; h.boostM = 1.35; say(t, h, "overclock"); } }
            else if ((tr(h, "hyper") || has(h, "bees")) && roll < 0.012) { h.boost = 1.5; h.boostM = 1.25; say(t, h, has(h, "bees") ? "bees" : "burst"); }
            else if (tr(h, "zoomies") && roll < 0.01) { h.boost = 1.2; h.boostM = rng() < 0.7 ? 1.35 : 0.7; say(t, h, "zoomies"); }
            else if (has(h, "tongue") && roll < 0.01) { h.boost = 0.6; h.boostM = 1.2; say(t, h, "fly"); }
            else if (has(h, "skittish") && roll < 0.006) { h.stun = 0.4; h.boost = 1.6; h.boostM = 1.3; say(t, h, "spooked"); }
            else if (has(h, "whip") && roll < 0.015) { h.boost = 1; h.boostM = 1.15 + 0.1 * has(h, "whip"); }
            if (h.once.jinx && tr(h, "jinxed") && p > 0.2 && rng() < 0.01) { h.once.jinx = 0; h.stun = 1; say(t, h, "stumble"); }
            // the big one-shot boosts: when behind past halfway, or when it just feels right
            if (h.once.rocket && has(h, "rocket") && p > 0.35 && (place > 0 || p > 0.7 || rng() < 0.01)) {
                h.once.rocket = 0;
                if (rng() < 0.18 - 0.1 * has(h, "rocket")) { h.stun = 2.5; say(t, h, "boom"); } else { h.boost = 3; h.boostM = 1.5 + 0.3 * has(h, "rocket"); say(t, h, "rocket"); }
            }
            if (h.once.fire && has(h, "fire") && p > 0.5 && rng() < 0.03) { h.once.fire = 0; h.boost = 2; h.boostM = 1.4; say(t, h, "fire"); }
            if (h.once.jet && has(h, "jetpack") && p > 0.15 * (3 - h.once.jet) * 2 && rng() < 0.03) { h.once.jet--; h.boost = 1.5; h.boostM = 1.35; say(t, h, "jet"); }
            if (ahead && gap < 12 && !ahead.done) {
                if (h.once.honk && has(h, "honk")) { h.once.honk = 0; say(t, h, "honk"); scare(t, ahead, "scared"); }
                else if (h.once.loud && tr(h, "loud")) { h.once.loud = 0; say(t, h, "shout"); scare(t, ahead, "scared"); }
            }
            if (h.once.roar && has(h, "roar") && t > 1.5) { h.once.roar = 0; if (ahead) { say(t, h, "roar"); scare(t, ahead, "scared"); } }
            if (h.boost > 0) { h.boost -= DT; m *= h.boostM; }

            h.noise = clamp(h.noise + (rng() - 0.5) * 0.04, -0.12, 0.12);
            if (h.floppy && rng() < 0.006) { h.stun = 0.7; say(t, h, "wobble"); }
            const top = 15 + 1.8 * Math.max(0.5, T.spd) + 5 * (h.long - 1);
            const target = top * f * m * (1 + h.noise);
            h.pace = m * (1 + h.noise);
            const acc = (6 + 2 * Math.max(0, T.acc)) * clamp(1.2 - 0.05 * T.wt, 0.6, 1.3);
            h.v = h.v < target ? Math.min(target, h.v + acc * DT) : Math.max(target, h.v - 25 * DT);
            if (has(h, "autopilot")) h.noise = 0;
            // each leg pushes on its own stride: the surges add up, out of step legs lurch
            let pulse = 0;
            for (const L of h.legs) { L.ph += (h.v * DT / L.stride) * Math.PI * 2; pulse += L.amp * Math.sin(L.ph); }
            const lurch = Math.abs(h.legs[0].amp * Math.sin(h.legs[0].ph) - h.legs[1].amp * Math.sin(h.legs[1].ph));
            // rearing up and nosing down: 4 small steps per tick, the legs' phases eased between
            const vk = clamp(h.v / 20, 0, 1.4);
            for (let k = 1; k <= 4; k++) {
                const back = (1 - k / 4) * (h.v * DT / 1) * Math.PI * 2;
                const sF = Math.max(0, Math.sin(h.legs[0].ph - back / h.legs[0].stride)) * clamp(1 - (h.th - 20) / 30, 0, 1);
                const sB = Math.max(0, Math.sin(h.legs[1].ph - back / h.legs[1].stride)) * clamp(1 + (h.th + 15) / 25, 0, 1);
                const al = 120 * h.mass * vk * (h.pf * sF - h.pb * sB) - (20 + 2 * Math.max(0, T.bal)) * h.th / h.mass - (h.th < -12 ? 90 * (h.th + 12) : 0) - (2.3 / h.mass) * h.om;
                h.om += al * DT / 4;
                h.th += h.om * DT / 4;
            }
            if (h.th > 80 || h.th < -55) { const up = h.th > 0; h.th = 0; h.om = 0; fall(t, h, up ? "topple" : "faceplant"); }
            let dx = h.v * (1 + pulse * 0.5) * clamp(1 - Math.abs(h.th) / 110, 0.45, 1) * DT;
            if (h.back > 0) { h.back -= DT; dx = -dx * 0.5; }
            const was = h.x;
            h.x += dx;
            if (h.done !== null) continue;

            // falling over: terrain, balance, wobbly legs and a long leg on one end all add up
            let fm = clamp(1.7 - 0.13 * T.bal, 0.15, 2.2) * (1 + 0.12 * Math.abs(h.tilt)) * (1 + lurch * 2.5) * h.jfall;
            fm *= (1 + 0.8 * Math.max(0, h.long - 1)) * (1.15 - 0.15 * h.tailZ);
            if (has(h, "bow")) fm *= 0.4;
            if (has(h, "tall") || has(h, "unicycle")) fm *= 2;
            if (has(h, "bobble") || has(h, "floppy")) fm *= 1.25;
            if (has(h, "lookout")) fm *= 0.7;
            if (has(h, "blind")) fm *= 1.4;
            if (has(h, "comfy")) fm *= 0.85;
            if (tr(h, "clumsy")) fm *= 1.5;
            if (tr(h, "nervous")) fm *= 1.2;
            if (tr(h, "surefoot")) fm *= 0.5;
            if (tr(h, "shaken")) fm *= 1.3;
            if (tr(h, "veteran")) fm *= 0.85;
            if (seg === "ice" && (tr(h, "icy") || has(h, "skate") || has(h, "iceskate"))) fm *= 0.4;
            if (seg === "down" && has(h, "chute")) fm = 0;
            if (has(h, "tread") || has(h, "autopilot")) fm *= 0.6;
            if (has(h, "panic") && h.boost > 0 && h.boostM > 1.2) fm *= 1.5;
            if (rng() < FALL[seg] * DT * fm) fall(t, h, h.v > 24 && rng() < 0.35 ? "flip" : (seg === "hill" || seg === "mud") && rng() < 0.45 ? "faceplant" : "fall");

            // hurdles crossed this tick
            for (const hx of track.hurdles) if (was < hx && h.x >= hx) {
                let clean = clamp(0.3 + 0.085 * T.jump + (tr(h, "jumper") ? 0.15 : 0) + (has(h, "lookout") ? 0.08 : 0), 0.08, 0.97);
                if (has(h, "boing") || has(h, "glide") || has(h, "float")) clean = 1;
                if (rng() < clean) {
                    if (T.jump > 6 || has(h, "boing") || has(h, "bound")) { h.boost = 1; h.boostM = 1.15; }
                } else { h.stun = Math.max(h.stun, 0.9); h.x = hx - 1; say(t, h, "hurdle"); }
            }
            const reach = (has(h, "reach") ? 2 + 3 * has(h, "reach") : 0) + Math.max(0, h.neckZ - 1) * 4;
            if (h.x + reach >= track.len) { h.done = t; say(t, h, "finish"); }
        }

        // overtakes: bumpers shove, spooky and stingy runners rattle whoever passes, panicky ones bolt
        const now = hs.slice().sort((a, b) => b.x - a.x).map((h) => h.i);
        for (let k = 0; k < now.length; k++) {
            const a = hs[now[k]];
            const wasK = order.indexOf(a.i);
            if (wasK <= k || a.done !== null) continue;
            for (let j = k + 1; j <= wasK && j < now.length; j++) {
                const b = hs[now[j]];
                if (b.done !== null || Math.abs(a.x - b.x) > 5 || t - (a.met[b.i] || -9) < 4) continue;
                a.met[b.i] = t;
                if (tr(a, "bumper") && !(tr(b, "calm") || has(b, "stomp"))) { b.stun = Math.max(b.stun, 0.5); say(t, b, "bumped"); }
                if ((has(b, "spooky") || has(b, "sting")) && !(tr(a, "calm") || has(a, "stomp"))) { a.stun = Math.max(a.stun, 0.4); say(t, a, has(b, "sting") ? "stung" : "spooked"); }
                if (has(b, "panic") && b.stun <= 0) { b.boost = 1; b.boostM = 1.3; if (rng() < 0.25) fall(t, b, "trip"); else say(t, b, "panic"); }
            }
        }
        if (now[0] !== order[0] && t > 1) say(t, hs[now[0]], "lead");
        order = now;

        t += DT;
        if (Math.round(t / DT) % Math.round(FRAME / DT) === 0) { frames.push(hs.map((h) => Math.round(h.x * 10) / 10)); pitch.push(hs.map((h) => Math.round(h.th))); pace.push(hs.map((h) => Math.round((h.pace || 0) * 100) / 100)); }
        if (hs.every((h) => h.done !== null)) { if (lastAll === null) lastAll = t; if (t - lastAll > 2) break; }
        if (t >= CAP && lastAll === null) break;
    }
    // unfinished runners rank by how far they got
    const time = hs.map((h) => (h.done !== null ? Math.round(h.done * 100) / 100 : CAP + (track.len - h.x) / 10));
    const finish = hs.map((h) => h.i).sort((a, b) => time[a] - time[b]);
    // what the TV needs to run the race itself with physics: each runner's speed, grip on each ground, jump, and its moods over time
    const plan = {
        frame: FRAME, pace,
        runners: hs.map((h) => ({
            top: Math.round((15 + 1.8 * Math.max(0.5, h.T.spd) + 5 * (h.long - 1)) * 10) / 10,
            acc: Math.round((6 + 2 * Math.max(0, h.T.acc)) * clamp(1.2 - 0.05 * h.T.wt, 0.6, 1.3) * 10) / 10,
            jump: has(h, "boing") || has(h, "glide") || has(h, "float") ? 1 : Math.round(clamp(0.3 + 0.085 * h.T.jump + (tr(h, "jumper") ? 0.15 : 0) + (has(h, "lookout") ? 0.08 : 0), 0.08, 0.97) * 100) / 100,
            bal: Math.round(h.T.bal * 10) / 10, wt: Math.round(h.T.wt * 10) / 10,
            tf: Object.fromEntries(Object.keys(FALL).map((k) => [k, Math.round(terr(h, k) * 100) / 100])),
        })),
        ev: ev.filter((e) => !TV_DECIDES.includes(e.e)),
    };
    return { frame: FRAME, frames, pitch, plan, ev, time, finish, falls: hs.map((h) => h.falls), len: track.len };
}

module.exports = { TRACKS, KINDS, LEN, makeTrack, runRace };
