import { useEffect, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader";
import { Box3, Mesh, MeshStandardMaterial, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils";
import { buildPartTexture, prepareShirtParts } from "./shirtParts.js";

const BASE = import.meta.env.BASE_URL;

/*
 * Modelos por gênero. Para trocar um modelo, basta substituir o arquivo em
 * public/models/<masc|fem>/<manga|polo|longa>.glb (as peças são detectadas sozinhas).
 */
export function getModelSource(gender, style) {
  if (style === "lakers") {
    // Versão leve do modelo de basquete (o FBX original tinha 22 MB e 1,5 milhão de
    // vértices, e travava o celular). Gerada por scripts/basquete-leve.html.
    return { url: `${BASE}models/basquete.glb`, format: "gltf", regroup: true };
  }
  const folder = gender === "fem" ? "fem" : "masc";
  const file = { manga: "manga", polo: "polo", longa: "longa" }[style] || "manga";
  return { url: `${BASE}models/${folder}/${file}.glb`, format: "gltf" };
}

/* ---------- Cache de modelos: trocar de modelo e voltar não baixa nem prepara de novo ---------- */

const MAX_CACHED_MODELS = 3;
const modelCache = new Map(); // url -> Promise<{ scene, info }>

function disposeScene(scene) {
  scene.traverse((node) => {
    if (!node.isMesh) return;
    node.geometry?.dispose();
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    materials.forEach((material) => {
      if (!material) return;
      Object.values(material).forEach((value) => value?.isTexture && value.dispose());
      material.dispose();
    });
  });
}

const fabricCache = new WeakMap();

function toFabricMaterial(material) {
  if (!material || material.isMeshStandardMaterial) return material;
  if (fabricCache.has(material)) return fabricCache.get(material);
  const fabric = new MeshStandardMaterial({
    name: material.name,
    color: material.color,
    map: material.map,
    normalMap: material.normalMap,
    alphaMap: material.alphaMap,
    transparent: material.transparent,
    opacity: material.opacity,
    alphaTest: material.alphaTest,
    side: material.side,
    roughness: 0.82,
    metalness: 0,
  });
  fabricCache.set(material, fabric);
  material.dispose();
  return fabric;
}

/*
 * O glTF guarda uma malha com vários materiais como várias malhas dentro de um grupo.
 * A preparação das peças espera a malha única com "groups" (como no FBX original):
 * aqui elas são juntadas de volta, na mesma ordem, e voltam a ser não indexadas.
 */
function regroupMeshes(scene) {
  const groups = [];
  scene.traverse((node) => {
    if (!node.isMesh && node.children.length > 1 && node.children.every((child) => child.isMesh)) groups.push(node);
  });
  groups.forEach((group) => {
    const parts = group.children;
    const merged = mergeGeometries(parts.map((part) => part.geometry), true);
    if (!merged) return;
    const mesh = new Mesh(merged, parts.map((part) => part.material));
    mesh.name = group.name;
    mesh.position.copy(group.position);
    mesh.quaternion.copy(group.quaternion);
    mesh.scale.copy(group.scale);
    parts.forEach((part) => part.geometry.dispose());
    group.parent.add(mesh);
    group.parent.remove(group);
  });
  scene.traverse((node) => {
    if (node.isMesh && node.geometry.index) {
      const flat = node.geometry.toNonIndexed();
      node.geometry.dispose();
      node.geometry = flat;
    }
  });
  scene.updateMatrixWorld(true);
}

function loadModel({ url, regroup }) {
  if (modelCache.has(url)) {
    // Move para o fim: é o usado mais recentemente.
    const cached = modelCache.get(url);
    modelCache.delete(url);
    modelCache.set(url, cached);
    return cached;
  }

  const promise = new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      url,
      (loaded) => {
        const { scene } = loaded;
        if (regroup) regroupMeshes(scene);
        scene.traverse((node) => {
          if (!node.isMesh) return;
          if (node.name.toLowerCase() === "plane") node.visible = false;
          // Material antigo (Phong) fica com cara de plástico: troca por material de
          // tecido, mantendo as texturas originais.
          node.material = Array.isArray(node.material)
            ? node.material.map(toFabricMaterial)
            : toFabricMaterial(node.material);
        });
        const info = prepareShirtParts(scene);

        // Centraliza na origem e normaliza o tamanho (maior lado = 3.2).
        const bounds = new Box3();
        const nodeBounds = new Box3();
        scene.traverse((node) => {
          if (!node.isMesh || !node.visible) return;
          node.castShadow = true;
          node.receiveShadow = true;
          nodeBounds.setFromObject(node);
          bounds.union(nodeBounds);
        });
        const size = new Vector3(3.2, 3.2, 3.2);
        if (!bounds.isEmpty()) {
          const center = bounds.getCenter(new Vector3());
          bounds.getSize(size);
          const scale = 3.2 / Math.max(size.x, size.y, size.z);
          scene.scale.multiplyScalar(scale);
          scene.position.copy(center).multiplyScalar(-scale);
          size.multiplyScalar(scale);
        }
        // Dados que só serviram para montar "info": tirados da cena para que cada cópia
        // (uma por visualizador aberto) seja leve de criar.
        scene.traverse((node) => {
          delete node.userData.pieces;
          delete node.userData.originalColor;
        });
        resolve({ scene, info: { ...info, size: size.toArray() } });
      },
      undefined,
      reject,
    );
  });

  modelCache.set(url, promise);
  promise.catch(() => modelCache.delete(url));
  return promise;
}

function trimCache(keepUrl) {
  while (modelCache.size > MAX_CACHED_MODELS) {
    const oldest = [...modelCache.keys()].find((url) => url !== keepUrl);
    if (!oldest) break;
    const entry = modelCache.get(oldest);
    modelCache.delete(oldest);
    entry.then(({ scene }) => disposeScene(scene)).catch(() => {});
  }
}

/*
 * Cada visualizador (editor, prévia de um pedido, página do cliente...) recebe a SUA cópia
 * do modelo. Um objeto 3D só pode estar numa cena por vez: quando dois visualizadores
 * usavam o mesmo, abrir a prévia de um pedido "roubava" a camisa do editor, que sumia.
 * A cópia divide a malha com o original (memória) mas tem materiais próprios (cores e artes).
 */
function instanceOf(template) {
  const copy = template.clone(true);
  copy.traverse((node) => {
    if (!node.isMesh || !node.material) return;
    node.material = Array.isArray(node.material)
      ? node.material.map((material) => material.clone())
      : node.material.clone();
  });
  return copy;
}

function disposeInstance(instance) {
  instance.traverse((node) => {
    if (!node.isMesh || !node.material) return;
    (Array.isArray(node.material) ? node.material : [node.material]).forEach((material) => material.dispose());
  });
}

export default function TShirtModel({
  gender = "masc",
  shirtStyle = "manga",
  colors,
  partArts = {},
  textureSize = 1024,
  onReady,
  onLoadingChange,
}) {
  const invalidate = useThree((state) => state.invalidate);
  const [model, setModel] = useState(null);
  const textures = useRef(new Map()); // parte -> { key, texture }
  const modelUrl = getModelSource(gender, shirtStyle).url;

  useEffect(() => {
    let active = true;
    let instance = null;
    onLoadingChange?.(true);

    loadModel(getModelSource(gender, shirtStyle))
      .then(({ scene, info }) => {
        if (!active) return;
        trimCache(modelUrl);
        instance = instanceOf(scene);
        setModel(instance);
        onReady?.(info);
        onLoadingChange?.(false);
      })
      .catch((error) => {
        if (!active) return;
        console.error("Não foi possível carregar o modelo:", error);
        onLoadingChange?.(false, error);
      });

    return () => {
      active = false;
      if (instance) disposeInstance(instance);
    };
    // Os avisos (onReady/onLoadingChange) não devem recarregar o modelo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelUrl]);

  // Aplica cores e artes. Cada textura só é refeita quando algo dela muda.
  useEffect(() => {
    if (!model) return;
    const cache = textures.current;
    const used = new Set();

    const textureFor = (part, fill) => {
      const art = partArts[part.name];
      if (!art?.img) return null;
      const key = [
        model.uuid, art.id, art.zoom, art.ox, art.oy, art.rot, fill, textureSize, part.cw, part.ch,
      ].join("|");
      used.add(part.name);
      const current = cache.get(part.name);
      if (current?.key === key) return current.texture;
      current?.texture.dispose();
      const texture = buildPartTexture(part, art, fill, textureSize);
      cache.set(part.name, { key, texture });
      return texture;
    };

    const paint = (material, tint, map) => {
      material.color.set(tint);
      if (material.map !== map) {
        material.map = map;
        material.needsUpdate = true;
      }
      material.transparent = false;
      material.alphaTest = 0;
      material.depthWrite = true;
    };

    const bodyColor = colors.Frente;

    model.traverse((node) => {
      if (!node.isMesh || !node.material) return;
      const { kind, slots } = node.userData;

      if (kind === "hanger") {
        node.material.color.set(bodyColor);
        return;
      }
      if (!slots) return;

      const materials = Array.isArray(node.material) ? node.material : [node.material];
      materials.forEach((material, index) => {
        const slot = slots[index] || slots[0];
        if (slot.kind === "art") {
          const fill = colors[slot.part.name] || bodyColor;
          const map = textureFor(slot.part, fill);
          paint(material, map ? "#ffffff" : fill, map);
        } else if (slot.kind === "trim") {
          paint(material, colors.trim, null);
        } else if (slot.kind === "stitch") {
          // Costura: mantém a textura original da linha, só muda a cor.
          material.color.set(slot.trim ? colors.trim : bodyColor);
        } else {
          paint(material, bodyColor, null);
        }
      });
    });

    // Libera da GPU as texturas de artes removidas.
    cache.forEach((entry, name) => {
      if (!used.has(name)) {
        entry.texture.dispose();
        cache.delete(name);
      }
    });

    invalidate();
  }, [model, colors, partArts, textureSize, invalidate]);

  // Ao fechar o visualizador, libera todas as texturas de arte.
  useEffect(() => {
    const cache = textures.current;
    return () => {
      cache.forEach((entry) => entry.texture.dispose());
      cache.clear();
    };
  }, []);

  if (!model) return null;
  return <primitive object={model} />;
}
