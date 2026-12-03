// screenshots: /play/hitstay on phones (375 × 812) and the TV (1920 × 1080, 1280 × 720), then the how-to slides
const fs = require("fs");
const path = require("path");
const { launch, wait } = require("./cdp");
const SITE = process.env.HS_SITE || "http://localhost:5056";
const SV = "?server=http://localhost:" + (process.env.HS_PORT || 4018);
const notes = [];
const say = (...a) => { console.log(...a); notes.push(a.join(" ")); };

(async () => {
  const b = await launch();
  try {
    const A = await b.page(375, 812), B = await b.page(375, 812);
    const tv = await b.page(1920, 1080, false), tv2 = await b.page(1280, 720, false);
    const scroll = (p) => p.ev("document.documentElement.scrollHeight > innerHeight + 1 || document.documentElement.scrollWidth > innerWidth + 1");
    const side = async (label) => say(label, "phone A sideways:", await A.overflowX(), "B:", await B.overflowX(), "tv1080 scroll:", await scroll(tv), "tv720 scroll:", await scroll(tv2));
    await A.go(SITE + "/play/hitstay" + SV);
    await A.shot("hs-phone-page");
    await A.type("input[autocomplete=nickname]", "Rob");
    await A.click("Make a room");
    await wait(1500);
    const code = await A.ev("JSON.parse(sessionStorage.getItem('gamenight-seat')).code");
    say("room", code);
    await B.go(SITE + "/play/hitstay" + SV);
    await B.type("input[autocomplete=nickname]", "Samantha");
    await B.type("input[aria-label='Room code']", code);
    await B.click("Join");
    await wait(900);
    for (const t of [tv, tv2]) { await t.go(SITE + "/play/hitstay" + SV); await t.type("input[aria-label='Room code']", code); await t.click("Show on a TV"); await wait(900); }
    const bots = Number(process.env.HS_BOTS || 6);
    for (let i = 0; i < bots; i++) { await A.click(i % 2 ? "Easy" : "Hard", ".lb-addbot button"); await wait(250); }
    await A.click("Starting chips");
    await wait(300);
    await A.full("hs-phone-lobby");
    await A.click("Starting chips"); await wait(200); await A.click("Starting chips"); await wait(200); await A.click("Starting chips"); await wait(200);
    await A.click("▶");
    await wait(900);
    await A.shot("hs-phone-roll");
    await tv.shot("hs-tv-roll-1080");
    await wait(2200);
    await A.shot("hs-phone-reveal");
    await side("reveal");
    const shots = {};
    const auto = async (p, name) => {
      const st = await p.ev(`(()=>{const q=(s)=>document.querySelector(s);return {pick:!!q('button.hs-card'),raise:!!q('.hs-raise'),bet:!!q('.hs-fold'),hit:!!q('.hs-hit'),show:[...document.querySelectorAll('button')].some(b=>b.textContent==='Keep hidden'),over:!!q('.duel-result')}})()`);
      if (st.over) return "over";
      if (st.pick) { await p.ev("document.querySelector('button.hs-card').click()"); return; }
      if (st.bet) {
        if (name === "A" && st.raise && !shots.bet) { shots.bet = 1; await p.full("hs-phone-bet"); await side("bet"); await p.type(".hs-rrow input[type=number]", "3"); await wait(150); await p.shot("hs-phone-raise-typed"); await p.click("Raise to"); return; }
        if (name === "A" && shots.bet && shots.hit && !shots.folded) { shots.folded = 1; await p.click("Fold", ".hs-big button"); return; }
        await p.click(st.raise && Math.random() < 0.2 ? "Raise to" : "C", "button.duel-btn.solid"); return;
      }
      if (st.hit) {
        if (name === "A" && !shots.hit) { shots.hit = 1; await p.full("hs-phone-hit"); await side("hit"); }
        await p.click(Math.random() < 0.5 ? "Hit" : "Stay", ".hs-big button"); return;
      }
      if (st.show) {
        if (name === "A" && !shots.choose) { shots.choose = 1; await p.full("hs-phone-choose"); }
        await p.click(Math.random() < 0.5 ? "Keep hidden" : "Show my cards"); return;
      }
    };
    const t0 = Date.now();
    let tvBet = false, tvHit = false, tvShow = 0, phoneShow = false;
    while (Date.now() - t0 < 6 * 60000) {
      if ((await auto(A, "A")) === "over") break;
      await auto(B, "B");
      const tst = await tv.ev("(()=>({show:!!document.querySelector('.hs-show'),say:(document.querySelector('.hst-say b')||{}).textContent||'',res:!!document.querySelector('.gn-live-head,.duel-result')}))()");
      if (!tvBet && /call|check/.test(tst.say)) { tvBet = true; await tv.shot("hs-tv-bet-1080"); await tv2.shot("hs-tv-bet-720"); await side("tv bet"); }
      if (!tvHit && /hit or stay/.test(tst.say)) { tvHit = true; await tv.shot("hs-tv-hit-1080"); await tv2.shot("hs-tv-hit-720"); }
      if (tst.show && tvShow < 2) {
        const fold = await tv.ev("document.querySelector('.hs-show h3').textContent");
        if (!/folded/.test(fold) || tvShow === 1) {
          await wait(3200);
          tvShow++;
          await tv.shot("hs-tv-showdown-1080-" + tvShow); await tv2.shot("hs-tv-showdown-720-" + tvShow); await side("tv show");
          if (!phoneShow) { phoneShow = true; await A.full("hs-phone-showdown"); await B.full("hs-phone-showdown-B"); }
          await wait(6000);
        }
      }
      if (shots.bet && shots.hit && shots.choose && tvShow >= 2) break;
      await wait(300);
    }
    say("captured", JSON.stringify(shots), "tvBet", tvBet, "tvHit", tvHit, "tvShow", tvShow);

    // the how-to slides on a TV window from a one-device night
    const g = fs.readFileSync(path.join(process.env.HS_SITE_DIR, "src/robbie/guides.js"), "utf8");
    const steps = JSON.parse(g.match(/^\s+hitstay: ("(?:[^"\\]|\\.)*"),$/m)[1]);
    const n = steps.split("\n").length;
    const R = await b.page(1280, 720, false);
    await R.go(SITE + "/robbiesgame?tv=1");
    for (let k = 0; k < n; k++) {
      const night = { players: [], games: [{ id: "g1", site: "hitstay", name: "Hit, Stay", icon: "🃏", mins: 20, steps, done: false }], at: 0, mute: true, screen: "how", how: { step: k, at: 0, auto: false, run: "x" + k } };
      await R.ev(`(()=>{localStorage.setItem('robbiesGame', ${JSON.stringify(JSON.stringify(night))});window.dispatchEvent(new StorageEvent('storage',{key:'robbiesGame'}));return 1})()`);
      await wait(k === 0 ? 3000 : 2600);
      await R.shot("hs-slide-" + String(k + 1).padStart(2, "0"));
    }
    say("slides", n, "scroll", await scroll(R));
    // the Games page icon and Robbie's Game game list
    const G = await b.page(375, 812);
    await G.go(SITE + "/games");
    await G.ev("(()=>{const el=[...document.querySelectorAll('.gg-card')].find(x=>x.textContent.includes('Hit, Stay'));if(el)el.scrollIntoView({block:'center'});return !!el})()");
    await wait(400);
    await G.shot("hs-games-page");
    say("games page has Hit, Stay:", await G.ev("document.body.innerText.includes('Hit, Stay')"));
  } catch (e) {
    console.log("ERR", e);
  } finally {
    b.close();
    fs.writeFileSync(path.join(process.env.HS_SHOTS || __dirname, "vis-notes.txt"), notes.join("\n"));
  }
})();
