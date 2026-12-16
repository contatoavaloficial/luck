import {
  BackSide,
  FrontSide,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Matrix3,
  SRGBColorSpace,
  Vector3,
} from "three";

/*
 * Cada malha preparada recebe:
 *   userData.kind  = "slots" | "hanger" | "logo"
 *   userData.slots = uma entrada por material:
 *     { kind: "art", part: { name, cw, ch } }  -> recebe a arte da peça
 *     { kind: "body" }                          -> cor da camisa
 *     { kind: "trim" }                          -> cor da gola/acabamentos
 *     { kind: "stitch", trim: bool }            -> costura (mantém a textura)
 */

// (ficam em config.js para quem não precisa carregar o three.js)
import { PART_ORDER } from "./config.js";

export { PART_CAMERA, PART_ORDER } from "./config.js";

/*
 * Peças de produção: além de pintar o 3D, cada modelo informa a lista das suas
 * peças reais (as que vão para a gráfica), com o contorno do molde quando houver.
 *   { id, label, file, kind: "art" | "color", part?, colorKey, aspect?, shape? }
 * "part" é o nome usado nas artes e cores do editor; "colorKey" é a cor que vale
 * para a peça; "shape" traz os triângulos e o contorno no espaço da arte (0..1).
 */
const ART_PIECES = {
  Frente: { id: "frente", label: "Frente", file: "FRENTE" },
  Verso: { id: "costas", label: "Costas", file: "COSTAS" },
  "Manga esq.": { id: "manga-esq", label: "Manga esquerda", file: "MANGA_ESQUERDA" },
  "Manga dir.": { id: "manga-dir", label: "Manga direita", file: "MANGA_DIREITA" },
};

const artPiece = (name, s, shape) => ({
  ...ART_PIECES[name],
  kind: "art",
  part: name,
  colorKey: name,
  aspect: s.cw / s.ch,
  shape,
});

const colorPiece = (id, label, file, colorKey) => ({ id, label, file, kind: "color", colorKey });

/**
 * Contorno do molde de uma peça, lido do UV já normalizado da malha:
 * triângulos (para recortar a arte no formato da peça) e arestas de borda.
 */
function pieceShape(geometry, tris) {
  const uv = geometry.attributes.uv;
  const count = Math.floor(tris.length / 3);
  const triangles = new Float32Array(count * 6);
  const edges = new Map();
  const key = (i) => `${Math.round(uv.getX(i) * 2e4)},${Math.round(uv.getY(i) * 2e4)}`;

  for (let t = 0; t < count; t += 1) {
    const ids = [tris[t * 3], tris[t * 3 + 1], tris[t * 3 + 2]];
    ids.forEach((id, k) => {
      triangles[t * 6 + k * 2] = uv.getX(id);
      triangles[t * 6 + k * 2 + 1] = uv.getY(id);
    });
    for (let k = 0; k < 3; k += 1) {
      const a = ids[k];
      const b = ids[(k + 1) % 3];
      const ka = key(a);
      const kb = key(b);
      if (ka === kb) continue;
      const id = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const edge = edges.get(id);
      if (edge) edge.count += 1;
      else edges.set(id, { count: 1, line: [uv.getX(a), uv.getY(a), uv.getX(b), uv.getY(b)] });
    }
  }

  // Aresta usada por um único triângulo = borda da peça.
  const outline = [];
  edges.forEach((edge) => edge.count === 1 && outline.push(...edge.line));
  return { triangles, outline: new Float32Array(outline) };
}

const ART = (part) => ({ kind: "art", part });
const BODY = { kind: "body" };
const TRIM = { kind: "trim" };

function median(values) {
  values.sort((a, b) => a - b);
  return values[values.length >> 1] || 1;
}

function toWorld(attribute, matrix, isNormal = false) {
  const out = new Float32Array(attribute.count * 3);
  const v = new Vector3();
  for (let i = 0; i < attribute.count; i += 1) {
    v.fromBufferAttribute(attribute, i);
    if (isNormal) v.applyMatrix3(matrix).normalize();
    else v.applyMatrix4(matrix);
    out[i * 3] = v.x;
    out[i * 3 + 1] = v.y;
    out[i * 3 + 2] = v.z;
  }
  return out;
}

function worldData(mesh) {
  const { position, normal } = mesh.geometry.attributes;
  return {
    pos: toWorld(position, mesh.matrixWorld),
    nor: normal
      ? toWorld(normal, new Matrix3().getNormalMatrix(mesh.matrixWorld), true)
      : null,
  };
}

function centroid(pos, tris) {
  const c = new Vector3();
  for (let i = 0; i < tris.length; i += 1) {
    c.x += pos[tris[i] * 3];
    c.y += pos[tris[i] * 3 + 1];
    c.z += pos[tris[i] * 3 + 2];
  }
  return c.divideScalar(tris.length || 1);
}

/**
 * Mede uma peça: limites do UV, escala física (jacobiano) e lado de fora.
 * `tris` é uma lista plana de índices de vértice (3 por triângulo).
 * Nas mangas (tubos) a soma dos jacobianos se anula, então a orientação
 * usa só os triângulos virados para fora (do centro da camisa até a peça).
 */
function analyze({ pos, nor }, uv, tris, center) {
  const C = centroid(pos, tris);
  const outward = new Vector3(C.x - center.x, 0, C.z - center.z);
  const hasOutward = outward.lengthSq() > 1e-12;
  outward.normalize();

  const su = [];
  const sv = [];
  const Ju = new Vector3();
  const Jv = new Vector3();
  const JuOut = new Vector3();
  const JvOut = new Vector3();
  let outCount = 0;
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const e1 = new Vector3();
  const e2 = new Vector3();
  const fn = new Vector3();
  let u0 = Infinity;
  let u1 = -Infinity;
  let v0 = Infinity;
  let v1 = -Infinity;

  for (let t = 0; t < tris.length; t += 3) {
    const ia = tris[t];
    const ib = tris[t + 1];
    const ic = tris[t + 2];
    for (const i of [ia, ib, ic]) {
      u0 = Math.min(u0, uv.getX(i));
      u1 = Math.max(u1, uv.getX(i));
      v0 = Math.min(v0, uv.getY(i));
      v1 = Math.max(v1, uv.getY(i));
    }

    a.fromArray(pos, ia * 3);
    b.fromArray(pos, ib * 3);
    c.fromArray(pos, ic * 3);
    e1.subVectors(b, a);
    e2.subVectors(c, a);

    const ua = uv.getX(ia);
    const va = uv.getY(ia);
    const d1x = uv.getX(ib) - ua;
    const d1y = uv.getY(ib) - va;
    const d2x = uv.getX(ic) - ua;
    const d2y = uv.getY(ic) - va;
    const det = d1x * d2y - d1y * d2x;
    if (Math.abs(det) < 1e-12) continue;

    // Jacobiano: quanto o ponto 3D anda por unidade de u e de v.
    const ju = e1.clone().multiplyScalar(d2y).addScaledVector(e2, -d1y).divideScalar(det);
    const jv = e1.clone().multiplyScalar(-d2x).addScaledVector(e2, d1x).divideScalar(det);
    su.push(ju.length());
    sv.push(jv.length());
    Ju.add(ju);
    Jv.add(jv);

    // Direção da face pela normal do modelo (não depende da ordem dos vértices).
    if (nor) {
      fn.fromArray(nor, ia * 3);
      fn.x += nor[ib * 3] + nor[ic * 3];
      fn.y += nor[ib * 3 + 1] + nor[ic * 3 + 1];
      fn.z += nor[ib * 3 + 2] + nor[ic * 3 + 2];
    } else {
      fn.crossVectors(e1, e2);
    }
    if (hasOutward && fn.normalize().dot(outward) > 0.3) {
      JuOut.add(ju);
      JvOut.add(jv);
      outCount += 1;
    }
  }

  const s = {
    su: median(su),
    sv: median(sv),
    Ju: outCount > 0 ? JuOut : Ju,
    Jv: outCount > 0 ? JvOut : Jv,
    N: hasOutward ? outward : new Vector3(0, 0, 1),
    C,
    u: [u0, u1 - u0 || 1],
    v: [v0, v1 - v0 || 1],
  };

  // Gira/espelha para a arte ficar em pé e legível vista de fora.
  const right = new Vector3(s.N.z, 0, -s.N.x).normalize();
  s.swap = Math.abs(s.Ju.dot(right)) < Math.abs(s.Jv.dot(right));
  const hx = s.swap ? s.Jv : s.Ju;
  const vy = s.swap ? s.Ju : s.Jv;
  s.flipX = hx.dot(right) < 0;
  s.flipY = vy.y > 0;
  const aspect = s.swap
    ? (s.v[1] * s.sv) / (s.u[1] * s.su)
    : (s.u[1] * s.su) / (s.v[1] * s.sv);
  s.cw = aspect >= 1 ? 1024 : Math.round(1024 * aspect);
  s.ch = aspect >= 1 ? Math.round(1024 / aspect) : 1024;
  return s;
}

function remap(s, u, v) {
  const un = (u - s.u[0]) / s.u[1];
  const vn = (v - s.v[0]) / s.v[1];
  const h = s.swap ? vn : un;
  const vv = s.swap ? un : vn;
  return [s.flipX ? 1 - h : h, s.flipY ? 1 - vv : vv];
}

function rangeTris(start, count) {
  const tris = new Uint32Array(count);
  for (let i = 0; i < count; i += 1) tris[i] = start + i;
  return tris;
}

function meshTris(geometry) {
  return geometry.index
    ? geometry.index.array
    : rangeTris(0, geometry.attributes.position.count);
}

function sceneCenter(meshes) {
  const center = new Vector3();
  let count = 0;
  meshes.forEach((mesh) => {
    const { position } = mesh.geometry.attributes;
    const v = new Vector3();
    const step = Math.max(1, Math.floor(position.count / 2000));
    for (let i = 0; i < position.count; i += step) {
      center.add(v.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld));
      count += 1;
    }
  });
  return center.divideScalar(count || 1);
}

/** Reescreve o UV inteiro da malha para a peça medida em `s`. */
function applyRemap(mesh, s) {
  const uv = mesh.geometry.attributes.uv;
  const out = new Float32Array(uv.count * 2);
  for (let i = 0; i < uv.count; i += 1) {
    const [x, y] = remap(s, uv.getX(i), uv.getY(i));
    out[i * 2] = x;
    out[i * 2 + 1] = y;
  }
  mesh.geometry.setAttribute("uv", new BufferAttribute(out, 2));
}

function setSlots(mesh, slots) {
  const base = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  mesh.material = slots.map((_, i) => (base[i] || base[0]).clone());
  mesh.userData.kind = "slots";
  mesh.userData.slots = slots;
  if (!mesh.geometry.groups.length && slots.length === 1) {
    mesh.material = mesh.material[0];
  }
}

function sideName(C, center) {
  return C.x < center.x ? "Manga esq." : "Manga dir.";
}

/* ---------------- Camiseta clássica (tshirt.glb) ---------------- */

/** Separa a camisa nas ilhas de UV do molde: cada ilha vira um grupo. */
function splitByUvIslands(shirt) {
  const source = shirt.geometry;
  const index = source.index?.array;
  if (!index || !source.attributes.uv) return false;

  const triangleCount = index.length / 3;
  const vertexCount = source.attributes.position.count;
  const parent = new Int32Array(vertexCount);
  for (let i = 0; i < vertexCount; i += 1) parent[i] = i;
  const find = (x) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  for (let t = 0; t < triangleCount; t += 1) {
    for (let k = 0; k < 2; k += 1) {
      const a = find(index[t * 3 + k]);
      const b = find(index[t * 3 + k + 1]);
      if (a !== b) parent[a] = b;
    }
  }
  const rootToComp = new Map();
  const comps = [];
  for (let t = 0; t < triangleCount; t += 1) {
    const root = find(index[t * 3]);
    if (!rootToComp.has(root)) {
      rootToComp.set(root, comps.length);
      comps.push([]);
    }
    comps[rootToComp.get(root)].push(t);
  }
  if (comps.length < 3) return false;

  const flat = source.toNonIndexed();
  const flatMesh = { geometry: flat, matrixWorld: shirt.matrixWorld };
  const data = worldData(flatMesh);
  const center = new Vector3();
  for (let i = 0; i < data.pos.length; i += 3) {
    center.x += data.pos[i];
    center.z += data.pos[i + 2];
  }
  center.divideScalar(data.pos.length / 3);

  const UV = flat.attributes.uv;
  const compTris = comps.map((ts) => {
    const out = new Uint32Array(ts.length * 3);
    ts.forEach((t, i) => {
      out[i * 3] = t * 3;
      out[i * 3 + 1] = t * 3 + 1;
      out[i * 3 + 2] = t * 3 + 2;
    });
    return out;
  });
  const S = compTris.map((tris) => analyze(data, UV, tris, center));

  const names = [];
  const bySize = comps.map((_, i) => i).sort((a, b) => comps[a].length - comps[b].length);
  names[bySize[0]] = "Gola";
  const rest = bySize.slice(1).sort((a, b) => Math.abs(S[b].C.x - center.x) - Math.abs(S[a].C.x - center.x));
  rest.slice(0, 2).forEach((i) => {
    names[i] = sideName(S[i].C, center);
  });
  const frontBack = rest.slice(2).sort((a, b) => S[b].C.z - S[a].C.z);
  if (frontBack[0] !== undefined) names[frontBack[0]] = "Frente";
  if (frontBack[1] !== undefined) names[frontBack[1]] = "Verso";

  const order = [...PART_ORDER, "Gola"].map((name) => names.indexOf(name)).filter((i) => i >= 0);
  const P = flat.attributes.position;
  const N0 = flat.attributes.normal;
  const n = P.count;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  const geometry = new BufferGeometry();
  const slots = [];
  let d = 0;

  order.forEach((ci, groupIndex) => {
    const s = S[ci];
    const start = d;
    comps[ci].forEach((t) => {
      for (let q = 0; q < 3; q += 1) {
        const o = t * 3 + q;
        pos[d * 3] = P.getX(o);
        pos[d * 3 + 1] = P.getY(o);
        pos[d * 3 + 2] = P.getZ(o);
        nor[d * 3] = N0.getX(o);
        nor[d * 3 + 1] = N0.getY(o);
        nor[d * 3 + 2] = N0.getZ(o);
        const [x, y] = remap(s, UV.getX(o), UV.getY(o));
        uv[d * 2] = x;
        uv[d * 2 + 1] = y;
        d += 1;
      }
    });
    geometry.addGroup(start, d - start, groupIndex);
    slots.push(names[ci] === "Gola" ? TRIM : ART({ name: names[ci], cw: s.cw, ch: s.ch }));
  });

  geometry.setAttribute("position", new BufferAttribute(pos, 3));
  geometry.setAttribute("normal", new BufferAttribute(nor, 3));
  geometry.setAttribute("uv", new BufferAttribute(uv, 2));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  shirt.geometry = geometry;
  setSlots(shirt, slots);
  shirt.userData.pieces = slots.map((slot) =>
    slot.kind === "art"
      ? artPiece(slot.part.name, slot.part, null)
      : colorPiece("gola", "Gola", "GOLA", "trim"),
  );
  return true;
}

function prepareClassic(scene) {
  scene.traverse((node) => {
    if (!node.isMesh) return;
    const name = node.name.toLowerCase();
    if (name === "plane") return;
    if (["object", "object_0"].includes(name)) {
      if (!splitByUvIslands(node)) setSlots(node, [BODY]);
      return;
    }
    // Qualquer outra malha deste modelo é o cabide ("t_shirt_" / "Object_2").
    node.userData.kind = "hanger";
    node.material = node.material.clone();
    node.userData.originalColor = node.material.color.clone();
  });
}

/* ---------------- Modelos com peças nomeadas (manga longa, polo...) ---------------- */

/**
 * Forro interno que ocupa o mesmo lugar da peça de fora: desenha só a face
 * que olha para dentro e fica atrás na profundidade, para não cobrir a arte.
 */
function hideOutsideFace(mesh, center) {
  const { pos, nor } = worldData(mesh);
  const C = centroid(pos, meshTris(mesh.geometry));
  const outward = new Vector3(C.x - center.x, 0, C.z - center.z).normalize();
  let dot = 0;
  if (nor) for (let i = 0; i < nor.length; i += 3) dot += nor[i] * outward.x + nor[i + 2] * outward.z;
  const material = mesh.material;
  material.side = dot > 0 ? BackSide : FrontSide;
  material.polygonOffset = true;
  material.polygonOffsetFactor = 2;
  material.polygonOffsetUnits = 2;
}

function prepareNamedParts(scene) {
  const pieces = [];
  const meshes = [];
  scene.traverse((node) => node.isMesh && meshes.push(node));

  // O modelo vem com a frente virada para o lado: gira para a frente olhar a câmera (+z).
  const byName = (n) => meshes.find((m) => m.name.toLowerCase() === n);
  const front = byName("front");
  const back = byName("back");
  if (front && back) {
    const dir = sceneCenter([front]).sub(sceneCenter([back]));
    scene.rotation.y -= Math.atan2(dir.x, dir.z);
    scene.updateMatrixWorld(true);
  }
  const center = sceneCenter(meshes);

  meshes.forEach((mesh) => {
    const name = mesh.name.toLowerCase();
    if (name.includes("neck")) {
      setSlots(mesh, [TRIM]);
      pieces.push(colorPiece("gola", "Gola", "GOLA", "trim"));
      return;
    }
    // Botões da polo: mantêm o material original (cor própria).
    if (/^button\d|buttons/.test(name)) return;
    const isPart = ["front", "back", "left_sleeve", "right_sleeve"].includes(name);
    if (!isPart || !mesh.geometry.attributes.uv) {
      setSlots(mesh, [BODY]);
      // Forros internos ("back_inside", "front_inside", "front_interior"...).
      if (/inside|interior/.test(name)) hideOutsideFace(mesh, center);
      // Vista (carcela) dos botões da polo: são duas peças, a de fora e a de dentro.
      else if (name.startsWith("button_op")) {
        pieces.push(
          /behind|back/.test(name)
            ? colorPiece("vista-interna", "Vista dos botões (interna)", "VISTA_BOTOES_INTERNA", "Frente")
            : colorPiece("vista-externa", "Vista dos botões (externa)", "VISTA_BOTOES_EXTERNA", "Frente"),
        );
      }
      return;
    }
    const s = analyze(worldData(mesh), mesh.geometry.attributes.uv, meshTris(mesh.geometry), center);
    const partName = name.includes("sleeve")
      ? sideName(s.C, center)
      : name === "front"
        ? "Frente"
        : "Verso";
    applyRemap(mesh, s);
    setSlots(mesh, [ART({ name: partName, cw: s.cw, ch: s.ch })]);
    pieces.push(artPiece(partName, s, pieceShape(mesh.geometry, meshTris(mesh.geometry))));
  });
  return pieces;
}

/* ---------------- Basquete (lakers-short-sleeve.fbx) ---------------- */

/*
 * Cada "Pattern_" é uma peça do molde com 3 grupos:
 * 0 = lado de fora, 1 = lado de dentro, 2 = borda (espessura).
 * A arte vai só no lado de fora dos dois painéis grandes (frente e verso).
 * Gola e vivos das cavas usam a cor de acabamento; as barras seguem a camisa.
 */
function prepareBasketball(scene) {
  const pieces = [];
  const patterns = [];
  const all = [];
  scene.traverse((node) => {
    if (!node.isMesh) return;
    all.push(node);
    if (node.name.startsWith("Pattern_")) patterns.push(node);
  });
  const center = sceneCenter(patterns);

  let minY = Infinity;
  let maxY = -Infinity;
  const info = new Map();
  patterns.forEach((mesh) => {
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
    minY = Math.min(minY, box.min.y);
    maxY = Math.max(maxY, box.max.y);
    info.set(mesh, { box, count: mesh.geometry.attributes.position.count });
  });
  const height = maxY - minY || 1;
  const isLow = (box) => (box.min.y + box.max.y) / 2 < minY + height * 0.12;

  const bodies = [...patterns]
    .sort((a, b) => info.get(b).count - info.get(a).count)
    .slice(0, 2);

  const analyzed = bodies.map((mesh) => {
    const group = mesh.geometry.groups[0];
    const tris = group ? rangeTris(group.start, group.count) : meshTris(mesh.geometry);
    return { mesh, s: analyze(worldData(mesh), mesh.geometry.attributes.uv, tris, center) };
  });
  analyzed.sort((a, b) => b.s.C.z - a.s.C.z);

  analyzed.forEach(({ mesh, s }, i) => {
    applyRemap(mesh, s);
    const partName = i === 0 ? "Frente" : "Verso";
    const art = ART({ name: partName, cw: s.cw, ch: s.ch });
    const groups = Math.max(1, mesh.geometry.groups.length);
    setSlots(mesh, Array.from({ length: groups }, (_, g) => (g === 0 ? art : BODY)));
    const outer = mesh.geometry.groups[0];
    const tris = outer ? rangeTris(outer.start, outer.count) : meshTris(mesh.geometry);
    pieces.push(artPiece(partName, s, pieceShape(mesh.geometry, tris)));
  });

  const width = Math.max(...patterns.map((mesh) => info.get(mesh).box.max.x)) -
    Math.min(...patterns.map((mesh) => info.get(mesh).box.min.x)) || 1;

  all.forEach((mesh) => {
    if (bodies.includes(mesh)) return;
    const groups = Math.max(1, mesh.geometry.groups.length);
    // Estampa original "Lakers" do modelo: removida.
    if (mesh.name.startsWith("MatShape_")) {
      mesh.visible = false;
      return;
    }
    if (mesh.name.startsWith("Pattern_")) {
      const { box } = info.get(mesh);
      const low = isLow(box);
      setSlots(mesh, Array.from({ length: groups }, () => (low ? BODY : TRIM)));

      // Peça de produção: barra (segue a camisa), gola ou viés de uma das cavas.
      const cx = (box.min.x + box.max.x) / 2 - center.x;
      const front = (box.min.z + box.max.z) / 2 > center.z;
      const where = front ? "frente" : "costas";
      if (low) {
        pieces.push(colorPiece(`barra-${where}`, `Barra (${where})`, `BARRA_${where.toUpperCase()}`, "Frente"));
      } else if (Math.abs(cx) < width * 0.2) {
        pieces.push(colorPiece("gola", "Gola", "GOLA", "trim"));
      } else {
        const side = cx < 0 ? "esq" : "dir";
        pieces.push(
          colorPiece(
            `vies-cava-${where}-${side}`,
            `Viés da cava (${where}, ${side}.)`,
            `VIES_CAVA_${where.toUpperCase()}_${side.toUpperCase()}`,
            "trim",
          ),
        );
      }
      return;
    }
    // Costuras: seguem a peça onde estão (barra = camisa, resto = acabamento).
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
    const stitch = { kind: "stitch", trim: !isLow(box) };
    setSlots(mesh, Array.from({ length: groups }, () => stitch));
  });
  return pieces;
}

/** Prepara o modelo e devolve as peças que aceitam arte (na ordem do painel). */
export function prepareShirtParts(scene) {
  scene.updateMatrixWorld(true);
  // O tipo é detectado pelo próprio modelo, então dá para trocar os arquivos
  // de public/models sem mexer no código.
  let hasPatterns = false;
  let hasNamed = false;
  scene.traverse((node) => {
    if (!node.isMesh) return;
    if (node.name.startsWith("Pattern_")) hasPatterns = true;
    if (node.name.toLowerCase() === "front") hasNamed = true;
  });
  let pieces = [];
  if (hasPatterns) pieces = prepareBasketball(scene);
  else if (hasNamed) pieces = prepareNamedParts(scene);
  else {
    prepareClassic(scene);
    scene.traverse((node) => node.userData.pieces && pieces.push(...node.userData.pieces));
  }

  // Ordem do mapa de produção: peças com arte primeiro, depois gola e acabamentos.
  const artOrder = Object.values(ART_PIECES).map((piece) => piece.id);
  const rank = (piece) => (piece.kind === "art" ? artOrder.indexOf(piece.id) : artOrder.length);
  const seen = new Set();
  pieces = pieces
    .filter((piece) => !seen.has(piece.id) && seen.add(piece.id))
    .sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));

  const names = new Set();
  let hasHanger = false;
  let hasTrim = false;
  scene.traverse((node) => {
    if (node.userData.kind === "hanger") hasHanger = true;
    (node.userData.slots || []).forEach((slot) => {
      if (slot.kind === "art") names.add(slot.part.name);
      if (slot.kind === "trim") hasTrim = true;
    });
  });
  return {
    parts: PART_ORDER.filter((name) => names.has(name)),
    pieces,
    hasHanger,
    hasTrim,
  };
}

/**
 * Desenha a arte da peça sobre a cor da camisa (modo "cover" + zoom/deslocamento).
 * Sem transparência: evita partes que somem ao girar.
 */
export function buildPartTexture(part, art, color, maxSize = 1024) {
  const k = maxSize / 1024;
  const width = Math.max(2, Math.round(part.cw * k));
  const height = Math.max(2, Math.round(part.ch * k));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, width, height);

  const { img, zoom = 1, ox = 0, oy = 0, rot = 0 } = art;
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const scale = Math.max(width / iw, height / ih) * zoom;
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.imageSmoothingQuality = "high";
  // Giro em torno do centro da arte (graus). Sem giro, desenha como sempre.
  ctx.save();
  ctx.translate(width / 2 + ox * width, height / 2 + oy * height);
  if (rot) ctx.rotate((rot * Math.PI) / 180);
  ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = false;
  texture.anisotropy = 8;
  return texture;
}
