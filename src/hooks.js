// Estados reaproveitados pelo editor, pelo painel e pelas páginas de visualização.

import { useCallback, useEffect, useRef, useState } from "react";

/** Ângulo atual, giro automático e ações da câmera. */
export function useViewControls(initialView = "front", initialSpin = false) {
  const viewerRef = useRef(null);
  const [view, setViewState] = useState(initialView);
  const [viewNonce, setViewNonce] = useState(0);
  const [viewActive, setViewActive] = useState(true);
  const [spinning, setSpinning] = useState(initialSpin);

  const setView = useCallback((id) => {
    setViewState(id);
    setViewNonce((n) => n + 1); // clicar no mesmo ângulo re-centraliza
    setViewActive(true);
    setSpinning(false);
  }, []);

  return {
    viewerRef,
    view,
    viewNonce,
    viewActive,
    spinning,
    setView,
    toggleSpin: useCallback(() => setSpinning((s) => !s), []),
    setSpinning,
    reset: useCallback(() => setView("front"), [setView]),
    zoom: useCallback((factor) => viewerRef.current?.zoomBy(factor), []),
    onInteract: useCallback(() => setViewActive(false), []),
  };
}

/** Modo apresentação: esconde a interface e tenta usar a tela cheia do navegador. */
export function usePresenting() {
  const [presenting, setPresenting] = useState(false);
  const current = useRef(false);

  const set = useCallback((next) => {
    current.current = next;
    setPresenting(next);
    if (next) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement && current.current) set(false);
    };
    const onKey = (event) => {
      if (event.key === "Escape" && current.current) set(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      window.removeEventListener("keydown", onKey);
    };
  }, [set]);

  return [presenting, useCallback(() => set(!current.current), [set])];
}

/** Aviso rápido no topo da tela: const [toast, showToast] = useToast(). */
export function useToast() {
  const [toast, setToast] = useState(null);
  const timer = useRef(null);
  const show = useCallback((message, type = "info") => {
    clearTimeout(timer.current);
    setToast({ message, type, key: Date.now() });
    timer.current = setTimeout(() => setToast(null), 3200);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [toast, show];
}
