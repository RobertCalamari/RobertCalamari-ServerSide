// screenshots: /play/ripple on phones (375 × 812) with 8 players, the TV (1920 × 1080, 1280 × 720), the how-to slides, the icon
// RL_SITE (default http://localhost:5065), RL_PORT (game server, 4023), RL_SITE_DIR (the site repo), RL_SHOTS (output)
const fs = require("fs");
const path = require("path");
const { launch, wait } = require("./cdp");
const SITE = process.env.RL_SITE || "http://localhost:5065";
const SV = "?server=http://localhost:" + (process.env.RL_PORT || 4023);
const notes = [];
const say = (...a) => { console.log(...a); notes.push(a.join(" ")); };

(async () => {
  const b = await launch();
  try {
    const A = await b.page(375, 812), B = await b.page(375, 812);
    const tv = await b.page(1920, 1080, false), tv2 = await b.page(1280, 720, false);
    const scroll = (p) => p.ev("document.documentElement.scrollHeight > innerHeight + 1 || document.documentElement.scrollWidth > innerWidth + 1");
    const side = async (label) => say(label, "| phone A sideways:", await A.overflowX(), "B:", await B.overflowX(), "| tv1080 scroll:", await scroll(tv), "tv720 scroll:", await scroll(tv2));
    const phase = (p) => p.ev("(()=>{const q=(s)=>document.querySelector(s);return q('.duel-result,.dg-rip.over')?'done':q('.dg-rip-bell')?'bell':q('.dg-rip-ready')?'trade':'?'})()");
    const round = (p) => p.ev("(()=>{const b=document.querySelector('.dg-rip-head b');return b?Number(b.textContent):0})()");
    await A.go(SITE + "/play/ripple" + SV);
    await A.type("input[autocomplete=nickname]", "Rob");
    await A.click("Make a room");
    await wait(1500);
    const code = await A.ev("JSON.parse(sessionStorage.getItem('gamenight-seat')).code");
    say("room", code);
    await B.go(SITE + "/play/ripple" + SV);
    await B.type("input[autocomplete=nickname]", "Samantha");
    await B.type("input[aria-label='Room code']", code);
    await B.click("Join");
    await wait(900);
    for (const t of [tv, tv2]) { await t.go(SITE + "/play/ripple" + SV); await t.type("input[aria-label='Room code']", code); await t.click("Show on a TV"); await wait(900); }
    for (let i = 0; i < 6; i++) { await A.click(i % 2 ? "Easy" : "Hard", ".lb-addbot button"); await wait(250); }
    await A.full("rl-phone-lobby");
    await A.click("▶");
    await wait(2500);
    // round 1: A buys 2 of the first company, sells 1 of the second (a short), and aims an audit; B reads an insider tip
    await A.ev("(()=>{const s=document.querySelectorAll('.dg-rip-step');s[0].querySelector('button:last-child').click();return 1})()");
    await wait(300);
    await A.ev("(()=>{const s=document.querySelectorAll('.dg-rip-step');s[0].querySelector('button:last-child').click();s[1].querySelector('button:first-child').click();return 1})()");
    await wait(300);
    await A.click("Audit", ".dg-rip-moves .grid button");
    await wait(300);
    await A.shot("rl-phone-aim");
    await A.ev("document.querySelectorAll('.dg-rip-moves .aimrow button')[0].click()");
    await B.click("Insider tip", ".dg-rip-moves .grid button");
    await wait(700);
    await A.full("rl-phone-trade");
    await A.shot("rl-phone-trade-top");
    await B.full("rl-phone-insider");
    await tv.shot("rl-tv-trade-1080");
    await tv2.shot("rl-tv-trade-720");
    await side("round 1 trade");
    const t0 = Date.now();
    const got = {};
    while (Date.now() - t0 < 9 * 60000) {
      const ph = await phase(A);
      const r = await round(A);
      if (ph === "done") break;
      if (ph === "trade") {
        if (r >= 4 && !got.mid) { got.mid = 1; await A.ev("(()=>{const s=document.querySelectorAll('.dg-rip-step');s[2].querySelector('button:last-child').click();return 1})()"); await wait(400); await tv.shot("rl-tv-trade-r" + r + "-1080"); await tv2.shot("rl-tv-trade-r" + r + "-720"); await A.full("rl-phone-trade-r" + r); await side("round " + r + " trade"); }
        await A.click("Lock it in"); await B.click("Lock it in");
      }
      if (ph === "bell" && !got["b" + r] && (r === 1 || r === 5)) {
        got["b" + r] = 1;
        await wait(6500);
        await tv.shot("rl-tv-bell-r" + r + "-1080"); await tv2.shot("rl-tv-bell-r" + r + "-720");
        await A.full("rl-phone-bell-r" + r); await B.shot("rl-phone-bell-r" + r + "-B");
        await side("round " + r + " bell");
      }
      await wait(700);
    }
    await wait(3000);
    await tv.shot("rl-tv-final-1080"); await tv2.shot("rl-tv-final-720");
    await A.full("rl-phone-final");
    await side("final");
    say("captured", JSON.stringify(got), "minutes", ((Date.now() - t0) / 60000).toFixed(1));

    // the how-to slides on a TV window from a one-device night
    const g = fs.readFileSync(path.join(process.env.RL_SITE_DIR, "src/robbie/guides.js"), "utf8");
    const steps = JSON.parse(g.match(/^\s+ripple: ("(?:[^"\\]|\\.)*"),\r?$/m)[1]);
    const n = steps.split("\n").length;
    const R = await b.page(1280, 720, false);
    await R.go(SITE + "/robbiesgame?tv=1");
    for (let k = 0; k < n; k++) {
      const night = { players: [], games: [{ id: "g1", site: "ripple", name: "Ripple Market", icon: "📈", mins: 20, steps, done: false }], at: 0, mute: true, screen: "how", how: { step: k, at: 0, auto: false, run: "x" + k } };
      await R.ev(`(()=>{localStorage.setItem('robbiesGame', ${JSON.stringify(JSON.stringify(night))});window.dispatchEvent(new StorageEvent('storage',{key:'robbiesGame'}));return 1})()`);
      await wait(k === 0 ? 3000 : 2000);
      await R.shot("rl-slide-" + String(k + 1).padStart(2, "0"));
    }
    say("slides", n, "scroll", await scroll(R));
    const G = await b.page(375, 812);
    await G.go(SITE + "/games");
    await G.ev("(()=>{const el=[...document.querySelectorAll('.gg-card')].find(x=>x.textContent.includes('Ripple Market'));if(el)el.scrollIntoView({block:'center'});return !!el})()");
    await wait(400);
    await G.shot("rl-games-page");
  } catch (e) {
    console.log("ERR", e);
  } finally {
    b.close();
    fs.writeFileSync(path.join(process.env.RL_SHOTS || __dirname, "vis-notes.txt"), notes.join("\n"));
  }
})();
