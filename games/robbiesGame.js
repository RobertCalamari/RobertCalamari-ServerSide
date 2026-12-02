// Robbie's Game rooms. Namespace: /robbiesgame
//
// The host's phone owns the night (scores, games, what's on the TV) and sends it here; the server
// passes it to the TV and gives each player their own line. Answers to a prompt stay here and with
// the host until the host reveals them.
const crypto = require("crypto");
const { makeCode, makeKey, cleanName, cleanCode, shuffle, startSweeper, safe, listRooms } = require("./roomUtils");

const MAX_PLAYERS = 24;
const MAX_NIGHT = 200000;
const TYPES = ["buzz", "pick", "number", "text"];

const rooms = new Map();
listRooms("robbiesgame", (code) => rooms.has(code));
const pidOf = (key) => crypto.createHash("sha256").update(key).digest("hex").slice(0, 10);
const cleanText = (s, max) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
const okKey = (k) => /^[0-9a-f]{32}$/.test(String(k || ""));

function newRoom(code, hostKey) {
    const room = { code, hostKey, hostId: null, night: null, joined: new Map(), prompt: null, nextPrompt: 1, touched: Date.now() };
    rooms.set(code, room);
    return room;
}

function nameOf(room, pid) {
    const line = lineFor(room, pid);
    const j = room.joined.get(pid);
    return (line && line.name) || (j && j.name) || "Gone";
}

function lineFor(room, pid) {
    const p = room.night && Array.isArray(room.night.players) ? room.night.players.find((x) => x && x.pid === pid) : null;
    return p ? { name: cleanText(p.name, 18), color: cleanText(p.color, 20), points: Number(p.points) || 0, pieces: Number(p.pieces) || 0, status: cleanText(p.status, 8) } : null;
}

// what the TV and the phones may see
function publicPrompt(room) {
    const q = room.prompt;
    if (!q) return null;
    const done = [...q.answers.keys()];
    const out = { id: q.id, type: q.type, question: q.question, options: q.options, open: q.open, shown: q.shown, names: q.names, total: q.to.length, done: done.map((pid) => nameOf(room, pid)) };
    if (q.type === "buzz") out.order = out.done;
    else if (!q.names) out.done = out.done.length ? shuffle(out.done) : [];
    if (q.shown && q.type !== "buzz") {
        const list = [...q.answers].map(([pid, v]) => ({ name: q.names ? nameOf(room, pid) : null, v }));
        out.results = q.names ? list : shuffle(list);
    }
    return out;
}

function shiftTimes(night, by) {
    const n = { ...night };
    if (n.how && n.how.at) n.how = { ...n.how, at: n.how.at + by };
    if (n.timer && n.timer.endsAt) n.timer = { ...n.timer, endsAt: n.timer.endsAt + by };
    return n;
}

module.exports = function attachRobbiesGame(io) {
    const nsp = io.of("/robbiesgame");
    startSweeper(rooms, (code) => nsp.in([code, code + ":tv"]).disconnectSockets(true));
    // a room with its host still connected is never idle, even through a long game at the table
    setInterval(() => rooms.forEach((r) => { if (r.hostId) r.touched = Date.now(); }), 5 * 60 * 1000).unref();

    const tvCount = (room) => (nsp.adapter.rooms.get(room.code + ":tv") || new Set()).size;

    function sendHost(room) {
        if (!room.hostId) return;
        const q = room.prompt;
        nsp.to(room.hostId).emit("room", {
            code: room.code,
            joined: [...room.joined].map(([pid, j]) => ({ pid, name: j.name, on: Boolean(j.socketId) })),
            tvs: tvCount(room),
            prompt: publicPrompt(room),
            answers: q ? q.to.map((pid) => ({ pid, name: nameOf(room, pid), done: q.answers.has(pid), v: q.answers.get(pid) })) : [],
        });
    }
    function sendTv(room, to) {
        nsp.to(to || room.code + ":tv").emit("tv", { code: room.code, night: room.night, prompt: publicPrompt(room), now: Date.now() });
    }
    function sendPlayer(room, pid, shared) {
        const j = room.joined.get(pid);
        if (!j || !j.socketId) return;
        const q = room.prompt;
        const n = room.night || {};
        const game = Array.isArray(n.games) ? n.games[n.at] : null;
        nsp.to(j.socketId).emit("me", {
            code: room.code,
            name: j.name,
            line: lineFor(room, pid),
            usePieces: n.usePieces !== false,
            game: game ? { name: cleanText(game.name, 40), icon: cleanText(game.icon, 8) } : null,
            prompt: shared === undefined ? publicPrompt(room) : shared,
            asked: Boolean(q && q.to.includes(pid)),
            mine: q && q.answers.has(pid) ? q.answers.get(pid) : null,
            hostOn: Boolean(room.hostId),
        });
    }
    function sendAll(room) {
        room.touched = Date.now();
        sendHost(room);
        sendTv(room);
        const shared = publicPrompt(room);
        for (const pid of room.joined.keys()) sendPlayer(room, pid, shared);
    }

    nsp.on("connection", (socket) => {
        let room = null;
        let pid = null;
        const isHost = () => room && room.hostId === socket.id;
        const onHost = (ev, fn) => socket.on(ev, safe((data) => { if (isHost()) fn(data || {}); }));

        function beHost(r, ack) {
            if (r.hostId && r.hostId !== socket.id) nsp.to(r.hostId).emit("moved");
            room = r;
            room.hostId = socket.id;
            socket.join(room.code);
            ack({ ok: true, code: room.code, hostKey: room.hostKey });
            sendAll(room);
        }

        socket.on("host:create", safe((data, ack) => {
            if (typeof ack !== "function") return;
            beHost(newRoom(makeCode(new Set(rooms.keys())), makeKey()), ack);
        }));

        // the room comes back under the same code if the server restarted mid-night
        socket.on("host:resume", safe((data, ack) => {
            if (typeof ack !== "function") return;
            const code = cleanCode(data && data.code);
            const key = String((data && data.hostKey) || "");
            if (code.length !== 4 || !okKey(key)) return ack({ ok: false });
            let r = rooms.get(code);
            if (r && r.hostKey !== key) return ack({ ok: false });
            if (!r) r = newRoom(code, key);
            beHost(r, ack);
        }));

        onHost("host:night", (data) => {
            const night = data.night;
            if (!night || typeof night !== "object" || JSON.stringify(night).length > MAX_NIGHT) return;
            room.night = shiftTimes(night, Date.now() - (Number(data.now) || Date.now()));
            sendAll(room);
        });

        onHost("host:ask", (data) => {
            const type = TYPES.includes(data.type) ? data.type : "buzz";
            const options = type === "pick" && Array.isArray(data.options) ? [...new Set(data.options.map((o) => cleanText(o, 40)).filter(Boolean))].slice(0, 24) : [];
            if (type === "pick" && options.length < 2) return;
            const to = Array.isArray(data.to) ? [...new Set(data.to.map(String))].filter((p) => room.joined.has(p)) : [];
            if (!to.length) return;
            room.prompt = { id: room.nextPrompt++, type, question: cleanText(data.question, 140), options, to, names: data.names !== false, open: true, shown: false, answers: new Map() };
            sendAll(room);
        });
        onHost("host:close", () => {
            if (!room.prompt) return;
            room.prompt.open = !room.prompt.open && !room.prompt.shown;
            sendAll(room);
        });
        onHost("host:reveal", () => {
            if (!room.prompt) return;
            room.prompt.open = false;
            room.prompt.shown = true;
            sendAll(room);
        });
        onHost("host:rebuzz", () => {
            if (!room.prompt || room.prompt.type !== "buzz") return;
            room.prompt.answers.clear();
            room.prompt.open = true;
            sendAll(room);
        });
        onHost("host:clear", () => {
            room.prompt = null;
            sendAll(room);
        });
        onHost("host:kick", (data) => {
            const j = room.joined.get(String(data.pid));
            if (!j) return;
            room.joined.delete(String(data.pid));
            if (room.prompt) {
                room.prompt.to = room.prompt.to.filter((p) => p !== String(data.pid));
                room.prompt.answers.delete(String(data.pid));
            }
            if (j.socketId) nsp.to(j.socketId).emit("kicked");
            sendAll(room);
        });
        onHost("host:end", () => {
            const r = room;
            rooms.delete(r.code);
            socket.to(r.code).to(r.code + ":tv").emit("ended");
            r.hostId = null;
            room = null;
        });

        socket.on("tv:join", safe((data, ack) => {
            if (typeof ack !== "function") return;
            const r = rooms.get(cleanCode(data && data.code));
            if (!r) return ack({ ok: false, missing: true, error: "That room isn't open. Check the code on the host's screen." });
            room = r;
            socket.join(r.code + ":tv");
            ack({ ok: true, code: r.code });
            sendTv(r, socket.id);
            sendHost(r);
        }));

        socket.on("player:join", safe((data, ack) => {
            if (typeof ack !== "function") return;
            const r = rooms.get(cleanCode(data && data.code));
            if (!r) return ack({ ok: false, missing: true, error: "That room isn't open. Check the code on the TV." });
            const name = cleanName(data && data.name, 18);
            if (!name) return ack({ ok: false, error: "Enter your name." });
            const key = okKey(data.key) ? data.key : makeKey();
            let id = pidOf(key);
            let useKey = key;
            const same = [...r.joined].find(([p, j]) => p !== id && j.name.toLowerCase() === name.toLowerCase());
            if (same && same[1].socketId) return ack({ ok: false, error: "Someone here already has that name." });
            if (same) [id, useKey] = [same[0], same[1].key];
            if (!r.joined.has(id) && r.joined.size >= MAX_PLAYERS) return ack({ ok: false, error: "This room is full." });
            room = r;
            pid = id;
            const old = r.joined.get(id);
            r.joined.set(id, { key: useKey, name, socketId: socket.id });
            if (old && old.socketId && old.socketId !== socket.id) nsp.to(old.socketId).emit("moved");
            socket.join(r.code);
            ack({ ok: true, code: r.code, key: useKey });
            sendAll(r);
        }));

        socket.on("player:answer", safe((data) => {
            const j = room && pid ? room.joined.get(pid) : null;
            const q = room && room.prompt;
            if (!j || j.socketId !== socket.id || !q || !q.open || !data || data.id !== q.id || !q.to.includes(pid)) return;
            let v;
            if (q.type === "buzz") {
                if (q.answers.has(pid)) return;
                v = true;
            } else if (q.type === "pick") {
                v = String(data.v);
                if (!q.options.includes(v)) return;
            } else if (q.type === "number") {
                v = data.v === "" || data.v == null ? NaN : Number(data.v);
                if (!Number.isFinite(v)) return;
            } else {
                v = cleanText(data.v, 120);
                if (!v) return;
            }
            q.answers.set(pid, v);
            sendAll(room);
        }));

        socket.on("player:leave", safe(() => {
            const j = room && pid ? room.joined.get(pid) : null;
            if (!j || j.socketId !== socket.id) return;
            j.socketId = null;
            const r = room;
            room = null;
            sendAll(r);
        }));

        socket.on("disconnect", safe(() => {
            if (!room) return;
            const j = pid ? room.joined.get(pid) : null;
            if (j && j.socketId === socket.id) j.socketId = null;
            if (room.hostId === socket.id) room.hostId = null;
            if (rooms.get(room.code) === room) sendAll(room);
        }));
    });
};
