// screenshots: /play/townrivals on phones (375 × 812) and the TV (1920 × 1080, 1280 × 720), then the how-to slides and icon.
// TR_SITE (default http://localhost:5056), TR_PORT (server, 4022), TR_SITE_DIR (site repo), TR_SHOTS (where pictures go)
const fs = require("fs");
const path = require("path");
const { launch, wait } = require("./cdp");
const SITE = process.env.TR_SITE || "http://localhost:5056";
const SV = "?server=http://localhost:" + (process.env.TR_PORT || 4022);
const DIR = process.env.TR_SITE_DIR || path.join(__dirname, "../../../robertcalamari");
const notes = [];
const say = (...a) => { console.log(...a); notes.push(a.join(" ")); };

(async () => {
  const b = await launch();
  try {
    const A = await b.page(375, 812), B = await b.page(375, 812);
    const tv = await b.page(1920, 1080, false), tv2 = await b.page(1280, 720, false);
    const scroll = (p) => p.ev("document.documentElement.scrollHeight > innerHeight + 1 || document.documentElement.scrollWidth > innerWidth + 1");
    const side = async (label) => say(label, "| phone A sideways:", await A.overflowX(), "B:", await B.overflowX(), "| tv1080 scroll:", await scroll(tv), "tv720 scroll:", await scroll(tv2));
    await A.go(SITE + "/play/townrivals" + SV);
    await A.type("input[autocomplete=nickname]", "Rob");
    await A.click("Make a room");
    await wait(1500);
    const code = await A.ev("JSON.parse(sessionStorage.getItem('gamenight-seat')).code");
    say("room", code);
    await B.go(SITE + "/play/townrivals" + SV);
    await B.type("input[autocomplete=nickname]", "Samantha");
    await B.type("input[aria-label='Room code']", code);
    await B.click("Join");
    await wait(900);
    for (const t of [tv, tv2]) { await t.go(SITE + "/play/townrivals" + SV); await t.type("input[aria-label='Room code']", code); await t.click("Show on a TV"); await wait(900); }
    for (let i = 0; i < 4; i++) { await A.click(i % 2 ? "Easy" : "Hard", ".lb-addbot button"); await wait(250); }
    for (let i = 0; i < 2; i++) { await A.ev("(()=>{const x=document.querySelector(\"button[aria-label='Fewer rounds']\");if(x)x.click();return !!x})()"); await wait(200); }
    await A.full("tr-phone-lobby");
    await A.click("▶");
    await wait(1500);
    const shots = {};
    let n = 0;
    const st = (p) => p.ev(`(()=>{const q=(s)=>document.querySelector(s);return {plan:!!q('.trv-plan'),lot:!!q('.trv-cell.mine'),news:!!q('.trv-news'),fin:!!q('.trv-final'),locked:!!q('.trv-locked')}})()`);
    const play = async (p, name) => {
      const s = await st(p);
      if (s.fin) return "over";
      if (!s.plan) return s.news ? "news" : "";
      // a different building each round, on the lot the phone says is best
      await p.ev(`(()=>{const ks=[...document.querySelectorAll('.trv-kind:not(:disabled)')];const k=ks[(${n++})%ks.length];if(k)k.click();return 1})()`);
      await wait(150);
      await p.ev(`(()=>{const ls=[...document.querySelectorAll('button.trv-cell.lot')];let best=ls[0],bv=-99;ls.forEach(l=>{const v=parseInt((l.querySelector('small')||{}).textContent||'0',10)||0;if(v>bv){bv=v;best=l}});best.click();return 1})()`);
      await wait(200);
      if (name === "A" && !shots.plan) { shots.plan = 1; await p.ev("(()=>{const x=document.querySelector(\"button[aria-label='Bid more']\");if(x&&!x.disabled)x.click();return 1})()"); await wait(150); await p.full("tr-phone-plan"); await side("plan"); }
      await p.click("Build", ".trv-go");
      await wait(200);
      if (name === "A" && !shots.locked) { shots.locked = 1; await p.full("tr-phone-locked"); }
      return "";
    };
    const t0 = Date.now();
    let tvPlan = 0, tvReveal = 0, phoneNews = false, over = false;
    while (Date.now() - t0 < 8 * 60000) {
      const a = await play(A, "A");
      await play(B, "B");
      const t = await tv.ev("(()=>({list:!!document.querySelector('.trt-list'),news:!!document.querySelector('.trt .trv-news'),fin:!!document.querySelector('.trt .trv-final')}))()");
      if (t.list && tvPlan < 1) { tvPlan++; await tv.shot("tr-tv-plan-1080"); await tv2.shot("tr-tv-plan-720"); await side("tv plan"); }
      if (t.news && tvReveal < 2) {
        tvReveal++;
        await wait(1600);
        await tv.shot("tr-tv-reveal-pop-1080-" + tvReveal);
        await wait(2600);
        await tv.shot("tr-tv-reveal-1080-" + tvReveal); await tv2.shot("tr-tv-reveal-720-" + tvReveal); await side("tv reveal");
        if (!phoneNews) { phoneNews = true; await A.full("tr-phone-reveal"); }
        await wait(3000);
      }
      if (a === "over" || t.fin) {
        await wait(3500);
        await tv.shot("tr-tv-final-1080"); await tv2.shot("tr-tv-final-720");
        await A.full("tr-phone-final"); await B.full("tr-phone-final-B");
        await side("final");
        over = true;
        break;
      }
      await wait(400);
    }
    say("captured", JSON.stringify(shots), "tvPlan", tvPlan, "tvReveal", tvReveal, "over", over, "in", Math.round((Date.now() - t0) / 1000) + "s");

    // the how-to slides on a TV window from a one-device night
    const g = fs.readFileSync(path.join(DIR, "src/robbie/guides.js"), "utf8");
    const steps = JSON.parse(g.match(/^\s+townrivals: ("(?:[^"\\]|\\.)*"),\r?$/m)[1]);
    const k0 = steps.split("\n").length;
    const R = await b.page(1280, 720, false);
    await R.go(SITE + "/robbiesgame?tv=1");
    for (let k = 0; k < k0; k++) {
      const night = { players: [], games: [{ id: "g1", site: "townrivals", name: "Town Rivals", icon: "🏘️", mins: 20, steps, done: false }], at: 0, mute: true, screen: "how", how: { step: k, at: 0, auto: false, run: "x" + k } };
      await R.ev(`(()=>{localStorage.setItem('robbiesGame', ${JSON.stringify(JSON.stringify(night))});window.dispatchEvent(new StorageEvent('storage',{key:'robbiesGame'}));return 1})()`);
      await wait(k === 0 ? 3000 : 2600);
      await R.shot("tr-slide-" + String(k + 1).padStart(2, "0"));
    }
    say("slides", k0, "scroll", await scroll(R), "pictures", await R.ev("document.querySelectorAll('.rg-scene').length"));
    const G = await b.page(375, 812);
    await G.go(SITE + "/games");
    await G.ev("(()=>{const el=[...document.querySelectorAll('.gg-card')].find(x=>x.textContent.includes('Town Rivals'));if(el)el.scrollIntoView({block:'center'});return !!el})()");
    await wait(400);
    await G.shot("tr-games-page");
    say("games page has Town Rivals:", await G.ev("document.body.innerText.includes('Town Rivals')"));
  } catch (e) {
    console.log("ERR", e);
  } finally {
    b.close();
    fs.writeFileSync(path.join(process.env.TR_SHOTS || path.join(__dirname, "shots"), "vis-notes.txt"), notes.join("\n"));
  }
})();
