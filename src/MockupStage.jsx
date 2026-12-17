import { useCallback, useEffect, useState } from "react";
import Viewer from "./LazyViewer.jsx";
import ViewBar from "./ViewBar.jsx";
import { loadRemoteArt } from "./artFiles.js";
import { useViewControls } from "./hooks.js";

const THUMB_ANGLES = ["front", "back", "left", "right"];
const NO_ARTS = {};

/**
 * Visualizador 3D de um mockup pronto: página do cliente e prévia de uma versão no painel.
 * Carrega as artes pelo endereço e mostra as miniaturas dos lados. Não edita nada.
 *
 * mockup      { view, spinning, design } já validado (normalizeMockup)
 * remoteArts  { parte: { url, zoom, ox, oy, rot } }
 * onPresent   alterna a tela cheia; sem ele, o botão não aparece
 */
export default function MockupStage({ mockup, remoteArts, presenting = false, onPresent, onReady }) {
  const controls = useViewControls(mockup.view, mockup.spinning);
  const [arts, setArts] = useState(NO_ARTS);
  const [modelReady, setModelReady] = useState(false);
  const [thumbs, setThumbs] = useState({});
  const { design } = mockup;
  const { viewerRef, setSpinning, onInteract } = controls;

  // As artes entram uma a uma, conforme chegam: a camisa aparece antes delas.
  useEffect(() => {
    let active = true;
    setArts(NO_ARTS);
    Object.entries(remoteArts || {}).forEach(([part, remote]) => {
      loadRemoteArt(remote)
        .then((art) => active && setArts((current) => ({ ...current, [part]: art })))
        .catch(() => console.warn(`Não foi possível carregar a arte de ${part}.`));
    });
    return () => {
      active = false;
    };
  }, [remoteArts]);

  // Miniaturas de frente, costas e laterais, refeitas quando uma arte chega.
  useEffect(() => {
    if (!modelReady) return undefined;
    const timer = setTimeout(() => {
      setThumbs(viewerRef.current?.captureAngles(THUMB_ANGLES) ?? {});
    }, 350);
    return () => clearTimeout(timer);
  }, [modelReady, arts, viewerRef]);

  // O giro automático para assim que a pessoa toca na camisa.
  const handleInteract = useCallback(() => {
    setSpinning(false);
    onInteract();
  }, [setSpinning, onInteract]);

  const handleReady = useCallback(() => {
    setModelReady(true);
    onReady?.();
  }, [onReady]);

  return (
    <Viewer
      ref={viewerRef}
      gender={design.gender}
      shirtStyle={design.style}
      colors={design.colors}
      partArts={arts}
      bg={design.bg}
      lighting={design.lighting}
      scene={design.scene}
      view={controls.view}
      viewNonce={controls.viewNonce}
      spinning={controls.spinning}
      onReady={handleReady}
      onInteract={handleInteract}
    >
      <ViewBar
        view={controls.view}
        viewActive={controls.viewActive}
        spinning={controls.spinning}
        presenting={presenting}
        thumbs={thumbs}
        onView={controls.setView}
        onSpin={controls.toggleSpin}
        onZoom={controls.zoom}
        onReset={controls.reset}
        onPresent={onPresent}
      />
    </Viewer>
  );
}
