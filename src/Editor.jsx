import { useEffect, useRef, useState } from "react";
import { PART_CAMERA } from "./shirtParts.js";
import { loadArtFile } from "./artFiles.js";
import Production from "./production/Production.jsx";
import AdminNav from "./AdminNav.jsx";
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
  GENDERS,
  LIGHTING_PRESETS,
  MIN_GOOD_RESOLUTION,
  PART_LABELS,
  STYLES,
  previewUrl,
} from "./config.js";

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

function ArtCard({ part, art, selected, onSelect, actions }) {
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [flash, setFlash] = useState(false);
  const inputId = `art-${part.replace(/\W+/g, "-")}`;
  const label = PART_LABELS[part] || part;

  useEffect(() => {
    if (!flash) return undefined;
    const timer = setTimeout(() => setFlash(false), 1800);
    return () => clearTimeout(timer);
  }, [flash]);

  async function handleFile(file) {
    if (!file) return;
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

  return (
    <article
      className={`art-card${selected ? " is-selected" : ""}${dragging ? " is-dragging" : ""}${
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
            <strong>{label}</strong>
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
          <label
            className="icon-btn"
            htmlFor={inputId}
            title={art ? `Substituir arte de ${label}` : `Enviar arte para ${label}`}
            aria-label={art ? `Substituir arte de ${label}` : `Enviar arte para ${label}`}
          >
            <i className={`fa-solid ${art ? "fa-arrows-rotate" : "fa-upload"}`} aria-hidden="true" />
          </label>
          <button
            type="button"
            className="icon-btn icon-btn-danger"
            disabled={!art}
            title={`Remover arte de ${label}`}
            aria-label={`Remover arte de ${label}`}
            onClick={() => actions.setArt(part, null)}
          >
            <i className="fa-solid fa-trash" aria-hidden="true" />
          </button>
        </div>
      </div>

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
            label="Tamanho"
            min={0.5}
            max={3}
            value={art.zoom}
            onChange={(zoom) => actions.adjustArt(part, { zoom })}
          />
          <Slider
            id={`${inputId}-ox`}
            label="Horizontal"
            min={-0.5}
            max={0.5}
            value={art.ox}
            onChange={(ox) => actions.adjustArt(part, { ox })}
          />
          <Slider
            id={`${inputId}-oy`}
            label="Vertical"
            min={-0.5}
            max={0.5}
            value={art.oy}
            onChange={(oy) => actions.adjustArt(part, { oy })}
          />
          <button
            type="button"
            className="btn btn-small"
            onClick={() => actions.adjustArt(part, { zoom: 1, ox: 0, oy: 0 })}
          >
            Restaurar posição
          </button>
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
              selected={selected === part}
              onSelect={() => select(part)}
              actions={actions}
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

      <Section title="Suporte">
        <div className="btn-row">
          <a
            className="btn"
            href={`https://wa.me/${COMPANY.whatsapp}`}
            target="_blank"
            rel="noreferrer"
          >
            <i className="fa-brands fa-whatsapp" aria-hidden="true" /> WhatsApp
          </a>
          <a className="btn" href={`mailto:${COMPANY.email}`}>
            <i className="fa-solid fa-envelope" aria-hidden="true" /> E-mail
          </a>
        </div>
      </Section>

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

  return (
    <>
      <header className="topbar">
        <div className="brand" title={`${COMPANY.name} — ${COMPANY.tagline}`}>
          <span className="brand-mark" aria-hidden="true">
            L
          </span>
          <span className="brand-name">{COMPANY.name}</span>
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
        <div className="topbar-actions">
          <button type="button" className="btn btn-ghost" onClick={actions.download} title="Baixar imagem">
            <i className="fa-solid fa-download" aria-hidden="true" />
            <span>Baixar</span>
          </button>
          {actions.openSend ? (
            <button
              type="button"
              className="btn btn-primary"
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
    </>
  );
}
