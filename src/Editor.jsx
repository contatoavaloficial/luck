import { useEffect, useMemo, useRef, useState } from "react";
import { backdropThumb } from "./scene/backdrop.js";
import BrandMark from "./Brand.jsx";
import { loadArtFile } from "./artFiles.js";
import { TEXT_FONTS, renderTextArt } from "./textArt.js";
import Modal from "./Modal.jsx";
import { addToLibrary, itemAsFile, listLibrary, loadLibraryFont, notInstalled, publicUrl, useLibraryItem } from "./library.js";
import Production from "./production/Production.jsx";
import AdminNav from "./AdminNav.jsx";
import Tour, { tourSteps } from "./onboarding/Tour.jsx";
import { setTourResult, emit, hasSupport, openHelp, useGuide } from "./onboarding/onboarding.js";
import { versionLabel } from "./orders.js";
import { clientMessage, preferencesOf, useShop } from "./shop.js";
import {
  ACCEPTED_LABEL,
  ACCEPTED_TYPES,
  BG_SWATCHES,
  CAMERAS,
  COLOR_PARTS,
  COLOR_PRESETS,
  COMPANY,
  DEFAULT_SCENE,
  ENVIRONMENTS,
  GENDERS,
  LIGHTING_PRESETS,
  MIN_GOOD_RESOLUTION,
  PART_CAMERA,
  PART_LABELS,
  STYLES,
  previewUrl,
  resolveScene,
} from "./config.js";

/** "hoje 18:42", "ontem 09:10", "12/12 14:00" */
function savedLabel(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  const time = date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  if (date.toDateString() === today.toDateString()) return `hoje às ${time}`;
  if (date.toDateString() === yesterday.toDateString()) return `ontem às ${time}`;
  return `${date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${time}`;
}

/** Indicador do salvamento automático (neste aparelho). */
function AutosaveBadge({ status }) {
  if (!status || status.state === "idle") return null;
  const info = {
    pending: { icon: "fa-circle", text: "Alterações", title: "Salvando em instantes" },
    saving: { icon: "fa-arrows-rotate fa-spin", text: "Salvando…", title: "Salvando neste aparelho" },
    saved: {
      icon: "fa-circle-check",
      text: "Salvo",
      title: `Salvo neste aparelho às ${status.at?.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}. Para o cliente ver, envie para aprovação.`,
    },
    error: { icon: "fa-triangle-exclamation", text: "Não salvou", title: "Não foi possível salvar neste aparelho (memória cheia ou navegação anônima)." },
  }[status.state];
  if (!info) return null;
  return (
    <span className={`autosave autosave-${status.state}`} title={info.title} role="status">
      <i className={`fa-solid ${info.icon}`} aria-hidden="true" />
      <span>{info.text}</span>
    </span>
  );
}

const TABS = [
  { id: "modelo", label: "Modelo", icon: "fa-shirt" },
  { id: "artes", label: "Artes", icon: "fa-image" },
  { id: "cores", label: "Cores", icon: "fa-palette" },
  { id: "visual", label: "Visualização", short: "Visual", icon: "fa-eye" },
  { id: "producao", label: "Produção", icon: "fa-ruler-combined" },
  { id: "enviar", label: "Enviar", icon: "fa-paper-plane" },
];

function Section({ title, hint, children }) {
  return (
    <section className="section">
      <header className="section-head">
        <h3>{title}</h3>
        {hint && <p>{hint}</p>}
      </header>
      {children}
    </section>
  );
}

function Slider({ id, label, value, min, max, step = 0.01, disabled, onChange }) {
  return (
    <div className="slider">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(parseFloat(event.target.value))}
      />
    </div>
  );
}

/* --------------------------------- MODELO --------------------------------- */

function ModelSection({ design, actions }) {
  return (
    <>
      <Section title="Público">
        <div className="segmented" role="group" aria-label="Gênero">
          {GENDERS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={design.gender === id}
              className={design.gender === id ? "is-active" : ""}
              onClick={() => actions.updateDesign({ gender: id })}
            >
              {label}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Tipo de camisa" hint="As artes e cores são mantidas ao trocar de modelo.">
        <div className="model-grid">
          {STYLES.map(({ id, label, hint }) => (
            <button
              key={id}
              type="button"
              aria-pressed={design.style === id}
              className={`model-card${design.style === id ? " is-active" : ""}`}
              onClick={() => actions.updateDesign({ style: id })}
            >
              <span className="model-thumb">
                <img
                  src={previewUrl(design.gender, id)}
                  alt=""
                  loading="lazy"
                  onError={(event) => {
                    event.currentTarget.style.visibility = "hidden";
                  }}
                />
              </span>
              <span className="model-name">{label}</span>
              <span className="model-hint">{hint}</span>
            </button>
          ))}
        </div>
      </Section>
    </>
  );
}

/* ---------------------------------- ARTES ---------------------------------- */

/** A arte aplicada como arquivo PNG/JPG/WEBP (SVG vira PNG), para guardar na biblioteca. */
async function artFileOf(art) {
  const name = (art.fileName || "arte").replace(/\.[^.]+$/, "");
  if (art.file && ["image/png", "image/jpeg", "image/webp"].includes(art.file.type)) return art.file;
  const img = art.img;
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  canvas.getContext("2d").drawImage(img, 0, 0);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Não foi possível preparar a arte.");
  return new File([blob], `${name}.png`, { type: "image/png" });
}

/** Soma um giro e mantém o ângulo entre -180° e 180°. */
const turn = (rot, delta) => ((((Number(rot) || 0) + delta + 180) % 360) + 360) % 360 - 180;

/** Formulário de texto: vira uma arte PNG com a proporção da peça. */
function TextArtForm({ id, aspect, onCreate, onCancel }) {
  const [text, setText] = useState("");
  const [fontId, setFontId] = useState(TEXT_FONTS[0].id);
  const [bold, setBold] = useState(true);
  const [color, setColor] = useState("#ffffff");
  const [outline, setOutline] = useState(false);
  const [outlineColor, setOutlineColor] = useState("#000000");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [libraryFonts, setLibraryFonts] = useState([]);

  // fontes enviadas para a Biblioteca da gráfica também aparecem aqui
  useEffect(() => {
    let active = true;
    listLibrary()
      .then((items) => active && setLibraryFonts((items || []).filter((item) => item.kind === "fonte")))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function create(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const libraryFont = libraryFonts.find((item) => `lib-${item.id}` === fontId);
      const family = libraryFont ? await loadLibraryFont(libraryFont) : "";
      if (libraryFont) useLibraryItem(libraryFont.id);
      const file = await renderTextArt({ text, fontId, family, bold, color, outline: outline ? outlineColor : "", aspect });
      await onCreate(file);
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="text-art" onSubmit={create}>
      <label htmlFor={`${id}-text`}>Texto</label>
      <textarea
        id={`${id}-text`}
        rows={2}
        maxLength={120}
        value={text}
        placeholder="Ex.: Time 2026"
        onChange={(event) => setText(event.target.value)}
        autoFocus
      />
      <div className="text-art-row">
        <label htmlFor={`${id}-font`}>Fonte</label>
        <select id={`${id}-font`} value={fontId} onChange={(event) => setFontId(event.target.value)}>
          {TEXT_FONTS.map((font) => (
            <option key={font.id} value={font.id}>
              {font.label}
            </option>
          ))}
          {libraryFonts.length > 0 && (
            <optgroup label="Biblioteca da gráfica">
              {libraryFonts.map((font) => (
                <option key={font.id} value={`lib-${font.id}`}>
                  {font.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </div>
      <div className="text-art-row">
        <label htmlFor={`${id}-color`}>Cor</label>
        <input id={`${id}-color`} type="color" value={color} onChange={(event) => setColor(event.target.value)} />
        <label className="text-art-check">
          <input type="checkbox" checked={bold} onChange={(event) => setBold(event.target.checked)} /> Negrito
        </label>
        <label className="text-art-check">
          <input type="checkbox" checked={outline} onChange={(event) => setOutline(event.target.checked)} /> Contorno
        </label>
        {outline && (
          <input
            type="color"
            aria-label="Cor do contorno"
            value={outlineColor}
            onChange={(event) => setOutlineColor(event.target.value)}
          />
        )}
      </div>
      {error && <p className="notice notice-error">{error}</p>}
      <div className="btn-row">
        <button type="submit" className="btn btn-primary" disabled={busy || !text.trim()}>
          {busy ? <span className="spinner" aria-hidden="true" /> : <i className="fa-solid fa-font" aria-hidden="true" />} Criar arte
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancelar
        </button>
      </div>
      <p className="muted">O texto vira uma imagem da peça. Depois de aplicar, ajuste tamanho, posição e giro.</p>
    </form>
  );
}

/** Escolhe uma imagem da Biblioteca da gráfica para a parte (entra como prévia, igual a um envio). */
function LibraryPicker({ label, onPick, onClose }) {
  const [state, setState] = useState({ status: "loading", items: [] });
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    listLibrary()
      .then((items) => active && setState({ status: "ready", items: (items || []).filter((item) => item.kind !== "fonte") }))
      .catch((problem) =>
        active && setState({ status: notInstalled(problem) ? "missing" : "error", message: problem.message, items: [] }),
      );
    return () => {
      active = false;
    };
  }, []);

  const plainText = (text) => String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const words = plainText(search).split(/\s+/).filter(Boolean);
  const visible = state.items.filter((item) => {
    const text = plainText(`${item.name} ${(item.tags || []).join(" ")} ${item.kind}`);
    return words.every((word) => text.includes(word));
  });

  async function pick(item) {
    setBusy(item.id);
    setError("");
    try {
      const file = await itemAsFile(item);
      useLibraryItem(item.id);
      await onPick(file);
    } catch (problem) {
      setError(problem.message);
      setBusy("");
    }
  }

  return (
    <Modal title={`Biblioteca: arte para ${label}`} onClose={onClose} wide busy={Boolean(busy)}>
      {state.status === "missing" ? (
        <p className="muted">A biblioteca precisa da atualização do banco de dados (seção 15 do supabase/setup.sql).</p>
      ) : state.status === "error" ? (
        <p className="notice notice-error">Não foi possível abrir a biblioteca: {state.message}</p>
      ) : (
        <>
          <div className="search-field">
            <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
            <input
              type="search"
              placeholder="Pesquisar por nome ou etiqueta"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Pesquisar na biblioteca"
              data-autofocus
            />
          </div>
          {state.status === "loading" ? (
            <p className="muted">
              <span className="spinner" aria-hidden="true" /> Carregando…
            </p>
          ) : visible.length === 0 ? (
            <p className="muted">
              {state.items.length ? "Nada encontrado." : "A biblioteca ainda está vazia. Envie logos e artes na área Biblioteca."}
            </p>
          ) : (
            <ul className="lib-pick">
              {visible.map((item) => (
                <li key={item.id}>
                  <button type="button" className="lib-pick-item" disabled={Boolean(busy)} onClick={() => pick(item)}>
                    <span className="lib-pick-thumb">
                      {busy === item.id ? <span className="spinner" aria-hidden="true" /> : <img src={publicUrl(item.file)} alt="" loading="lazy" />}
                    </span>
                    <span className="lib-pick-name">{item.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {error && <p className="notice notice-error">{error}</p>}
        </>
      )}
    </Modal>
  );
}

function ArtCard({ part, art, aspect, selected, onSelect, actions, otherParts = [], arts = {} }) {
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const shopId = useShop()?.shop?.id;
  const [pending, setPending] = useState(null);
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [flash, setFlash] = useState(false);
  const inputId = `art-${part.replace(/\W+/g, "-")}`;
  const label = PART_LABELS[part] || part;
  const locked = Boolean(art?.locked);

  useEffect(() => {
    if (!flash) return undefined;
    const timer = setTimeout(() => setFlash(false), 1800);
    return () => clearTimeout(timer);
  }, [flash]);

  async function handleFile(file) {
    if (!file) return;
    if (locked) {
      setError(`A arte de ${label} está travada. Destrave para trocar.`);
      return;
    }
    setError("");
    setPending(null);
    setBusy(true);
    try {
      setPending(await loadArtFile(file));
      onSelect();
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  function apply() {
    actions.setArt(part, pending);
    setPending(null);
    setFlash(true);
  }

  const shown = pending || art;
  let status = "Sem arte";
  let statusClass = "";
  if (busy) status = "Lendo arquivo…";
  else if (error) [status, statusClass] = [error, "is-error"];
  else if (pending) [status, statusClass] = ["Prévia — confirme para aplicar", "is-pending"];
  else if (flash) [status, statusClass] = ["Arte aplicada", "is-success"];
  else if (art) [status, statusClass] = [art.fileName || "Arte aplicada", "is-ok"];
  const toggleLock = () => {
    actions.adjustArt(part, { locked: !locked });
    actions.notify?.(locked ? `Arte de ${label} destravada.` : `Arte de ${label} travada: tamanho, posição e troca ficam bloqueados.`);
  };

  return (
    <article
      className={`art-card${selected ? " is-selected" : ""}${locked ? " is-locked" : ""}${dragging ? " is-dragging" : ""}${
        flash ? " is-flash" : ""
      }`}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        handleFile(event.dataTransfer.files[0]);
      }}
    >
      <div className="art-row">
        <button
          type="button"
          className="art-main"
          aria-pressed={selected}
          onClick={onSelect}
          title={`Ver ${label}`}
        >
          <span className={`art-thumb${shown ? " has-art" : ""}`}>
            {busy ? (
              <span className="spinner" aria-hidden="true" />
            ) : shown ? (
              <img src={shown.src} alt="" />
            ) : (
              <i className="fa-regular fa-image" aria-hidden="true" />
            )}
          </span>
          <span className="art-text">
            <strong>
              {label}
              {locked && <i className="fa-solid fa-lock art-lock-badge" title="Arte travada" aria-label="(travada)" />}
            </strong>
            <span className={`art-status ${statusClass}`}>{status}</span>
          </span>
        </button>
        <div className="art-actions">
          <input
            id={inputId}
            className="visually-hidden"
            type="file"
            accept={ACCEPTED_TYPES.join(",")}
            onChange={(event) => {
              handleFile(event.target.files[0]);
              event.target.value = "";
            }}
          />
          {locked ? (
            <button type="button" className="icon-btn" disabled title={`Substituir arte de ${label}`} aria-label={`Substituir arte de ${label}`}>
              <i className="fa-solid fa-arrows-rotate" aria-hidden="true" />
            </button>
          ) : (
            <label
              className="icon-btn"
              htmlFor={inputId}
              title={art ? `Substituir arte de ${label}` : `Enviar arte para ${label}`}
              aria-label={art ? `Substituir arte de ${label}` : `Enviar arte para ${label}`}
            >
              <i className={`fa-solid ${art ? "fa-arrows-rotate" : "fa-upload"}`} aria-hidden="true" />
            </label>
          )}
          <button
            type="button"
            className={`icon-btn${writing ? " is-active" : ""}`}
            disabled={locked}
            title={`Escrever texto em ${label}`}
            aria-label={`Escrever texto em ${label}`}
            aria-expanded={writing}
            onClick={() => {
              setWriting((open) => !open);
              onSelect();
            }}
          >
            <i className="fa-solid fa-font" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn"
            disabled={locked}
            title={`Escolher da biblioteca para ${label}`}
            aria-label={`Escolher da biblioteca para ${label}`}
            onClick={() => {
              setPicking(true);
              onSelect();
            }}
          >
            <i className="fa-solid fa-photo-film" aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`icon-btn${locked ? " is-active" : ""}`}
            disabled={!art}
            aria-pressed={locked}
            title={locked ? `Destravar arte de ${label}` : `Travar arte de ${label}`}
            aria-label={locked ? `Destravar arte de ${label}` : `Travar arte de ${label}`}
            onClick={toggleLock}
          >
            <i className={`fa-solid ${locked ? "fa-lock" : "fa-lock-open"}`} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-danger"
            disabled={!art || locked}
            title={`Remover arte de ${label}`}
            aria-label={`Remover arte de ${label}`}
            onClick={() => actions.setArt(part, null)}
          >
            <i className="fa-solid fa-trash" aria-hidden="true" />
          </button>
        </div>
      </div>

      {picking && (
        <LibraryPicker
          label={label}
          onClose={() => setPicking(false)}
          onPick={async (file) => {
            await handleFile(file);
            setPicking(false);
          }}
        />
      )}

      {writing && !pending && (
        <TextArtForm
          id={`${inputId}-texto`}
          aspect={aspect}
          onCancel={() => setWriting(false)}
          onCreate={async (file) => {
            await handleFile(file);
            setWriting(false);
          }}
        />
      )}

      {pending && (
        <div className="art-preview">
          <img src={pending.src} alt={`Prévia da arte para ${label}`} />
          <p className="art-meta">
            {pending.width} × {pending.height} px
          </p>
          {pending.lowRes && (
            <p className="notice notice-warn">
              <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
              Resolução baixa: pode ficar borrada. O ideal é pelo menos {MIN_GOOD_RESOLUTION} px
              no lado maior.
            </p>
          )}
          <div className="btn-row">
            <button type="button" className="btn btn-primary" onClick={apply}>
              <i className="fa-solid fa-check" aria-hidden="true" /> Aplicar
            </button>
            <button type="button" className="btn" onClick={() => setPending(null)}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {!pending && art && selected && (
        <div className="art-adjust">
          {art.lowRes && (
            <p className="notice notice-warn">
              <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
              Arte em baixa resolução ({art.width} × {art.height} px).
            </p>
          )}
          <Slider
            id={`${inputId}-zoom`}
            disabled={locked}
            label="Tamanho"
            min={0.5}
            max={3}
            value={art.zoom}
            onChange={(zoom) => actions.adjustArt(part, { zoom })}
          />
          <Slider
            id={`${inputId}-ox`}
            disabled={locked}
            label="Horizontal"
            min={-0.5}
            max={0.5}
            value={art.ox}
            onChange={(ox) => actions.adjustArt(part, { ox })}
          />
          <Slider
            id={`${inputId}-oy`}
            disabled={locked}
            label="Vertical"
            min={-0.5}
            max={0.5}
            value={art.oy}
            onChange={(oy) => actions.adjustArt(part, { oy })}
          />
          <Slider
            id={`${inputId}-rot`}
            disabled={locked}
            label={`Girar (${Math.round(art.rot || 0)}°)`}
            min={-180}
            max={180}
            step={1}
            value={art.rot || 0}
            onChange={(rot) => actions.adjustArt(part, { rot })}
          />
          {locked && (
            <p className="notice art-locked-note">
              <i className="fa-solid fa-lock" aria-hidden="true" />
              Arte travada. Use o cadeado acima para mexer de novo.
            </p>
          )}
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-small"
              disabled={locked}
              title="Girar 90° para a esquerda"
              onClick={() => actions.adjustArt(part, { rot: turn(art.rot, -90) })}
            >
              <i className="fa-solid fa-rotate-left" aria-hidden="true" /> 90°
            </button>
            <button
              type="button"
              className="btn btn-small"
              disabled={locked}
              title="Girar 90° para a direita"
              onClick={() => actions.adjustArt(part, { rot: turn(art.rot, 90) })}
            >
              <i className="fa-solid fa-rotate-right" aria-hidden="true" /> 90°
            </button>
            <button
              type="button"
              className="btn btn-small"
              disabled={locked}
              onClick={() => actions.adjustArt(part, { zoom: 1, ox: 0, oy: 0, rot: 0 })}
            >
              Restaurar posição
            </button>
          </div>
          {otherParts.length > 0 && (
            <div className="art-copy" role="group" aria-label={`Duplicar arte de ${label}`}>
              <span className="art-copy-label">
                <i className="fa-regular fa-clone" aria-hidden="true" /> Duplicar em
              </span>
              {otherParts.map((other) => {
                const otherLabel = PART_LABELS[other] || other;
                const blocked = Boolean(arts[other]?.locked);
                return (
                  <button
                    key={other}
                    type="button"
                    className="btn btn-small"
                    disabled={blocked}
                    title={
                      blocked
                        ? `${otherLabel} está travada`
                        : arts[other]
                          ? `Copiar para ${otherLabel} (substitui a arte de lá; Ctrl+Z desfaz)`
                          : `Copiar para ${otherLabel} com o mesmo tamanho e posição`
                    }
                    aria-label={`Duplicar arte de ${label} em ${otherLabel}`}
                    onClick={() => actions.copyArt(part, other)}
                  >
                    {otherLabel}
                  </button>
                );
              })}
            </div>
          )}
          {shopId && (
            <button
              type="button"
              className="btn btn-small lib-save"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await addToLibrary({ shopId, file: await artFileOf(art), kind: "arte", name: (art.fileName || label).replace(/\.[^.]+$/, "") });
                  actions.notify?.("Arte guardada na Biblioteca.", "success");
                } catch (problem) {
                  actions.notify?.(notInstalled(problem) ? "A biblioteca ainda não foi instalada no banco de dados." : problem.message, "error");
                } finally {
                  setSaving(false);
                }
              }}
            >
              {saving ? <span className="spinner" aria-hidden="true" /> : <i className="fa-solid fa-bookmark" aria-hidden="true" />} Guardar na biblioteca
            </button>
          )}
        </div>
      )}
    </article>
  );
}

function ArtsSection({ arts, partsInfo, controls, actions }) {
  const [selected, setSelected] = useState("Frente");
  const { parts } = partsInfo;

  function select(part) {
    setSelected(part);
    if (PART_CAMERA[part]) controls.setView(PART_CAMERA[part]);
  }

  return (
    <Section
      title="Artes por parte"
      hint={`Arraste a imagem para o cartão ou use o botão de envio. Formatos: ${ACCEPTED_LABEL}.`}
    >
      {parts.length === 0 ? (
        <p className="muted">Carregando as partes do modelo…</p>
      ) : (
        <div className="art-list">
          {parts.map((part) => (
            <ArtCard
              key={part}
              part={part}
              art={arts[part]}
              aspect={partsInfo.pieces?.find((piece) => piece.kind === "art" && piece.part === part)?.aspect}
              selected={selected === part}
              onSelect={() => select(part)}
              actions={actions}
              arts={arts}
              otherParts={parts.filter((other) => other !== part)}
            />
          ))}
        </div>
      )}
      {parts.length > 0 && parts.length < 4 && (
        <p className="muted">Este modelo não tem mangas: só frente e costas recebem arte.</p>
      )}
      <p className="muted">
        A gola e os acabamentos não recebem arte. A cor deles fica na aba Cores.
      </p>
    </Section>
  );
}

/* ---------------------------------- CORES ---------------------------------- */

const sameColors = (a, b) => COLOR_PARTS.every(({ id }) => a[id].toLowerCase() === b[id].toLowerCase());

function ColorRow({ id, label, value, onChange }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);

  return (
    <div className="color-row">
      <label htmlFor={`color-${id}`}>{label}</label>
      <span className="color-swatch" style={{ background: value }}>
        <input
          id={`color-${id}`}
          type="color"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </span>
      <input
        className="color-hex"
        type="text"
        inputMode="text"
        maxLength={7}
        aria-label={`Código da cor de ${label}`}
        value={text}
        onChange={(event) => {
          const next = event.target.value.trim();
          setText(next);
          if (/^#[\da-f]{6}$/i.test(next)) onChange(next.toLowerCase());
        }}
        onBlur={() => setText(value)}
      />
    </div>
  );
}

function ColorsSection({ design, partsInfo, actions }) {
  const { colors } = design;
  const loaded = partsInfo.parts.length > 0;
  const visible = COLOR_PARTS.filter(({ id }) =>
    id === "trim" ? !loaded || partsInfo.hasTrim : !loaded || partsInfo.parts.includes(id),
  );
  const activePreset = COLOR_PRESETS.find((preset) => sameColors(preset.colors, colors));

  return (
    <>
      <Section title="Combinações prontas" hint="Aplicam todas as partes de uma vez.">
        <div className="preset-grid">
          {COLOR_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              aria-pressed={activePreset?.id === preset.id}
              className={`preset${activePreset?.id === preset.id ? " is-active" : ""}`}
              onClick={() => actions.updateDesign({ colors: { ...preset.colors } })}
            >
              <span className="preset-dots" aria-hidden="true">
                <span style={{ background: preset.colors.Frente }} />
                <span style={{ background: preset.colors["Manga esq."] }} />
                <span style={{ background: preset.colors.trim }} />
              </span>
              {preset.label}
            </button>
          ))}
          <span className={`preset preset-custom${activePreset ? "" : " is-active"}`}>
            <i className="fa-solid fa-sliders" aria-hidden="true" /> Personalizado
          </span>
        </div>
      </Section>
      <Section
        title="Cor de cada parte"
        hint="Onde houver arte, a cor aparece nas áreas que a arte não cobre."
      >
        <div className="color-list">
          {visible.map(({ id, label }) => (
            <ColorRow
              key={id}
              id={id.replace(/\W+/g, "-")}
              label={label}
              value={colors[id]}
              onChange={(value) => actions.updateDesign({ colors: { ...colors, [id]: value } })}
            />
          ))}
        </div>
      </Section>
    </>
  );
}

/* ------------------------------- VISUALIZAÇÃO ------------------------------- */

/** Miniatura de um ambiente (pintada uma vez, na cor padrão dele). */
function useEnvThumbs() {
  return useMemo(() => {
    const thumbs = {};
    ENVIRONMENTS.forEach((env) => {
      if (env.id === "liso") return;
      try {
        thumbs[env.id] = backdropThumb(env.id, { primary: env.primary, secondary: env.secondary });
      } catch {
        thumbs[env.id] = "";
      }
    });
    return thumbs;
  }, []);
}

function ColorField({ id, label, value, isDefault, onChange, onReset }) {
  return (
    <div className="ambient-color">
      <label htmlFor={id}>{label}</label>
      <span className="color-swatch" style={{ background: value }}>
        <input id={id} type="color" value={value} onChange={(event) => onChange(event.target.value)} />
      </span>
      {!isDefault && (
        <button type="button" className="link-btn" onClick={onReset}>
          Padrão
        </button>
      )}
    </div>
  );
}

/** AMBIENTES: cenários 3D atrás da camisa, com luzes que se mexem devagar. */
function AmbientSection({ design, actions }) {
  const thumbs = useEnvThumbs();
  const raw = { ...DEFAULT_SCENE, ...(design.scene || {}) };
  const scene = resolveScene(raw);
  const set = (patch) => actions.updateDesign({ scene: { ...raw, ...patch } });
  const active = scene.env !== "liso";

  return (
    <Section
      title="Ambientes"
      hint="Cenários 3D com luz e profundidade. O cliente vê exatamente o que você escolher."
    >
      <div className="ambient-grid" role="group" aria-label="Ambiente">
        {ENVIRONMENTS.map((env) => (
          <button
            key={env.id}
            type="button"
            aria-pressed={scene.env === env.id}
            className={`ambient-card${scene.env === env.id ? " is-active" : ""}`}
            // Trocar de ambiente volta às cores de luz padrão dele.
            onClick={() => set({ env: env.id, primary: null, secondary: null })}
            title={env.hint}
          >
            <span
              className={`ambient-thumb${env.id === "liso" ? " is-plain" : ""}`}
              style={
                env.id === "liso"
                  ? { background: design.bg.color }
                  : { backgroundImage: thumbs[env.id] ? `url(${thumbs[env.id]})` : undefined }
              }
            >
              <i className="fa-solid fa-shirt" aria-hidden="true" />
            </span>
            <span className="ambient-name">{env.label}</span>
          </button>
        ))}
      </div>

      {active && (
        <div className="ambient-controls">
          <div className="ambient-colors">
            <ColorField
              id="amb-primary"
              label="Luz principal"
              value={scene.primary}
              isDefault={!raw.primary}
              onChange={(primary) => set({ primary })}
              onReset={() => set({ primary: null })}
            />
            <ColorField
              id="amb-secondary"
              label="Luz secundária"
              value={scene.secondary}
              isDefault={!raw.secondary}
              onChange={(secondary) => set({ secondary })}
              onReset={() => set({ secondary: null })}
            />
          </div>
          <Slider
            id="amb-brightness"
            label="Brilho do ambiente"
            min={0.3}
            max={1.6}
            value={scene.brightness}
            onChange={(brightness) => set({ brightness })}
          />
          <Slider
            id="amb-blur"
            label="Desfoque do fundo"
            min={0}
            max={1}
            value={scene.blur}
            onChange={(blur) => set({ blur })}
          />
          <Slider
            id="amb-depth"
            label="Profundidade"
            min={0}
            max={1}
            value={scene.depth}
            onChange={(depth) => set({ depth })}
          />
          <Slider
            id="amb-speed"
            label="Velocidade das animações"
            min={0.2}
            max={2}
            value={scene.speed}
            disabled={!scene.animate}
            onChange={(speed) => set({ speed })}
          />
          <label className="switch">
            <input
              type="checkbox"
              checked={scene.animate}
              onChange={(event) => set({ animate: event.target.checked })}
            />
            <span className="switch-track" aria-hidden="true" />
            <span>Luzes em movimento</span>
          </label>
        </div>
      )}
    </Section>
  );
}

function ViewSection({ design, controls, presenting, onPresent, actions }) {
  const { bg, lighting } = design;
  return (
    <>
      <Section title="Ângulo da câmera">
        <div className="angle-grid">
          {CAMERAS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className={`chip${
                controls.viewActive && !controls.spinning && controls.view === id ? " is-active" : ""
              }`}
              onClick={() => controls.setView(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="btn-row">
          <button
            type="button"
            aria-pressed={controls.spinning}
            className={`btn${controls.spinning ? " is-active" : ""}`}
            onClick={controls.toggleSpin}
          >
            <i className="fa-solid fa-rotate" aria-hidden="true" /> Girar 360°
          </button>
          <button type="button" className="btn" onClick={controls.reset}>
            <i className="fa-solid fa-crosshairs" aria-hidden="true" /> Centralizar
          </button>
        </div>
      </Section>

      <AmbientSection design={design} actions={actions} />

      <Section title="Iluminação">
        <div className="segmented" role="group" aria-label="Tipo de iluminação">
          {LIGHTING_PRESETS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={lighting.preset === id}
              className={lighting.preset === id ? "is-active" : ""}
              onClick={() => actions.updateDesign({ lighting: { ...lighting, preset: id } })}
            >
              {label}
            </button>
          ))}
        </div>
        <Slider
          id="light-intensity"
          label="Intensidade"
          min={0.4}
          max={1.6}
          value={lighting.intensity}
          onChange={(intensity) => actions.updateDesign({ lighting: { ...lighting, intensity } })}
        />
      </Section>

      {(design.scene?.env || "liso") === "liso" && (
      <Section title="Fundo">
        <div className="swatches" role="group" aria-label="Cor do fundo">
          {BG_SWATCHES.map((swatch) => (
            <button
              key={swatch}
              type="button"
              aria-label={`Fundo ${swatch}`}
              aria-pressed={bg.color === swatch}
              className={bg.color === swatch ? "is-active" : ""}
              style={{ background: swatch }}
              onClick={() => actions.updateDesign({ bg: { ...bg, color: swatch } })}
            />
          ))}
          <span className="color-swatch" style={{ background: bg.color }} title="Outra cor">
            <input
              type="color"
              aria-label="Cor de fundo personalizada"
              value={bg.color}
              onChange={(event) => actions.updateDesign({ bg: { ...bg, color: event.target.value } })}
            />
          </span>
        </div>
        <Slider
          id="bg-blur"
          label="Desfoque"
          min={0}
          max={1}
          value={bg.blur}
          onChange={(blur) => actions.updateDesign({ bg: { ...bg, blur } })}
        />
      </Section>
      )}

      <Section title="Apresentação">
        <div className="btn-row">
          <button type="button" className="btn" onClick={onPresent}>
            <i className={`fa-solid ${presenting ? "fa-compress" : "fa-expand"}`} aria-hidden="true" />{" "}
            {presenting ? "Sair da tela cheia" : "Tela cheia"}
          </button>
          <button type="button" className="btn" onClick={actions.download}>
            <i className="fa-solid fa-download" aria-hidden="true" /> Baixar imagem
          </button>
        </div>
      </Section>
    </>
  );
}

/* ---------------------------------- ENVIAR ---------------------------------- */

function SendSection({
  name,
  design,
  arts,
  partsInfo,
  share,
  shareStale,
  openSpinning,
  cloudReady,
  onLogout,
  linked,
  approvalLink,
  approvalStale,
  actions,
}) {
  const shopCtx = useShop();
  const styleLabel = STYLES.find((style) => style.id === design.style)?.label || "";
  const genderLabel = GENDERS.find((gender) => gender.id === design.gender)?.label || "";
  const artCount = Object.keys(arts).filter((part) => partsInfo.parts.includes(part)).length;
  const working = share.status === "working";
  const hasLink = share.status === "done";
  const whatsappText = hasLink
    ? encodeURIComponent(
        `Olá! Segue o mockup 3D${name.trim() ? ` "${name.trim()}"` : ""} para você conferir: ${share.url}`,
      )
    : "";
  const approvalText = linked
    ? encodeURIComponent(
        clientMessage(preferencesOf(shopCtx?.shop).client_message, {
          client: linked.client,
          project: linked.project,
          link: approvalLink,
          shop: shopCtx?.shop?.name,
        }),
      )
    : "";

  return (
    <>
      <Section
        title="Mockup"
        hint={
          actions.openSend
            ? "Ao enviar para aprovação, este nome é sugerido como nome do projeto."
            : "O nome aparece para o cliente no topo da página."
        }
      >
        <div className="field">
          <label htmlFor="mockup-name-panel">Nome do mockup</label>
          <input
            id="mockup-name-panel"
            type="text"
            maxLength={80}
            placeholder="Ex.: Uniforme Time Azul"
            value={name}
            onChange={(event) => actions.rename(event.target.value)}
          />
        </div>
        <ul className="summary">
          <li>
            <i className="fa-solid fa-shirt" aria-hidden="true" />
            {styleLabel}
            {design.style !== "lakers" && ` · ${genderLabel}`}
          </li>
          <li>
            <i className="fa-solid fa-image" aria-hidden="true" />
            {artCount === 0
              ? "Nenhuma arte aplicada"
              : `${artCount} ${artCount === 1 ? "parte com arte" : "partes com arte"}`}
          </li>
        </ul>
        <label className="switch">
          <input
            type="checkbox"
            checked={openSpinning}
            onChange={(event) => actions.setOpenSpinning(event.target.checked)}
          />
          <span className="switch-track" aria-hidden="true" />
          <span>Abrir girando 360° (para ao tocar)</span>
        </label>
      </Section>

      {actions.openSend && (
        <Section
          title="Aprovação do cliente"
          hint="O cliente abre o link, confere o 3D e aprova ou pede alteração no próprio site."
        >
          {linked ? (
            <div className="order-box">
              <div className="order-box-head">
                <strong>{linked.project}</strong>
                <span>
                  {linked.client} · {versionLabel(linked.version)}
                </span>
              </div>
              {approvalStale && (
                <p className="notice notice-warn">
                  <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                  <span>
                    Você alterou o mockup depois do envio. O cliente continua vendo a{" "}
                    {versionLabel(linked.version).toLowerCase()} até você enviar uma nova versão.
                  </span>
                </p>
              )}
              {linked.cancelled && (
                <p className="notice notice-warn">
                  <i className="fa-solid fa-ban" aria-hidden="true" />
                  <span>Este pedido está cancelado. Reabra o pedido no painel para enviar uma nova versão.</span>
                </p>
              )}
              {linked.internalStage && (
                <p className="notice notice-warn">
                  <i className="fa-solid fa-user-check" aria-hidden="true" />
                  <span>
                    {linked.internalStage === "review" ? "Em revisão interna" : "Rascunho"}: o link só abre para o cliente
                    depois de liberado no painel do pedido.
                  </span>
                </p>
              )}
              {linked.revoked && (
                <p className="notice notice-warn">
                  <i className="fa-solid fa-link-slash" aria-hidden="true" />
                  <span>O link deste pedido está revogado. Gere um link novo no painel.</span>
                </p>
              )}
              <input
                type="text"
                readOnly
                value={approvalLink}
                aria-label="Link de aprovação"
                onFocus={(event) => event.target.select()}
              />
              <a
                className="btn btn-whatsapp btn-block"
                href={`https://wa.me/?text=${approvalText}`}
                target="_blank"
                rel="noreferrer"
                onClick={() => actions.logLink("link_sent")}
              >
                <i className="fa-brands fa-whatsapp" aria-hidden="true" /> Enviar ao cliente pelo WhatsApp
              </a>
              <div className="btn-row">
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    actions.copyLink(approvalLink);
                    actions.logLink("link_copied");
                  }}
                >
                  <i className="fa-solid fa-copy" aria-hidden="true" /> Copiar link
                </button>
                {actions.openOrder && (
                  <button type="button" className="btn" onClick={actions.openOrder}>
                    <i className="fa-solid fa-clipboard-check" aria-hidden="true" /> Ver no painel
                  </button>
                )}
              </div>
              <button
                type="button"
                className="btn btn-primary btn-block"
                disabled={Boolean(linked.cancelled)}
                onClick={actions.openSend}
              >
                <i className="fa-solid fa-paper-plane" aria-hidden="true" /> Enviar nova versão
              </button>
              <button type="button" className="btn btn-ghost btn-block" onClick={actions.unlink}>
                Usar este mockup em outro pedido
              </button>
            </div>
          ) : (
            <button type="button" className="btn btn-primary btn-block" onClick={actions.openSend}>
              <i className="fa-solid fa-paper-plane" aria-hidden="true" /> Enviar para aprovação
            </button>
          )}
        </Section>
      )}

      {actions.addToShowcase && (
        <Section title="Vitrine (Showcase)" hint="Coloque este modelo no catálogo público da gráfica, com botão de WhatsApp.">
          <button type="button" className="btn btn-block" onClick={actions.addToShowcase} disabled={actions.showcaseSaving}>
            {actions.showcaseSaving ? <span className="spinner" aria-hidden="true" /> : <i className="fa-solid fa-store" aria-hidden="true" />} Adicionar ao Showcase
          </button>
          <p className="field-hint">A vitrine usa o projeto salvo, sem copiar arquivos. Se o mockup ainda não está salvo, ele é salvo antes.</p>
        </Section>
      )}

      <Section
        title={actions.openSend ? "Link de apresentação" : "Link para o cliente"}
        hint={
          actions.openSend
            ? "Só mostra o 3D, sem aprovação. Serve para uma prévia ou um orçamento."
            : "O cliente só visualiza o 3D: não consegue editar nada."
        }
      >
        {working ? (
          <div className="progress" role="status">
            <div className="progress-label">
              <span className="spinner" aria-hidden="true" />
              Enviando {share.done} de {share.total}…
            </div>
            <div className="progress-track">
              <span style={{ width: `${Math.round((share.done / share.total) * 100)}%` }} />
            </div>
          </div>
        ) : (
          <button
            type="button"
            className={`btn btn-block${actions.openSend ? "" : " btn-primary"}`}
            onClick={actions.publish}
          >
            <i className="fa-solid fa-link" aria-hidden="true" />
            {hasLink ? "Gerar novo link" : actions.openSend ? "Gerar link de apresentação" : "Gerar link do cliente"}
          </button>
        )}

        {share.status === "error" && (
          <p className="notice notice-error" role="alert">
            <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
            {share.message}
          </p>
        )}

        {hasLink && (
          <div className={`link-box${shareStale ? " is-stale" : ""}`}>
            {shareStale && (
              <p className="notice notice-warn">
                <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                Você alterou o mockup depois de gerar este link. Gere um novo link para o cliente
                ver as mudanças.
              </p>
            )}
            <input
              type="text"
              readOnly
              value={share.url}
              aria-label="Link do cliente"
              onFocus={(event) => event.target.select()}
            />
            <a
              className="btn btn-whatsapp btn-block"
              href={`https://wa.me/?text=${whatsappText}`}
              target="_blank"
              rel="noreferrer"
            >
              <i className="fa-brands fa-whatsapp" aria-hidden="true" /> Enviar pelo WhatsApp
            </a>
            <div className="btn-row">
              <button type="button" className="btn" onClick={() => actions.copyLink(share.url)}>
                <i className="fa-solid fa-copy" aria-hidden="true" /> Copiar
              </button>
              <button type="button" className="btn" onClick={() => actions.shareLink(share.url)}>
                <i className="fa-solid fa-share-nodes" aria-hidden="true" /> Compartilhar
              </button>
              <a className="btn" href={share.url} target="_blank" rel="noreferrer">
                <i className="fa-solid fa-arrow-up-right-from-square" aria-hidden="true" /> Abrir
              </a>
            </div>
            {share.withArts ? (
              <p className="notice">
                <i className="fa-solid fa-circle-info" aria-hidden="true" />
                Este link mostra o mockup como está agora, com as artes. Se mudar algo, gere um
                link novo.
              </p>
            ) : (
              <p className="notice notice-warn">
                <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                O armazenamento (Supabase) ainda não está configurado: este link vai sem as artes.
              </p>
            )}
          </div>
        )}

        {!cloudReady && !hasLink && (
          <p className="muted">
            Sem o Supabase configurado, o link leva modelo e cores, mas não as artes.
          </p>
        )}
      </Section>

      {!shopCtx?.shop || hasSupport(shopCtx.shop) ? (
        <Section title="Suporte" hint="Fale direto com a equipe da Aval.">
          <div className="btn-row">
            <a
              className="btn btn-whatsapp"
              href={`https://wa.me/${COMPANY.whatsapp}?text=${encodeURIComponent(
                `Olá! Sou da gráfica ${shopCtx?.shop?.name || ""} (cliente Aval) e preciso de ajuda.`,
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => emit("ajuda_whatsapp", { origem: "editor" })}
            >
              <i className="fa-brands fa-whatsapp" aria-hidden="true" /> WhatsApp da Aval
            </a>
            <a className="btn" href={`mailto:${COMPANY.email}`}>
              <i className="fa-solid fa-envelope" aria-hidden="true" /> E-mail
            </a>
          </div>
        </Section>
      ) : (
        <Section title="Ajuda" hint="Passo a passo de cada ferramenta e o guia ao vivo.">
          <button type="button" className="btn btn-block" onClick={openHelp}>
            <i className="fa-solid fa-circle-question" aria-hidden="true" /> Abrir a central de ajuda
          </button>
        </Section>
      )}

      {onLogout && (
        <Section title="Conta" hint="Ao sair, o mockup que está na tela é descartado.">
          <button type="button" className="btn btn-block" onClick={onLogout}>
            <i className="fa-solid fa-right-from-bracket" aria-hidden="true" /> Sair do editor
          </button>
        </Section>
      )}
    </>
  );
}

/* --------------------------------- EDITOR --------------------------------- */

export default function Editor({
  name,
  design,
  arts,
  partsInfo,
  share,
  shareStale,
  openSpinning,
  cloudReady,
  controls,
  presenting,
  onPresent,
  onLogout,
  go,
  shop,
  active: visible = true,
  linked,
  approvalLink,
  approvalStale,
  actions,
  children,
}) {
  const [tab, setTab] = useState("modelo");
  const [sheetOpen, setSheetOpen] = useState(false);
  const bodyRef = useRef(null);

  function selectTab(id) {
    if (id === tab) {
      setSheetOpen((open) => !open);
    } else {
      setTab(id);
      setSheetOpen(true);
      if (bodyRef.current) bodyRef.current.scrollTop = 0;
    }
  }

  const active = TABS.find((item) => item.id === tab);
  const artCount = Object.keys(arts).length;

  // Guia ao vivo: abre sozinho no primeiro acesso de cada pessoa (com a camisa já carregada)
  // e de novo quando pedido pela Central de ajuda.
  const guide = useGuide();
  const [touring, setTouring] = useState(false);
  const modelReady = partsInfo.parts.length > 0;
  const autoTour = visible && Boolean(shop) && guide.owner && guide.tour === null;
  useEffect(() => {
    if (!autoTour || touring) return undefined;
    // espera a camisa aparecer (ou 5 s, em aparelho lento) para o guia apontar para ela
    const timer = setTimeout(() => {
      setTouring(true);
      emit("guia_iniciado", { origem: "primeiro_acesso" });
    }, modelReady ? 700 : 5000);
    return () => clearTimeout(timer);
  }, [autoTour, touring, modelReady]);
  useEffect(() => {
    const onTour = () => {
      setTouring(true);
      emit("guia_iniciado", { origem: "ajuda" });
    };
    const onTab = (event) => {
      if (!TABS.some((item) => item.id === event.detail)) return;
      setTab(event.detail);
      setSheetOpen(true);
      if (bodyRef.current) bodyRef.current.scrollTop = 0;
    };
    window.addEventListener("aval:tour", onTour);
    window.addEventListener("aval:aba", onTab);
    return () => {
      window.removeEventListener("aval:tour", onTour);
      window.removeEventListener("aval:aba", onTab);
    };
  }, []);
  const steps = useMemo(
    () => tourSteps({ trial: shop?.billing?.status === "trialing", canApprove: Boolean(actions.openSend) }),
    [shop?.billing?.status, actions.openSend],
  );
  const onTourStep = useMemo(
    () => (step) => {
      if (step.tab) {
        setTab(step.tab);
        if (bodyRef.current) bodyRef.current.scrollTop = 0;
      }
      if (step.sheet !== undefined) setSheetOpen(step.sheet);
    },
    [],
  );
  const finishTour = (result, at) => {
    setTouring(false);
    setTourResult(result, { passo: steps[at]?.id, de: steps.length });
  };

  return (
    <>
      <header className="topbar">
        <div className="brand" title={`${COMPANY.name} — ${COMPANY.tagline}`}>
          <BrandMark height={24} />
        </div>
        {go && <AdminNav current="editor" go={go} />}
        <input
          className="project-name"
          type="text"
          maxLength={80}
          aria-label="Nome do mockup"
          placeholder="Nome do mockup"
          value={name}
          onChange={(event) => actions.rename(event.target.value)}
        />
        <div className="history-btns" role="group" aria-label="Histórico">
          <button
            type="button"
            className="icon-btn"
            aria-label="Desfazer (Ctrl+Z)"
            title="Desfazer (Ctrl+Z)"
            disabled={!actions.canUndo}
            onClick={actions.undo}
          >
            <i className="fa-solid fa-rotate-left" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Refazer (Ctrl+Shift+Z)"
            title="Refazer (Ctrl+Shift+Z)"
            disabled={!actions.canRedo}
            onClick={actions.redo}
          >
            <i className="fa-solid fa-rotate-right" aria-hidden="true" />
          </button>
        </div>
        <AutosaveBadge status={actions.autosave} />
        <div className="topbar-actions">
          <button type="button" className="btn btn-ghost topbar-preview" onClick={onPresent} title="Pré-visualizar em tela cheia">
            <i className="fa-solid fa-expand" aria-hidden="true" />
            <span>Pré-visualizar</span>
          </button>
          {actions.addToShowcase && (
            <button type="button" className="btn btn-ghost topbar-showcase" onClick={actions.addToShowcase} disabled={actions.showcaseSaving} title="Adicionar ao Showcase (vitrine da gráfica)">
              {actions.showcaseSaving ? <span className="spinner" aria-hidden="true" /> : <i className="fa-solid fa-store" aria-hidden="true" />}
              <span>Showcase</span>
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={actions.download} title="Baixar imagem">
            <i className="fa-solid fa-download" aria-hidden="true" />
            <span>Baixar</span>
          </button>
          {actions.openSend ? (
            <button
              type="button"
              className="btn btn-primary"
              data-tour="enviar"
              onClick={() => {
                setTab("enviar");
                setSheetOpen(true);
                actions.openSend();
              }}
            >
              <i className="fa-solid fa-paper-plane" aria-hidden="true" />
              <span className="label-long">{linked ? "Enviar nova versão" : "Enviar para aprovação"}</span>
              <span className="label-short">Enviar</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              data-tour="enviar"
              onClick={() => {
                setTab("enviar");
                setSheetOpen(true);
                actions.publish();
              }}
            >
              <i className="fa-solid fa-link" aria-hidden="true" />
              <span>Gerar link</span>
            </button>
          )}
        </div>
      </header>

      {actions.recovery && (
        <div className="recovery-bar" role="status">
          <i className="fa-solid fa-clock-rotate-left" aria-hidden="true" />
          <span>
            <strong>Há um mockup não terminado neste aparelho</strong>
            {` (${[actions.recovery.name, actions.recovery.arts ? `${actions.recovery.arts} ${actions.recovery.arts === 1 ? "arte" : "artes"}` : ""].filter(Boolean).join(", ") || "sem nome"}, salvo ${savedLabel(actions.recovery.savedAt)}).`}
          </span>
          <button type="button" className="btn btn-primary btn-small" onClick={actions.recoverDraft}>
            Recuperar
          </button>
          <button type="button" className="btn btn-ghost btn-small" onClick={actions.discardDraft}>
            Descartar
          </button>
        </div>
      )}
      <main className={`workspace${sheetOpen ? " is-sheet-open" : ""}`}>
        <section className="stage">{children}</section>

        <aside className="panel" aria-label="Configurações do mockup">
          <nav className="tabs" role="tablist" aria-label="Seções">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                className={`tab${tab === item.id ? " is-active" : ""}`}
                onClick={() => selectTab(item.id)}
              >
                <i className={`fa-solid ${item.icon}`} aria-hidden="true" />
                <span>{item.short || item.label}</span>
                {item.id === "artes" && artCount > 0 && <em className="tab-count">{artCount}</em>}
              </button>
            ))}
          </nav>

          <div className="panel-body" ref={bodyRef} role="tabpanel">
            <div className="sheet-head">
              <strong>{active.label}</strong>
              <button
                type="button"
                className="icon-btn"
                aria-label="Fechar painel"
                onClick={() => setSheetOpen(false)}
              >
                <i className="fa-solid fa-chevron-down" aria-hidden="true" />
              </button>
            </div>
            <div className="panel-content" key={tab}>
              {tab === "modelo" && <ModelSection design={design} actions={actions} />}
              {tab === "artes" && (
                <ArtsSection arts={arts} partsInfo={partsInfo} controls={controls} actions={actions} />
              )}
              {tab === "cores" && (
                <ColorsSection design={design} partsInfo={partsInfo} actions={actions} />
              )}
              {tab === "visual" && (
                <ViewSection
                  design={design}
                  controls={controls}
                  presenting={presenting}
                  onPresent={onPresent}
                  actions={actions}
                />
              )}
              {tab === "producao" && (
                <Production
                  name={name}
                  design={design}
                  arts={arts}
                  partsInfo={partsInfo}
                  viewerRef={controls.viewerRef}
                  onToast={actions.toast}
                />
              )}
              {tab === "enviar" && (
                <SendSection
                  name={name}
                  design={design}
                  arts={arts}
                  partsInfo={partsInfo}
                  share={share}
                  shareStale={shareStale}
                  openSpinning={openSpinning}
                  cloudReady={cloudReady}
                  onLogout={onLogout}
                  linked={linked}
                  approvalLink={approvalLink}
                  approvalStale={approvalStale}
                  actions={actions}
                />
              )}
            </div>
          </div>
        </aside>
      </main>
      {touring && visible && (
        <Tour
          steps={steps}
          onStep={onTourStep}
          onFinish={finishTour}
          onStart={() => {
            setTab("artes");
            setSheetOpen(true);
          }}
        />
      )}
    </>
  );
}
