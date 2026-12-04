import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
// O carregador de modelos é o mesmo do editor e da página do cliente, usado sem mudanças:
// ele já tem cache (3 modelos), cópia própria por visualizador e libera a memória.
import TShirtModel from "../TShirtModel.jsx";

/*
 * Cena 3D da tela de login: abertura cinematográfica de 7 s + vitrine com movimento ambiente.
 *
 * Fica separada do visualizador do editor/cliente (Viewer.jsx): tem iluminação, câmera e
 * interação próprias e nenhum estado compartilhado. Um único <Canvas> na página inteira.
 *
 * Linha do tempo (segundos):
 *   0   – 1,5  close no tecido; luz lateral surge na borda direita
 *   1,5 – 3,5  faixa de luz de estúdio passa da direita para a esquerda; verde nas bordas
 *   3,5 – 5,5  câmera recua com uma pequena rotação e revela a camisa inteira
 *   5,5 – 7    câmera assenta; a marca aparece (camada HTML, fora do 3D)
 */
export const INTRO_LENGTH = 7;
const QUICK_LENGTH = 1.4; // reentrada: só acende a luz
const FOV = 30;
const GREEN = "#028d3e";
const UP = new THREE.Vector3(0, 1, 0);

const clamp01 = (value) => Math.min(1, Math.max(0, value));
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const damp = (current, goal, rate, dt) => current + (goal - current) * (1 - Math.exp(-rate * dt));

/* ------------------------------------------------------------------ */
/* Texturas geradas no navegador (nada a mais para baixar)              */
/* ------------------------------------------------------------------ */

/** Relevo de malha (jersey) como normal map: dá textura de tecido de perto. */
function makeKnitNormalMap() {
  const size = 128;
  const height = new Float32Array(size * size);
  const loopsX = 16;
  const loopsY = 22;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = (x / size) * loopsX;
      const v = (y / size) * loopsY;
      const fx = u - Math.floor(u) - 0.5;
      const fy = v - Math.floor(v) - 0.5;
      // Cada ponto da malha é um "V": duas pernas inclinadas.
      const leg = Math.abs(Math.abs(fx) * 1.6 - (fy + 0.5) * 0.55);
      const bump = Math.exp(-leg * leg * 18) * (0.75 + 0.25 * Math.cos(fy * Math.PI * 2));
      const grain = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      height[y * size + x] = bump + (grain - Math.floor(grain)) * 0.08;
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(size, size);
  const at = (x, y) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 1.4;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 1.4;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      image.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      image.data[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      image.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(44, 44);
  texture.anisotropy = 4;
  return texture;
}

/** Faixa vertical suave projetada pelo refletor que atravessa a camisa. */
function makeStripeTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 8;
  const ctx = canvas.getContext("2d");
  const band = ctx.createLinearGradient(0, 0, 128, 0);
  band.addColorStop(0, "rgba(0,0,0,1)");
  band.addColorStop(0.36, "rgba(40,40,40,1)");
  band.addColorStop(0.5, "rgba(255,255,255,1)");
  band.addColorStop(0.64, "rgba(40,40,40,1)");
  band.addColorStop(1, "rgba(0,0,0,1)");
  ctx.fillStyle = band;
  ctx.fillRect(0, 0, 128, 8);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Luz de piso suave com sombra de contato no centro (barata: um plano com gradiente). */
function makeFloorTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const glow = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  glow.addColorStop(0, "rgba(255,255,255,0.10)");
  glow.addColorStop(0.55, "rgba(255,255,255,0.035)");
  glow.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);
  const shade = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size * 0.24);
  shade.addColorStop(0, "rgba(0,0,0,0.85)");
  shade.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Arte de demonstração: o logotipo Aval no peito, para mostrar uma arte aplicada. */
function useChestArt(src) {
  const [art, setArt] = useState(null);
  useEffect(() => {
    if (!src) return undefined;
    let active = true;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (!active) return;
      const size = 1024;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      // Logo pequeno no peito esquerdo de quem veste (direita de quem olha), como bordado.
      const width = size * 0.12;
      const height = (width * img.naturalHeight) / img.naturalWidth;
      ctx.drawImage(img, size * 0.64 - width / 2, size * 0.29, width, height);
      setArt({ id: "aval-demo", img: canvas, zoom: 1, ox: 0, oy: 0 });
    };
    img.src = src;
    return () => {
      active = false;
    };
  }, [src]);
  return art;
}

/* ------------------------------------------------------------------ */
/* Laço de quadros com limite de FPS e pausa                            */
/* ------------------------------------------------------------------ */

/**
 * O Canvas fica em modo "sob demanda": este laço pede quadros só quando a cena está
 * visível na tela, a aba está aberta e algo está se mexendo, e no máximo `fps` por segundo.
 */
function FrameDriver({ fps, liveRef }) {
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    let raf = 0;
    let last = 0;
    const gap = 1000 / fps - 1.5;
    const loop = (now) => {
      raf = requestAnimationFrame(loop);
      const live = liveRef.current;
      if (!live.visible || document.hidden || !live.moving) return;
      if (now - last < gap) return;
      last = now;
      invalidate();
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [fps, liveRef, invalidate]);
  return null;
}

/* ------------------------------------------------------------------ */
/* Luzes                                                               */
/* ------------------------------------------------------------------ */

function Environment({ envRef }) {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04);
    scene.environment = env.texture;
    scene.environmentIntensity = 0;
    envRef.current = scene;
    pmrem.dispose();
    return () => {
      scene.environment = null;
      env.dispose();
    };
  }, [gl, scene, envRef]);
  return null;
}

/* ------------------------------------------------------------------ */
/* Diretor: câmera, luzes, giro e interação, tudo num único useFrame     */
/* ------------------------------------------------------------------ */

// Dentro da área livre (px): embaixo, a barra de controles; em cima, o nome do modelo.
const TOOLS_SPACE = 92;
const TITLE_SPACE = 64;
const GREEN_COLOR = new THREE.Color(GREEN);
const WHITE_COLOR = new THREE.Color("#f4f6fa");
const NO_INSETS = { left: 0, top: 0, right: 0, bottom: 0 };

/**
 * Distância para a camisa caber inteira numa área livre (freeW x freeH) de uma tela
 * (width x height). A imagem ocupa a tela toda; a camisa fica centralizada na área livre.
 */
function fitDistance(size, width, height, freeW, freeH) {
  const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  const aspect = width / Math.max(1, height);
  const halfH = (size[1] / 2) * 1.12;
  const depth = Math.max(size[0], size[2]);
  const halfW = (Math.max(size[0], size[2] * 0.8) / 2) * 1.12;
  const fy = Math.max(0.2, freeH / Math.max(1, height));
  const fx = Math.max(0.2, freeW / Math.max(1, width));
  return Math.max(halfH / (tan * fy), halfW / (tan * aspect * fx)) + depth / 2;
}

function Director({
  size,
  mode,
  introNonce,
  motion,
  pointerRef,
  inputRef,
  liveRef,
  lights,
  envRef,
  pivotRef,
  modelRef,
  knitMap,
  readyRef,
  insetsRef,
  framedRef,
  toneRef,
  studioRef,
  onPhase,
}) {
  const { camera, size: viewport } = useThree();
  const state = useRef({
    t: 0,
    phase: "done",
    yaw: 0,
    pitch: 0,
    zoom: 1,
    fade: 0,
    swap: 1, // 0..1: escala/brilho da troca de modelo
    lastModel: null,
    time: 0,
    pointer: { x: 0, y: 0 },
    look: new THREE.Vector3(),
    ins: { left: 0, top: 0, right: 0, bottom: 0, k: 0, tools: TOOLS_SPACE },
    st: { ...STUDIO_OFF },
    halo: [NaN, NaN, NaN],
    shiftX: NaN,
    shiftY: NaN,
    vw: 0,
    vh: 0,
  });
  const tmp = useMemo(
    () => ({
      cam: new THREE.Vector3(),
      look: new THREE.Vector3(),
      a: new THREE.Vector3(),
      b: new THREE.Vector3(),
    }),
    [],
  );

  useEffect(() => () => camera.clearViewOffset(), [camera]);

  // (Re)começa a abertura.
  useEffect(() => {
    const s = state.current;
    // Pulou no meio da abertura: a luz não apaga, a câmera só desliza até a pose final.
    const skipped = mode === "quick" && s.phase === "intro" && s.t > 0.4;
    s.t = skipped ? QUICK_LENGTH * 0.6 : 0;
    s.lastPhase = null;
    s.phase = mode === "intro" ? "intro" : mode === "quick" ? "quick" : "done";
    s.fade = mode === "static" || skipped ? 1 : 0;
    if (!skipped) s.yaw = mode === "intro" ? 0.32 : 0;
    inputRef.current.yawGoal = 0;
    liveRef.current.moving = true;
  }, [mode, introNonce, inputRef, liveRef]);

  useFrame((_, rawDelta) => {
    const s = state.current;
    const input = inputRef.current;
    const dt = Math.min(rawDelta, 0.05);
    s.time += dt;

    // Área livre: tela inteira na abertura; depois, o espaço entre os painéis de vidro.
    // A troca é suave: a câmera "abre espaço" enquanto os painéis entram.
    const { width, height } = viewport;
    const goalIns = framedRef.current ? insetsRef.current : NO_INSETS;
    const ins = s.ins;
    const rate = 2.6;
    ins.left = damp(ins.left, goalIns.left, rate, dt);
    ins.right = damp(ins.right, goalIns.right, rate, dt);
    ins.top = damp(ins.top, goalIns.top, rate, dt);
    ins.bottom = damp(ins.bottom, goalIns.bottom, rate, dt);
    ins.k = damp(ins.k, framedRef.current ? 1 : 0, rate, dt);
    ins.tools = damp(ins.tools ?? TOOLS_SPACE, goalIns.tools ?? TOOLS_SPACE, rate, dt);
    const freeW = Math.max(80, width - ins.left - ins.right);
    const freeH = Math.max(80, height - ins.top - ins.bottom - (ins.tools + TITLE_SPACE) * ins.k);
    const fit = fitDistance(size, width, height, freeW, freeH);
    const shiftX = ins.left + freeW / 2 - width / 2;
    const shiftY = ins.top + TITLE_SPACE * ins.k + freeH / 2 - height / 2;
    if (Math.abs(shiftX - s.shiftX) > 0.05 || Math.abs(shiftY - s.shiftY) > 0.05 || width !== s.vw || height !== s.vh) {
      s.shiftX = shiftX;
      s.shiftY = shiftY;
      s.vw = width;
      s.vh = height;
      camera.setViewOffset(width, height, -shiftX, -shiftY, width, height);
    }
    // Halo do estúdio acompanha a região da camisa (centro do espaço livre).
    const studioEl = studioRef?.current;
    if (studioEl) {
      const hx = width / 2 + shiftX;
      const hy = height / 2 + shiftY;
      const hs = Math.min(freeW * 0.9, freeH * 0.78);
      const h = s.halo;
      if (Math.abs(hx - h[0]) > 0.5 || Math.abs(hy - h[1]) > 0.5 || Math.abs(hs - h[2]) > 0.5) {
        s.halo = [hx, hy, hs];
        studioEl.style.setProperty("--st-x", `${hx.toFixed(1)}px`);
        studioEl.style.setProperty("--st-y", `${hy.toFixed(1)}px`);
        studioEl.style.setProperty("--st-size", `${hs.toFixed(1)}px`);
      }
    }
    const halfH = size[1] / 2;
    const frontZ = size[2] * 0.36;

    // Troca de textura de tecido quando a cópia do modelo muda (troca de modelo).
    const root = modelRef.current?.children[0];
    if (root && root.uuid !== s.lastModel) {
      s.lastModel = root.uuid;
      root.traverse((node) => {
        if (!node.isMesh || !node.material) return;
        (Array.isArray(node.material) ? node.material : [node.material]).forEach((material) => {
          if (!material.isMeshStandardMaterial || /button/i.test(material.name)) return;
          material.normalMap = knitMap;
          material.normalScale.set(0.35, 0.35);
          material.roughness = 0.86;
          material.envMapIntensity = 1;
          material.needsUpdate = true;
        });
      });
    }

    // ---------- Pose ambiente (depois da abertura) ----------
    const p = s.pointer;
    const follow = motion.parallax && s.phase === "done";
    p.x = damp(p.x, follow ? pointerRef.current.x : 0, 3, dt);
    p.y = damp(p.y, follow ? pointerRef.current.y : 0, 3, dt);

    if (input.released) {
      // Soltou o arraste: o giro automático volta depois de alguns segundos.
      input.resumeAt = s.time + 3.5;
      input.released = false;
    }
    if (input.dragging) input.resumeAt = Infinity;
    if (s.phase === "done" && motion.ambient && input.auto && s.time > input.resumeAt) {
      input.yawGoal += dt * 0.16; // ~40 s por volta
    }
    input.zoom = THREE.MathUtils.clamp(input.zoom, 0.55, 1.35);
    s.zoom = damp(s.zoom, input.zoom, 6, dt);
    s.pitch = damp(s.pitch, input.pitchGoal, 6, dt);

    const breathe = motion.ambient ? Math.sin(s.time * 0.35) : 0;
    const ambientCam = tmp.a.set(
      p.x * 0.18 + breathe * 0.06,
      0.22 + Math.cos(s.time * 0.27) * (motion.ambient ? 0.06 : 0) - p.y * 0.12,
      fit * s.zoom,
    );
    const ambientLook = tmp.b.set(0, -halfH * 0.02, 0);

    // ---------- Abertura ----------
    let introYaw = null;
    if (s.phase === "intro" || s.phase === "quick") {
      // A abertura só começa quando o modelo chegou (antes disso, tela preta).
      if (readyRef.current) {
        if (s.t === 0) onPhase("start");
        s.t += dt;
      }
      const t = s.t;
      if (s.phase === "intro") {
        // Ponto de foco do close: peito/gola, do lado direito da camisa.
        const cx = size[0] * 0.12;
        const cy = halfH * 0.66;
        if (t < 1.5) {
          const k = smooth(0, 1.5, t);
          tmp.cam.set(cx + 0.34 - k * 0.12, cy + 0.06, frontZ + 0.62 + k * 0.08);
          tmp.look.set(cx - k * 0.04, cy, frontZ);
          introYaw = 0.32 - k * 0.04;
        } else if (t < 3.5) {
          const k = smooth(1.5, 3.5, t);
          tmp.cam.set(cx + 0.22 - k * 0.45, cy + 0.06 + k * 0.1, frontZ + 0.7 + k * 1.1);
          tmp.look.set(cx - 0.04 - k * 0.12, cy - k * 0.12, frontZ * (1 - k * 0.6));
          introYaw = 0.28 - k * 0.12;
        } else {
          const k = smooth(3.5, 5.6, t);
          const from = tmp.cam.set(cx - 0.23, cy + 0.16, frontZ + 1.8);
          const fromLook = tmp.look.set(cx - 0.16, cy - 0.12, frontZ * 0.4);
          from.lerp(ambientCam, k);
          fromLook.lerp(ambientLook, k);
          // Pequena rotação 3D que revela o volume da peça.
          introYaw = THREE.MathUtils.lerp(0.16, -0.5, smooth(3.5, 4.6, t));
          introYaw = THREE.MathUtils.lerp(introYaw, 0, smooth(4.4, 6.2, t));
        }
        if (t >= 5.5 && s.lastPhase !== "brand") {
          s.lastPhase = "brand";
          onPhase("brand");
        }
      } else {
        tmp.look.copy(ambientLook);
        introYaw = damp(s.yaw, 0, 4, dt);
      }
      const length = s.phase === "intro" ? INTRO_LENGTH : QUICK_LENGTH;
      if (t >= length) {
        s.phase = "done";
        s.lastPhase = "done";
        s.yaw = introYaw;
        input.yawGoal = introYaw;
        onPhase("done");
      }
    }

    if (s.phase === "done" || s.phase === "quick") {
      camera.position.lerp(ambientCam, 1 - Math.exp(-5 * dt));
      s.look.lerp(ambientLook, 1 - Math.exp(-5 * dt));
    } else {
      camera.position.copy(tmp.cam);
      s.look.copy(tmp.look);
    }
    camera.up.copy(UP);
    camera.lookAt(s.look);

    // ---------- Giro do modelo ----------
    if (introYaw !== null) s.yaw = introYaw;
    else s.yaw = damp(s.yaw, input.yawGoal, input.dragging ? 14 : 5, dt);
    s.swap = damp(s.swap, input.swapOut ? 0 : 1, input.swapOut ? 9 : 4, dt);
    if (pivotRef.current) {
      pivotRef.current.rotation.y = s.yaw + p.x * 0.22 + (1 - s.swap) * 0.35;
      pivotRef.current.rotation.x = s.pitch * 0.5;
      const scale = 0.94 + s.swap * 0.06;
      pivotRef.current.scale.setScalar(scale);
    }

    // ---------- Luzes ----------
    const t = s.phase === "intro" ? s.t : INTRO_LENGTH;
    const quick = s.phase === "quick" ? smooth(0, QUICK_LENGTH, s.t) : 1;
    s.fade = damp(s.fade, 1, 3, dt);
    // Enquanto a marca aparece (5,5–7 s) a camisa escurece um pouco para a logo ler bem.
    const brandDim = s.phase === "intro" ? smooth(5.2, 5.8, t) - smooth(6.6, 7, t) : 0;
    const level = (s.phase === "intro" ? 1 - brandDim * 0.7 : s.fade * quick) * (0.15 + 0.85 * s.swap);

    // 1) luz lateral na borda direita (cena 1)
    lights.side.current.intensity = level * (smooth(0.2, 1.6, t) * 0.9 - smooth(4, 6, t) * 0.35);
    // 2) faixa de luz de estúdio da direita para a esquerda (cena 2)
    const sweep = smooth(1.4, 3.6, t);
    const strip = lights.sweep.current;
    strip.position.set(THREE.MathUtils.lerp(2.4, -2.4, sweep), 0.5, 4.5);
    strip.target.position.set(THREE.MathUtils.lerp(1.8, -1.8, sweep), 0.2, 0);
    strip.target.updateMatrixWorld();
    strip.intensity = level * Math.sin(Math.PI * clamp01((t - 1.4) / 2.2)) * 70;
    // Estúdio (iluminação inteligente): metas suaves conforme a cor da camiseta.
    const goal = toneRef?.current || STUDIO_OFF;
    const st = s.st;
    let stMoving = false;
    for (const key in st) {
      const next = damp(st[key], goal[key], 3, dt);
      if (Math.abs(next - goal[key]) > 0.002) stMoving = true;
      st[key] = next;
    }
    s.stMoving = stMoving;
    const studio = level * smooth(3.4, 6, t);
    const drift = motion.ambient ? Math.sin(s.time * 0.21) : 0;
    // verde discreto nas bordas (contraluz); em peça escura vira quase branco para recortar a silhueta
    const green = level * (smooth(1.8, 3.4, t) * 1.1 - smooth(4.5, 6.5, t) * 0.35);
    const rimGreen = green * (0.35 + 0.65 * st.green) + studio * st.rimWhite * 0.9;
    lights.rimL.current.intensity = rimGreen * 2.6;
    lights.rimR.current.intensity = rimGreen * 1.8;
    lights.rimL.current.color.copy(GREEN_COLOR).lerp(WHITE_COLOR, st.rimWhite);
    lights.rimR.current.color.copy(GREEN_COLOR).lerp(WHITE_COLOR, st.rimWhite);
    // 3) luz principal e preenchimento acendem na revelação (cena 3)
    lights.key.current.intensity = level * smooth(3.2, 5.6, t) * st.key;
    lights.fill.current.intensity = level * smooth(3.4, 5.8, t) * st.fill;
    lights.top.current.intensity = level * smooth(3.4, 6, t) * st.top;
    // softbox de cima (luz descendo sobre a peça) e contraluz traseiro branco, com leve deriva
    lights.soft.current.intensity = studio * st.soft;
    lights.back.current.intensity = studio * st.back;
    lights.back.current.position.set(drift * 0.8, 2.6, -5);
    if (envRef.current) envRef.current.environmentIntensity = level * (0.015 + smooth(3.2, 6, t) * st.env);
    lights.floor.current.opacity = level * smooth(3.6, 6, t);

    // Pede mais quadros? Para quando nada mais se mexe (economiza bateria).
    const settled =
      s.phase === "done" &&
      !(motion.ambient && input.auto) &&
      Math.abs(s.yaw - input.yawGoal) < 0.0008 &&
      Math.abs(s.zoom - input.zoom) < 0.0008 &&
      Math.abs(s.pitch - input.pitchGoal) < 0.0008 &&
      Math.abs(p.x - (follow ? pointerRef.current.x : 0)) < 0.001 &&
      Math.abs(p.y - (follow ? pointerRef.current.y : 0)) < 0.001 &&
      Math.abs(1 - s.swap) < 0.002 &&
      Math.abs(1 - s.fade) < 0.002 &&
      !s.stMoving &&
      Math.abs(ins.left - goalIns.left) + Math.abs(ins.right - goalIns.right) + Math.abs(ins.top - goalIns.top) + Math.abs(ins.bottom - goalIns.bottom) + Math.abs(ins.tools - (goalIns.tools ?? TOOLS_SPACE)) < 0.2 &&
      Math.abs(ins.k - (framedRef.current ? 1 : 0)) < 0.002 &&
      camera.position.distanceToSquared(ambientCam) < 1e-6 &&
      s.look.distanceToSquared(ambientLook) < 1e-6;
    liveRef.current.moving = !settled;
  });

  return null;
}

/* ------------------------------------------------------------------ */
/* Componente principal                                                */
/* ------------------------------------------------------------------ */

/**
 * Estúdio adaptativo: a partir da cor da camiseta decide o fundo (CSS, atrás do 3D)
 * e a intensidade das luzes neutras. A luz que toca a peça é sempre branca/neutra,
 * para não alterar a cor real; a cor só aparece, bem de leve, no ambiente.
 */
const STUDIO_OFF = { env: 0.38, key: 1.7, fill: 0.38, top: 0.9, soft: 0, back: 0, rimWhite: 0, green: 1 };
function studioTone(hex) {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl, THREE.SRGBColorSpace);
  const dark = THREE.MathUtils.clamp((0.34 - hsl.l) / 0.24, 0, 1);
  const light = THREE.MathUtils.clamp((hsl.l - 0.62) / 0.26, 0, 1);
  const mid = 1 - Math.max(dark, light);
  const mixc = (a, b, k) => `#${new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString()}`;
  // Fundo: grafite fosco; mais claro atrás de peça escura, mais fundo atrás de peça clara.
  let top = mixc("#1d1e21", "#34363b", dark);
  top = mixc(top, "#111113", light);
  let bottom = mixc("#0b0b0c", "#17181b", dark);
  bottom = mixc(bottom, "#050505", light);
  // Toque de ambiente: mesmo matiz, bem dessaturado e escuro (nunca a cor da peça).
  const tint = new THREE.Color().setHSL(hsl.h, Math.min(0.35, hsl.s * 0.4), 0.2, THREE.SRGBColorSpace);
  return {
    css: {
      "--st-top": top,
      "--st-bottom": bottom,
      "--st-halo": dark > 0.5 ? "rgba(235, 238, 242, 0.24)" : light > 0.5 ? "rgba(190, 192, 196, 0.13)" : "rgba(220, 222, 226, 0.15)",
      "--st-tint": `rgba(${Math.round(tint.r * 255)}, ${Math.round(tint.g * 255)}, ${Math.round(tint.b * 255)}, ${(0.5 * mid * hsl.s).toFixed(3)})`,
      "--st-beam": (0.1 + dark * 0.1 - light * 0.03).toFixed(3),
    },
    light: {
      env: 0.38 + dark * 0.22 - light * 0.08,
      key: 1.7 + dark * 0.45 - light * 0.25,
      fill: 0.38 + dark * 0.35,
      top: 0.9 + dark * 0.6,
      soft: 1.0 + dark * 0.55 - light * 0.35,
      back: 0.7 + dark * 1.9 + light * 0.2,
      rimWhite: dark * 0.65,
      green: 1 - dark * 0.35,
    },
  };
}

/**
 * Cores da demonstração. Só o tecido muda: o TShirtModel já separa, em cada GLB,
 * as malhas de tecido (frente, costas, mangas), a gola/punhos ("trim"), as costuras
 * e a arte do peito. Gola e acabamentos mantêm a cor própria do modelo.
 */
const DEMO_TRIM = "#141414";
function demoColors(color) {
  return {
    Frente: color,
    Verso: color,
    "Manga esq.": color,
    "Manga dir.": color,
    trim: DEMO_TRIM,
  };
}

/** Transição curta entre duas cores (sem reiniciar nada na cena). */
function useColorTransition(target, instant) {
  const [shown, setShown] = useState(target);
  const shownRef = useRef(target);
  useEffect(() => {
    if (instant || shownRef.current === target) {
      shownRef.current = target;
      setShown(target);
      return undefined;
    }
    const from = new THREE.Color(shownRef.current);
    const to = new THREE.Color(target);
    const mix = new THREE.Color();
    const duration = 320;
    const start = performance.now();
    let last = 0;
    let frame = 0;
    const step = (now) => {
      const t = Math.min(1, (now - start) / duration);
      // ~25 passos por segundo bastam: cada passo repinta a textura do peito.
      if (t === 1 || now - last > 38) {
        last = now;
        const eased = 1 - Math.pow(1 - t, 3);
        const value = t === 1 ? target : `#${mix.copy(from).lerp(to, eased).getHexString()}`;
        shownRef.current = value;
        setShown(value);
      }
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, instant]);
  return shown;
}

/**
 * model         { gender, style, ... } da vitrine (só leitura)
 * mode          "intro" | "quick" | "static"
 * motion        { ambient, parallax } (desligados com prefers-reduced-motion)
 * quality       { dpr, fps, textureSize }
 * onPhase       "brand" (marca entra) e "done" (fim da abertura)
 * onLoading     (carregando, erro)
 */
const ShowcaseScene = forwardRef(function ShowcaseScene(
  { model, color = "#f1f1ee", smart = true, mode, introNonce, motion, quality, coarse, framed, frameRef, heroRef, onPhase, onLoading, logoSrc },
  ref,
) {
  const wrapRef = useRef(null);
  const pivotRef = useRef(null);
  const modelRef = useRef(null);
  const envRef = useRef(null);
  const readyRef = useRef(false);
  const liveRef = useRef({ visible: true, moving: true });
  const pointerRef = useRef({ x: 0, y: 0 });
  const inputRef = useRef({ yawGoal: 0, pitchGoal: 0, zoom: 1, auto: true, resumeAt: 0, dragging: false, swapOut: false });
  const [size, setSize] = useState([3.2, 3.2, 1.2]);
  const [shown, setShown] = useState(model);
  const [canvasKey, setCanvasKey] = useState(0);
  const lights = {
    side: useRef(),
    sweep: useRef(),
    rimL: useRef(),
    rimR: useRef(),
    key: useRef(),
    fill: useRef(),
    top: useRef(),
    soft: useRef(),
    back: useRef(),
    floor: useRef(),
  };
  const knitMap = useMemo(() => makeKnitNormalMap(), []);
  const floorMap = useMemo(() => makeFloorTexture(), []);
  const stripeMap = useMemo(() => makeStripeTexture(), []);
  const chestArt = useChestArt(logoSrc);
  const shownColor = useColorTransition(color, motion?.ambient === false);
  const colors = useMemo(() => demoColors(shownColor), [shownColor]);
  const insetsRef = useRef({ ...NO_INSETS });
  const framedRef = useRef(Boolean(framed));
  useEffect(() => {
    framedRef.current = Boolean(framed);
    liveRef.current.moving = true;
  }, [framed]);
  // Estúdio adaptativo: fundo (variáveis CSS) + metas das luzes. Desligado = luz padrão.
  const studioRef = useRef(null);
  const toneRef = useRef(null);
  useEffect(() => {
    const el = studioRef.current;
    if (!smart) {
      toneRef.current = null;
    } else {
      const tone = studioTone(shownColor);
      toneRef.current = tone.light;
      if (el) Object.entries(tone.css).forEach(([name, value]) => el.style.setProperty(name, value));
    }
    liveRef.current.moving = true;
  }, [shownColor, smart]);

  // Área livre para a camisa = o retângulo .lx-frame (definido no CSS para cada tela).
  useEffect(() => {
    const measure = () => {
      const frame = frameRef?.current;
      const wrap = wrapRef.current;
      if (!frame || !wrap) return;
      const f = frame.getBoundingClientRect();
      const w = wrap.getBoundingClientRect();
      // Espaço embaixo para a paleta de cores + controles (medido, muda por tela).
      const controls = frame.querySelector(".lx-palette") || frame.querySelector(".lx-tools");
      const tools = controls ? Math.max(0, f.bottom - controls.getBoundingClientRect().top + 8) : TOOLS_SPACE;
      insetsRef.current = {
        left: Math.max(0, f.left - w.left),
        top: Math.max(0, f.top - w.top),
        right: Math.max(0, w.right - f.right),
        bottom: Math.max(0, w.bottom - f.bottom),
        tools,
      };
      liveRef.current.moving = true;
    };
    measure();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (observer && frameRef?.current) {
      observer.observe(frameRef.current);
      frameRef.current.querySelectorAll(".lx-palette, .lx-tools").forEach((el) => observer.observe(el));
    }
    if (observer && wrapRef.current) observer.observe(wrapRef.current);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [frameRef]);
  const partArts = useMemo(() => (chestArt ? { Frente: chestArt } : {}), [chestArt]);

  useEffect(
    () => () => {
      knitMap.dispose();
      floorMap.dispose();
      stripeMap.dispose();
    },
    [knitMap, floorMap, stripeMap],
  );

  const wake = useCallback(() => {
    liveRef.current.moving = true;
  }, []);

  // Troca de modelo: apaga a luz, troca, acende (sem tela branca e sem travar a página).
  useEffect(() => {
    if (model.id === shown.id) return undefined;
    inputRef.current.swapOut = true;
    wake();
    const timer = setTimeout(() => setShown(model), 260);
    return () => clearTimeout(timer);
  }, [model, shown.id, wake]);

  const handleReady = useCallback(
    (info) => {
      setSize(info.size);
      readyRef.current = true;
      inputRef.current.swapOut = false;
      wake();
    },
    [wake],
  );

  const handleLoading = useCallback(
    (loading, error) => {
      onLoading?.(loading, error);
      if (error) inputRef.current.swapOut = false;
    },
    [onLoading],
  );

  // Visível? No celular a camisa fica fixa atrás e o conteúdo rola por cima: quando a
  // área da camisa (heroRef) sai da tela, o 3D para. Sem heroRef visível, conta como visível.
  useEffect(() => {
    const element = heroRef?.current || wrapRef.current;
    if (!element || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      liveRef.current.visible = entry.isIntersecting || entry.target.offsetHeight === 0;
      liveRef.current.moving = true;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [heroRef]);

  // Mouse: a camisa acompanha de leve (só com mouse, não no toque).
  useEffect(() => {
    if (!motion.parallax || coarse) return undefined;
    const onMove = (event) => {
      const rect = wrapRef.current?.getBoundingClientRect();
      if (!rect) return;
      const x = ((event.clientX - (rect.left + rect.width / 2)) / (rect.width / 2)) * 0.9;
      const y = ((event.clientY - (rect.top + rect.height / 2)) / (rect.height / 2)) * 0.9;
      pointerRef.current.x = Math.max(-1, Math.min(1, x));
      pointerRef.current.y = Math.max(-1, Math.min(1, y));
      wake();
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, [motion.parallax, coarse, wake]);

  // Arrastar para girar. No toque, só o arraste horizontal: o vertical continua rolando a página.
  useEffect(() => {
    const element = wrapRef.current;
    if (!element) return undefined;
    let start = null;
    const input = inputRef.current;
    const down = (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      if (event.target.closest("button, a, input")) return;
      start = { x: event.clientX, y: event.clientY, yaw: input.yawGoal, pitch: input.pitchGoal, id: event.pointerId };
      input.dragging = true;
      wake();
    };
    const move = (event) => {
      if (!start || event.pointerId !== start.id) return;
      const width = element.clientWidth || 1;
      input.yawGoal = start.yaw + ((event.clientX - start.x) / width) * Math.PI * 1.6;
      if (event.pointerType === "mouse") {
        input.pitchGoal = THREE.MathUtils.clamp(start.pitch + ((event.clientY - start.y) / width) * 1.6, -0.45, 0.45);
      }
      wake();
    };
    const up = (event) => {
      if (!start || (event.pointerId !== undefined && event.pointerId !== start.id)) return;
      start = null;
      input.dragging = false;
      input.pitchGoal = 0;
      input.released = true; // o Diretor marca quando o giro volta
      wake();
    };
    element.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      element.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [wake]);

  // Roda do mouse aproxima/afasta (só no computador; no celular a rolagem é da página).
  useEffect(() => {
    const element = wrapRef.current;
    if (!element || coarse) return undefined;
    const onWheel = (event) => {
      event.preventDefault();
      inputRef.current.zoom *= Math.exp(event.deltaY * 0.0012);
      wake();
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [coarse, wake]);

  useImperativeHandle(
    ref,
    () => ({
      /** Frente, costas ou lateral: gira pelo caminho mais curto e para o giro automático. */
      view(angle) {
        const input = inputRef.current;
        const turns = Math.round((input.yawGoal - angle) / (Math.PI * 2));
        input.yawGoal = angle + turns * Math.PI * 2;
        input.auto = false;
        input.pitchGoal = 0;
        wake();
      },
      zoom(factor) {
        inputRef.current.zoom *= factor;
        wake();
      },
      resetZoom() {
        inputRef.current.zoom = 1;
        wake();
      },
      setAuto(on) {
        inputRef.current.auto = on;
        wake();
      },
    }),
    [wake],
  );

  const handleCreated = useCallback(({ gl }) => {
    gl.domElement.addEventListener(
      "webglcontextlost",
      (event) => {
        event.preventDefault();
        setTimeout(() => setCanvasKey((key) => key + 1), 300);
      },
      { once: true },
    );
  }, []);

  return (
    <div ref={wrapRef} className="sc-canvas-wrap">
      {/* Fundo de estúdio (só CSS, atrás do 3D): grafite fosco, softbox, halo e contraluz. */}
      <div ref={studioRef} className={`sc-studio ${smart ? "is-on" : ""}`} aria-hidden="true">
        <span className="sc-studio-beam" />
        <span className="sc-studio-halo" />
        <span className="sc-studio-tint" />
      </div>
      <Canvas
        key={canvasKey}
        className="sc-canvas"
        frameloop="demand"
        dpr={quality.dpr}
        onCreated={handleCreated}
        gl={{
          antialias: true,
          alpha: true,
          powerPreference: "high-performance",
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.0,
          outputColorSpace: THREE.SRGBColorSpace,
        }}
        camera={{ fov: FOV, near: 0.05, far: 60, position: [0, 0.2, 9] }}
      >
        <FrameDriver fps={quality.fps} liveRef={liveRef} />
        <Environment envRef={envRef} />
        <Director
          size={size}
          mode={mode}
          introNonce={introNonce}
          motion={motion}
          pointerRef={pointerRef}
          inputRef={inputRef}
          liveRef={liveRef}
          lights={lights}
          envRef={envRef}
          pivotRef={pivotRef}
          modelRef={modelRef}
          knitMap={knitMap}
          readyRef={readyRef}
          insetsRef={insetsRef}
          framedRef={framedRef}
          toneRef={toneRef}
          studioRef={studioRef}
          onPhase={onPhase}
        />

        {/* luz lateral (borda direita) */}
        <directionalLight ref={lights.side} position={[5, 0.6, 0.4]} intensity={0} color="#fff4ea" />
        {/* faixa de luz que atravessa a camisa */}
        <spotLight ref={lights.sweep} angle={0.42} penumbra={0.6} decay={2} distance={0} intensity={0} map={stripeMap} color="#ffffff" />
        {/* contraluz verde, discreto, nas bordas */}
        <directionalLight ref={lights.rimL} position={[-4, 1.2, -3.2]} intensity={0} color={GREEN} />
        <directionalLight ref={lights.rimR} position={[4, 0.4, -3.6]} intensity={0} color={GREEN} />
        {/* principal, preenchimento e recorte de cima */}
        <directionalLight ref={lights.key} position={[3, 4.5, 5.5]} intensity={0} color="#fff8f0" />
        <directionalLight ref={lights.fill} position={[-5.5, 1.2, 3.5]} intensity={0} color="#e8eef8" />
        <directionalLight ref={lights.top} position={[-1.5, 5, -4.5]} intensity={0} />
        {/* iluminação inteligente: softbox de cima e contraluz traseiro, ambos brancos */}
        <directionalLight ref={lights.soft} position={[0.4, 7, 1.6]} intensity={0} color="#ffffff" />
        <directionalLight ref={lights.back} position={[0, 2.6, -5]} intensity={0} color="#f2f5fa" />

        <group ref={pivotRef}>
          <group ref={modelRef}>
            <TShirtModel
              gender={shown.gender}
              shirtStyle={shown.style}
              colors={colors}
              partArts={partArts}
              textureSize={quality.textureSize}
              onReady={handleReady}
              onLoadingChange={handleLoading}
            />
          </group>
        </group>

        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -size[1] / 2 - 0.03, 0]} renderOrder={-1}>
          <planeGeometry args={[size[0] * 2.4, size[0] * 1.3]} />
          <meshBasicMaterial ref={lights.floor} map={floorMap} transparent opacity={0} depthWrite={false} toneMapped={false} />
        </mesh>
      </Canvas>
    </div>
  );
});

export default ShowcaseScene;
