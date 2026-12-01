import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader";
import { Box3, Vector3 } from "three";
import { buildPartTexture, prepareShirtParts } from "./shirtParts.js";

const BASE = import.meta.env.BASE_URL;

/*
 * Modelos por gênero. Para trocar um modelo, basta substituir o arquivo em
 * public/models/<masc|fem>/<manga|polo|longa>.glb (as peças são detectadas sozinhas).
 */
export function getModelSource(gender, style) {
  if (style === "lakers") {
    return { url: `${BASE}models/lakers-short-sleeve.fbx`, format: "fbx" };
  }
  const folder = gender === "fem" ? "fem" : "masc";
  const file = { manga: "manga", polo: "polo", longa: "longa" }[style] || "manga";
  return { url: `${BASE}models/${folder}/${file}.glb`, format: "gltf" };
}

export default function TShirtModel({
  color = "#ffffff",
  trimColor = "#ffffff",
  roughness = 0.5,
  metalness = 0.5,
  texture = 0.5,
  cameraPosition = "front",
  shirtStyle = "manga",
  gender = "masc",
  spinning = false,
  partArts = {},
  showHanger = true,
  paintHanger = true,
  onPartsReady,
}) {
  const groupRef = useRef();
  const [model, setModel] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const modelUrl = getModelSource(gender, shirtStyle).url;

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setModel(null);
    onPartsReady?.({ parts: [], hasHanger: false, hasTrim: false });

    const modelSource = getModelSource(gender, shirtStyle);
    const loader =
      modelSource.format === "fbx" ? new FBXLoader() : new GLTFLoader();
    loader.load(
      modelSource.url,
      (loadedModel) => {
        if (!active) return;

        const scene =
          modelSource.format === "fbx" ? loadedModel : loadedModel.scene;
        scene.traverse((node) => {
          if (node.isMesh && node.name.toLowerCase() === "plane") {
            node.visible = false;
          }
        });
        const info = prepareShirtParts(scene);

        const bounds = new Box3();
        const nodeBounds = new Box3();
        scene.traverse((node) => {
          if (!node.isMesh || !node.visible) return;
          node.castShadow = true;
          node.receiveShadow = true;
          node.geometry.computeBoundingBox();
          nodeBounds.setFromObject(node);
          bounds.union(nodeBounds);
        });

        if (!bounds.isEmpty()) {
          const center = bounds.getCenter(new Vector3());
          const size = bounds.getSize(new Vector3());
          const scale = 3.2 / Math.max(size.x, size.y, size.z);
          scene.scale.setScalar(scale);
          scene.position.copy(center).multiplyScalar(-scale);
        }

        onPartsReady?.(info);
        setModel(scene);
        setIsLoading(false);
      },
      undefined,
      (error) => {
        if (!active) return;
        console.error("An error occurred loading the model:", error);
        setIsLoading(false);
      },
    );

    return () => {
      active = false;
    };
    // onPartsReady é só um aviso; recarregar o modelo por causa dele não faz sentido.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelUrl]);

  useEffect(() => {
    if (!groupRef.current) return;

    groupRef.current.rotation.set(0, 0, 0);
    if (spinning) return;
    switch (cameraPosition) {
      case "back":
        groupRef.current.rotation.y = Math.PI;
        break;
      case "left":
        groupRef.current.rotation.y = Math.PI / 2;
        break;
      case "right":
        groupRef.current.rotation.y = -Math.PI / 2;
        break;
      case "top":
        groupRef.current.rotation.x = -Math.PI / 2;
        break;
      case "bottom":
        groupRef.current.rotation.x = Math.PI / 2;
        break;
      default:
        break;
    }
  }, [cameraPosition, model, spinning]);

  useFrame((state, delta) => {
    if (groupRef.current && !isLoading) {
      groupRef.current.position.y =
        Math.sin(state.clock.elapsedTime * 0.5) * 0.05;
      // "Girar": a camisa dá voltas sozinha.
      if (spinning) groupRef.current.rotation.y += delta * 0.8;
    }
  });

  useEffect(() => {
    if (!model) return undefined;

    // Uma textura por peça, compartilhada entre as malhas da mesma peça.
    const textures = new Map();
    const textureFor = (part) => {
      const art = partArts[part.name];
      if (!art?.img) return null;
      if (!textures.has(part.name)) {
        textures.set(part.name, buildPartTexture(part, art, color));
      }
      return textures.get(part.name);
    };

    const paint = (material, tint, map) => {
      material.roughness = roughness;
      material.metalness = metalness;
      material.color.set(tint);
      material.normalScale?.set(texture, texture);
      material.map = map;
      material.transparent = false;
      material.alphaTest = 0;
      material.depthWrite = true;
      material.needsUpdate = true;
    };

    model.traverse((node) => {
      if (!node.isMesh || !node.material) return;
      const { kind, slots } = node.userData;

      if (kind === "hanger") {
        node.visible = showHanger;
        const material = node.material;
        material.roughness = roughness;
        material.metalness = metalness;
        if (paintHanger) material.color.set(color);
        else material.color.copy(node.userData.originalColor);
        material.needsUpdate = true;
        return;
      }

      // Logo original do modelo de basquete: some quando há arte na frente.
      if (kind === "logo") {
        node.visible = !partArts.Frente;
        return;
      }

      if (!slots) return;
      const materials = Array.isArray(node.material)
        ? node.material
        : [node.material];

      materials.forEach((material, index) => {
        const slot = slots[index] || slots[0];
        if (slot.kind === "art") {
          const map = textureFor(slot.part);
          paint(material, map ? "#ffffff" : color, map);
        } else if (slot.kind === "trim") {
          paint(material, trimColor, null);
        } else if (slot.kind === "stitch") {
          // Costura: mantém a textura original da linha, só muda a cor.
          material.color.set(slot.trim ? trimColor : color);
          material.needsUpdate = true;
        } else {
          paint(material, color, null);
        }
      });
    });

    return () => textures.forEach((map) => map.dispose());
  }, [
    model,
    color,
    trimColor,
    roughness,
    metalness,
    texture,
    partArts,
    showHanger,
    paintHanger,
  ]);

  if (isLoading) {
    return (
      <mesh>
        <boxGeometry args={[1, 1.5, 0.2]} />
        <meshStandardMaterial color="#cccccc" />
      </mesh>
    );
  }

  return (
    <group ref={groupRef}>
      {model && (
        <primitive
          object={model}
          onPointerOver={(event) => {
            event.stopPropagation();
            document.body.style.cursor = "grab";
          }}
          onPointerOut={(event) => {
            event.stopPropagation();
            document.body.style.cursor = "auto";
          }}
        />
      )}
    </group>
  );
}
