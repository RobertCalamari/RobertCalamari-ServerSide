// Wobble Tower blocks: each a flat convex shape around its middle, in units of one small square, and a pastel colour.
const box = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
const SHAPES = {
    cube: { name: "Cube", pts: box(1, 1) },
    brick: { name: "Brick", pts: box(2, 1) },
    plank: { name: "Plank", pts: box(3, 0.5) },
    beam: { name: "Long beam", pts: box(4, 0.45) },
    pillar: { name: "Pillar", pts: box(0.6, 2.2) },
    slab: { name: "Slab", pts: box(2.4, 0.8) },
    pebble: { name: "Pebble", pts: box(0.7, 0.7) },
    roof: { name: "Roof", pts: [[-1, -0.45], [1, -0.45], [0, 0.9]] },
    ramp: { name: "Ramp", pts: [[-0.8, -0.55], [0.8, -0.55], [-0.8, 0.95]] },
    bridge: { name: "Trapezoid", pts: [[-1.2, -0.45], [1.2, -0.45], [0.6, 0.45], [-0.6, 0.45]] },
    gem: { name: "Hexagon", pts: Array.from({ length: 6 }, (_, i) => [0.65 * Math.cos((i * Math.PI) / 3), 0.65 * Math.sin((i * Math.PI) / 3)]) },
    dome: { name: "Dome", pts: [[-1, -0.35], [1, -0.35], [0.75, 0.2], [0.3, 0.45], [-0.3, 0.45], [-0.75, 0.2]] },
    // party blocks: the hard ones
    wheel: { name: "Wheel", pts: Array.from({ length: 12 }, (_, i) => [0.6 * Math.cos((i * Math.PI) / 6 + 0.26), 0.6 * Math.sin((i * Math.PI) / 6 + 0.26)]) },
    pole: { name: "Pole", pts: box(0.42, 3) },
    diamond: { name: "Diamond", pts: [[0, -0.8], [0.8, 0], [0, 0.8], [-0.8, 0]] },
};
// how hard each shape is to land: 1 sits flat anywhere, 3 rolls, tips or teeters
const HARD = { cube: 1, pebble: 1, plank: 1, brick: 1, slab: 1, beam: 1.5, gem: 1.5, bridge: 2, pillar: 2, dome: 2, ramp: 2, roof: 2.5, wheel: 2.5, pole: 3, diamond: 3 };
// the triangle and trapezoid corners above sit off their middles; physics recentres them, so do it here too
const middle = (pts) => {
    let A = 0, cx = 0, cy = 0;
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length], c = p[0] * q[1] - q[0] * p[1]; A += c; cx += (p[0] + q[0]) * c; cy += (p[1] + q[1]) * c; }
    A /= 2; cx /= 6 * A; cy /= 6 * A;
    return pts.map((p) => [Math.round((p[0] - cx) * 1000) / 1000, Math.round((p[1] - cy) * 1000) / 1000]);
};
for (const s of Object.values(SHAPES)) s.pts = middle(s.pts);
// how often each turns up: the easy ones most
const BAG = ["cube", "cube", "brick", "brick", "brick", "plank", "plank", "beam", "pillar", "slab", "slab", "pebble", "roof", "ramp", "bridge", "bridge", "gem", "dome"];
const PASTELS = ["#f7b3c2", "#a8d8ea", "#c3e8bd", "#ffe4a1", "#d4c1ec", "#ffcfa8", "#b5ead7", "#f9c6e0", "#c7d7f5", "#e8f0a8"];

// party blocks have a trait too. mu: grip, e: bounce, rho: weight, glue: sticks to the first thing it touches,
// air: drag, mag: pulled to the middle, anchor: never moves again once landed, spin / drift: thrown spinning or
// outwards, gs: how much gravity it feels, lop: how far off-middle its weight sits. d: how much harder it makes a block (sticky makes it easier), w: how often it turns up
const TRAITS = {
    plain: { name: "", mu: 1, e: 0, rho: 1, d: 0, w: 4 },
    icy: { name: "Icy", mu: 0.08, e: 0, rho: 1, d: 0.5, w: 2 },
    sticky: { name: "Sticky", mu: 1.6, e: 0, rho: 1, glue: true, d: -1, w: 2 },
    bouncy: { name: "Bouncy", mu: 1, e: 0.6, rho: 1, d: 1, w: 2 },
    heavy: { name: "Heavy", mu: 1, e: 0, rho: 3, d: 1, w: 1.5 },
    feather: { name: "Feather", mu: 1, e: 0, rho: 0.3, air: true, d: -0.5, w: 1.5 },
    rubber: { name: "Rubber", mu: 2.5, e: 0.1, rho: 1, d: -0.5, w: 1.5 },
    magnet: { name: "Magnet", mu: 1, e: 0, rho: 1, mag: true, d: -0.5, w: 1.2 },
    anchor: { name: "Anchor", mu: 1, e: 0, rho: 1.5, anchor: true, d: -1, w: 1 },
    spinny: { name: "Spinny", mu: 1, e: 0, rho: 1, spin: 5, d: 1, w: 1.5 },
    drifty: { name: "Drifty", mu: 1, e: 0, rho: 1, drift: 2.5, d: 1, w: 1.5 },
    balloon: { name: "Balloon", mu: 1, e: 0.45, rho: 0.5, gs: 0.3, d: 0.5, w: 1.2 },
    lopsided: { name: "Lopsided", mu: 1, e: 0, rho: 1, lop: 0.3, d: 1, w: 1.5 },
};
// a block's points in party mode: 1, 2 or 3
const tierOf = (kind, trait) => { const d = HARD[kind] + TRAITS[trait || "plain"].d; return d <= 1.5 ? 1 : d <= 2.5 ? 2 : 3; };
const CHOICES = Object.keys(HARD).flatMap((kind) => Object.keys(TRAITS).map((trait) => ({ kind, trait, tier: tierOf(kind, trait), w: TRAITS[trait].w })));

module.exports = { SHAPES, BAG, PASTELS, TRAITS, HARD, tierOf, CHOICES };
