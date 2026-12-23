import { Component, lazy, Suspense, forwardRef, useCallback, useEffect, useMemo, useState } from "react";
import { demoArts } from "./arts.js";

/*
 * Camisa 3D da página inicial. O three.js e o modelo só são baixados quando `active` fica
 * verdadeiro (depois da primeira pintura, ou perto da seção). Sem WebGL, com erro ou com
 * economia de dados, aparece a foto do modelo no lugar.
 */
const ShowcaseScene = lazy(() => import("./ShowcaseScene.jsx"));

export const media = (query) => typeof window !== "undefined" && Boolean(window.matchMedia?.(query).matches);

let webglSupport;
export function hasWebGL() {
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

/** Qualidade do 3D conforme o aparelho: resolução, FPS e tamanho das texturas. */
export function detectDevice() {
  const coarse = media("(pointer: coarse)");
  const reduced = media("(prefers-reduced-motion: reduce)");
  const cores = navigator.hardwareConcurrency || 4;
  const memory = navigator.deviceMemory || 4;
  const low = cores <= 4 || memory <= 3;
  return {
    coarse,
    reduced,
    low,
    saveData: Boolean(navigator.connection?.saveData),
    motion: { ambient: !reduced, parallax: !reduced && !coarse && !low },
    quality: {
      dpr: [1, low ? 1.25 : coarse ? 1.6 : 1.75],
      fps: low ? 30 : coarse ? 45 : 60,
      textureSize: low || coarse ? 1024 : 2048,
    },
  };
}

class SceneBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error) {
    console.warn("Camisa 3D indisponível:", error);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** Perto da tela? Usado para só montar o 3D quando a seção se aproxima. */
export function useNear(ref, margin = "300px") {
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return undefined;
    }
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: margin });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref, margin]);
  return near;
}

const Shirt3D = forwardRef(function Shirt3D({ device, active, model, color, trim, art, duo = false, frameRef, still }, ref) {
  const [webgl] = useState(hasWebGL);
  const [arts, setArts] = useState(null);
  const [status, setStatus] = useState("loading"); // loading | ready | error
  const { preset, team, player, number } = art;
  const zoom = model.style === "lakers" ? 0.6 : 0.72; // a regata tem a frente mais estreita

  useEffect(() => {
    let alive = true;
    demoArts({ preset, fabric: color, team, player, number, zoom }).then((next) => alive && setArts(next));
    return () => {
      alive = false;
    };
  }, [preset, team, player, number, color, zoom]);

  const handleLoading = useCallback((loading, error) => setStatus(error ? "error" : loading ? "loading" : "ready"), []);
  const photo = useMemo(
    () => (
      <div className="sc-still">
        <img src={still || model.thumb} alt={`${model.name} em 3D`} width="760" height="760" />
      </div>
    ),
    [still, model],
  );

  if (!webgl) return photo;
  return (
    <>
      {active && arts && (
        <SceneBoundary fallback={photo}>
          <Suspense fallback={null}>
            <ShowcaseScene
              ref={ref}
              model={model}
              color={color}
              trim={trim}
              arts={arts}
              duo={duo}
              motion={device.motion}
              quality={device.quality}
              coarse={device.coarse}
              frameRef={frameRef}
              onLoading={handleLoading}
            />
          </Suspense>
        </SceneBoundary>
      )}
      {active && status !== "ready" && (
        <p className="sc-loading" role="status">
          {status === "error" ? "Não foi possível carregar este modelo. Tente outro." : "Carregando a camisa em 3D"}
        </p>
      )}
    </>
  );
});

export default Shirt3D;
