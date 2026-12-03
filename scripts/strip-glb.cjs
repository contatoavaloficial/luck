// Remove animações e morph targets de um .glb e regrava só os dados usados.
// Uso: node scripts/strip-glb.cjs entrada.glb saida.glb
const fs = require("fs");

const [input, output] = process.argv.slice(2);
const src = fs.readFileSync(input);
const jsonLen = src.readUInt32LE(12);
const json = JSON.parse(src.slice(20, 20 + jsonLen).toString());
const binStart = 20 + jsonLen + 8;
const bin = src.slice(binStart, binStart + src.readUInt32LE(20 + jsonLen));

delete json.animations;
json.meshes.forEach((mesh) => {
  delete mesh.weights;
  if (mesh.extras) delete mesh.extras.targetNames;
  mesh.primitives.forEach((p) => delete p.targets);
});

// Accessors ainda usados
const used = new Set();
json.meshes.forEach((m) =>
  m.primitives.forEach((p) => {
    Object.values(p.attributes).forEach((a) => used.add(a));
    if (p.indices !== undefined) used.add(p.indices);
  }),
);

const accessorMap = new Map();
const viewMap = new Map();
const accessors = [];
const views = [];
const chunks = [];
let offset = 0;

[...used].sort((a, b) => a - b).forEach((old) => {
  const acc = { ...json.accessors[old] };
  if (!viewMap.has(acc.bufferView)) {
    const view = { ...json.bufferViews[acc.bufferView] };
    const data = bin.slice(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength);
    const pad = (4 - (offset % 4)) % 4;
    if (pad) chunks.push(Buffer.alloc(pad));
    offset += pad;
    view.buffer = 0;
    view.byteOffset = offset;
    chunks.push(data);
    offset += data.length;
    viewMap.set(acc.bufferView, views.length);
    views.push(view);
  }
  acc.bufferView = viewMap.get(acc.bufferView);
  accessorMap.set(old, accessors.length);
  accessors.push(acc);
});

json.meshes.forEach((m) =>
  m.primitives.forEach((p) => {
    Object.keys(p.attributes).forEach((k) => (p.attributes[k] = accessorMap.get(p.attributes[k])));
    if (p.indices !== undefined) p.indices = accessorMap.get(p.indices);
  }),
);
json.accessors = accessors;
json.bufferViews = views;
const pad = (4 - (offset % 4)) % 4;
if (pad) chunks.push(Buffer.alloc(pad));
const newBin = Buffer.concat(chunks);
json.buffers = [{ byteLength: newBin.length }];

let jsonBuf = Buffer.from(JSON.stringify(json));
jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc((4 - (jsonBuf.length % 4)) % 4, 0x20)]);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + newBin.length, 8);
const jh = Buffer.alloc(8);
jh.writeUInt32LE(jsonBuf.length, 0);
jh.writeUInt32LE(0x4e4f534a, 4);
const bh = Buffer.alloc(8);
bh.writeUInt32LE(newBin.length, 0);
bh.writeUInt32LE(0x004e4942, 4);
fs.writeFileSync(output, Buffer.concat([header, jh, jsonBuf, bh, newBin]));
console.log(`${input} -> ${output}: ${src.length} -> ${12 + 16 + jsonBuf.length + newBin.length} bytes`);
