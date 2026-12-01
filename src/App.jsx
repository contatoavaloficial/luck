import { useCallback, useEffect, useRef, useState } from "react";
import "@fontsource-variable/inter";
import "@fortawesome/fontawesome-free/css/all.min.css";
import "./CSS/app.css";
import Viewer from "./Viewer.jsx";
import ViewBar from "./ViewBar.jsx";
import Editor from "./Editor.jsx";
import ClientView from "./ClientView.jsx";
import { COMPANY, DEFAULT_DESIGN } from "./config.js";
import { buildClientLink, buildCloudLink, normalizeMockup, parseClientLink } from "./link.js";
import { loadRemoteArt } from "./artFiles.js";
import { cloudReady, fetchMockup, publishMockup } from "./cloud.js";

/* ---------- Estado compartilhado entre o editor e a página do cliente ---------- */

/** Ângulo atual, giro automático e ações da câmera. */
function useViewControls(initialView = "front", initialSpin = false) {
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
function usePresenting() {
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

function useToast() {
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

function Toast({ toast }) {
  if (!toast) return null;
  return (
    <div key={toast.key} className={`toast toast-${toast.type}`} role="status">
      {toast.message}
    </div>
  );
}

const slug = (text) =>
  (text || "mockup")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase() || "mockup";

/* ---------------------------------- Editor ---------------------------------- */

function EditorApp() {
  const controls = useViewControls();
  const [presenting, togglePresenting] = usePresenting();
  const [toast, showToast] = useToast();

  const [name, setName] = useState("");
  const [design, setDesign] = useState(DEFAULT_DESIGN);
  const [arts, setArts] = useState({});
  const [partsInfo, setPartsInfo] = useState({ parts: [], pieces: [], hasTrim: false });
  const [openSpinning, setOpenSpinning] = useState(true); // o link abre girando 360°

  // Envio para o cliente: idle | working | done | error
  const [share, setShare] = useState({ status: "idle" });
  const [changes, setChanges] = useState(0); // conta as alterações, para saber se o link ficou velho
  const touch = useCallback(() => setChanges((count) => count + 1), []);

  async function publish() {
    if (share.status === "working") return;
    // Só vão as artes das partes que existem no modelo atual.
    const usedArts = Object.fromEntries(
      Object.entries(arts).filter(([part]) => partsInfo.parts.includes(part)),
    );
    const payload = { name, design, view: controls.view, spinning: openSpinning, arts: usedArts };
    const at = changes;

    if (!cloudReady) {
      setShare({ status: "done", url: buildClientLink(payload), withArts: false, at });
      return;
    }

    setShare({ status: "working", done: 0, total: Object.keys(usedArts).length + 1 });
    try {
      const id = await publishMockup(payload, (done, total) =>
        setShare({ status: "working", done, total }),
      );
      setShare({
        status: "done",
        url: buildCloudLink(id),
        withArts: true,
        artCount: Object.keys(usedArts).length,
        at,
      });
      showToast("Link pronto para enviar.", "success");
    } catch (error) {
      console.error("Falha ao publicar o mockup:", error);
      setShare({ status: "error", message: error.message });
    }
  }

  const actions = {
    rename(value) {
      setName(value);
      touch();
    },
    updateDesign(patch) {
      setDesign((current) => ({ ...current, ...patch }));
      touch();
    },
    setArt(part, art) {
      setArts((current) => {
        const next = { ...current };
        if (art) next[part] = art;
        else delete next[part];
        return next;
      });
      touch();
    },
    adjustArt(part, patch) {
      setArts((current) =>
        current[part] ? { ...current, [part]: { ...current[part], ...patch } } : current,
      );
      touch();
    },
    setOpenSpinning(value) {
      setOpenSpinning(value);
      touch();
    },
    publish,
    async copyLink(url) {
      try {
        await navigator.clipboard.writeText(url);
        showToast("Link copiado.", "success");
      } catch {
        showToast("Não foi possível copiar. Selecione o link e copie.", "error");
      }
    },
    async shareLink(url) {
      if (!navigator.share) return actions.copyLink(url);
      try {
        await navigator.share({ title: `${name || "Mockup 3D"} — ${COMPANY.name}`, url });
      } catch (error) {
        if (error.name !== "AbortError") actions.copyLink(url);
      }
      return undefined;
    },
    toast: showToast,
    download() {
      const dataUrl = controls.viewerRef.current?.capture();
      if (!dataUrl) return showToast("A imagem ainda não está pronta.", "error");
      const link = document.createElement("a");
      link.href = dataUrl;
      link.download = `${slug(name)}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      return undefined;
    },
  };

  return (
    <div className={`app app-editor${presenting ? " is-presenting" : ""}`}>
      <Editor
        name={name}
        design={design}
        arts={arts}
        partsInfo={partsInfo}
        share={share}
        shareStale={share.status === "done" && share.at !== changes}
        openSpinning={openSpinning}
        cloudReady={cloudReady}
        controls={controls}
        presenting={presenting}
        onPresent={togglePresenting}
        actions={actions}
      >
        <Viewer
          ref={controls.viewerRef}
          gender={design.gender}
          shirtStyle={design.style}
          colors={design.colors}
          partArts={arts}
          bg={design.bg}
          lighting={design.lighting}
          view={controls.view}
          viewNonce={controls.viewNonce}
          spinning={controls.spinning}
          onReady={setPartsInfo}
          onInteract={controls.onInteract}
        >
          <ViewBar
            view={controls.view}
            viewActive={controls.viewActive}
            spinning={controls.spinning}
            presenting={presenting}
            onView={controls.setView}
            onSpin={controls.toggleSpin}
            onZoom={controls.zoom}
            onReset={controls.reset}
            onPresent={togglePresenting}
          />
        </Viewer>
      </Editor>
      <Toast toast={toast} />
    </div>
  );
}

/* ----------------------------- Página do cliente ----------------------------- */

const THUMB_ANGLES = ["front", "back", "left", "right"];
const NO_ARTS = {};

function ClientMockup({ mockup, remoteArts }) {
  const controls = useViewControls(mockup.view, mockup.spinning);
  const [presenting, togglePresenting] = usePresenting();
  const [arts, setArts] = useState(NO_ARTS);
  const [modelReady, setModelReady] = useState(false);
  const [thumbs, setThumbs] = useState({});
  const { design } = mockup;
  const { viewerRef, setSpinning, onInteract } = controls;

  useEffect(() => {
    document.title = `${mockup.name || "Mockup 3D"} — ${COMPANY.name}`;
  }, [mockup.name]);

  // As artes entram uma a uma, conforme chegam: a camisa aparece antes delas.
  useEffect(() => {
    let active = true;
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

  return (
    <div className={`app app-client${presenting ? " is-presenting" : ""}`}>
      <ClientView name={mockup.name} design={design}>
        <Viewer
          ref={viewerRef}
          gender={design.gender}
          shirtStyle={design.style}
          colors={design.colors}
          partArts={arts}
          bg={design.bg}
          lighting={design.lighting}
          view={controls.view}
          viewNonce={controls.viewNonce}
          spinning={controls.spinning}
          onReady={() => setModelReady(true)}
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
            onPresent={togglePresenting}
          />
        </Viewer>
      </ClientView>
    </div>
  );
}

/** Busca no servidor o mockup de um link curto (?m=...). */
function CloudClient({ id }) {
  const [state, setState] = useState({ status: "loading" });

  useEffect(() => {
    let active = true;
    fetchMockup(id)
      .then((raw) => {
        if (active) setState({ status: "ready", mockup: normalizeMockup(raw), arts: raw.arts });
      })
      .catch((error) => active && setState({ status: "error", reason: error.message }));
    return () => {
      active = false;
    };
  }, [id]);

  if (state.status === "ready") {
    return <ClientMockup mockup={state.mockup} remoteArts={state.arts} />;
  }
  return (
    <div className="app app-client">
      <ClientView status={state.status} reason={state.reason} />
    </div>
  );
}

export default function App() {
  const [client] = useState(parseClientLink);
  if (!client) return <EditorApp />;
  if (client.cloudId) return <CloudClient id={client.cloudId} />;
  return <ClientMockup mockup={client.mockup} />;
}
