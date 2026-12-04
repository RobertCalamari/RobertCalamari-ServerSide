// Rooms are put to rest: right away when the last person taps Leave, and after 20 minutes with nobody on a phone or TV.
// node dev-tests/rooms-close.js (starts its own server on a spare port)
const http = require("http");
const { Server } = require("socket.io");
const { io } = require("socket.io-client");
const attach = require("../games/duels");

const realNow = Date.now;
let skew = 0;
Date.now = () => realNow() + skew;
const ticks = [];
const realInterval = global.setInterval;
global.setInterval = (fn, ms) => { const t = realInterval(fn, ms); if (ms === 60 * 1000) ticks.push(fn); return t; };

const srv = http.createServer();
attach(new Server(srv));
const call = (s, ev, d) => new Promise((r) => s.emit(ev, d, r));
const sock = async (port) => { const s = io("http://localhost:" + port + "/duels", { transports: ["websocket"], forceNew: true }); await new Promise((r) => s.on("connect", r)); return s; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tick = () => ticks.forEach((f) => f());
let bad = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) bad++; };

srv.listen(0, async () => {
    const port = srv.address().port;
    // 1. everyone taps Leave
    const a = await sock(port), b = await sock(port);
    const made = await call(a, "duel:create", { name: "Ana", group: true });
    const code = made.code;
    await call(b, "duel:join", { code, name: "Ben", group: true });
    a.emit("duel:leave"); await wait(150);
    let j = await call(await sock(port), "duel:join", { code, name: "Cy", group: true });
    check(j.ok, "room stays while someone is still in it");
    b.emit("duel:leave"); await wait(150);
    j = await call(await sock(port), "duel:join", { code, name: "Dee", group: true });
    // Cy is still in, so leave Cy too
    check(j.ok, "room still open with Cy and Dee");

    // 2. a room everyone just closed the tab on
    const c = await sock(port);
    const r2 = await call(c, "duel:create", { name: "Eve", group: true });
    c.disconnect();
    await wait(200);
    tick();
    skew = 19 * 60 * 1000; tick();
    j = await call(await sock(port), "duel:join", { code: r2.code, name: "Fay", group: true });
    check(j.ok, "after 19 empty minutes the room is still there (Fay joins)");
    // Fay is in now, so the clock resets; take Fay away and wait 20 minutes
    const g = await sock(port);
    const r3 = await call(g, "duel:create", { name: "Gus", group: true });
    g.disconnect();
    await wait(200);
    skew = 0; tick();
    skew = 21 * 60 * 1000; tick();
    j = await call(await sock(port), "duel:join", { code: r3.code, name: "Hal", group: true });
    check(!j.ok && /ended/.test(j.error), "after 20 empty minutes the room is gone: " + j.error);

    // 3. last one out by Leave
    const h = await sock(port);
    const r4 = await call(h, "duel:create", { name: "Ivy", group: true });
    h.emit("duel:leave"); await wait(150);
    j = await call(await sock(port), "duel:join", { code: r4.code, name: "Jay", group: true });
    check(!j.ok, "last person tapping Leave closes the room right away");

    console.log(bad ? bad + " failed" : "all passed");
    process.exit(bad ? 1 : 0);
});
