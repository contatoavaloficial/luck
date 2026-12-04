import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import TShirtModel from "./TShirtModel.jsx";
import SceneEnvironment, { ENV_TUNING, NEUTRAL_LOOK } from "./scene/SceneEnvironment.jsx";
import {
  CAMERA_ANGLES,
  LIGHTING_PRESETS,
  isMobileDevice,
  previewUrl,
  resolveScene,
} from "./config.js";

const FOV = 35;
const DEFAULT_SIZE = [3.2, 3.2, 1.2];

let webglSupport; // conferido uma vez só

/**
 * O aparelho abre 3D? O teste cria um contexto WebGL e o libera na hora: o navegador
 * só deixa poucos abertos (no iPhone, bem poucos) e, quando passa do limite, derruba o
 * mais antigo, que era o do editor (a camisa sumia).
 */
function hasWebGL() {
  if (webglSupport !== undefined) return webglSupport;
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    webglSupport = Boolean(gl);
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    webglSupport = false;
  }
  return webglSupport;
}

/**
 * Fundo atrás do 3D: a cor escolhida com manchas de luz desfocadas.
 * blur = 0 deixa o fundo liso; quanto maior, mais suave e espalhado.
 */
function backgroundStyle(color, blur) {
  const base = new THREE.Color(color);
  const light = base.clone().lerp(new THREE.Color("#ffffff"), 0.4).getStyle();
  const dark = base.clone().lerp(new THREE.Color("#000000"), 0.25).getStyle();
  const spread = 30 + blur * 45;
  return {
    background: `radial-gradient(circle at 50% 38%, ${light} 0%, ${color} ${spread}%, ${dark} 100%)`,
    "--blob-light": light,
    "--blob-dark": dark,
    "--blob-blur": `${Math.round(blur * 90)}px`,
    "--blob-opacity": blur,
  };
}

const BAR_SPACE = 64; // altura reservada para a barra de controles (px)

/**
 * Distância para a camisa caber inteira na tela, em qualquer proporção,
 * sem ficar atrás da barra de controles de baixo.
 */
function fitDistance(size, width, height, reserve = BAR_SPACE) {
  const margin = 1.14;
  const usable = Math.max(0.4, (height - reserve) / height);
  const halfHeight = (size[1] / 2) * margin;
  const depth = Math.max(size[0], size[2]);
  const halfWidth = (depth / 2) * margin;
  const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  const aspect = width / height;
  return Math.max(halfHeight / (tan * usable), halfWidth / (tan * aspect)) + depth / 2;
}

/** Iluminação de estúdio: ambiente suave (sem baixar nada da internet) + 3 luzes. */
function StudioLights({ lighting, look = NEUTRAL_LOOK }) {
  const { gl, scene, invalidate } = useThree();
  const preset =
    LIGHTING_PRESETS.find((item) => item.id === lighting.preset) || LIGHTING_PRESETS[0];
  const k = lighting.intensity;

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04);
    scene.environment = env.texture;
    room.dispose?.();
    pmrem.dispose();
    invalidate();
    return () => {
      scene.environment = null;
      env.dispose();
    };
  }, [gl, scene, invalidate]);

  useEffect(() => {
    scene.environmentIntensity = preset.env * k * look.env;
    invalidate();
  }, [scene, preset, k, look, invalidate]);

  return (
    <>
      <directionalLight position={[3.5, 5, 6]} intensity={preset.key * k * look.key} color="#fff6ec" />
      <directionalLight position={[-6, 1.5, 4]} intensity={preset.fill * k * look.fill} color="#e2ebff" />
      <directionalLight position={[-3, 4, -6]} intensity={preset.rim * k * look.rim} />
      <directionalLight position={[4, 2, -5]} intensity={preset.rim * k * look.rim * 0.6} />
    </>
  );
}

/** Câmera: enquadra pelo tamanho da tela e anda suave entre os ângulos. */
function CameraRig({ view, viewNonce, spinning, size, rigRef, onInteract }) {
  const { camera, size: viewport, invalidate } = useThree();
  const controls = useRef();
  const target = useRef(null);
  const lastFit = useRef(null);
  const sph = useMemo(() => new THREE.Spherical(), []);

  const fit = fitDistance(size, viewport.width, Math.max(1, viewport.height));

  // Sobe a imagem meia barra, para a camisa ficar centralizada na área livre.
  useEffect(() => {
    const { width, height } = viewport;
    camera.setViewOffset(width, height, 0, BAR_SPACE / 2, width, height);
    invalidate();
    return () => camera.clearViewOffset();
  }, [camera, viewport, invalidate]);

  const goTo = useCallback(
    (next) => {
      sph.setFromVector3(camera.position);
      target.current = {
        azimuth: next.azimuth ?? sph.theta,
        polar: next.polar ?? sph.phi,
        distance: next.distance ?? sph.radius,
      };
      invalidate();
    },
    [camera, sph, invalidate],
  );

  // Tela ou modelo mudou de tamanho: mantém a direção e corrige a distância.
  useEffect(() => {
    if (lastFit.current === null) {
      const angle = CAMERA_ANGLES[view] || CAMERA_ANGLES.front;
      camera.position.setFromSpherical(sph.set(fit, angle.polar, angle.azimuth));
      camera.lookAt(0, 0, 0);
    } else if (target.current) {
      target.current.distance *= fit / lastFit.current;
    } else {
      sph.setFromVector3(camera.position);
      sph.radius *= fit / lastFit.current;
      camera.position.setFromSpherical(sph);
    }
    lastFit.current = fit;
    controls.current?.update();
    invalidate();
    // "view" só importa na primeira vez (posição inicial).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fit, camera, sph, invalidate]);

  // Mudou o ângulo (ou clicou de novo no mesmo): anda até lá e re-centraliza.
  const firstView = useRef(true);
  useEffect(() => {
    if (firstView.current) {
      firstView.current = false;
      return;
    }
    const angle = CAMERA_ANGLES[view] || CAMERA_ANGLES.front;
    goTo({ ...angle, distance: lastFit.current ?? fit });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, viewNonce]);

  useEffect(() => {
    rigRef.current = {
      fit: () => lastFit.current,
      // Distância para a camisa preencher um quadro quadrado (miniaturas).
      fitSquare: () => fitDistance(size, 1, 1, 0),
      zoomBy(factor) {
        sph.setFromVector3(camera.position);
        const base = target.current?.distance ?? sph.radius;
        const min = lastFit.current * 0.45;
        const max = lastFit.current * 2.2;
        goTo({ distance: THREE.MathUtils.clamp(base * factor, min, max) });
      },
    };
  }, [rigRef, camera, sph, goTo, size]);

  useEffect(() => {
    invalidate();
  }, [spinning, invalidate]);

  useFrame((_, delta) => {
    const goal = target.current;
    if (goal) {
      sph.setFromVector3(camera.position);
      const t = 1 - Math.exp(-Math.min(delta, 0.05) * 7);
      let dAz = goal.azimuth - sph.theta;
      dAz = Math.atan2(Math.sin(dAz), Math.cos(dAz)); // caminho mais curto
      const dPolar = goal.polar - sph.phi;
      const dDist = goal.distance - sph.radius;
      const done =
        Math.abs(dAz) < 0.002 && Math.abs(dPolar) < 0.002 && Math.abs(dDist) < 0.004;
      sph.theta += done ? dAz : dAz * t;
      sph.phi += done ? dPolar : dPolar * t;
      sph.radius += done ? dDist : dDist * t;
      sph.makeSafe();
      camera.position.setFromSpherical(sph);
      camera.lookAt(0, 0, 0);
      if (done) target.current = null;
      invalidate();
    }
    if (spinning) invalidate(); // o giro automático precisa de quadros contínuos
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enablePan={false}
      enableDamping
      dampingFactor={0.09}
      rotateSpeed={0.85}
      zoomSpeed={0.9}
      minDistance={fit * 0.45}
      maxDistance={fit * 2.2}
      autoRotate={spinning && !target.current}
      autoRotateSpeed={2.2}
      onStart={() => {
        target.current = null;
        onInteract?.();
      }}
    />
  );
}

/** Guarda as funções que tiram "fotos" da cena: a imagem inteira e as miniaturas por ângulo. */
function Capture({ captureRef, rigRef, sceneRef, bgColor }) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    captureRef.current = {
      image() {
        gl.render(scene, camera);
        const source = gl.domElement;
        const canvas = document.createElement("canvas");
        canvas.width = source.width;
        canvas.height = source.height;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(source, 0, 0);
        return canvas.toDataURL("image/png");
      },
      // Miniaturas quadradas de cada ângulo, sem mexer na câmera que o usuário está usando.
      angles(ids, size = 144) {
        const source = gl.domElement;
        const side = Math.min(source.width, source.height);
        // A miniatura é o quadrado central da tela: em telas em pé ele cobre só
        // parte da altura, então a câmera de apoio precisa ficar mais longe.
        const square = rigRef.current?.fitSquare() ?? camera.position.length();
        const distance = square * Math.max(1, source.height / source.width);
        const probe = camera.clone();
        probe.clearViewOffset();
        probe.updateProjectionMatrix();
        const sph = new THREE.Spherical();
        const thumb = document.createElement("canvas");
        thumb.width = size;
        thumb.height = size;
        const ctx = thumb.getContext("2d");
        const result = {};
        ids.forEach((id) => {
          const angle = CAMERA_ANGLES[id];
          if (!angle) return;
          probe.position.setFromSpherical(sph.set(distance, angle.polar, angle.azimuth));
          probe.lookAt(0, 0, 0);
          probe.updateMatrixWorld();
          sceneRef.current?.sync(probe); // o cenário vai junto para trás da camisa
          gl.render(scene, probe);
          ctx.fillStyle = bgColor;
          ctx.fillRect(0, 0, size, size);
          ctx.drawImage(
            source,
            (source.width - side) / 2,
            (source.height - side) / 2,
            side,
            side,
            0,
            0,
            size,
            size,
          );
          result[id] = thumb.toDataURL("image/webp", 0.82);
        });
        sceneRef.current?.sync(camera);
        gl.render(scene, camera); // devolve a tela ao ângulo atual
        return result;
      },
    };
  }, [gl, scene, camera, captureRef, rigRef, sceneRef, bgColor]);
  return null;
}

const Viewer = forwardRef(function Viewer(
  {
    gender,
    shirtStyle,
    colors,
    partArts,
    bg,
    lighting,
    scene,
    sceneActive = true,
    view,
    viewNonce = 0,
    spinning,
    onReady,
    onInteract,
    children,
  },
  ref,
) {
  const [webgl] = useState(hasWebGL);
  const [mobile] = useState(isMobileDevice);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [size, setSize] = useState(DEFAULT_SIZE);
  const rigRef = useRef(null);
  const captureRef = useRef(null);
  const sceneRef = useRef(null);
  // Ambiente 3D (Estúdio Premium, Janela...). "liso" = o fundo de cor de sempre.
  const ambient = useMemo(() => resolveScene(scene), [scene]);
  const tuning = ENV_TUNING[ambient.env];
  // Se o navegador derrubar o 3D (falta de memória de vídeo, aba em segundo plano no
  // celular...), o visualizador é recriado sozinho em vez de ficar vazio.
  const [canvasKey, setCanvasKey] = useState(0);
  const handleCreated = useCallback(({ gl }) => {
    const element = gl.domElement;
    element.addEventListener(
      "webglcontextlost",
      (event) => {
        event.preventDefault();
        setTimeout(() => setCanvasKey((key) => key + 1), 250);
      },
      { once: true },
    );
  }, []);

  useImperativeHandle(ref, () => ({
    zoomBy: (factor) => rigRef.current?.zoomBy(factor),
    capture: () => captureRef.current?.image(),
    captureAngles: (ids, size) => captureRef.current?.angles(ids, size) ?? {},
  }));

  const handleReady = useCallback(
    (info) => {
      setSize(info.size);
      onReady?.(info);
    },
    [onReady],
  );

  const handleLoading = useCallback((isLoading, error) => {
    setLoading(isLoading);
    setFailed(Boolean(error));
  }, []);

  const style = useMemo(
    () => (tuning ? { background: "#050607" } : backgroundStyle(bg.color, bg.blur)),
    [tuning, bg.color, bg.blur],
  );

  return (
    <div className={`viewer${tuning ? " has-ambient" : ""}`} style={style}>
      {!tuning && (
        <div className="viewer-blobs" aria-hidden="true">
          <span className="viewer-blob viewer-blob-light" />
          <span className="viewer-blob viewer-blob-dark" />
        </div>
      )}

      {webgl ? (
        <Canvas
          key={canvasKey}
          onCreated={handleCreated}
          className="viewer-canvas"
          frameloop="demand"
          dpr={[1, mobile ? 1.75 : 2]}
          gl={{
            antialias: true,
            alpha: true,
            powerPreference: "high-performance",
            preserveDrawingBuffer: true, // necessário para baixar a imagem
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 0.94,
            outputColorSpace: THREE.SRGBColorSpace,
          }}
          camera={{ fov: FOV, near: 0.1, far: 100 }}
        >
          <Capture
            captureRef={captureRef}
            rigRef={rigRef}
            sceneRef={sceneRef}
            bgColor={tuning ? "#050607" : bg.color}
          />
          <StudioLights lighting={lighting} look={tuning?.look} />
          {tuning && (
            <SceneEnvironment
              scene={ambient}
              intensity={lighting.intensity}
              size={size}
              active={sceneActive}
              sceneRef={sceneRef}
            />
          )}
          <CameraRig
            view={view}
            viewNonce={viewNonce}
            spinning={spinning}
            size={size}
            rigRef={rigRef}
            onInteract={onInteract}
          />
          <TShirtModel
            gender={gender}
            shirtStyle={shirtStyle}
            colors={colors}
            partArts={partArts}
            textureSize={mobile ? 1024 : 2048}
            onReady={handleReady}
            onLoadingChange={handleLoading}
          />
          {!loading && (
            <ContactShadows
              position={[0, -size[1] / 2 - 0.04, 0]}
              scale={9}
              far={4}
              blur={2.6}
              opacity={0.32}
              resolution={mobile ? 256 : 512}
            />
          )}
        </Canvas>
      ) : (
        <div className="viewer-fallback">
          <img src={previewUrl(gender, shirtStyle)} alt="Prévia da camisa" />
          <p>
            Este aparelho não conseguiu abrir a visualização 3D. Mostrando uma imagem
            do modelo.
          </p>
        </div>
      )}

      {webgl && loading && (
        <div className="viewer-status" role="status">
          <span className="spinner" aria-hidden="true" />
          Carregando modelo…
        </div>
      )}
      {webgl && failed && (
        <div className="viewer-status viewer-status-error" role="alert">
          <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
          Não foi possível carregar este modelo.
        </div>
      )}

      {children}
    </div>
  );
});

export default Viewer;
