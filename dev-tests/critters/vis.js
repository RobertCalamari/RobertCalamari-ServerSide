// screenshots: /play/critters with 2 phones (375 × 812) + 6 bots, the TV at 1920 × 1080 and 1280 × 720, then the how-to slides
// CI_SITE (default http://localhost:5062), CI_PORT (4020), CI_SITE_DIR (the robertcalamari folder), CI_DAYS (days to play, 5)
const fs = require("fs");
const path = require("path");
const { launch, wait } = require("./cdp");
const SITE = process.env.CI_SITE || "http://localhost:5062";
const SV = "?server=http://localhost:" + (process.env.CI_PORT || 4020);
const DAYS = Number(process.env.CI_DAYS || 5);
const notes = [];
const say = (...a) => { console.log(...a); notes.push(a.join(" ")); };

(async () => {
  const b = await launch();
  try {
    const A = await b.page(375, 812), B = await b.page(375, 812);
    const tv = await b.page(1920, 1080, false), tv2 = await b.page(1280, 720, false);
    const scroll = (p) => p.ev("document.documentElement.scrollHeight > innerHeight + 1 || document.documentElement.scrollWidth > innerWidth + 1");
    const side = async (label) => say(label, "phone A sideways:", await A.overflowX(), "B:", await B.overflowX(), "tv1080 scroll:", await scroll(tv), "tv720 scroll:", await scroll(tv2));
    await A.go(SITE + "/play/critters" + SV);
    await A.type("input[autocomplete=nickname]", "Rob");
    await A.click("Make a room");
    await wait(1500);
    const code = await A.ev("JSON.parse(sessionStorage.getItem('gamenight-seat')).code");
    say("room", code);
    await B.go(SITE + "/play/critters" + SV);
    await B.type("input[autocomplete=nickname]", "Samantha");
    await B.type("input[aria-label='Room code']", code);
    await B.click("Join");
    await wait(900);
    for (const t of [tv, tv2]) { await t.go(SITE + "/play/critters" + SV); await t.type("input[aria-label='Room code']", code); await t.click("Show on a TV"); await wait(900); }
    for (let i = 0; i < 6; i++) { await A.click(i % 2 ? "Easy" : "Hard", ".lb-addbot button"); await wait(250); }
    await A.full("ci-phone-lobby");
    await A.click("▶");
    await wait(1500);
    const phase = (p) => p.ev("(()=>{const t=document.body.innerText;return document.querySelector('.ci-species')?'pick':/Morning shop/.test(t)?'build':document.querySelector('.ci-sun')?'day':document.querySelector('.ci-night')&&/Continue to the morning|Waiting/.test(t)&&!/Morning shop/.test(t)?'night':document.querySelector('.ci-island.tap')?'home':document.querySelector('.duel-result,.gn-live-head')?'done':'?'})()");
    // tap somewhere on the island: a lit square, a ringed bush, or a fraction of the way across
    const tapIsland = (p, sel, fx = 0.5, fy = 0.5) => p.ev(`(()=>{const isl=document.querySelector('.ci-island');const r=isl.getBoundingClientRect();const all=${sel ? `[...document.querySelectorAll(${JSON.stringify(sel)})]` : "[]"};const el=all[Math.floor(Math.random()*all.length)];const q=el?el.getBoundingClientRect():null;const x=q?q.left+q.width/2:r.left+r.width*${fx};const y=q?q.top+q.height/2:r.top+r.height*${fy};for(const t of ['mousemove','click'])isl.dispatchEvent(new MouseEvent(t,{bubbles:true,clientX:x,clientY:y}));return !!el||!${!!sel}})()`);
    // pick: both phones want the same species, so the roll shows up
    await A.full("ci-phone-pick");
    await tv.shot("ci-tv-pick-1080");
    await tv2.shot("ci-tv-pick-720");
    await A.click("Bunnies");
    await B.click("Bunnies");
    await wait(600);
    await A.shot("ci-phone-picked");
    await side("pick");
    for (let i = 0; i < 40 && (await phase(A)) === "pick"; i++) {
      await A.click("Mice"); await B.click("Squirrels"); await wait(500);
    }
    say("after pick, A sees:", (await A.text()).slice(0, 160).replace(/\n/g, " | "));
    await wait(400);
    await A.shot("ci-phone-home");
    await tv.shot("ci-tv-home-1080");
    for (let i = 0; i < 40 && (await phase(A)) === "home"; i++) { await tapIsland(A, ".okcell"); await tapIsland(B, ".okcell"); await wait(700); if (i === 0) { await A.shot("ci-phone-home-placed"); await tv2.shot("ci-tv-home-720"); } }
    let day = 0, shots = {};
    const t0 = Date.now();
    while (Date.now() - t0 < 15 * 60000) {
      const ph = await phase(A);
      const d = await A.ev("(()=>{const m=document.body.innerText.match(/Day (\\d+)\\//);return m?+m[1]:0})()");
      if (ph === "done") break;
      if (ph === "build" && !shots["b" + d]) {
        shots["b" + d] = 1;
        day = d;
        if (d > DAYS) break;
        await wait(800);
        if (d === 1 || d === DAYS) { await A.full("ci-phone-shop-d" + d); await tv.shot("ci-tv-shop-1080-d" + d); await tv2.shot("ci-tv-shop-720-d" + d); await side("shop d" + d); }
        await A.click("Bigger den");
        await wait(400);
        if (await A.click("Fence", ".ci-items button")) {
          await wait(300);
          const ok = await tapIsland(A, ".okpen");
          await wait(300);
          if (d === 1) await A.shot("ci-phone-fence");
          if (ok) await A.click("Place here");
          await wait(300);
        }
        await A.click("Berry bush", ".ci-items button");
        await wait(300);
        await tapIsland(A, ".okcell");
        await A.click("Place here");
        await wait(300);
        if (d === 1) await A.full("ci-phone-shop-bought");
        await A.click("Start the day");
        await B.click("Start the day");
      }
      if (ph === "day" && !shots["d" + d]) {
        shots["d" + d] = 1;
        await wait(5000);
        if (d === 1 || d === DAYS) { await A.full("ci-phone-day-d" + d); }
        if (d % 2) { await A.click("Lay a lure"); await wait(200); await tapIsland(A, null, 0.5, 0.5); } else await A.click("Ring the bell");
        await B.click("Ring the bell");
        await wait(1500);
        if (d === 1 || d === DAYS) { await A.shot("ci-phone-called-d" + d); await tv.shot("ci-tv-day-1080-d" + d); await tv2.shot("ci-tv-day-720-d" + d); await side("day d" + d); }
        if (d === DAYS) {
          const n = await tv.ev("({critters:document.querySelectorAll('.ci-island .critter').length,preds:document.querySelectorAll('.ci-island .pred').length,pickups:document.querySelectorAll('.ci-island .pickup').length,bushes:document.querySelectorAll('.ci-island .bush').length,items:document.querySelectorAll('.ci-island .item,.ci-island .pen').length})");
          say("tv entities on day", d, JSON.stringify(n));
          // how long a frame takes on the TV while everything moves
          const fps = await tv.ev("new Promise(r=>{let n=0;const t=performance.now();const f=()=>{n++;if(performance.now()-t<3000)requestAnimationFrame(f);else r(Math.round(n/3))};requestAnimationFrame(f)})");
          say("tv frames per second (headless):", fps);
        }
      }
      if (ph === "night" && !shots["n" + d]) {
        shots["n" + d] = 1;
        await wait(800);
        if (d === 1 || d === DAYS) { await A.full("ci-phone-night-d" + d); await tv.shot("ci-tv-night-1080-d" + d); await side("night d" + d); }
        await A.click("Continue to the morning");
        await B.click("Continue to the morning");
      }
      await wait(400);
    }
    say("played to day", day);

    // the how-to slides on a TV window from a one-device night
    const g = fs.readFileSync(path.join(process.env.CI_SITE_DIR || "C:/Users/D/Documents/New folder/robertcalamari", "src/robbie/guides.js"), "utf8");
    const steps = JSON.parse(g.match(/^\s+critters: ("(?:[^"\\]|\\.)*"),\r?$/m)[1]);
    const n = steps.split("\n").length;
    const R = await b.page(1280, 720, false);
    await R.go(SITE + "/robbiesgame?tv=1");
    for (let k = 0; k < n; k++) {
      const night = { players: [], games: [{ id: "g1", site: "critters", name: "Critter Island", icon: "🏝️", mins: 25, steps, done: false }], at: 0, mute: true, screen: "how", how: { step: k, at: 0, auto: false, run: "x" + k } };
      await R.ev(`(()=>{localStorage.setItem('robbiesGame', ${JSON.stringify(JSON.stringify(night))});window.dispatchEvent(new StorageEvent('storage',{key:'robbiesGame'}));return 1})()`);
      await wait(k === 0 ? 3000 : 2600);
      await R.shot("ci-slide-" + String(k + 1).padStart(2, "0"));
    }
    say("slides", n, "scroll", await scroll(R));
  } catch (e) {
    console.log("ERR", e);
  } finally {
    b.close();
    fs.writeFileSync(path.join(process.env.CI_SHOTS || path.join(__dirname, "shots"), "vis-notes.txt"), notes.join("\n"));
  }
})();
