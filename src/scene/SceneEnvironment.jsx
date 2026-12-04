import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { paintBackdrop } from "./backdrop.js";

/*
 * Ambiente 3D atrás da camisa: fundo pintado + camadas de luz animadas + luzes de
 * recorte que contornam o tecido. Tudo acompanha a câmera (o cenário fica sempre atrás
 * da camisa, de qualquer ângulo) e se desloca um pouco ao girar, dando profundidade.
 *
 * A camisa continua iluminada pelas luzes neutras de StudioLights: as cores de destaque
 * só chegam pelas bordas (por trás), para não mudar a cor da estampa.
 */

/* Ajustes de cada ambiente.
 * look: multiplicadores das luzes neutras (key, fill, rim, env) — nunca abaixo do
 *       necessário para ler a arte.
 * rims: luzes de recorte por trás [cor, intensidade, x] (cor "p" = principal, "s" = secundária).
 */
export const ENV_TUNING = {
  "estudio-premium": {
    look: { key: 1, fill: 0.75, rim: 1.2, env: 0.85 },
    rims: [["p", 2, -1], ["s", 1.1, 1]],
    halo: ["p", 0.32],
    sweep: ["s", 0.18],
  },
  cinema: {
    look: { key: 0.95, fill: 0.65, rim: 1, env: 0.8 },
    rims: [["p", 2.8, -1], ["s", 1.8, 1]],
    halo: ["p", 0.38],
    beams: 5,
    particles: 70,
  },
  janela: {
    look: { key: 1.05, fill: 0.95, rim: 0.8, env: 1 },
    rims: [["p", 1.4, 0.4], ["s", 0.45, -1]],
    halo: ["p", 0.28],
    rays: 3,
    particles: 26,
    clouds: true,
  },
  quarto: {
    look: { key: 0.95, fill: 0.85, rim: 0.85, env: 0.95 },
    rims: [["p", 1.25, -1], ["s", 0.5, 1]],
    halo: ["p", 0.18],
    lamp: true,
  },
  foto: {
    look: { key: 1.2, fill: 1.08, rim: 1.4, env: 0.9 },
    rims: [["p", 1.2, -1], ["s", 0.7, 1]],
    halo: ["p", 0.16],
  },
  tech: {
    look: { key: 0.95, fill: 0.65, rim: 1, env: 0.8 },
    rims: [["p", 2.5, -1], ["s", 1.6, 1]],
    halo: ["p", 0.34],
    rings: 3,
    scan: true,
    particles: 50,
  },
};

export const NEUTRAL_LOOK = { key: 1, fill: 1, rim: 1, env: 1 };

/* --------------------------- Texturas geradas --------------------------- */

let glowTexture;
let beamTexture;
let dotTexture;

function canvasTexture(width, height, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d"), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function getGlow() {
  glowTexture ||= canvasTexture(128, 128, (ctx, w) => {
    const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.35, "rgba(255,255,255,0.45)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, w);
  });
  return glowTexture;
}

function getBeam() {
  beamTexture ||= canvasTexture(64, 256, (ctx, w, h) => {
    const across = ctx.createLinearGradient(0, 0, w, 0);
    across.addColorStop(0, "rgba(255,255,255,0)");
    across.addColorStop(0.5, "rgba(255,255,255,1)");
    across.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = across;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "destination-in";
    const along = ctx.createLinearGradient(0, 0, 0, h);
    along.addColorStop(0, "rgba(0,0,0,1)");
    along.addColorStop(0.7, "rgba(0,0,0,0.35)");
    along.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = along;
    ctx.fillRect(0, 0, w, h);
  });
  return beamTexture;
}

function getDot() {
  dotTexture ||= canvasTexture(64, 64, (ctx, w) => {
    const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.25, "rgba(255,255,255,0.8)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, w);
  });
  return dotTexture;
}

const additive = {
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  toneMapped: false,
};

/* ------------------------------ Camadas ------------------------------ */

function Halo({ color, strength, refs }) {
  return (
    <mesh ref={(node) => (refs.current.halo = node)} position={[0, 0.05, 0]} renderOrder={-5}>
      <planeGeometry args={[2.6, 2.6]} />
      <meshBasicMaterial map={getGlow()} color={color} opacity={strength} {...additive} />
    </mesh>
  );
}

function Sweep({ color, strength, refs }) {
  return (
    <mesh ref={(node) => (refs.current.sweep = node)} renderOrder={-6}>
      <planeGeometry args={[1.4, 3]} />
      <meshBasicMaterial map={getGlow()} color={color} opacity={strength} {...additive} />
    </mesh>
  );
}

function Beams({ count, colors, refs, kind = "beams" }) {
  const items = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        x: kind === "rays" ? -0.2 + i * 0.32 : (i - (count - 1) / 2) * 0.62,
        tilt: kind === "rays" ? -0.55 : (i - (count - 1) / 2) * 0.16,
        phase: i * 1.7,
        color: kind === "rays" ? colors.primary : i % 2 ? colors.secondary : colors.primary,
        width: kind === "rays" ? 0.45 : 0.3,
      })),
    [count, colors.primary, colors.secondary, kind],
  );
  return (
    <group ref={(node) => (refs.current[kind] = node)}>
      {items.map((item, i) => (
        <mesh
          key={i}
          position={[item.x, 1.15, 0]}
          rotation={[0, 0, item.tilt]}
          userData={item}
          renderOrder={-6}
        >
          <planeGeometry args={[item.width, 2.8]} />
          <meshBasicMaterial map={getBeam()} color={item.color} opacity={0.2} {...additive} />
        </mesh>
      ))}
    </group>
  );
}

function Rings({ count, colors, refs }) {
  return (
    // Achatados (escala, não inclinação): ficam sempre num plano só, atrás da camisa.
    <group ref={(node) => (refs.current.rings = node)} position={[0, 0.02, 0]} scale={[1, 0.32, 1]}>
      {Array.from({ length: count }, (_, i) => (
        <mesh key={i} rotation={[0, 0, i * 0.8]} renderOrder={-6}>
          <ringGeometry args={[1.05 + i * 0.2, 1.06 + i * 0.2, 96, 1, 0, Math.PI * (1.1 + i * 0.25)]} />
          <meshBasicMaterial
            color={i % 2 ? colors.secondary : colors.primary}
            opacity={0.55 - i * 0.1}
            side={THREE.DoubleSide}
            {...additive}
          />
        </mesh>
      ))}
    </group>
  );
}

function Scan({ color, refs }) {
  return (
    <mesh ref={(node) => (refs.current.scan = node)} renderOrder={-6}>
      <planeGeometry args={[3.6, 0.05]} />
      <meshBasicMaterial map={getBeam()} color={color} opacity={0.35} {...additive} />
    </mesh>
  );
}

function Particles({ count, colors, blur, refs }) {
  const geometry = useMemo(() => {
    const rand = (() => {
      let s = 19;
      return () => {
        s = (s * 16807) % 2147483647;
        return (s - 1) / 2147483646;
      };
    })();
    const positions = new Float32Array(count * 3);
    const tint = new Float32Array(count * 3);
    const a = new THREE.Color(colors.primary);
    const b = new THREE.Color(colors.secondary);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (rand() - 0.5) * 3.6;
      positions[i * 3 + 1] = (rand() - 0.5) * 2.2;
      positions[i * 3 + 2] = (rand() - 0.5) * 0.3;
      const c = rand() > 0.5 ? a : b;
      tint[i * 3] = c.r;
      tint[i * 3 + 1] = c.g;
      tint[i * 3 + 2] = c.b;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    g.setAttribute("color", new THREE.BufferAttribute(tint, 3));
    g.userData.base = positions.slice();
    return g;
  }, [count, colors.primary, colors.secondary]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <points ref={(node) => (refs.current.particles = node)} geometry={geometry} renderOrder={-4}>
      <pointsMaterial
        map={getDot()}
        size={0.035 + blur * 0.05}
        vertexColors
        opacity={0.7 - blur * 0.25}
        sizeAttenuation
        {...additive}
      />
    </points>
  );
}

/* ------------------------------ Ambiente ------------------------------ */

const tmpSph = new THREE.Spherical();

/**
 * scene     ambiente resolvido (resolveScene): env, cores, brilho, velocidade, desfoque, profundidade, animar
 * intensity intensidade geral das luzes (a mesma do controle de iluminação)
 * size      tamanho da camisa, para o cenário nunca encostar nela
 * active    false quando o editor está escondido (não gasta a placa de vídeo)
 * sceneRef  recebe { sync(camera) } para as "fotos" (miniaturas) saírem com o cenário
 */
export default function SceneEnvironment({ scene, intensity = 1, size, active = true, sceneRef }) {
  const { camera, invalidate, size: viewport } = useThree();
  // Proporção da pintura acompanha a tela (em pé, pinta quadrado e corta as laterais).
  const paintAspect = Math.round(Math.min(2, Math.max(1, viewport.width / Math.max(1, viewport.height))) * 10) / 10;
  const tuning = ENV_TUNING[scene.env];
  const rig = useRef();
  const far = useRef();
  const mid = useRef();
  const rimRefs = useRef([]);
  const refs = useRef({});
  const clock = useRef(2.2); // instante "bonito" para quando a animação está desligada

  const reduced = useMemo(
    () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    [],
  );
  const animate = scene.animate && !reduced && active;

  const colors = useMemo(
    () => ({ primary: scene.primary, secondary: scene.secondary }),
    [scene.primary, scene.secondary],
  );

  // Fundo pintado (refeito só quando ambiente, cores ou desfoque mudam).
  const texture = useMemo(() => {
    const mobile = typeof window !== "undefined" && window.innerWidth < 760;
    const height = mobile ? 640 : 900;
    const canvas = paintBackdrop(scene.env, colors, {
      width: Math.round(height * paintAspect),
      height,
      blur: scene.blur,
    });
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [scene.env, colors, scene.blur, paintAspect]);
  useEffect(() => () => texture.dispose(), [texture]);

  const radius = Math.max(size[0], size[1], size[2]) * 0.55 + 0.35;

  /** Coloca o cenário atrás da camisa, visto da câmera indicada. */
  const sync = useMemo(
    () => (cam) => {
      const group = rig.current;
      if (!group || !far.current || !mid.current) return;
      group.position.copy(cam.position);
      group.quaternion.copy(cam.quaternion);
      const dist = cam.position.length();
      const tan = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
      const aspect = cam.aspect || 1;
      const depth = scene.depth;

      // Paralaxe: ao girar a camisa, o fundo corre um pouco para o lado.
      tmpSph.setFromVector3(cam.position);
      const px = Math.sin(tmpSph.theta) * depth;
      const py = (tmpSph.phi - Math.PI / 2) * 0.35 * depth;

      const farD = dist + radius + 3 + depth * 7;
      const farH = tan * farD * (1.06 + depth * 0.1); // folga para a paralaxe
      // O fundo cobre a tela inteira mantendo a proporção da pintura (16:10).
      const img = texture.image;
      const ratio = img ? img.width / img.height : 1.6;
      const coverW = Math.max(farH * aspect, farH * ratio);
      far.current.position.set(-px * farH * 0.16, -py * farH * 0.16, -farD);
      far.current.scale.set(coverW * 2, (coverW * 2) / ratio, 1);
      if (far.current.scale.y < farH * 2) {
        const k = (farH * 2) / far.current.scale.y;
        far.current.scale.multiplyScalar(k);
        far.current.scale.z = 1;
      }

      const midD = dist + radius + 0.4 + depth * 1.6;
      const midH = tan * midD;
      mid.current.position.set(-px * midH * 0.07, -py * midH * 0.07, -midD);
      mid.current.scale.setScalar(midH);
    },
    [radius, scene.depth, texture],
  );

  useEffect(() => {
    if (sceneRef) sceneRef.current = { sync };
    return () => {
      if (sceneRef) sceneRef.current = null;
    };
  }, [sceneRef, sync]);

  useEffect(() => {
    invalidate();
  }, [scene, intensity, invalidate]);

  useFrame((_, delta) => {
    if (!tuning) return;
    sync(camera);
    if (animate) clock.current += Math.min(delta, 0.05) * scene.speed;
    const t = clock.current;
    const r = refs.current;
    const breathe = 0.88 + Math.sin(t * 0.7) * 0.12;

    // Luzes de recorte: andam devagar atrás da camisa e "respiram".
    rimRefs.current.forEach((light, i) => {
      if (!light || !tuning.rims[i]) return;
      const [, power, side] = tuning.rims[i];
      const sway = Math.sin(t * 0.35 + i * 2.1) * 1.2;
      light.position.set(side * 3.4 + sway, 2.2 + Math.sin(t * 0.5 + i) * 0.6, -(camera.position.length() + 3.5));
      let k = power * intensity * (0.85 + Math.sin(t * 0.6 + i * 1.3) * 0.15);
      if (tuning.clouds) k *= 0.82 + Math.sin(t * 0.23) * 0.1 + Math.sin(t * 0.61) * 0.08;
      if (tuning.lamp) k *= 0.95 + Math.sin(t * 1.7) * 0.03;
      light.intensity = k;
    });

    if (r.halo) {
      r.halo.material.opacity = tuning.halo[1] * breathe * scene.brightness;
      const s = 1 + Math.sin(t * 0.4) * 0.04;
      r.halo.scale.set(s, s, 1);
    }
    if (r.sweep) {
      r.sweep.position.set(Math.sin(t * 0.25) * 1.9, 0.1, -0.05);
      r.sweep.material.opacity = tuning.sweep[1] * scene.brightness;
    }
    [r.beams, r.rays].forEach((group) => {
      group?.children.forEach((beam) => {
        const { tilt, phase } = beam.userData;
        beam.rotation.z = tilt + Math.sin(t * 0.3 + phase) * 0.09;
        const base = tuning.clouds ? 0.16 + Math.sin(t * 0.23 + phase) * 0.06 : 0.17 + Math.sin(t * 0.5 + phase) * 0.07;
        beam.material.opacity = base * scene.brightness;
      });
    });
    if (r.rings) {
      r.rings.children.forEach((ring, i) => {
        ring.rotation.z = i * 0.8 + t * (0.12 + i * 0.05) * (i % 2 ? -1 : 1);
      });
    }
    if (r.scan) {
      const y = ((t * 0.18) % 1) * 2.4 - 1.2;
      r.scan.position.set(0, y, 0.05);
      r.scan.material.opacity = 0.32 * scene.brightness * (1 - Math.abs(y) / 1.4);
    }
    if (r.particles) {
      const attr = r.particles.geometry.getAttribute("position");
      const base = r.particles.geometry.userData.base;
      for (let i = 0; i < attr.count; i += 1) {
        const rise = ((base[i * 3 + 1] + 1.1 + t * 0.05 * (0.5 + (i % 5) * 0.2)) % 2.2) - 1.1;
        attr.setXYZ(i, base[i * 3] + Math.sin(t * 0.3 + i) * 0.05, rise, base[i * 3 + 2]);
      }
      attr.needsUpdate = true;
      r.particles.material.opacity = (0.7 - scene.blur * 0.25) * Math.min(1, scene.brightness);
    }

    if (animate) invalidate();
  });

  if (!tuning) return null;
  const pick = (key) => (key === "s" ? colors.secondary : colors.primary);
  const brightness = scene.brightness;

  return (
    <group ref={rig}>
      {tuning.rims.map(([colorKey], i) => (
        <directionalLight key={i} ref={(node) => (rimRefs.current[i] = node)} color={pick(colorKey)} />
      ))}
      <mesh ref={far} renderOrder={-10}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial
          map={texture}
          color={new THREE.Color(brightness, brightness, brightness)}
          toneMapped={false}
          depthWrite={false}
        />
      </mesh>
      <group ref={mid}>
        <Halo color={pick(tuning.halo[0])} strength={tuning.halo[1]} refs={refs} />
        {tuning.sweep && <Sweep color={pick(tuning.sweep[0])} strength={tuning.sweep[1]} refs={refs} />}
        {tuning.beams && <Beams count={tuning.beams} colors={colors} refs={refs} />}
        {tuning.rays && <Beams count={tuning.rays} colors={colors} refs={refs} kind="rays" />}
        {tuning.rings && <Rings count={tuning.rings} colors={colors} refs={refs} />}
        {tuning.scan && <Scan color={colors.secondary} refs={refs} />}
        {tuning.particles && (
          <Particles count={tuning.particles} colors={colors} blur={scene.blur} refs={refs} />
        )}
      </group>
    </group>
  );
}
