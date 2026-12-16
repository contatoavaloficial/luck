import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Modal from "../Modal.jsx";
import { PART_LABELS } from "../config.js";
import { downloadFile, fileObjectUrl, getJob, saveDocument } from "./api.js";
import { interpret, scaleLayer } from "./assistant.js";
import { FONTS, exportPng, exportSvg, fontCss, layerUrl, loadFonts, parseSvgDocument, pivotOf } from "./layers.js";

const TYPE = {
  background: ["Fundo", "fa-fill-drip"],
  text: ["Texto", "fa-font"],
  vector: ["Vetor", "fa-bezier-curve"],
  image: ["Imagem", "fa-image"],
};
const uid = () => Math.random().toString(36).slice(2, 10);
const round = (n) => Math.round(n * 10) / 10;

/** Histórico de alterações (desfazer/refazer) sobre o documento de camadas. */
function useHistory(initial) {
  const [state, setState] = useState({ past: [], doc: initial, future: [] });
  const commit = useCallback((next, before) => {
    setState((s) => {
      const doc = typeof next === "function" ? next(s.doc) : next;
      if (doc === s.doc && !before) return s;
      return { past: [...s.past.slice(-79), before || s.doc], doc, future: [] };
    });
  }, []);
  const live = useCallback((next) => setState((s) => ({ ...s, doc: typeof next === "function" ? next(s.doc) : next })), []);
  const undo = useCallback(() => setState((s) => (s.past.length ? { past: s.past.slice(0, -1), doc: s.past[s.past.length - 1], future: [s.doc, ...s.future] } : s)), []);
  const redo = useCallback(() => setState((s) => (s.future.length ? { past: [...s.past, s.doc], doc: s.future[0], future: s.future.slice(1) } : s)), []);
  const reset = useCallback((doc) => setState({ past: [], doc, future: [] }), []);
  return { ...state, commit, live, undo, redo, reset };
}

function svgPoint(svg, event) {
  const pt = svg.createSVGPoint();
  pt.x = event.clientX;
  pt.y = event.clientY;
  return pt.matrixTransform(svg.getScreenCTM().inverse());
}

/** Prévia de uma camada na lista. */
function LayerThumb({ layer }) {
  if (layer.type === "text") return <span className="layer-thumb is-text" style={{ color: layer.text.fill }}>T</span>;
  return (
    <span className="layer-thumb">
      <img src={layerUrl(layer)} alt="" loading="lazy" />
    </span>
  );
}

// Caixa justa do texto: a largura vem do SVG; a altura, das letras de verdade
// (getBBox usa a altura da fonte inteira e deixa a seleção alta demais).
let measureCtx = null;
function glyphBox(l, b) {
  try {
    measureCtx = measureCtx || document.createElement("canvas").getContext("2d");
    measureCtx.font = fontCss(l.text);
    const m = measureCtx.measureText(String(l.text.content || " "));
    const asc = m.actualBoundingBoxAscent;
    const desc = m.actualBoundingBoxDescent;
    if (!Number.isFinite(asc) || !Number.isFinite(desc) || asc + desc <= 0) throw new Error("sem medida");
    const top = l.y - asc - 2;
    const bottom = Math.max(l.y + desc + 2, top + 4);
    return { x: b.x, y: top, w: b.width, h: bottom - top };
  } catch {
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  }
}

export default function LayerEditor({ job, go, onApply }) {
  const [status, setStatus] = useState({ state: "loading" });
  const history = useHistory(null);
  const { doc, commit, live, undo, redo } = history;
  const [rev, setRev] = useState(job.document_rev || 0);
  const [selectedId, setSelectedId] = useState(null);
  const [save, setSave] = useState({ state: "saved" });
  const [measures, setMeasures] = useState({});
  const [compare, setCompare] = useState(false);
  const [original, setOriginal] = useState(null);
  const [assistant, setAssistant] = useState({ text: "", proposal: null, error: "" });
  const [preview, setPreview] = useState(null); // documento de prévia (operação destrutiva)
  const [applyOpen, setApplyOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const svgRef = useRef(null);
  const textRefs = useRef({});
  const drag = useRef(null);
  const replaceInput = useRef(null);
  const replaceTarget = useRef(null);
  const savedDoc = useRef(null);

  // Carrega: documento salvo ou, na primeira vez, o SVG da IA (convertido em camadas e salvo).
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await loadFonts();
        const full = await getJob(job.id);
        let document = full.document;
        let currentRev = full.document_rev;
        if (!document) {
          const svgText = await (await downloadFile(full.svg_path)).text();
          document = await parseSvgDocument(svgText);
          currentRev = await saveDocument(job.id, document, currentRev);
        }
        if (!active) return;
        savedDoc.current = document;
        setRev(currentRev);
        history.reset(document);
        setStatus({ state: "ready", warnings: full.warnings || [], confidence: full.confidence });
      } catch (error) {
        if (active) setStatus({ state: "error", message: error.message });
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job.id]);

  useEffect(() => {
    let url;
    if (compare && !original) {
      fileObjectUrl(job.input_path).then((u) => {
        url = u;
        setOriginal(u);
      }, () => {});
    }
    return () => url && URL.revokeObjectURL(url);
  }, [compare, original, job.input_path]);

  // Salvamento automático (1,2 s depois da última mudança).
  const saving = useRef(false);
  const flush = useCallback(async () => {
    if (!doc || doc === savedDoc.current || saving.current) return;
    saving.current = true;
    const snapshot = doc;
    setSave({ state: "saving" });
    try {
      const next = await saveDocument(job.id, snapshot, rev);
      savedDoc.current = snapshot;
      setRev(next);
      setSave({ state: "saved", at: new Date() });
    } catch (error) {
      setSave({ state: "error", message: error.message });
    } finally {
      saving.current = false;
    }
  }, [doc, job.id, rev]);
  useEffect(() => {
    if (!doc || doc === savedDoc.current) return undefined;
    setSave((s) => (s.state === "saving" ? s : { state: "pending" }));
    const timer = setTimeout(flush, 1200);
    return () => clearTimeout(timer);
  }, [doc, flush]);
  useEffect(() => {
    const onLeave = (event) => {
      if (doc && doc !== savedDoc.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [doc]);

  const shown = preview || doc;
  const selected = doc?.layers.find((l) => l.id === selectedId) || null;

  // Mede os textos desenhados (caixa de seleção e alças).
  useLayoutEffect(() => {
    if (!shown) return;
    const next = {};
    let changed = false;
    shown.layers.forEach((l) => {
      if (l.type !== "text") return;
      const el = textRefs.current[l.id];
      if (!el) return;
      const b = { ...glyphBox(l, el.getBBox()) };
      b.width = b.w; b.height = b.h;
      next[l.id] = { x: b.x, y: b.y, w: b.w, h: b.h };
      const old = measures[l.id];
      if (!old || Math.abs(old.x - b.x) > 0.5 || Math.abs(old.w - b.width) > 0.5 || Math.abs(old.y - b.y) > 0.5 || Math.abs(old.h - b.height) > 0.5) changed = true;
    });
    if (changed) setMeasures(next);
  }, [shown, measures]);

  const boxOf = (l) => (l.type === "text" ? measures[l.id] || { x: l.x, y: l.y - l.text.size, w: l.text.size, h: l.text.size } : { x: l.x, y: l.y, w: l.w, h: l.h });

  const updateLayer = useCallback((id, patch) => commit((d) => ({ ...d, layers: d.layers.map((l) => (l.id === id ? { ...l, ...(typeof patch === "function" ? patch(l) : patch) } : l)) })), [commit]);
  const updateText = (id, patch) => updateLayer(id, (l) => ({ text: { ...l.text, ...patch } }));

  /* ---------- arrastar, redimensionar, girar ---------- */
  function startDrag(event, layer, kind) {
    if (layer.locked || preview) return;
    event.stopPropagation();
    event.preventDefault();
    setSelectedId(layer.id);
    const p = svgPoint(svgRef.current, event);
    drag.current = { kind, id: layer.id, start: p, layer, before: doc, pivot: pivotOf(layer), moved: false };
    svgRef.current.setPointerCapture(event.pointerId);
  }
  function onPointerMove(event) {
    const d = drag.current;
    if (!d) return;
    const p = svgPoint(svgRef.current, event);
    const l = d.layer;
    let next;
    if (d.kind === "move") {
      next = { ...l, x: l.x + (p.x - d.start.x), y: l.y + (p.y - d.start.y) };
    } else if (d.kind === "scale") {
      const d0 = Math.hypot(d.start.x - d.pivot.x, d.start.y - d.pivot.y) || 1;
      const d1 = Math.hypot(p.x - d.pivot.x, p.y - d.pivot.y);
      next = scaleLayer(l, Math.max(0.05, d1 / d0));
    } else {
      const a0 = Math.atan2(d.start.y - d.pivot.y, d.start.x - d.pivot.x);
      const a1 = Math.atan2(p.y - d.pivot.y, p.x - d.pivot.x);
      let r = l.rotation + ((a1 - a0) * 180) / Math.PI;
      if (event.shiftKey) r = Math.round(r / 15) * 15;
      next = { ...l, rotation: Math.round(((r % 360) + 540) % 360 - 180) };
    }
    d.moved = true;
    live((doc2) => ({ ...doc2, layers: doc2.layers.map((x) => (x.id === d.id ? next : x)) }));
  }
  function onPointerUp() {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) commit((x) => x, d.before);
  }

  /* ---------- ações nas camadas ---------- */
  const duplicate = (layer) => {
    const copy = { ...layer, id: uid(), name: `${layer.name} (cópia)`, x: layer.x + 20, y: layer.y + 20, locked: false };
    commit((d) => {
      const i = d.layers.findIndex((l) => l.id === layer.id);
      const layers = [...d.layers];
      layers.splice(i + 1, 0, copy);
      return { ...d, layers };
    });
    setSelectedId(copy.id);
  };
  const remove = (layer) => {
    commit((d) => ({ ...d, layers: d.layers.filter((l) => l.id !== layer.id) }));
    if (selectedId === layer.id) setSelectedId(null);
    setConfirmDelete(null);
  };
  const move = (layer, dir) =>
    commit((d) => {
      const i = d.layers.findIndex((l) => l.id === layer.id);
      const j = i + dir;
      if (j < 0 || j >= d.layers.length) return d;
      const layers = [...d.layers];
      [layers[i], layers[j]] = [layers[j], layers[i]];
      return { ...d, layers };
    });
  const addText = () => {
    const layer = {
      id: uid(), name: "Texto novo", type: "text", visible: true, locked: false, opacity: 1, rotation: 0,
      x: doc.width / 2, y: doc.height / 2, w: 0, h: 0,
      text: { content: "Texto", font: "Montserrat Variable", size: Math.round(doc.height * 0.08), weight: 700, italic: false, fill: "#ffffff", align: "middle", spacing: 0 },
    };
    commit((d) => ({ ...d, layers: [...d.layers, layer] }));
    setSelectedId(layer.id);
  };

  async function replaceImage(file) {
    const id = replaceTarget.current;
    replaceTarget.current = null;
    if (!file || !id) return;
    try {
      if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) throw new Error("Envie PNG, JPG, WebP ou SVG.");
      const url = URL.createObjectURL(file);
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error("Imagem inválida."));
        i.src = url;
      });
      const scale = Math.min(1, 1200 / Math.max(img.naturalWidth || 1200, img.naturalHeight || 1200));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round((img.naturalWidth || 1200) * scale);
      canvas.height = Math.round((img.naturalHeight || 1200) * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      const data = canvas.toDataURL("image/webp", 0.9);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${canvas.width} ${canvas.height}"><image href="${data}" width="${canvas.width}" height="${canvas.height}"/></svg>`;
      updateLayer(id, (l) => {
        // mantém o lugar e cabe na caixa da camada original, sem distorcer
        const k = Math.min(l.w / canvas.width, l.h / canvas.height);
        const w = canvas.width * k;
        const h = canvas.height * k;
        return { type: "image", svg, recolor: {}, colors: [], texts: [], x: l.x + (l.w - w) / 2, y: l.y + (l.h - h) / 2, w, h };
      });
      setAssistant({ text: "", proposal: null, error: "" });
    } catch (error) {
      setAssistant((a) => ({ ...a, error: error.message }));
    }
  }

  /* ---------- assistente ---------- */
  function ask(event) {
    event?.preventDefault();
    const result = interpret(assistant.text, doc, selectedId);
    if (result.error) return setAssistant((a) => ({ ...a, proposal: null, error: result.error }));
    if (result.replaceImage) {
      replaceTarget.current = result.replaceImage;
      setSelectedId(result.replaceImage);
      replaceInput.current?.click();
      return setAssistant((a) => ({ ...a, proposal: null, error: "", info: result.message }));
    }
    if (result.destructive) {
      setPreview(result.preview(doc));
      return setAssistant((a) => ({ ...a, proposal: result, error: "" }));
    }
    commit(result.apply(doc));
    if (result.targets?.length === 1) setSelectedId(result.targets[0]);
    return setAssistant({ text: "", proposal: null, error: "", info: `Feito: ${result.message} Desfaça com Ctrl+Z se não gostar.` });
  }
  function confirmProposal(ok) {
    const p = assistant.proposal;
    setPreview(null);
    if (ok && p) commit(p.apply(doc));
    setAssistant({ text: ok ? "" : assistant.text, proposal: null, error: "", info: ok ? `Feito: ${p.message.split(".")[0]}.` : "" });
  }

  /* ---------- teclado ---------- */
  useEffect(() => {
    const onKey = (event) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || event.target.isContentEditable) return;
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      } else if (mod && event.key.toLowerCase() === "y") {
        event.preventDefault();
        redo();
      } else if (mod && event.key.toLowerCase() === "d" && selected) {
        event.preventDefault();
        duplicate(selected);
      } else if ((event.key === "Delete" || event.key === "Backspace") && selected && !selected.locked) {
        event.preventDefault();
        setConfirmDelete(selected);
      } else if (selected && !selected.locked && event.key.startsWith("Arrow")) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        const [dx, dy] = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
        updateLayer(selected.id, (l) => ({ x: l.x + dx, y: l.y + dy }));
      } else if (event.key === "Escape") setSelectedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const download = async (kind) => {
    const name = (job.name || "arte").replace(/[^\w-]+/g, "-").toLowerCase();
    const blob = kind === "svg" ? new Blob([exportSvg(doc)], { type: "image/svg+xml" }) : await exportPng(doc);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${name}.${kind}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  if (status.state === "loading") {
    return <div className="studio-loading"><span className="spinner spinner-lg" aria-hidden="true" /> Preparando editor de camadas…</div>;
  }
  if (status.state === "error") {
    return (
      <div className="studio-failed" role="alert">
        <i className="fa-solid fa-circle-xmark" aria-hidden="true" />
        <div>
          <strong>Não deu para abrir as camadas.</strong>
          <p>{status.message}</p>
          <button type="button" className="btn" onClick={() => go("#/studio")}>Voltar</button>
        </div>
      </div>
    );
  }

  const saveLabel = { saved: "Salvo", pending: "Alterações não salvas", saving: "Salvando…", error: `Não salvou: ${save.message}` }[save.state];
  const layersTopFirst = [...doc.layers].reverse();
  const handle = Math.max(doc.width, doc.height) / 90;

  return (
    <div className="layer-editor">
      <div className="le-top">
        <button type="button" className="icon-btn" title="Voltar ao Studio" aria-label="Voltar ao Studio" onClick={() => go("#/studio")}>
          <i className="fa-solid fa-arrow-left" aria-hidden="true" />
        </button>
        <strong className="le-title">{job.name}</strong>
        <span className={`le-save is-${save.state}`} role="status">
          <i className={`fa-solid ${save.state === "saved" ? "fa-cloud" : save.state === "error" ? "fa-triangle-exclamation" : "fa-cloud-arrow-up"}`} aria-hidden="true" /> {saveLabel}
          {save.state === "error" && <button type="button" className="link-btn" onClick={flush}>tentar de novo</button>}
        </span>
        <div className="le-top-actions">
          <button type="button" className="icon-btn" title="Desfazer (Ctrl+Z)" aria-label="Desfazer" disabled={!history.past.length} onClick={undo}><i className="fa-solid fa-rotate-left" aria-hidden="true" /></button>
          <button type="button" className="icon-btn" title="Refazer (Ctrl+Shift+Z)" aria-label="Refazer" disabled={!history.future.length} onClick={redo}><i className="fa-solid fa-rotate-right" aria-hidden="true" /></button>
          <button type="button" className={`btn btn-small${compare ? " is-active" : ""}`} onClick={() => setCompare((c) => !c)}><i className="fa-solid fa-table-columns" aria-hidden="true" /> Comparar</button>
          <button type="button" className="btn btn-small" onClick={() => download("png")}><i className="fa-solid fa-download" aria-hidden="true" /> PNG</button>
          <button type="button" className="btn btn-small" onClick={() => download("svg")}><i className="fa-solid fa-download" aria-hidden="true" /> SVG</button>
          <button type="button" className="btn btn-primary btn-small" onClick={() => setApplyOpen(true)}><i className="fa-solid fa-shirt" aria-hidden="true" /> Aplicar no uniforme 3D</button>
        </div>
      </div>

      {(status.warnings?.length > 0 || status.confidence === "baixa") && (
        <div className={`le-warning${status.confidence === "baixa" ? " is-low" : ""}`}>
          <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
          <div>
            {status.confidence && <strong>Confiança da reconstrução: {status.confidence}. </strong>}
            {status.warnings.join(" ")} Confira e corrija antes de mandar para a produção.
          </div>
        </div>
      )}

      <form className="le-assistant" onSubmit={ask}>
        <i className="fa-solid fa-wand-magic-sparkles" aria-hidden="true" />
        <input
          value={assistant.text}
          onChange={(e) => setAssistant({ text: e.target.value, proposal: null, error: "" })}
          placeholder="Diga o que mudar: “Troque o número 78 por 80”, “Altere o azul para verde”…"
          aria-label="Comando de edição"
          disabled={Boolean(assistant.proposal)}
        />
        {assistant.proposal ? (
          <>
            <button type="button" className="btn btn-small btn-danger" onClick={() => confirmProposal(true)}>Confirmar</button>
            <button type="button" className="btn btn-small" onClick={() => confirmProposal(false)}>Cancelar</button>
          </>
        ) : (
          <button type="submit" className="btn btn-small btn-primary" disabled={!assistant.text.trim()}>Aplicar</button>
        )}
      </form>
      {(assistant.error || assistant.proposal || assistant.info) && (
        <p className={`le-assistant-msg${assistant.error ? " is-error" : ""}`} role="status">
          {assistant.error || (assistant.proposal ? `Prévia: ${assistant.proposal.message}` : assistant.info)}
        </p>
      )}

      <div className="le-body">
        <aside className="le-layers" aria-label="Camadas">
          <div className="le-panel-head">
            <h3>Camadas</h3>
            <button type="button" className="btn btn-small" onClick={addText}><i className="fa-solid fa-plus" aria-hidden="true" /> Texto</button>
          </div>
          <ul>
            {layersTopFirst.map((layer) => {
              const [typeLabel, icon] = TYPE[layer.type] || TYPE.vector;
              return (
                <li key={layer.id} className={`${layer.id === selectedId ? "is-selected" : ""}${layer.visible ? "" : " is-hidden"}`}>
                  <button type="button" className="le-layer-main" onClick={() => setSelectedId(layer.id)} title={`${typeLabel}: ${layer.name}`}>
                    <LayerThumb layer={layer} />
                    <span className="le-layer-text">
                      <strong>{layer.type === "text" ? layer.text.content || layer.name : layer.name}</strong>
                      <small><i className={`fa-solid ${icon}`} aria-hidden="true" /> {typeLabel}</small>
                    </span>
                  </button>
                  <span className="le-layer-tools">
                    <button type="button" className="icon-btn" aria-label={layer.visible ? "Ocultar" : "Mostrar"} title={layer.visible ? "Ocultar" : "Mostrar"} onClick={() => updateLayer(layer.id, { visible: !layer.visible })}>
                      <i className={`fa-solid ${layer.visible ? "fa-eye" : "fa-eye-slash"}`} aria-hidden="true" />
                    </button>
                    <button type="button" className="icon-btn" aria-label={layer.locked ? "Desbloquear" : "Bloquear"} title={layer.locked ? "Desbloquear" : "Bloquear"} onClick={() => updateLayer(layer.id, { locked: !layer.locked })}>
                      <i className={`fa-solid ${layer.locked ? "fa-lock" : "fa-lock-open"}`} aria-hidden="true" />
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        </aside>

        <div className={`le-stage${compare ? " is-compare" : ""}`}>
          {compare && (
            <figure className="le-original">
              {original ? <img src={original} alt="Imagem original" /> : <span className="spinner" aria-hidden="true" />}
              <figcaption>Original</figcaption>
            </figure>
          )}
          <svg
            ref={svgRef}
            className="le-canvas"
            viewBox={`0 0 ${doc.width} ${doc.height}`}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerDown={(e) => {
              if (e.target === svgRef.current || e.target.dataset.bg) setSelectedId(null);
            }}
          >
            <rect data-bg="1" x="0" y="0" width={doc.width} height={doc.height} className="le-checker" />
            {shown.layers.map((layer) => {
              if (!layer.visible) return null;
              const p = pivotOf(layer);
              const transform = layer.rotation ? `rotate(${layer.rotation} ${p.x} ${p.y})` : undefined;
              const common = {
                transform,
                opacity: layer.opacity ?? 1,
                className: `le-layer${layer.locked ? " is-locked" : ""}`,
                onPointerDown: (e) => (layer.locked ? setSelectedId(layer.id) : startDrag(e, layer, "move")),
              };
              if (layer.type === "text") {
                const t = layer.text;
                return (
                  <text
                    key={layer.id}
                    {...common}
                    ref={(el) => (textRefs.current[layer.id] = el)}
                    x={layer.x}
                    y={layer.y}
                    fontFamily={`"${t.font}"`}
                    fontSize={t.size}
                    fontWeight={t.weight}
                    fontStyle={t.italic ? "italic" : "normal"}
                    fill={t.fill}
                    textAnchor={t.align}
                    letterSpacing={t.spacing || 0}
                    style={{ font: fontCss(t), whiteSpace: "pre" }}
                  >
                    {t.content}
                  </text>
                );
              }
              return <image key={layer.id} {...common} href={layerUrl(layer)} x={layer.x} y={layer.y} width={layer.w} height={layer.h} preserveAspectRatio="none" />;
            })}
            {selected && selected.visible && !preview && (() => {
              const b = boxOf(selected);
              const p = pivotOf(selected);
              return (
                <g transform={selected.rotation ? `rotate(${selected.rotation} ${p.x} ${p.y})` : undefined} className="le-selection">
                  <rect x={b.x} y={b.y} width={b.w} height={b.h} vectorEffect="non-scaling-stroke" />
                  {!selected.locked && (
                    <>
                      <line x1={b.x + b.w / 2} y1={b.y} x2={b.x + b.w / 2} y2={b.y - handle * 3} vectorEffect="non-scaling-stroke" />
                      <circle className="le-handle is-rotate" cx={b.x + b.w / 2} cy={b.y - handle * 3} r={handle} onPointerDown={(e) => startDrag(e, selected, "rotate")} />
                      <rect className="le-handle is-scale" x={b.x + b.w - handle} y={b.y + b.h - handle} width={handle * 2} height={handle * 2} onPointerDown={(e) => startDrag(e, selected, "scale")} />
                    </>
                  )}
                </g>
              );
            })()}
          </svg>
        </div>

        <aside className="le-props" aria-label="Propriedades">
          {selected ? (
            <Properties
              key={selected.id}
              layer={selected}
              doc={doc}
              update={(patch) => updateLayer(selected.id, patch)}
              updateText={(patch) => updateText(selected.id, patch)}
              onDuplicate={() => duplicate(selected)}
              onDelete={() => setConfirmDelete(selected)}
              onMove={(dir) => move(selected, dir)}
              onReplace={() => {
                replaceTarget.current = selected.id;
                replaceInput.current?.click();
              }}
            />
          ) : (
            <div className="le-props-empty">
              <i className="fa-solid fa-arrow-pointer" aria-hidden="true" />
              <p>Clique numa camada para editar. Arraste para mover, use a alça do canto para o tamanho e a de cima para girar.</p>
              <p className="studio-hint">Atalhos: Ctrl+Z desfaz, Ctrl+Shift+Z refaz, Ctrl+D duplica, setas movem, Delete exclui.</p>
            </div>
          )}
        </aside>
      </div>

      <input ref={replaceInput} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={(e) => { replaceImage(e.target.files[0]); e.target.value = ""; }} />

      {confirmDelete && (
        <Modal
          title="Excluir camada?"
          onClose={() => setConfirmDelete(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setConfirmDelete(null)}>Cancelar</button>
              <button type="button" className="btn btn-danger" data-autofocus onClick={() => remove(confirmDelete)}>Excluir</button>
            </>
          }
        >
          <p>A camada <strong>{confirmDelete.type === "text" ? `“${confirmDelete.text.content}”` : confirmDelete.name}</strong> sai da arte. Dá para desfazer com Ctrl+Z.</p>
        </Modal>
      )}
      {applyOpen && <ApplyDialog doc={doc} onClose={() => setApplyOpen(false)} onApply={async (part, transparent) => {
        await flush();
        const blob = await exportPng(doc, { maxSide: 3000, transparentBackground: transparent });
        const file = new File([blob], `${(job.name || "arte").replace(/[^\w-]+/g, "-")}-studio.png`, { type: "image/png" });
        onApply(file, part);
      }} />}
    </div>
  );
}

function Num({ label, value, onChange, step = 1, min, max, suffix }) {
  const [text, setText] = useState(String(round(value)));
  useEffect(() => setText(String(round(value))), [value]);
  return (
    <label className="field le-num">
      <span>{label}</span>
      <input
        type="number"
        value={text}
        step={step}
        min={min}
        max={max}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const n = Number(text);
          if (Number.isFinite(n)) onChange(n);
          else setText(String(round(value)));
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      {suffix && <em>{suffix}</em>}
    </label>
  );
}

function Properties({ layer, doc, update, updateText, onDuplicate, onDelete, onMove, onReplace }) {
  const [name, setName] = useState(layer.name);
  const [content, setContent] = useState(layer.text?.content || "");
  useEffect(() => setContent(layer.text?.content || ""), [layer.text?.content]);
  const index = doc.layers.findIndex((l) => l.id === layer.id);
  const t = layer.text;
  return (
    <div className="le-props-body">
      <label className="field">
        <span>Nome da camada</span>
        <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== layer.name && update({ name: name.trim().slice(0, 60) })} />
      </label>
      {t && (
        <>
          <label className="field">
            <span>Texto</span>
            <input value={content} onChange={(e) => setContent(e.target.value)} onBlur={() => content !== t.content && updateText({ content })} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
          </label>
          <label className="field">
            <span>Fonte</span>
            <select value={t.font} onChange={(e) => updateText({ font: e.target.value })}>
              {FONTS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
            {t.originalFont && <small className="studio-hint">A IA indicou: {t.originalFont}. Escolha a mais parecida.</small>}
          </label>
          <div className="le-row">
            <Num label="Tamanho" value={t.size} min={1} onChange={(v) => updateText({ size: Math.max(1, v) })} />
            <label className="field le-num">
              <span>Peso</span>
              <select value={t.weight} onChange={(e) => updateText({ weight: Number(e.target.value) })}>
                {[300, 400, 500, 600, 700, 800, 900].map((w) => <option key={w} value={w}>{w}</option>)}
              </select>
            </label>
          </div>
          <div className="le-row">
            <label className="field le-color">
              <span>Cor</span>
              <input type="color" value={t.fill} onChange={(e) => updateText({ fill: e.target.value })} />
            </label>
            <Num label="Espaçamento" value={t.spacing || 0} onChange={(v) => updateText({ spacing: v })} />
          </div>
          <div className="segmented le-align" role="radiogroup" aria-label="Alinhamento">
            {[["start", "fa-align-left", "Esquerda"], ["middle", "fa-align-center", "Centro"], ["end", "fa-align-right", "Direita"]].map(([id, icon, label]) => (
              <button key={id} type="button" role="radio" aria-checked={t.align === id} aria-label={label} title={label} className={t.align === id ? "is-active" : ""} onClick={() => updateText({ align: id })}>
                <i className={`fa-solid ${icon}`} aria-hidden="true" />
              </button>
            ))}
            <button type="button" aria-pressed={t.italic} title="Itálico" aria-label="Itálico" className={t.italic ? "is-active" : ""} onClick={() => updateText({ italic: !t.italic })}>
              <i className="fa-solid fa-italic" aria-hidden="true" />
            </button>
          </div>
        </>
      )}
      {!t && layer.colors?.length > 0 && (
        <div className="field">
          <span>Cores da camada</span>
          <div className="le-swatches">
            {layer.colors.map((c) => (
              <label key={c} className="le-swatch" title={`Trocar ${c}`}>
                <input type="color" value={(layer.recolor || {})[c] || c} onChange={(e) => update((l) => ({ recolor: { ...(l.recolor || {}), [c]: e.target.value } }))} />
              </label>
            ))}
          </div>
          {Object.keys(layer.recolor || {}).length > 0 && <button type="button" className="link-btn" onClick={() => update({ recolor: {} })}>Voltar às cores originais</button>}
        </div>
      )}
      <div className="le-row">
        <Num label="X" value={layer.x} onChange={(v) => update({ x: v })} />
        <Num label="Y" value={layer.y} onChange={(v) => update({ y: v })} />
      </div>
      {!t && (
        <div className="le-row">
          <Num label="Largura" value={layer.w} min={1} onChange={(v) => update((l) => ({ w: Math.max(1, v), h: Math.max(1, l.h * (Math.max(1, v) / l.w)) }))} />
          <Num label="Altura" value={layer.h} min={1} onChange={(v) => update((l) => ({ h: Math.max(1, v), w: Math.max(1, l.w * (Math.max(1, v) / l.h)) }))} />
        </div>
      )}
      <div className="le-row">
        <Num label="Giro" value={layer.rotation || 0} suffix="°" onChange={(v) => update({ rotation: Math.round(v) % 360 })} />
        <Num label="Opacidade" value={Math.round((layer.opacity ?? 1) * 100)} min={0} max={100} suffix="%" onChange={(v) => update({ opacity: Math.min(1, Math.max(0, v / 100)) })} />
      </div>
      <div className="le-prop-actions">
        <button type="button" className="btn btn-small" onClick={() => onMove(1)} disabled={index === doc.layers.length - 1}><i className="fa-solid fa-arrow-up" aria-hidden="true" /> Subir</button>
        <button type="button" className="btn btn-small" onClick={() => onMove(-1)} disabled={index === 0}><i className="fa-solid fa-arrow-down" aria-hidden="true" /> Descer</button>
        <button type="button" className="btn btn-small" onClick={onDuplicate}><i className="fa-regular fa-clone" aria-hidden="true" /> Duplicar</button>
        {!t && <button type="button" className="btn btn-small" onClick={onReplace}><i className="fa-solid fa-arrow-right-arrow-left" aria-hidden="true" /> Trocar imagem</button>}
        <button type="button" className="btn btn-small btn-danger" onClick={onDelete} disabled={layer.locked}><i className="fa-solid fa-trash" aria-hidden="true" /> Excluir</button>
      </div>
    </div>
  );
}

function ApplyDialog({ doc, onClose, onApply }) {
  const [part, setPart] = useState("Frente");
  const [transparent, setTransparent] = useState(false);
  const [state, setState] = useState({ status: "idle" });
  const hasBg = useMemo(() => doc.layers.some((l) => l.type === "background" && l.visible), [doc]);
  async function go() {
    setState({ status: "working" });
    try {
      await onApply(part, transparent);
    } catch (error) {
      setState({ status: "error", message: error.message });
    }
  }
  return (
    <Modal
      title="Aplicar no uniforme 3D"
      onClose={onClose}
      busy={state.status === "working"}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button type="button" className="btn btn-primary" data-autofocus onClick={go} disabled={state.status === "working"}>
            {state.status === "working" ? <span className="spinner" aria-hidden="true" /> : <i className="fa-solid fa-shirt" aria-hidden="true" />} Aplicar e abrir o editor 3D
          </button>
        </>
      }
    >
      <p>A composição vai para o editor 3D como a arte da parte escolhida. Lá você ajusta tamanho e posição, confere frente, costas e laterais e envia para aprovação. As camadas continuam salvas aqui para mudar depois.</p>
      <div className="segmented" role="radiogroup" aria-label="Parte do uniforme">
        {Object.entries(PART_LABELS).map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={part === id} className={part === id ? "is-active" : ""} onClick={() => setPart(id)}>{label}</button>
        ))}
      </div>
      {hasBg && (
        <label className="le-check">
          <input type="checkbox" checked={transparent} onChange={(e) => setTransparent(e.target.checked)} />
          Sem a camada de fundo (a cor da camisa aparece por trás)
        </label>
      )}
      {state.status === "error" && <p className="studio-error">{state.message}</p>}
    </Modal>
  );
}
