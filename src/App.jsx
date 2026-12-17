import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import "@fontsource-variable/inter";
import "@fontsource-variable/montserrat";
import "@fortawesome/fontawesome-free/css/all.min.css";
import "./CSS/app.css";
import "./CSS/aval.css";
import "./CSS/glass.css";
import AmbientLights from "./AmbientLights.jsx";
import GlobalSearch from "./GlobalSearch.jsx";
import Library from "./Library.jsx";
import { setInternalStage, usePermissions } from "./roles.js";
import Viewer from "./LazyViewer.jsx";
import ViewBar from "./ViewBar.jsx";
import Editor from "./Editor.jsx";
import ClientView from "./ClientView.jsx";
import LoginGate from "./Login.jsx";
import { SignupPage, WelcomePage } from "./Signup.jsx";
import { TrialPage } from "./Trial.jsx";
import { CheckoutPage } from "./Checkout.jsx";
import ApprovalPage from "./ApprovalPage.jsx";
import OrdersPanel from "./OrdersPanel.jsx";
import SendDialog from "./SendDialog.jsx";
import Modal from "./Modal.jsx";
import MockupStage from "./MockupStage.jsx";
import Toast from "./Toast.jsx";
import Settings from "./Settings.jsx";
import { ShopContext, loadSettings, preferencesOf, saveMeasures } from "./shop.js";
import { cleanTable, loadLocalMeasurements } from "./production/measurements.js";
import NotificationsProvider from "./notifications/NotificationsProvider.jsx";
import { usePresenting, useToast, useViewControls } from "./hooks.js";
import { COMPANY, DEFAULT_DESIGN, PART_LABELS } from "./config.js";
import { buildApprovalLink, buildClientLink, buildCloudLink, normalizeMockup, parseClientLink } from "./link.js";
import { loadArtFile, loadRemoteArt } from "./artFiles.js";
import { cloudReady, fetchMockup, publishMockup } from "./cloud.js";
import { addVersion, createOrder, fileUrl, getOrder, logLink, modelLabel, newDraft, versionLabel, versionToMockup } from "./orders.js";
import PageScroll from "./PageScroll.jsx";
import HelpCenter from "./onboarding/HelpCenter.jsx";
import { markStep, setGuideOwner } from "./onboarding/onboarding.js";
import { sessionEmail } from "./auth.js";
import { clearDraft, hasContent, readDraft, restoreArts, saveDraft } from "./editorDraft.js";
import { AppRail } from "./AdminNav.jsx";
import Dashboard from "./Dashboard.jsx";
import ProductionBoard from "./ProductionBoard.jsx";
import { track, trackThrottled } from "./track.js";
import { loadShowcase, notInstalled as showcaseNotInstalled } from "./vitrine/api.js";

// CRM dos sócios: carregado só quando alguém abre #/crm (as gráficas nunca baixam este código).
const CrmPage = lazy(() => import("./crm/CrmPage.jsx"));
// Cliente dos projetos criados pelo botão "Adicionar ao Showcase" (modelos de catálogo).
const SHOWCASE_CLIENT = "Vitrine";
// Janela "Adicionar ao Showcase" do editor (só baixa quando é aberta).
const PublishDialog = lazy(() => import("./vitrine/PublishDialog.jsx"));
// Minha vitrine (Showcase): carregada só quando a gráfica abre #/vitrine.
const ShowcaseAdmin = lazy(() => import("./vitrine/ShowcaseAdmin.jsx"));
// AI Design Studio: carregado só quando a gráfica abre #/studio.
const StudioPage = lazy(() => import("./studio/StudioPage.jsx"));

const slug = (text) =>
  (text || "mockup")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase() || "mockup";

/** Onde uma arte já enviada está guardada no servidor (para não enviar de novo na próxima versão). */
function remoteOf(meta, folder) {
  const remote = { folder: meta.folder || folder };
  ["file", "original", "name", "w", "h", "vector"].forEach((key) => {
    if (meta[key] !== undefined && meta[key] !== null) remote[key] = meta[key];
  });
  return remote;
}

/* ---------------------------------- Editor ---------------------------------- */

/**
 * shop           gráfica da conta logada (sem ela, o editor funciona sem pedidos)
 * hidden         o editor continua montado enquanto o painel está na tela, para não perder o trabalho
 * go             troca de área (#/ editor, #/aprovacoes painel)
 * loadRequest    { order, key }: pedido a abrir para criar uma nova versão
 * onDirtyChange  avisa se há trabalho no editor que ainda não foi enviado
 */
function EditorApp({ shop, hidden = false, go, onLogout, loadRequest, onDirtyChange }) {
  const controls = useViewControls();
  const [presenting, togglePresenting] = usePresenting();
  const [toast, showToast] = useToast();
  const permissions = usePermissions(shop?.role);

  const [name, setName] = useState("");
  // Modelo inicial: o que a gráfica escolheu em Configurações > Preferências.
  const [design, setDesign] = useState(() => {
    if (!shop) return DEFAULT_DESIGN;
    const prefs = preferencesOf(shop);
    return { ...DEFAULT_DESIGN, gender: prefs.default_gender, style: prefs.default_style };
  });
  const [arts, setArts] = useState({});
  const [partsInfo, setPartsInfo] = useState({ parts: [], pieces: [], hasTrim: false });
  const [openSpinning, setOpenSpinning] = useState(true); // o link abre girando 360°

  // Link de apresentação (sem aprovação): idle | working | done | error
  const [share, setShare] = useState({ status: "idle" });
  const [changes, setChanges] = useState(0); // conta as alterações, para saber se o que foi enviado ficou velho
  const touch = useCallback(() => setChanges((count) => count + 1), []);
  const changesRef = useRef(0);
  changesRef.current = changes;

  // Pedido de aprovação ligado ao que está no editor
  const canApprove = cloudReady && Boolean(shop);
  const [linked, setLinked] = useState(null); // { id, token, version, project, client, revoked }
  const [sending, setSending] = useState({ status: "idle" }); // idle | working | error
  const [sendOpen, setSendOpen] = useState(false);
  const [sentAt, setSentAt] = useState(null); // valor de `changes` no último envio (ou ao abrir um pedido)
  const draftRef = useRef(null);
  const sendingRef = useRef(false); // trava imediata contra clique duplo

  // Só vão as artes das partes que existem no modelo atual.
  const usedArts = useMemo(
    () => Object.fromEntries(Object.entries(arts).filter(([part]) => partsInfo.parts.includes(part))),
    [arts, partsInfo.parts],
  );
  const artCount = Object.keys(usedArts).length;

  // Uso do editor para o CRM dos sócios: só o tipo de ação, nunca a arte ou o nome do projeto.
  const usage = useRef(null);
  useEffect(() => {
    const now = { model: `${design.gender}-${design.style}`, arts: artCount, colors: JSON.stringify(design.colors),
      scene: JSON.stringify([design.scene, design.lighting, design.bg]) };
    const before = usage.current;
    usage.current = now;
    if (!before || !shop) return;
    if (before.model !== now.model) track("editor.model", { gender: design.gender, style: design.style });
    if (now.arts > before.arts) track("editor.art", { parts: now.arts });
    if (before.colors !== now.colors) trackThrottled("editor.color");
    if (before.scene !== now.scene) trackThrottled("editor.scene");
  }, [design, artCount, shop]);

  const dirty = changes !== (sentAt ?? 0);
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  /* ---------- Desfazer / refazer ---------- */
  // Cada alteração guarda como o mockup estava antes. Mudanças seguidas no mesmo controle
  // (arrastar uma cor, digitar o nome) viram um passo só.
  const live = useRef({});
  live.current = { name, design, arts, openSpinning };
  const history = useRef({ past: [], future: [], key: "", at: 0 });
  const [historyTick, setHistoryTick] = useState(0);
  const record = useCallback((key) => {
    const h = history.current;
    const now = Date.now();
    if (key && key === h.key && now - h.at < 700) {
      h.at = now;
      return;
    }
    h.past.push(live.current);
    if (h.past.length > 80) h.past.shift();
    h.future = [];
    h.key = key;
    h.at = now;
    setHistoryTick((tick) => tick + 1);
  }, []);
  const resetHistory = useCallback(() => {
    history.current = { past: [], future: [], key: "", at: 0 };
    setHistoryTick((tick) => tick + 1);
  }, []);
  const applySnapshot = useCallback(
    (snap) => {
      setName(snap.name);
      setDesign(snap.design);
      setArts(snap.arts);
      setOpenSpinning(snap.openSpinning);
      touch();
    },
    [touch],
  );
  const undo = useCallback(() => {
    const h = history.current;
    if (!h.past.length) return;
    h.future.push(live.current);
    applySnapshot(h.past.pop());
    h.key = "";
    setHistoryTick((tick) => tick + 1);
    track("editor.undo");
  }, [applySnapshot]);
  const redo = useCallback(() => {
    const h = history.current;
    if (!h.future.length) return;
    h.past.push(live.current);
    applySnapshot(h.future.pop());
    h.key = "";
    setHistoryTick((tick) => tick + 1);
  }, [applySnapshot]);
  // Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y (Cmd no Mac). Dentro de um campo de texto vale o do próprio campo.
  useEffect(() => {
    if (hidden) return undefined;
    const onKey = (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName || "") || event.target?.isContentEditable;
      if (typing || document.querySelector(".modal, .search-palette")) return;
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) {
        event.preventDefault();
        undo();
      } else if ((key === "z" && event.shiftKey) || key === "y") {
        event.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hidden, undo, redo]);

  /* ---------- Salvamento automático neste aparelho ---------- */
  const draftKey = shop ? `${shop.id}|${sessionEmail() || ""}` : "";
  const [autosave, setAutosave] = useState({ state: "idle" }); // idle | saving | saved | error
  const [recovery, setRecovery] = useState(null); // rascunho encontrado ao abrir
  const linkedRef = useRef(null);
  linkedRef.current = linked;
  useEffect(() => {
    if (!draftKey) return undefined;
    let active = true;
    readDraft(draftKey).then((draft) => {
      if (active && hasContent(draft) && changesRef.current === 0) setRecovery(draft);
    });
    return () => {
      active = false;
    };
  }, [draftKey]);
  useEffect(() => {
    if (!draftKey || changes === 0) return undefined;
    setAutosave((current) => (current.state === "saving" ? current : { ...current, state: "pending" }));
    const timer = setTimeout(() => {
      setAutosave((current) => ({ ...current, state: "saving" }));
      saveDraft(draftKey, { ...live.current, linked: linkedRef.current, clean: changesRef.current === (sentAtRef.current ?? 0) })
        .then(() => setAutosave({ state: "saved", at: new Date() }))
        .catch(() => setAutosave({ state: "error" }));
    }, 1200);
    return () => clearTimeout(timer);
  }, [draftKey, changes]);
  const sentAtRef = useRef(null);
  sentAtRef.current = sentAt;

  async function recoverDraft() {
    const draft = recovery;
    setRecovery(null);
    if (!draft) return;
    const restored = await restoreArts(draft.arts);
    resetHistory();
    setName(draft.name || "");
    setDesign({ ...DEFAULT_DESIGN, ...draft.design });
    setOpenSpinning(draft.openSpinning ?? true);
    setArts(restored);
    if (draft.linked) {
      setLinked(draft.linked);
      draftRef.current = null;
    }
    setChanges((count) => {
      const next = count + 1;
      setSentAt(draft.linked && draft.clean ? next : null);
      return next;
    });
    const lost = Object.keys(draft.arts || {}).length - Object.keys(restored).length;
    track("editor.recover", { arts: Object.keys(restored).length });
    showToast(lost > 0 ? `Mockup recuperado. ${lost} arte(s) não puderam ser abertas: envie de novo.` : "Mockup recuperado.", lost > 0 ? "error" : "success");
  }
  function discardDraft() {
    setRecovery(null);
    clearDraft(draftKey);
  }

  async function publish() {
    if (share.status === "working") return;
    const payload = { name, design, view: controls.view, spinning: openSpinning, arts: usedArts, contact: shop?.whatsapp };
    const at = changes;

    if (!cloudReady) {
      setShare({ status: "done", url: buildClientLink(payload), withArts: false, at });
      return;
    }

    setShare({ status: "working", done: 0, total: artCount + 1 });
    try {
      const id = await publishMockup(payload, (done, total) =>
        setShare({ status: "working", done, total }),
      );
      setShare({ status: "done", url: buildCloudLink(id), withArts: true, artCount, at });
      markStep("enviado");
      track("share.link", { arts: artCount });
      showToast("Link pronto para enviar.", "success");
    } catch (error) {
      console.error("Falha ao publicar o mockup:", error);
      setShare({ status: "error", message: error.message });
    }
  }

  /** Imagem do mockup (de frente) que aparece na lista do painel. */
  async function capturePreview() {
    try {
      const shots = controls.viewerRef.current?.captureAngles(["front"], 640);
      return shots?.front ? await (await fetch(shots.front)).blob() : null;
    } catch {
      return null; // sem a imagem o pedido segue normalmente
    }
  }

  /** O que vai para o banco sobre o mockup (modelo, cores, fundo, luz, ângulo). */
  const designPayload = () => ({
    gender: design.gender,
    style: design.style,
    colors: design.colors,
    bg: design.bg,
    lighting: design.lighting,
    scene: design.scene,
    view: controls.view,
    spinning: openSpinning,
  });

  /**
   * ENVIAR PARA APROVAÇÃO: cria o pedido ou, se já existe, a versão seguinte.
   * quiet: sem os avisos de "enviado para aprovação" (usado pelo "Adicionar ao Showcase").
   * Devolve o resultado do servidor ({ id, version, ... }) ou null se falhou.
   */
  async function send(values, { quiet = false } = {}) {
    if (sendingRef.current) return null;
    sendingRef.current = true;
    const at = changes;
    const target = linked?.id || null;
    // Se a tentativa anterior falhou e nada mudou, os mesmos identificadores são usados
    // de novo: o servidor reconhece o envio e não duplica o pedido nem a versão.
    let draft = draftRef.current;
    if (!draft || draft.at !== at || draft.target !== target) {
      draft = { ...newDraft(), at, target };
      draftRef.current = draft;
    }

    setSending({ status: "working", done: 0, total: artCount * 2 + 2 });
    try {
      const preview = await capturePreview();
      const payload = designPayload();
      const progress = (done, total) => setSending({ status: "working", done, total });
      const sentArts = usedArts;
      const result = linked
        ? await addVersion({ draft, shopId: shop.id, orderId: linked.id, design: payload, arts: sentArts, preview, note: values.note }, progress)
        : await createOrder({ draft, shopId: shop.id, info: values, design: payload, arts: sentArts, preview }, progress);

      draftRef.current = null;
      // Revisão interna ou rascunho: o pedido existe, mas o link do cliente fica bloqueado
      let internalStage = !linked && values.showcase ? "draft" : null;
      if (!linked && values.stage && !values.showcase) {
        try {
          await setInternalStage(result.id, values.stage);
          internalStage = values.stage;
        } catch (error) {
          showToast(`Pedido criado, mas não foi possível ${values.stage === "draft" ? "guardar como rascunho" : "mandar para revisão"}: ${error.message}`, "error");
        }
      }
      // As artes enviadas já estão no servidor: a próxima versão não precisa enviá-las de novo.
      setArts((current) => {
        const next = { ...current };
        Object.entries(result.arts).forEach(([part, meta]) => {
          if (next[part] && next[part] === sentArts[part]) {
            next[part] = { ...next[part], remote: remoteOf(meta, result.folder) };
          }
        });
        return next;
      });
      setLinked({
        id: result.id,
        token: result.token,
        version: result.version,
        project: linked ? linked.project : values.project,
        client: linked ? linked.client : values.client,
        revoked: linked ? linked.revoked : false,
        internalStage: linked ? linked.internalStage : internalStage,
        showcase: linked ? Boolean(linked.showcase) : Boolean(values.showcase),
      });
      setSentAt(at);
      if (!values.showcase && !linked?.showcase) markStep("enviado");
      setSending({ status: "idle" });
      track("order.sent", { version: result.version, arts: artCount });
      setSendOpen(false);
      if (quiet) {
        // quem chamou avisa
      } else if (internalStage) {
        showToast(internalStage === "review" ? "Projeto enviado para revisão interna." : "Projeto guardado como rascunho.", "success");
      } else if (linked || !values.stage) {
        showToast(
          result.version === 1 ? "Pedido enviado para aprovação." : `${versionLabel(result.version)} enviada para aprovação.`,
          "success",
        );
      }
      return result;
    } catch (error) {
      console.error("Falha ao enviar para aprovação:", error);
      track("order.send_error", { message: error.message });
      setSending({ status: "error", message: error.message });
      if (quiet) showToast(error.message, "error");
      return null;
    } finally {
      sendingRef.current = false;
    }
  }

  /* ---------- Adicionar ao Showcase (vitrine) ---------- */
  // A vitrine guarda uma REFERÊNCIA a uma versão salva de um projeto. Se o mockup da tela
  // ainda não está salvo, ele vira um projeto (cliente "Vitrine", em rascunho quando os papéis
  // existem) ou a versão seguinte de um projeto da vitrine. Projeto de cliente nunca ganha
  // versão nova por causa da vitrine: nesse caso nasce um projeto separado.
  const [showcase, setShowcase] = useState(null); // { orderId, version } com a janela aberta
  const [showcaseSaving, setShowcaseSaving] = useState(false);
  async function addToShowcase() {
    if (!partsInfo.parts.length) return showToast("Aguarde o modelo carregar.", "error");
    if (showcaseSaving) return undefined;
    const clean = linked && !linked.cancelled && sentAt === changes;
    if (clean) {
      setShowcase({ orderId: linked.id, version: linked.version });
      return undefined;
    }
    setShowcaseSaving(true);
    try {
      // sem a seção 17 no banco, nada é salvo (não cria projeto à toa)
      try {
        await loadShowcase();
      } catch (error) {
        if (showcaseNotInstalled(error)) {
          showToast("A vitrine ainda não está ativa: falta a atualização do banco de dados.", "error");
          return undefined;
        }
      }
      let result = null;
      if (!linked || ((linked.showcase || linked.client === SHOWCASE_CLIENT) && !linked.cancelled)) {
        result = await send(
          linked
            ? { note: "Atualização para a vitrine" }
            : {
                project: name.trim() || "Modelo da vitrine",
                client: SHOWCASE_CLIENT,
                description: "",
                notes: "Projeto criado pelo botão Adicionar ao Showcase.",
                showcase: true,
              },
          { quiet: true },
        );
      } else {
        // editor ligado a um pedido de cliente com alterações: projeto separado para a vitrine
        const preview = await capturePreview();
        const arts = Object.fromEntries(
          Object.entries(usedArts).map(([part, art]) => {
            const copy = { ...art };
            delete copy.remote; // os arquivos vão para a pasta do projeto novo
            return [part, copy];
          }),
        );
        result = await createOrder({
          draft: newDraft(),
          shopId: shop.id,
          info: { project: name.trim() || "Modelo da vitrine", client: SHOWCASE_CLIENT, notes: `Criado a partir de “${linked.project}” para a vitrine.`, showcase: true },
          design: designPayload(),
          arts,
          preview,
        });
      }
      if (result) {
        track("showcase.saved_project");
        setShowcase({ orderId: result.id, version: result.version });
      }
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setShowcaseSaving(false);
    }
    return undefined;
  }

  // Ao voltar do painel, o pedido ligado ao editor pode ter mudado por lá (link novo, nome,
  // cancelamento, outra versão): o editor confere no servidor antes de mostrar o link.
  const linkedId = linked?.id;
  useEffect(() => {
    if (hidden || !linkedId) return undefined;
    let active = true;
    getOrder(linkedId)
      .then((order) => {
        if (!active) return;
        setLinked((current) =>
          current && current.id === order.id
            ? {
                ...current,
                token: order.token,
                revoked: Boolean(order.token_revoked_at),
      internalStage: order.internal_stage || null,
                cancelled: order.status === "cancelled",
                internalStage: order.internal_stage || null,
                project: order.project_name,
                client: order.client_name,
                version: order.current_version,
              }
            : current,
        );
      })
      .catch((error) => {
        if (!active || error.code !== "not_found") return; // sem conexão, fica o que já estava na tela
        // O pedido foi excluído no painel: o editor se solta dele e as artes deixam de
        // apontar para os arquivos apagados (o próximo envio cria um pedido novo).
        setLinked((current) => (current && current.id === linkedId ? null : current));
        setSentAt(null);
        draftRef.current = null;
        setArts((current) =>
          Object.fromEntries(
            Object.entries(current).map(([part, art]) => {
              const copy = { ...art, originalUrl: null };
              delete copy.remote;
              return [part, copy];
            }),
          ),
        );
        showToast("O pedido ligado ao editor foi excluído. O próximo envio cria um pedido novo.");
      });
    return () => {
      active = false;
    };
  }, [hidden, linkedId, showToast]);

  // Abre no editor a versão atual de um pedido, para a gráfica alterar e enviar a seguinte.
  const { setView } = controls;
  useEffect(() => {
    if (!loadRequest) return undefined;
    if (loadRequest.blank) {
      // "Criar modelo novo" em Minha vitrine: editor em branco, sem pedido ligado.
      const prefs = shop ? preferencesOf(shop) : null;
      setName("");
      setDesign(prefs ? { ...DEFAULT_DESIGN, gender: prefs.default_gender, style: prefs.default_style } : DEFAULT_DESIGN);
      setArts({});
      setShare({ status: "idle" });
      setSending({ status: "idle" });
      setSendOpen(false);
      draftRef.current = null;
      setLinked(null);
      setSentAt(null);
      resetHistory();
      setRecovery(null);
      showToast("Modelo novo para a vitrine: monte a camisa e clique em “Adicionar ao Showcase”. Não precisa de aprovação.", "success");
      return undefined;
    }
    let active = true;
    const { order } = loadRequest;
    const version = order.versions.find((item) => item.number === order.current_version);
    const { mockup, arts: remote } = versionToMockup({
      name: order.project_name,
      base: order.base,
      folder: version.folder,
      design: version.design,
      arts: version.arts,
    });

    setName(order.project_name);
    setDesign({ ...DEFAULT_DESIGN, ...mockup.design });
    setOpenSpinning(mockup.spinning);
    setView(mockup.view);
    setArts({});
    setShare({ status: "idle" });
    setSending({ status: "idle" });
    setSendOpen(false);
    draftRef.current = null;
    setLinked({
      id: order.id,
      token: order.token,
      version: order.current_version,
      project: order.project_name,
      client: order.client_name,
      revoked: Boolean(order.token_revoked_at),
      cancelled: order.status === "cancelled",
      showcase: Boolean(order.showcase),
    });
    setSentAt(changesRef.current);
    resetHistory();
    setRecovery(null);

    Object.entries(remote).forEach(([part, source]) => {
      const meta = version.arts[part];
      const folder = meta.folder || version.folder;
      loadRemoteArt(source)
        .then((art) => {
          if (!active) return;
          const loaded = {
            ...art,
            fileName: meta.name || meta.file,
            width: meta.w || art.img.naturalWidth,
            height: meta.h || art.img.naturalHeight,
            vector: Boolean(meta.vector),
            // arquivo de impressão: buscado no servidor só quando a produção precisar
            originalUrl: meta.original ? fileUrl(order.base, folder, meta.original) : null,
            remote: remoteOf(meta, folder),
          };
          setArts((current) => ({ ...current, [part]: loaded }));
        })
        .catch(() => active && showToast(`Não foi possível carregar a arte de ${PART_LABELS[part] || part}.`, "error"));
    });
    return () => {
      active = false;
    };
  }, [loadRequest, setView, showToast, resetHistory]); // eslint-disable-line react-hooks/exhaustive-deps

  // Arte pronta no AI Design Studio: entra como a arte da parte escolhida.
  useEffect(() => {
    const onStudioArt = async (event) => {
      const { file, part, source = "do Studio" } = event.detail || {};
      if (live.current.arts[part]?.locked) {
        showToast(`A arte de ${PART_LABELS[part] || part} está travada. Destrave no editor para trocar.`, "error");
        return;
      }
      try {
        const art = await loadArtFile(file);
        markStep("arte");
        record("");
        setArts((current) => ({ ...current, [part]: art }));
        touch();
        showToast(`Arte ${source} aplicada em ${PART_LABELS[part] || part}. Ajuste tamanho e posição na aba Artes.`, "success");
      } catch (error) {
        showToast(error.message, "error");
      }
    };
    window.addEventListener("aval:studio-arte", onStudioArt);
    window.addEventListener("aval:arte-externa", onStudioArt);
    return () => {
      window.removeEventListener("aval:studio-arte", onStudioArt);
      window.removeEventListener("aval:arte-externa", onStudioArt);
    };
  }, [showToast, touch, record]);

  const actions = {
    notify: showToast,
    undo,
    redo,
    canUndo: history.current.past.length > 0,
    canRedo: history.current.future.length > 0,
    historyTick,
    autosave,
    recovery: recovery ? { savedAt: recovery.savedAt, name: recovery.name, arts: Object.keys(recovery.arts || {}).length, linked: recovery.linked } : null,
    recoverDraft,
    discardDraft,
    rename(value) {
      record("name");
      setName(value);
      touch();
    },
    updateDesign(patch) {
      record(`design:${Object.keys(patch).sort().join(",")}`);
      setDesign((current) => ({ ...current, ...patch }));
      touch();
      if (patch.gender || patch.style) markStep("modelo");
      if (patch.colors) markStep("cores");
    },
    setArt(part, art) {
      record("");
      if (art) markStep("arte");
      setArts((current) => {
        const next = { ...current };
        if (art) next[part] = art;
        else delete next[part];
        return next;
      });
      touch();
    },
    adjustArt(part, patch) {
      record(`adjust:${part}:${Object.keys(patch).sort().join(",")}`);
      setArts((current) =>
        current[part] ? { ...current, [part]: { ...current[part], ...patch } } : current,
      );
      touch();
    },
    /** Duplica a arte (com tamanho, posição e giro) em outra parte. Destino travado não muda. */
    copyArt(from, to) {
      const current = live.current.arts;
      if (!current[from]) return;
      if (current[to]?.locked) {
        showToast(`A arte de ${PART_LABELS[to] || to} está travada.`, "error");
        return;
      }
      const replaced = Boolean(current[to]);
      record("");
      setArts((state) => (state[from] ? { ...state, [to]: { ...state[from], locked: false } } : state));
      touch();
      track("editor.copy_art");
      showToast(
        `Arte copiada para ${PART_LABELS[to] || to}${replaced ? " (substituiu a anterior; Ctrl+Z desfaz)" : ""}.`,
        "success",
      );
    },
    setOpenSpinning(value) {
      record("");
      setOpenSpinning(value);
      touch();
    },
    publish,
    addToShowcase: canApprove ? addToShowcase : null,
    showcaseSaving,
    openSend: canApprove
      ? () => {
          if (!partsInfo.parts.length) return showToast("Aguarde o modelo carregar.", "error");
          if (linked?.showcase) {
            return showToast("Este é um modelo da vitrine: ele não vai para aprovação de cliente. Use “Adicionar ao Showcase” para atualizar.", "error");
          }
          if (linked?.cancelled) {
            return showToast("Este pedido está cancelado. Reabra o pedido no painel para enviar uma nova versão.", "error");
          }
          if (sending.status !== "working") setSending({ status: "idle" });
          setSendOpen(true);
          return undefined;
        }
      : null,
    /** Desliga o editor do pedido atual: o próximo envio cria um pedido novo com o que está na tela. */
    unlink() {
      setLinked(null);
      setSentAt(null);
      draftRef.current = null;
      // as artes deixam de apontar para a pasta do pedido antigo (serão enviadas de novo)
      setArts((current) =>
        Object.fromEntries(
          Object.entries(current).map(([part, art]) => {
            const copy = { ...art };
            delete copy.remote;
            return [part, copy];
          }),
        ),
      );
      showToast("O próximo envio vai criar um pedido novo.");
    },
    /** Registra no histórico do pedido que o link foi copiado ou enviado. */
    logLink(type) {
      if (linked) logLink(linked.id, type);
    },
    openOrders: go ? () => go("#/aprovacoes") : null,
    openOrder: go && linked ? () => go(`#/aprovacoes/${linked.id}`) : null,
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
      track("editor.download");
      document.body.appendChild(link);
      link.click();
      link.remove();
      return undefined;
    },
  };

  const summary = `${modelLabel(design)}, ${
    artCount === 0 ? "sem arte" : `${artCount} ${artCount === 1 ? "parte com arte" : "partes com arte"}`
  }`;

  return (
    <div className={`app app-editor${presenting ? " is-presenting" : ""}`} hidden={hidden}>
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
        onLogout={onLogout}
        go={go}
        shop={shop}
        active={!hidden}
        linked={linked}
        approvalLink={linked ? buildApprovalLink(linked.token) : ""}
        approvalStale={Boolean(linked) && sentAt !== changes}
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
          scene={design.scene}
          sceneActive={!hidden}
          view={controls.view}
          viewNonce={controls.viewNonce}
          spinning={controls.spinning && !hidden /* escondido atrás do painel, o 3D não gasta a placa de vídeo */}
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
      {showcase && (
        <Suspense fallback={null}>
          <PublishDialog
            shop={shop}
            preset={showcase}
            onClose={() => setShowcase(null)}
            onSaved={(_, info) => {
              setShowcase(null);
              track("showcase.published", { published: info.published });
              showToast(
                info.hasShowcase
                  ? info.published ? "Modelo publicado na vitrine." : "Modelo salvo oculto na vitrine."
                  : "Modelo guardado. Crie a sua vitrine em Minha vitrine para publicar o link.",
                "success",
              );
            }}
          />
        </Suspense>
      )}
      {sendOpen && (
        <SendDialog
          linked={linked}
          defaultProject={name.trim()}
          summary={summary}
          sending={sending}
          stageOptions={permissions.installed && permissions.edit}
          onSubmit={send}
          onClose={() => setSendOpen(false)}
        />
      )}
      <Toast toast={toast} />
    </div>
  );
}

/* ------------------------- Link de apresentação (sem pedido) ------------------------- */

function ClientMockup({ mockup, remoteArts }) {
  const [presenting, togglePresenting] = usePresenting();

  useEffect(() => {
    document.title = `${mockup.name || "Mockup 3D"} — ${COMPANY.name}`;
  }, [mockup.name]);

  return (
    <div className={`app app-client${presenting ? " is-presenting" : ""}`}>
      <ClientView name={mockup.name} design={mockup.design} contact={mockup.contact}>
        <MockupStage mockup={mockup} remoteArts={remoteArts} presenting={presenting} onPresent={togglePresenting} />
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

/* ------------------------------ Área da gráfica ------------------------------ */

/**
 * Área atual pelo endereço: #/ é o editor, #/inicio o resumo (dashboard), #/aprovacoes o painel,
 * #/aprovacoes/<id> um pedido, #/producao a produção, #/configuracoes/<seção> as configurações.
 */
function readRoute() {
  const [section, id] = window.location.hash.replace(/^#\/?/, "").split("/");
  if (section === "inicio") return { screen: "home", orderId: null };
  if (section === "producao") return { screen: "production", orderId: null };
  if (section === "biblioteca") return { screen: "library", orderId: null };
  if (section === "aprovacoes") return { screen: "orders", orderId: id || null };
  if (section === "configuracoes") return { screen: "settings", section: id || null, orderId: null };
  if (section === "studio") return { screen: "studio", sub: id || null, orderId: null };
  if (section === "vitrine") return { screen: "vitrine", sub: id || null, orderId: null };
  return { screen: "editor", orderId: null };
}

function useHashRoute() {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const onChange = () => setRoute(readRoute());
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  const go = useCallback((hash) => {
    window.location.hash = hash;
  }, []);
  return [route, go];
}

/**
 * Gráfica logada com as configurações completas (logo, preferências, medidas, equipe).
 * Se o banco ainda não tiver a função shop_settings (setup.sql antigo), segue com o que o
 * login trouxe: nada quebra, só as telas novas ficam mais simples.
 */
function ShopLoader({ shop, onLogout }) {
  const [state, setState] = useState({ status: "loading" });
  useEffect(() => {
    let active = true;
    loadSettings()
      .then((full) => active && setState({ status: "ready", shop: { ...shop, ...full } }))
      .catch(() => active && setState({ status: "ready", shop: { preferences: {}, ...shop } }));
    return () => {
      active = false;
    };
  }, [shop]);
  if (state.status === "loading") {
    return (
      <main className="login" role="status" aria-label="Carregando">
        <PageScroll />
        <span className="spinner spinner-lg" aria-hidden="true" />
      </main>
    );
  }
  return <Workspace initialShop={state.shop} onLogout={onLogout} />;
}

const isEmptyTable = (table) => !table || Object.keys(table).length === 0;

/** Editor 3D, Painel de Aprovações e Configurações da gráfica logada. */
function Workspace({ initialShop, onLogout }) {
  const [shop, setShop] = useState(initialShop);
  const updateShop = useCallback((patch) => setShop((current) => ({ ...current, ...patch })), []);

  // Medidas da gráfica: mudam na tela na hora e são salvas no banco logo depois
  // (várias digitações seguidas viram um envio só).
  const [measureStatus, setMeasureStatus] = useState({ state: "idle" });
  const pendingMeasures = useRef(null);
  const measureTimer = useRef(null);
  const flushMeasures = useCallback(async () => {
    clearTimeout(measureTimer.current);
    const table = pendingMeasures.current;
    if (!table) return;
    pendingMeasures.current = null;
    setMeasureStatus({ state: "saving" });
    try {
      await saveMeasures(cleanTable(table));
      if (!pendingMeasures.current) setMeasureStatus({ state: "saved" });
    } catch (error) {
      if (!pendingMeasures.current) pendingMeasures.current = table;
      setMeasureStatus({ state: "error", message: error.message });
    }
  }, []);
  const setMeasures = useCallback(
    (update) => {
      setShop((current) => {
        const next = typeof update === "function" ? update(current.measures || {}) : update;
        pendingMeasures.current = next;
        return { ...current, measures: next };
      });
      setMeasureStatus({ state: "saving" });
      clearTimeout(measureTimer.current);
      measureTimer.current = setTimeout(flushMeasures, 700);
    },
    [flushMeasures],
  );
  // Fechar a página com medidas ainda não salvas: o navegador pergunta antes.
  useEffect(() => {
    const onLeave = (event) => {
      if (!pendingMeasures.current) return;
      flushMeasures();
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [flushMeasures]);
  // Medidas digitadas antes, quando ficavam só no navegador: vão para a conta uma vez.
  useEffect(() => {
    if (!isEmptyTable(initialShop.measures)) return;
    const old = cleanTable(loadLocalMeasurements());
    if (!isEmptyTable(old)) setMeasures(old);
  }, [initialShop, setMeasures]);

  const shopValue = useMemo(
    () => ({ shop, updateShop, setMeasures, measureStatus, retryMeasures: () => {
      pendingMeasures.current ||= shop.measures || {};
      flushMeasures();
    } }),
    [shop, updateShop, setMeasures, measureStatus, flushMeasures],
  );

  const [route, go] = useHashRoute();
  const [loadRequest, setLoadRequest] = useState(null);
  const permissions = usePermissions(shop?.role);

  // Guia de primeiros passos de quem está logado (o que já viu e já fez, neste navegador).
  // Fica ligado antes do primeiro desenho, para o editor já saber se mostra o guia.
  const guideOwner = `${shop.id}|${sessionEmail()}`;
  const ownerRef = useRef("");
  if (ownerRef.current !== guideOwner) {
    ownerRef.current = guideOwner;
    setGuideOwner(shop.id, sessionEmail());
  }
  useEffect(() => {
    if (route.screen === "orders") markStep("painel");
  }, [route.screen]);
  const [helpOpen, setHelpOpen] = useState(false);
  useEffect(() => {
    const onHelp = () => setHelpOpen(true);
    window.addEventListener("aval:ajuda", onHelp);
    return () => window.removeEventListener("aval:ajuda", onHelp);
  }, []);
  const [confirmLoad, setConfirmLoad] = useState(null); // pedido aguardando confirmação para ocupar o editor
  const dirtyRef = useRef(false);
  const handleDirty = useCallback((value) => {
    dirtyRef.current = value;
  }, []);

  const openInEditor = useCallback(
    (order) => {
      setConfirmLoad(null);
      setLoadRequest({ order, key: Date.now() });
      go("#/");
    },
    [go],
  );

  // "Criar modelo novo" (Minha vitrine): editor em branco. Com trabalho não enviado, pergunta antes.
  const openBlank = useCallback(() => {
    setConfirmLoad(null);
    setLoadRequest({ blank: true, key: Date.now() });
    go("#/");
  }, [go]);
  const newShowcaseModel = useCallback(
    () => (dirtyRef.current ? setConfirmLoad({ blank: true }) : openBlank()),
    [openBlank],
  );
  // "Abrir no editor" (Minha vitrine): busca o projeto e segue o mesmo caminho de "Criar nova versão".
  const openShowcaseProject = useCallback(async (orderId) => {
    try {
      const order = await getOrder(orderId);
      if (order) (dirtyRef.current ? setConfirmLoad(order) : openInEditor(order));
    } catch {
      // sem conexão: a pessoa tenta de novo
    }
  }, [openInEditor]);

  // "Criar nova versão": o pedido vai para o editor. Se houver trabalho não enviado lá, pergunta antes.
  const requestNewVersion = useCallback(
    (order) => (dirtyRef.current ? setConfirmLoad(order) : openInEditor(order)),
    [openInEditor],
  );

  return (
    <ShopContext.Provider value={shopValue}>
      <NotificationsProvider shop={shop} go={go}>
      <div className="shell">
      <AmbientLights />
      <GlobalSearch go={go} />
      <AppRail current={route.screen} go={go} />
      <div className="shell-main">
      <EditorApp
        shop={shop}
        hidden={route.screen !== "editor"}
        go={go}
        onLogout={onLogout}
        loadRequest={loadRequest}
        onDirtyChange={handleDirty}
      />
      {route.screen === "orders" && (
        <OrdersPanel shop={shop} orderId={route.orderId} go={go} onLogout={onLogout} onNewVersion={requestNewVersion} />
      )}
      {route.screen === "home" && <Dashboard shop={shop} go={go} onLogout={onLogout} />}
      {route.screen === "production" && <ProductionBoard shop={shop} go={go} onLogout={onLogout} />}
      {route.screen === "library" && <Library shop={shop} go={go} onLogout={onLogout} />}
      {route.screen === "settings" && <Settings section={route.section} go={go} onLogout={onLogout} />}
      {route.screen === "vitrine" && (
        <Suspense fallback={<main className="login" role="status" aria-label="Carregando"><span className="spinner spinner-lg" aria-hidden="true" /></main>}>
          <ShowcaseAdmin shop={shop} sub={route.sub} go={go} onLogout={onLogout} canEdit={!permissions.installed || permissions.edit}
            onNewModel={newShowcaseModel} onOpenProject={openShowcaseProject} />
        </Suspense>
      )}
      {route.screen === "studio" && (
        <Suspense fallback={<main className="login" role="status" aria-label="Carregando"><span className="spinner spinner-lg" aria-hidden="true" /></main>}>
          <StudioPage
            shop={shop}
            sub={route.sub}
            go={go}
            onLogout={onLogout}
            onApply={(file, part) => {
              // a arte do Studio vai para o editor 3D (que fica montado escondido)
              window.dispatchEvent(new CustomEvent("aval:studio-arte", { detail: { file, part } }));
              go("#/");
            }}
          />
        </Suspense>
      )}
      </div>
      </div>
      {helpOpen && <HelpCenter shop={shop} go={go} onClose={() => setHelpOpen(false)} />}
      {confirmLoad && (
        <Modal
          title="Substituir o que está no editor?"
          onClose={() => setConfirmLoad(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setConfirmLoad(null)}>
                Voltar
              </button>
              <button type="button" className="btn btn-primary" data-autofocus onClick={() => (confirmLoad.blank ? openBlank() : openInEditor(confirmLoad))}>
                {confirmLoad.blank ? "Começar o modelo novo" : "Abrir o pedido no editor"}
              </button>
            </>
          }
        >
          <p>
            O editor tem um mockup com alterações que ainda não foram enviadas.{" "}
            {confirmLoad.blank ? (
              "Começar um modelo novo vai substituir esse trabalho."
            ) : (
              <>
                Abrir o pedido <strong>{confirmLoad.project_name}</strong> vai substituir esse trabalho.
              </>
            )}
          </p>
        </Modal>
      )}
      </NotificationsProvider>
    </ShopContext.Provider>
  );
}

/** Páginas públicas: planos (#/assinar), teste grátis (#/teste), pagamento (#/pagar) e #/bem-vindo. */
function readPublicPage() {
  const hash = window.location.hash;
  if (hash.startsWith("#/assinar")) return "signup";
  if (hash.startsWith("#/bem-vindo")) return "welcome";
  if (hash.startsWith("#/teste")) return "trial";
  if (hash.startsWith("#/pagar")) return "checkout";
  if (hash.startsWith("#/crm")) return "crm";
  return null;
}

function usePublicPage() {
  const [page, setPage] = useState(readPublicPage);
  useEffect(() => {
    const onChange = () => setPage(readPublicPage());
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return page;
}

export default function App() {
  const [client] = useState(parseClientLink);
  const publicPage = usePublicPage();
  if (client?.approvalToken) return <ApprovalPage token={client.approvalToken} />;
  if (client?.cloudId) return <CloudClient id={client.cloudId} />;
  if (client) return <ClientMockup mockup={client.mockup} />;
  // Sem o Supabase não há conta para conferir (nem pedidos): o editor abre direto.
  if (!cloudReady) return <EditorApp />;
  if (publicPage === "signup") return <SignupPage />;
  if (publicPage === "welcome") return <WelcomePage />;
  if (publicPage === "trial") return <TrialPage />;
  if (publicPage === "checkout") return <CheckoutPage />;
  if (publicPage === "crm") {
    return (
      <Suspense fallback={<main className="login" role="status" aria-label="Carregando"><span className="spinner spinner-lg" aria-hidden="true" /></main>}>
        <CrmPage />
      </Suspense>
    );
  }
  return <LoginGate>{(logout, shop) => <ShopLoader shop={shop} onLogout={logout} />}</LoginGate>;
}
