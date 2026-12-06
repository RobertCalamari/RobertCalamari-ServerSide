// Patchwork Derby physics bench: random creatures on random tracks, and how the races look to someone watching.
// node dev-tests/derby/bench.js [races]
// falls: per race; "for no reason" = on plain ground, nowhere near a hurdle. jerks: frames where the body spins more than
// 25 degrees in 1/15 s. slide: ground covered while lying down. finished: share of runners that reach the line.
const P = require("../../games/duels/derby/parts.js");
const R = require("../../games/duels/derby/race.js");
const RG = require("../../games/duels/derby/ragdoll.js");
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

Object.assign(RG.KNOBS, JSON.parse(process.env.K || "{}"));
const races = +process.argv[2] || 40;
const st = { falls: 0, plain: 0, jerks: 0, slide: 0, done: 0, runners: 0, secs: 0, down: 0, frames: 0, byLeg: {} };
const themes = Object.keys(R.TRACKS);
for (let g = 0; g < races; g++) {
    const rng = mulberry(1000 + g);
    let uid = 0;
    const build = () => Object.fromEntries(P.SLOTS.map((s) => {
        const id = (s === "gear" || s === "shoes") && rng() < 0.35 ? "none" : P.pick(rng, P.PARTS[s]).id;
        return [s, P.makePart(rng, s, id, 0.3 + rng() * 0.4, ++uid)];
    }));
    const builds = [0, 1, 2, 3].map(build);
    const track = R.makeTrack(rng, themes[g % themes.length]);
    const plan = R.runRace(rng, builds.map((b) => ({ build: b, traits: [], final: false })), track).plan;
    const sim = RG.raceSim(builds.map((b) => Object.fromEntries(P.SLOTS.map((s) => [s, P.show(b[s])]))), plan, track);
    const seg = (x) => { let s = track.segs[0]; for (const q of track.segs) if (x >= q.x) s = q; return s.type; };
    for (const e of sim.ev) if (e.e === "fall") {
        st.falls++;
        const f = sim.rec[Math.min(sim.rec.length - 1, Math.round(e.t * sim.fps))][e.r], x = f[0] * RG.SCALE;
        const near = track.hurdles.some((h) => x > h - 15 && x < h + 30);
        if (!near && ["flat", "water", "wind", "curve"].includes(seg(x))) {
            st.plain++;
            const k = builds[e.r].front.id + "/" + builds[e.r].back.id;
            st.byLeg[k] = (st.byLeg[k] || 0) + 1;
        }
    }
    for (let i = 0; i < 4; i++) {
        st.runners++;
        if (sim.time[i] < 60) st.done++;
        for (let k = 1; k < sim.rec.length; k++) {
            const a = sim.rec[k - 1][i], b = sim.rec[k][i];
            let d = Math.abs(b[2] - a[2]); if (d > 180) d = 360 - d;
            if (d > 25) st.jerks++;
            if (Math.abs(b[2]) > 30 && Math.abs(b[2]) <= 70) st.lean = (st.lean || 0) + 1;
            if (Math.abs(b[2]) > 70) { st.down++; st.slide += Math.max(0, b[0] - a[0]) * RG.SCALE; }
            st.frames++;
        }
    }
    st.secs += sim.rec.length / sim.fps;
}
const per = (x) => (x / races).toFixed(2);
console.log(races + " races: length " + (st.secs / races).toFixed(1) + " s, finished " + Math.round((100 * st.done) / st.runners) + "%");
console.log("falls " + per(st.falls) + " a race, for no reason " + per(st.plain) + ", jerks " + per(st.jerks) + ", time lying down " + ((100 * st.down) / st.frames).toFixed(1) + "%, leaning 30-70° " + ((100 * (st.lean || 0)) / st.frames).toFixed(1) + "%, slide while down " + per(st.slide) + " units");
const worst = Object.entries(st.byLeg).sort((a, b) => b[1] - a[1]).slice(0, 6);
if (worst.length) console.log("no-reason falls by legs: " + worst.map(([k, v]) => k + " " + v).join(", "));
