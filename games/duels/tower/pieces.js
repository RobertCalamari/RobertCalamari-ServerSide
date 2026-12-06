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
};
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

module.exports = { SHAPES, BAG, PASTELS };
