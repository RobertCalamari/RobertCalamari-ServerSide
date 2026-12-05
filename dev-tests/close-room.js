// Host taps "Close room for everyone": others and TVs hear it, the code stops working, non-hosts can't do it.
// node dev-tests/close-room.js
const http = require("http");
const { Server } = require("socket.io");
const { io } = require("socket.io-client");
const attach = require("../games/duels");
const srv = http.createServer();
attach(new Server(srv));
const call = (s, ev, d) => new Promise((r) => s.emit(ev, d, r));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) bad++; };
srv.listen(0, async () => {
    const port = srv.address().port;
    const sock = async () => { const s = io("http://localhost:" + port + "/duels", { transports: ["websocket"], forceNew: true }); await new Promise((r) => s.on("connect", r)); return s; };
    const a = await sock(), b = await sock(), tv = await sock();
    const { code } = await call(a, "duel:create", { name: "Ana", group: true });
    await call(b, "duel:join", { code, name: "Ben", group: true });
    const t = await call(tv, "duel:tv", { code });
    check(t && t.ok, "tv joined");
    const heard = { b: null, tv: null, a: null };
    b.on("closed", (d) => (heard.b = d)); tv.on("closed", (d) => (heard.tv = d)); a.on("closed", (d) => (heard.a = d));
    b.emit("duel:close"); await wait(150);
    let j = await call(await sock(), "duel:join", { code, name: "Cy", group: true });
    check(j.ok && !heard.b, "a non-host can't close the room");
    a.emit("duel:close"); await wait(150);
    check(heard.b && heard.b.by === "Ana", "player hears who closed it");
    check(heard.tv && heard.tv.by === "Ana", "tv hears it");
    check(!heard.a, "the host isn't told about their own close");
    let late = 0; a.on("room", () => late++);
    b.disconnect(); await wait(200);
    check(late === 0, "nobody leaving afterwards pulls the host back into the closed room");
    j = await call(await sock(), "duel:join", { code, name: "Dee", group: true });
    check(!j.ok, "the code no longer works");
    console.log(bad ? bad + " failed" : "all good");
    process.exit(bad ? 1 : 0);
});
