// Ambientes 3D: o que vem do servidor/link é sempre validado, e versões antigas viram "fundo liso".
globalThis.window = { location: { href: "http://x/" } };
const { normalizeMockup, normalizeScene } = await import("../src/link.js");
const assert = (await import("node:assert")).default;
const old = normalizeMockup({ design: { gender: "masc", style: "manga", bg: { color: "#ffffff", blur: 0.2 } } });
assert.equal(old.design.scene.env, "liso");
const s = normalizeScene({ env: "cinema", primary: "#028D3E", brightness: 9, speed: -1, animate: false, junk: "x" });
assert.deepEqual(s, { env: "cinema", brightness: 1.6, primary: "#028d3e", secondary: null, speed: 0.2, blur: 0.35, depth: 0.5, animate: false });
assert.equal(normalizeScene({ env: "<script>" }).env, "liso");
console.log("ok");
