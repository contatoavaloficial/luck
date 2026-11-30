import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader";
import { TextureLoader, Box3, Vector3, SRGBColorSpace } from "three";

function cloneModelMaterial(material) {
  if (!material) return material;

  const copy = material.clone();
  copy.userData.isTrim = (material.name || "").toLowerCase().includes("04");
  copy.userData.baseMap = material.map;
  if (copy.userData.isTrim) copy.color.set("#151515");
  return copy;
}

export default function TShirtModel({
  color = "#ffffff",
  roughness = 0.5,
  metalness = 0.5,
  texture = 0.5,
  designImage = null,
  cameraPosition = "front",
}) {
  const groupRef = useRef();
  const [model, setModel] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  const modelUrl = "/models/tshirt.glb";

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setModel(null);

    new GLTFLoader().load(
      modelUrl,
      (gltf) => {
        if (!active) return;

        const scene = gltf.scene;
        const bounds = new Box3();
        const nodeBounds = new Box3();

        scene.updateMatrixWorld(true);
        scene.traverse((node) => {
          if (!node.isMesh) return;
          if (node.name.toLowerCase() === "plane") {
            node.visible = false;
            return;
          }

          node.castShadow = true;
          node.receiveShadow = true;
          node.material = Array.isArray(node.material)
            ? node.material.map(cloneModelMaterial)
            : cloneModelMaterial(node.material);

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

        setModel(scene);
        setIsLoading(false);
      },
      undefined,
      (error) => {
        if (!active) return;
        console.error("An error occurred loading the model:", error);
        setIsLoading(false);
      }
    );

    return () => {
      active = false;
    };
  }, [modelUrl]);

  useEffect(() => {
    if (!groupRef.current) return;

    groupRef.current.rotation.set(0, 0, 0);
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
  }, [cameraPosition, model]);

  useFrame((state) => {
    if (groupRef.current && !isLoading) {
      groupRef.current.position.y =
        Math.sin(state.clock.elapsedTime * 0.5) * 0.05;
    }
  });

  useEffect(() => {
    if (!model) return undefined;

    let designTexture;
    if (designImage) {
      designTexture = new TextureLoader().load(designImage);
      designTexture.colorSpace = SRGBColorSpace;
      designTexture.flipY = false;
    }

    model.traverse((node) => {
      if (!node.isMesh || !node.visible || !node.material) return;
      const materials = Array.isArray(node.material)
        ? node.material
        : [node.material];

      materials.forEach((material) => {
        if (!material) return;
        material.roughness = roughness;
        material.metalness = metalness;
        if (!material.userData.isTrim) {
          material.color.set(color);
          material.normalScale?.set(texture, texture);
          material.map = designTexture || material.userData.baseMap;
          material.transparent = Boolean(designTexture);
          material.alphaTest = designTexture ? 0.01 : 0;
          material.depthWrite = !designTexture;
        }
        material.needsUpdate = true;
      });
    });

    return () => designTexture?.dispose();
  }, [model, color, roughness, metalness, texture, designImage]);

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
