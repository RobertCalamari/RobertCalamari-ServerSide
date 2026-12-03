// screenshots: /vending on phones (375 x 812) and the TV (1920 x 1080, 1280 x 720), the fishing game, the how-to slides
// CS_SITE (default http://localhost:5066), CS_PORT (server, 4024), CS_SITE_DIR (the site repo, for guides.js)
const fs = require("fs");
const path = require("path");
const { launch, wait } = require("./cdp");
const SITE = process.env.CS_SITE || "http://localhost:5066";
const SV = "?server=http://localhost:" + (process.env.CS_PORT || 4024);
const notes = [];
const say = (...a) => { console.log(...a); notes.push(a.join(" ")); };
const OUT = process.env.CS_SHOTS || path.join(__dirname, "shots");

(async () => {
  const b = await launch();
  try {
    const A = await b.page(375, 812), B = await b.page(375, 812);
    const tv = await b.page(1920, 1080, false), tv2 = await b.page(1280, 720, false);
    const scroll = (p) => p.ev("document.documentElement.scrollHeight > innerHeight + 1 || document.documentElement.scrollWidth > innerWidth + 1");
    const side = async (label) => say(label, "| phone A sideways:", await A.overflowX(), "B:", await B.overflowX(), "| tv1080 scroll:", await scroll(tv), "tv720 scroll:", await scroll(tv2));
    const phase = (p) => p.ev("(document.querySelector('.vs-head .ph')||{}).textContent||''");
    const has = (p, sel) => p.ev("!!document.querySelector(" + JSON.stringify(sel) + ")");
    const untilP = async (fn, ms = 90000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(400); } return false; };
    const js = (p, f) => p.ev("(" + f + ")()");
    await A.go(SITE + "/vending" + SV);
    await A.type("input[autocomplete=nickname]", "Rob");
    await A.click("Make a room");
    await wait(1500);
    const code = await A.ev("JSON.parse(sessionStorage.getItem('gamenight-seat')).code");
    say("room", code);
    await B.go(SITE + "/vending" + SV);
    await B.type("input[autocomplete=nickname]", "Samantha");
    await B.type("input[aria-label='Room code']", code);
    await B.click("Join");
    await wait(900);
    for (const t of [tv, tv2]) { await t.go(SITE + "/vending" + SV); await t.type("input[aria-label='Room code']", code); await t.click("Show on a TV"); await wait(900); }
    for (let i = 0; i < 4; i++) { await A.click(i % 2 ? "Easy" : "Hard", ".lb-addbot button"); await wait(250); }
    await A.full("cs-phone-lobby");
    await A.click("▶");
    await wait(1800);
    await A.full("cs-phone-packs");
    await tv.shot("cs-tv-prep-1080"); await tv2.shot("cs-tv-prep-720");
    await side("prep");
    const buyTop = () => js(A, () => { const bs = [...document.querySelectorAll(".vs-stk button")].filter((x) => !x.disabled); if (!bs.length) return false; bs[bs.length - 1].click(); return true; });
    for (let k = 0; k < 3; k++) { await buyTop(); await wait(500); }
    await A.click("Rip");
    await wait(900);
    await A.shot("cs-phone-rip-pack");
    await A.click("Tear it open");
    await wait(1200);
    await A.click("Flip all");
    await wait(1500);
    await A.shot("cs-phone-rip-cards");
    for (let k = 0; k < 2; k++) { await A.click("Rip another"); await wait(900); await A.click("Tear it open"); await wait(1000); await A.click("Flip all"); await wait(600); }
    await A.click("Done");
    await wait(500);
    await A.click("Table", ".vs-tabs button");
    await wait(300);
    for (let k = 0; k < 4; k++) {
      await A.ev("(()=>{const s=document.querySelectorAll('.vs-spot')[" + k + "];s&&s.click();return 1})()");
      await wait(300);
      if (k === 0) await A.shot("cs-phone-picker");
      await A.ev("(()=>{const x=document.querySelector('.vs-pick button');x&&x.click();return 1})()");
      await wait(300);
      if (k === 0) await A.shot("cs-phone-tiers");
      await A.ev("(()=>{const x=document.querySelector('.vs-tiers .tier.fair');x&&x.click();return 1})()");
      await wait(400);
    }
    await A.full("cs-phone-table");
    await A.click("Wanted", ".vs-tabs button");
    await wait(300);
    await A.full("cs-phone-wanted");
    await side("table");
    await tv.shot("cs-tv-prep2-1080");
    await A.click("Open my booth");
    await B.click("Open my booth");
    await untilP(async () => /Doors/.test(await phase(A)), 30000);
    await wait(6000);
    await tv.shot("cs-tv-floor-1080"); await tv2.shot("cs-tv-floor-720");
    await side("rush");
    let shotOffer = 0;
    await untilP(async () => {
      if (await has(A, ".vs-offer")) { if (!shotOffer++) { await A.full("cs-phone-offer"); await side("offer"); } await A.click("No thanks"); }
      if (await has(B, ".vs-offer")) await B.click("Deal");
      if (shotOffer === 3) { await tv.shot("cs-tv-floor2-1080"); await tv2.shot("cs-tv-floor2-720"); shotOffer++; }
      return /Closing/.test(await phase(A));
    }, 75000);
    await wait(800);
    await A.full("cs-phone-night");
    await tv.shot("cs-tv-night-1080"); await tv2.shot("cs-tv-night-720");
    await side("night");
    await A.click("Next day"); await B.click("Next day");
    await untilP(async () => /Morning/.test(await phase(A)), 30000);
    await wait(800);
    await A.click("Packs", ".vs-tabs button");
    await wait(300);
    for (let k = 0; k < 3; k++) { await buyTop(); await wait(500); }
    for (let k = 0; k < 3; k++) {
      await js(A, () => { const x = document.querySelector(".vs-sealed button"); if (x) x.click(); return 1; });
      await wait(700); await A.click("Tear it open"); await wait(900); await A.click("Flip all"); await wait(500); await A.click("Done"); await wait(300);
    }
    const canFish = await A.ev("document.body.innerText.includes('Go fishing')");
    say("broke enough to fish:", canFish, "cash", await A.ev("document.querySelector('.vs-money b').textContent"));
    if (canFish) {
      await A.click("Go fishing");
      await wait(1200);
      await A.shot("cs-phone-fishing");
      await js(A, () => { document.querySelector(".cs-fish").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); return 1; });
      await wait(1500);
      await A.shot("cs-phone-fishing-hold");
      await js(A, () => { document.querySelector(".cs-fish").dispatchEvent(new PointerEvent("pointerup", { bubbles: true })); return 1; });
      await untilP(() => has(A, ".cs-fish.done"), 25000);
      await wait(1200);
      await A.shot("cs-phone-fishing-catch");
      say("fishing sideways:", await A.overflowX(), "caught:", await A.ev("(document.querySelector('.cs-fish-catch h3')||{}).textContent"));
    }
    const g = fs.readFileSync(path.join(process.env.CS_SITE_DIR, "src/robbie/guides.js"), "utf8");
    const steps = JSON.parse(g.match(/^\s+cardshop: ("(?:[^"\\]|\\.)*"),\r?$/m)[1]);
    const n = steps.split("\n").length;
    const R = await b.page(1280, 720, false);
    await R.go(SITE + "/robbiesgame?tv=1");
    for (let k = 0; k < n; k++) {
      const night = { players: [], games: [{ id: "g1", site: "cardshop", name: "Totally Real Vending Simulator", icon: "🏪", mins: 20, steps, done: false }], at: 0, mute: true, screen: "how", how: { step: k, at: 0, auto: false, run: "x" + k } };
      await R.ev("(()=>{localStorage.setItem('robbiesGame', " + JSON.stringify(JSON.stringify(night)) + ");window.dispatchEvent(new StorageEvent('storage',{key:'robbiesGame'}));return 1})()");
      await wait(k === 0 ? 3000 : 2400);
      await R.shot("cs-slide-" + String(k + 1).padStart(2, "0"));
    }
    say("slides", n, "scroll", await scroll(R));
    const G = await b.page(375, 812);
    await G.go(SITE + "/games");
    await G.ev("(()=>{const el=[...document.querySelectorAll('.gg-card')].find(x=>x.textContent.includes('Vending'));if(el)el.scrollIntoView({block:'center'});return !!el})()");
    await wait(400);
    await G.shot("cs-games-page");
  } catch (e) {
    console.log("ERR", e);
  } finally {
    b.close();
    fs.writeFileSync(path.join(OUT, "vis-notes.txt"), notes.join("\n"));
  }
})();
