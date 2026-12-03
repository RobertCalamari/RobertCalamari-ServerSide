// screenshots: /play/casino on phones (375 × 812) and the TV (1920 × 1080, 1280 × 720): the floor, the surprise Hot
// Table, the shop, a knockout and the Heckler, donations, the reveal show and the Last Call finale, then the how-to slides.
// CA_SITE=http://localhost:5056 CA_PORT=4019 CA_SITE_DIR=<site repo> node dev-tests/casino/vis.js
process.env.HS_PORT = process.env.CA_PORT || "4019";
const fs = require("fs");
const path = require("path");
const { launch, wait } = require("./cdp");
const { open, call } = require("../hitstay/common");
const SITE = process.env.CA_SITE || "http://localhost:5056";
const SV = "?server=http://localhost:" + process.env.HS_PORT;
const OUT = process.env.CA_SHOTS || path.join(__dirname, "shots");
const notes = [];
const say = (...a) => {
    console.log(...a);
    notes.push(a.join(" "));
};

(async () => {
    const b = await launch();
    try {
        const A = await b.page(375, 812), B = await b.page(375, 812), C = await b.page(375, 812);
        const tv = await b.page(1920, 1080, false), tv2 = await b.page(1280, 720, false);
        const scroll = (p) => p.ev("document.documentElement.scrollHeight > innerHeight + 1 || document.documentElement.scrollWidth > innerWidth + 1");
        const bad = [];
        const side = async (label) => {
            const r = [await A.overflowX(), await B.overflowX(), await C.overflowX(), await scroll(tv), await scroll(tv2)];
            if (r.some(Boolean)) bad.push(label + ":" + r.join("/"));
            say(label, "phones sideways A/B/C:", r.slice(0, 3).join("/"), "tv1080 scroll:", r[3], "tv720 scroll:", r[4]);
        };
        await A.go(SITE + "/play/casino" + SV);
        await A.type("input[autocomplete=nickname]", "Rob");
        await A.click("Make a room");
        await wait(1500);
        const code = await A.ev("JSON.parse(sessionStorage.getItem('gamenight-seat')).code");
        say("room", code);
        for (const [p, nm] of [[B, "Samantha"], [C, "Bartholomew"]]) {
            await p.go(SITE + "/play/casino" + SV);
            await p.type("input[autocomplete=nickname]", nm);
            await p.type("input[aria-label='Room code']", code);
            await p.click("Join");
            await wait(900);
        }
        for (const t of [tv, tv2]) {
            await t.go(SITE + "/play/casino" + SV);
            await t.type("input[aria-label='Room code']", code);
            await t.click("Show on a TV");
            await wait(900);
        }
        // a spectator socket to read the TV state and time the screenshots
        const spy = await open();
        await call(spy, "duel:tv", { code });
        const st = () => spy.last && spy.last.match && spy.last.match.tv;
        for (let i = 0; i < 3; i++) {
            await A.click(i % 2 ? "Easy" : "Hard", ".lb-addbot button");
            await wait(250);
        }
        await A.ev("document.querySelector(\"button[aria-label='Fewer rounds']\").click()");
        await wait(200);
        await A.ev("document.querySelector(\"button[aria-label='Fewer rounds']\").click()");
        await A.click("Last Call finale");
        await wait(300);
        await A.full("ca-phone-lobby");
        say("lobby options:", await A.ev("[...document.querySelectorAll('.gn-opt')].map(x=>x.textContent).join(' | ')"));
        await A.click("▶");
        await wait(2500);
        say("rounds", st() && st().cfg.rounds, "finale", st() && st().cfg.finale);
        await A.shot("ca-phone-floor");
        await tv.shot("ca-tv-floor-1080");
        await tv2.shot("ca-tv-floor-720");
        await side("floor");
        // C loses everything at a long shot; A sits at a table
        const tile = async (p, pref) => p.ev(`(()=>{const ts=[...document.querySelectorAll('.lc-floor .lc-tile')];const t=${JSON.stringify(pref)}.map(n=>ts.find(x=>x.textContent.includes(n))).find(Boolean);if(!t)return null;t.click();return t.querySelector('b').textContent})()`);
        const sat = await tile(A, ["Blackjack", "Hi-Lo", "Roulette", "Dice", "Mines", "Plinko", "Slots", "Keno", "Crash", "Horse"]);
        await wait(600);
        await A.full("ca-phone-table");
        say("A sat at", sat);
        const LOSERS = ["Limbo", "Plinko", "Pack Rip", "Loot Cases", "Scratch", "Keno", "Jackpot", "Dice", "Slots"];
        let tries = 0;
        while (!(st().out[2]) && tries++ < 40 && st().phase === "play") {
            const at = await C.ev("(document.querySelector('.lc-table-head b')||{}).textContent||''");
            if (!at) {
                if (!(await tile(C, LOSERS))) break;
                await wait(500);
                await C.click("50×", ".lc-pick .opt");
                await C.click("High risk", ".lc-pick .opt");
                await C.click("Quick pick", ".lc-pick .opt");
                await wait(200);
            }
            await C.ev("(()=>{const b=[...document.querySelectorAll('.lc-amount .chip')].reverse().find(x=>!x.disabled);if(b)b.click();return 1})()");
            await wait(150);
            await C.ev("(()=>{const b=document.querySelector('.lc-go');if(b&&!b.disabled)b.click();return 1})()");
            await wait(2900);
        }
        await wait(1000);
        say("C knocked out:", st().out[2], "after", tries, "bets");
        await C.full("ca-phone-out");
        // the surprise Hot Table
        const t0 = Date.now();
        while (!st().hot && Date.now() - t0 < 60000 && st().phase === "play") await wait(300);
        if (st().hot) {
            await wait(800);
            await A.shot("ca-phone-hot");
            await tv.shot("ca-tv-hot-1080");
            await tv2.shot("ca-tv-hot-720");
            await side("hot table");
        }
        say("hot table:", st().hot);
        // shop
        await A.click("Skip to the shop", ".lc-host button");
        await wait(1500);
        await A.full("ca-phone-shop");
        await C.full("ca-phone-heckler");
        await tv.shot("ca-tv-shop-1080");
        await tv2.shot("ca-tv-shop-720");
        await side("shop");
        // A: victim B, Two Sips, Round on Me, a donation for C, and a Market Crash if it's on the shelf
        await A.click("Samantha", ".lc-victims button");
        await wait(200);
        for (const nm of ["Two Sips", "Round on Me", "Market Crash", "Hot Potato", "Face-Off", "Wild Card"]) await A.ev(`(()=>{const it=[...document.querySelectorAll('.lc-item')].find(x=>x.textContent.includes(${JSON.stringify(nm)}));const b=it&&it.querySelector('button.duel-btn');if(b&&!b.disabled)b.click();return 1})()`);
        await wait(400);
        await A.ev("(()=>{const b=[...document.querySelectorAll('.lc-don button')].pop();if(b)b.click();return 1})()");
        await wait(300);
        await A.ev("(()=>{const b=[...document.querySelectorAll('.lc-don button')].pop();if(b)b.click();return 1})()");
        await B.click("Rob", ".lc-victims button");
        await wait(200);
        await B.ev("(()=>{const it=[...document.querySelectorAll('.lc-item')].find(x=>x.textContent.includes('Big Gulp'));it.querySelector('button.duel-btn').click();return 1})()");
        await B.ev("(()=>{const b=[...document.querySelectorAll('.lc-don button')].pop();if(b)b.click();return 1})()");
        await wait(400);
        for (let i = 0; i < 3; i++) {
            await C.click("Rob", ".lc-heckle .lc-victims button");
            await wait(250);
        }
        await wait(400);
        await A.full("ca-phone-shop-bought");
        await C.full("ca-phone-heckler-done");
        say("C pile after donations:", st().pile[2]);
        await A.click("Done shopping");
        await B.click("Done shopping");
        await C.click("Done heckling");
        await wait(1500);
        if (st().phase === "shop") {
            await A.click("Skip to the reveal", ".lc-host button");
            await wait(800);
        }
        // the show
        const show = st().resolve.filter((e) => e.at);
        say("show events:", show.map((e) => e.item).join(","), "length", Math.round((st().showEnd - st().showAt) / 1000) + "s");
        const shotAt = async (e, tag) => {
            const d = e.at + Math.min(1600, e.ms / 2) - Date.now();
            if (d > 0) await wait(d);
            await tv.shot("ca-tv-show-" + tag + "-1080");
            await tv2.shot("ca-tv-show-" + tag + "-720");
            const hit = e.to === 0 || (e.all && e.by !== 0) || (e.item === "market" && e.by !== 0) ? A : e.to === 1 || (e.all && e.by !== 1) ? B : C;
            await hit.shot("ca-phone-show-" + tag);
            await side("show " + tag);
        };
        const want = ["comeback", "market", "table", "sip", "gulp", "heckle", "wild", "finish", "potato", "faceoff"];
        const picked = [];
        for (const e of show) if (want.includes(e.item) && !picked.some((x) => x.item === e.item) && picked.length < 5) picked.push(e);
        for (const e of picked) await shotAt(e, e.item);
        while (Date.now() < st().showEnd + 500) await wait(300);
        await A.full("ca-phone-reveal-after");
        await tv.shot("ca-tv-reveal-after-1080");
        await tv2.shot("ca-tv-reveal-after-720");
        await side("reveal after");
        for (const p of [A, B, C]) await p.click("Done, ");
        await wait(2500);
        if (st().phase === "resolve") await A.click("Skip to the next round", ".lc-host button");
        await wait(1500);
        say("round", st().round + 1, "C back in:", !st().out[2], "chips", st().chips[2]);
        await C.shot("ca-phone-comeback-round");
        // on to Last Call (3 rounds): skip through
        for (let i = 0; i < 30 && st().phase !== "finale" && !spy.last.match.result; i++) {
            const lab = await A.ev("(([...document.querySelectorAll('.lc-host button')].find(b=>b.textContent.startsWith('Skip'))||{}).textContent)||''");
            if (st().phase === "resolve") {
                while (Date.now() < st().showEnd + 300) await wait(300);
                for (const p of [A, B, C]) await p.ev("(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.startsWith('Done'));if(b&&!b.disabled)b.click();return 1})()");
                await wait(1500);
            } else if (lab) await A.click(lab, ".lc-host button");
            await wait(1500);
            for (const p of [A, B, C]) await p.ev("(()=>{const b=[...document.querySelectorAll('.lc-paused button')].find(x=>x.textContent.includes('Done'));if(b)b.click();return 1})()");
        }
        say("phase", st().phase);
        if (st().phase === "finale") {
            await wait(800);
            await A.full("ca-phone-lastcall-pick");
            await tv.shot("ca-tv-lastcall-pick-1080");
            await tv2.shot("ca-tv-lastcall-pick-720");
            await side("last call pick");
            await A.click("Risky", ".lc-lastpicks button");
            await A.click("Lock in");
            await wait(600);
            await tv.shot("ca-tv-lastcall-locked-1080");
            await B.click("Jackpot", ".lc-lastpicks button");
            await B.click("Lock in");
            await C.ev("(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.startsWith('Lock in'));if(b)b.click();return 1})()");
            while (st().fin.step === "pick") await wait(300);
            await wait(2500);
            await tv.shot("ca-tv-lastcall-spin-1080");
            await A.shot("ca-phone-lastcall-spin");
            while (st().fin.step === "spin") await wait(300);
            await wait(1500);
            await tv.shot("ca-tv-lastcall-result-1080");
            await tv2.shot("ca-tv-lastcall-result-720");
            await A.full("ca-phone-lastcall-result");
            await side("last call result");
            say("landed", st().fin.land, JSON.stringify(st().fin.won));
            while (st().phase === "finale") await wait(300);
            const lc = st().resolve.find((e) => e.item === "lastcall" && e.at);
            if (lc) await shotAt(lc, "lastcall");
            while (Date.now() < st().showEnd + 500) await wait(300);
            for (const p of [A, B, C]) await p.ev("(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.startsWith('Done'));if(b&&!b.disabled)b.click();return 1})()");
            await wait(3000);
            await tv.shot("ca-tv-closing-1080");
            await tv2.shot("ca-tv-closing-720");
            await A.shot("ca-phone-closing");
        }
        say("sideways/scroll problems:", bad.length ? bad.join(" ; ") : "none");

        // the how-to slides on a TV window from a one-device night
        const g = fs.readFileSync(path.join(process.env.CA_SITE_DIR, "src/robbie/guides.js"), "utf8");
        const steps = JSON.parse(g.match(/^\s+casino: ("(?:[^"\\]|\\.)*"),$/m)[1]);
        const n = steps.split("\n").length;
        const R = await b.page(1280, 720, false);
        await R.go(SITE + "/robbiesgame?tv=1");
        for (let k = 0; k < n; k++) {
            const night = { players: [], games: [{ id: "g1", site: "casino", name: "Last Call Casino", icon: "🎰", mins: 12, steps, done: false }], at: 0, mute: true, screen: "how", how: { step: k, at: 0, auto: false, run: "x" + k } };
            await R.ev(`(()=>{localStorage.setItem('robbiesGame', ${JSON.stringify(JSON.stringify(night))});window.dispatchEvent(new StorageEvent('storage',{key:'robbiesGame'}));return 1})()`);
            await wait(k === 0 ? 3000 : 2600);
            await R.shot("ca-slide-" + String(k + 1).padStart(2, "0"));
        }
        say("slides", n, "scroll", await scroll(R));
    } catch (e) {
        console.log("ERR", e);
    } finally {
        b.close();
        fs.writeFileSync(path.join(OUT, "vis-notes.txt"), notes.join("\n"));
        process.exit(0);
    }
})();
