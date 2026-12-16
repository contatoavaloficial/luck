import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { loadImage } from "../artFiles.js";
import { GENDERS, STYLES } from "../config.js";
import { downloadBlob, makePdf, makeZip } from "./files.js";
import {
  DEFAULT_SIZE,
  SIZES,
  clearTyped,
  getMeasure,
  getTyped,
  loadLocalMeasurements,
  modelKey,
  saveLocalMeasurements,
  setTyped,
  USE_TEST_MEASUREMENTS,
} from "./measurements.js";
import { preferencesOf, savePreferences, useShop } from "../shop.js";
import {
  aspectMismatch,
  buildMap,
  buildSheet,
  canvasToJpeg,
  cmToPx,
  effectiveArtDpi,
  exportPiece,
  formatSize,
  pieceThumb,
} from "./render.js";

const DPI_OPTIONS = [300, 200, 150];
const LOW_ART_DPI = 150;
const MISMATCH_LIMIT = 0.04;

const NO_PIECES = [];

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

const fileSlug = (text) =>
  (text || "CAMISETA")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/gi, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase() || "CAMISETA";

const formatBytes = (bytes) =>
  bytes > 1048576 ? `${(bytes / 1048576).toFixed(1).replace(".", ",")} MB` : `${Math.ceil(bytes / 1024)} KB`;

/** Campo de centímetros: aceita vírgula e só grava números válidos. */
function CmInput({ id, label, value, onChange }) {
  const [text, setText] = useState(value ? String(value).replace(".", ",") : "");
  useEffect(() => {
    setText(value ? String(value).replace(".", ",") : "");
    // Só re-sincroniza quando o valor muda por fora (troca de tamanho ou modelo).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <label className="cm-input" htmlFor={id}>
      <span>{label}</span>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        placeholder="—"
        value={text}
        onChange={(event) => {
          const next = event.target.value.replace(/[^\d.,]/g, "");
          setText(next);
          const number = parseFloat(next.replace(",", "."));
          onChange(Number.isFinite(number) && number > 0 ? number : null);
        }}
      />
      <em>cm</em>
    </label>
  );
}

/** Situação do salvamento das medidas na conta da gráfica. */
export function MeasureStatus({ status, onRetry }) {
  if (!status || status.state === "idle") return null;
  if (status.state === "error") {
    return (
      <p className="save-status is-error" role="alert">
        <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" /> Medidas não salvas: {status.message}{" "}
        <button type="button" className="link-btn" onClick={onRetry}>
          Tentar de novo
        </button>
      </p>
    );
  }
  return (
    <p className={`save-status${status.state === "saved" ? " is-saved" : ""}`} role="status">
      <i className={`fa-solid ${status.state === "saved" ? "fa-cloud" : "fa-arrows-rotate fa-spin"}`} aria-hidden="true" />{" "}
      {status.state === "saved" ? "Medidas salvas na conta da gráfica" : "Salvando medidas…"}
    </p>
  );
}

export default function Production({ name, design, arts, partsInfo, viewerRef, onToast }) {
  // Com conta, as medidas são da gráfica (banco, em todos os aparelhos da equipe);
  // sem conta (demonstração), ficam neste navegador.
  const shopCtx = useShop();
  const shop = shopCtx?.shop || null;
  const prefs = preferencesOf(shop);
  const sample = shop ? Boolean(prefs.sample_measures) : USE_TEST_MEASUREMENTS;
  const [size, setSize] = useState(shop ? prefs.default_size : DEFAULT_SIZE);
  const [browserTable, setBrowserTable] = useState(loadLocalMeasurements);
  const local = shop ? shop.measures || {} : browserTable;
  const setLocal = shop ? shopCtx.setMeasures : setBrowserTable;
  const [dpi, setDpi] = useState(shop ? Number(prefs.default_dpi) || 300 : 300);
  const [withPng, setWithPng] = useState(false);
  const [skipped, setSkipped] = useState(() => new Set());
  const [busy, setBusy] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [lightbox, setLightbox] = useState(null);

  const key = modelKey(design);
  const pieces = partsInfo.pieces || NO_PIECES;
  const styleLabel = STYLES.find((style) => style.id === design.style)?.label || "";
  const genderLabel = GENDERS.find((gender) => gender.id === design.gender)?.label || "";
  const audience = design.style === "lakers" ? "Unissex" : genderLabel;

  const rows = useMemo(
    () =>
      pieces.map((piece) => {
        const art = piece.kind === "art" ? arts[piece.part] || null : null;
        const measure = getMeasure(local, key, size, piece, sample);
        const warnings = [];
        if (measure && aspectMismatch(piece, measure) > MISMATCH_LIMIT) {
          warnings.push(
            `A proporção cadastrada difere ${Math.round(aspectMismatch(piece, measure) * 100)}% da peça no modelo 3D. Confira a posição da arte.`,
          );
        }
        if (measure && art) {
          const artDpi = effectiveArtDpi(piece, art, measure);
          if (artDpi < LOW_ART_DPI) {
            warnings.push(`A arte fica com cerca de ${artDpi} DPI neste tamanho. Envie uma imagem maior.`);
          }
        }
        return {
          piece,
          art,
          color: design.colors[piece.colorKey] || design.colors.Frente,
          measure,
          typed: getTyped(local, key, size, piece, sample),
          selected: !skipped.has(piece.id),
          warnings,
        };
      }),
    [pieces, arts, local, key, size, skipped, design.colors, sample],
  );

  const thumbs = useMemo(
    () => Object.fromEntries(rows.map((row) => [row.piece.id, pieceThumb(row)])),
    [rows],
  );

  // Trocar de modelo muda as peças: a seleção recomeça.
  useEffect(() => setSkipped(new Set()), [key]);
  // Qualquer mudança invalida o pacote já gerado.
  useEffect(() => {
    setResult(null);
    setError("");
  }, [rows, dpi, withPng, name]);

  const selected = rows.filter((row) => row.selected);
  const missing = selected.filter((row) => !row.measure);
  const ready = selected.length > 0 && missing.length === 0;
  let blocker = "";
  if (pieces.length === 0) blocker = "Aguardando o modelo carregar.";
  else if (selected.length === 0) blocker = "Selecione pelo menos uma peça.";
  else if (missing.length) {
    blocker = `Faltam medidas de: ${missing.map((row) => row.piece.label).join(", ")}. Cadastre ou desmarque essas peças.`;
  }

  // Há medidas de teste (tabelas de lojas) entre as peças selecionadas?
  const usesTest = selected.some((row) => row.measure?.source === "test");
  const hasTyped = Boolean(local[key]?.[size]);

  function typeMeasure(piece, index, value) {
    setLocal((current) => {
      const next = setTyped(current, key, size, piece, index, value, sample);
      if (!shop) saveLocalMeasurements(next);
      return next;
    });
  }

  function restoreMeasures() {
    setLocal((current) => {
      const next = clearTyped(current, key, size);
      if (!shop) saveLocalMeasurements(next);
      return next;
    });
  }

  // Gráfica nova (teste grátis) ainda sem nenhuma medida: em vez de uma tela travada, mostra
  // os dois caminhos (experimentar com medidas de exemplo ou cadastrar as suas).
  const noMeasures = Boolean(shop) && !sample && rows.length > 0 && rows.every((row) => !row.measure);
  const owner = shop?.role === "owner";
  const [enabling, setEnabling] = useState(false);
  async function useSamples() {
    if (enabling) return;
    setEnabling(true);
    try {
      const result = await savePreferences({ sample_measures: true });
      shopCtx.updateShop({ preferences: result });
      onToast?.("Medidas de exemplo ligadas: já dá para gerar o pacote e ver como fica.", "success");
    } catch (failure) {
      onToast?.(failure.message || "Não foi possível ligar as medidas de exemplo.", "error");
    } finally {
      setEnabling(false);
    }
  }

  function skipMissing() {
    setSkipped((current) => new Set([...current, ...missing.map((row) => row.piece.id)]));
  }

  function toggle(pieceId) {
    setSkipped((current) => {
      const next = new Set(current);
      if (next.has(pieceId)) next.delete(pieceId);
      else next.add(pieceId);
      return next;
    });
  }

  const mapItems = (list) =>
    list.map((row) => ({
      piece: row.piece,
      art: row.art,
      color: row.color,
      measure: row.measure,
      fileName: `${row.piece.file}.jpg`,
      px: [cmToPx(row.measure.w, dpi), cmToPx(row.measure.h, dpi)],
      dpi,
    }));

  const meta = () => ({
    title: name.trim() || "Mockup sem nome",
    model: styleLabel,
    audience,
    size,
    date: new Date().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }),
  });

  function previewMap() {
    try {
      const map = buildMap({ ...meta(), test: usesTest, items: mapItems(selected.filter((row) => row.measure)) });
      setLightbox({ title: `Mapa técnico · escala 1:${map.scale}`, src: map.canvas.toDataURL("image/jpeg", 0.85) });
    } catch (problem) {
      onToast(problem.message, "error");
    }
  }

  async function downloadOne(row) {
    if (busy || !row.measure) return;
    setBusy({ label: `Gerando ${row.piece.label}…`, done: 0, total: 1 });
    await nextFrame();
    try {
      const out = await exportPiece({ ...row, dpi, withPng });
      downloadBlob(out.jpg, `${row.piece.file}.jpg`);
      if (out.png) downloadBlob(out.png, `${row.piece.file}.png`);
      if (out.dpi < dpi) onToast(`Este aparelho só conseguiu gerar em ${out.dpi} DPI.`, "error");
    } catch (problem) {
      onToast(problem.message, "error");
    } finally {
      setBusy(null);
    }
  }

  async function generate() {
    if (busy || !ready) return;
    setError("");
    setResult(null);
    const total = selected.length + 3;
    let done = 0;
    const step = async (label) => {
      setBusy({ label, done, total });
      done += 1;
      await nextFrame();
    };

    try {
      const files = [];
      const items = [];
      for (const row of selected) {
        await step(`Gerando ${row.piece.label}…`);
        const out = await exportPiece({ ...row, dpi, withPng });
        const fileName = `${row.piece.file}.jpg`;
        const detail = `${formatSize(row.measure)} · ${out.width} × ${out.height} px · ${out.dpi} DPI`;
        files.push({ name: fileName, blob: out.jpg, detail });
        if (out.png) files.push({ name: `${row.piece.file}.png`, blob: out.png, detail: `${detail} · fundo transparente` });
        items.push({ ...row, fileName, px: [out.width, out.height], dpi: out.dpi, png: Boolean(out.png) });
      }
      const usedDpi = Math.min(...items.map((item) => item.dpi));
      const info = meta();

      await step("Montando o mapa técnico…");
      const map = buildMap({ ...info, items, test: usesTest });
      const mapJpg = await canvasToJpeg(map.canvas, 300);
      const mapPage = {
        jpeg: mapJpg,
        widthPx: map.canvas.width,
        heightPx: map.canvas.height,
        widthMm: map.widthMm,
        heightMm: map.heightMm,
      };
      files.push({ name: "MAPA_TECNICO.jpg", blob: mapJpg, detail: `A4 deitado · escala 1:${map.scale}` });

      await step("Montando a ficha técnica…");
      const shots = viewerRef.current?.captureAngles(["front", "back"], 660) ?? {};
      const mockups = await Promise.all(
        [
          ["front", "Mockup 3D — frente"],
          ["back", "Mockup 3D — costas"],
        ].map(async ([id, label]) => ({
          label,
          image: shots[id] ? await loadImage(shots[id]).catch(() => null) : null,
        })),
      );

      const notes = [
        `Arquivos em escala 1:1 (tamanho real), ${usedDpi} DPI, cores em sRGB.`,
        "Cada arquivo é o retângulo que envolve a peça. O corte segue o molde da confecção; o contorno de cada peça aparece no mapa da página seguinte.",
        "As imagens estão no sentido do lado direito do tecido, sem espelhar. Espelhe na impressão se o processo exigir (sublimação, transfer).",
        "Esquerda e direita consideram a camisa vista de frente.",
        `Medidas cadastradas para o tamanho ${size}. Sangria e margem de costura não são acrescentadas: confira com o molde antes de produzir.`,
      ];
      if (usesTest) {
        notes.unshift(
          "ATENÇÃO: este pacote usa MEDIDAS DE TESTE, tiradas de tabelas de peça pronta de lojas na internet. Não são as medidas do molde desta malharia: não usar em produção.",
        );
      }
      if (items.some((item) => item.png)) {
        notes.push("Os arquivos PNG trazem só a arte, com fundo transparente, na mesma posição e no mesmo tamanho do JPG.");
      }
      if (usedDpi < dpi) notes.push(`O aparelho usado não conseguiu gerar em ${dpi} DPI; os arquivos saíram em ${usedDpi} DPI.`);
      selected.forEach((row) => row.warnings.forEach((warning) => notes.push(`${row.piece.label}: ${warning}`)));
      const left = rows.filter((row) => !row.selected);
      if (left.length) notes.push(`Peças não incluídas neste pacote: ${left.map((row) => row.piece.label).join(", ")}.`);

      const listed = [...files, { name: "MAPA_TECNICO.pdf" }, { name: "FICHA_TECNICA.pdf" }];
      const sheet = buildSheet({
        ...info,
        items,
        files: listed,
        mockups,
        dpi: usedDpi,
        mapScale: map.scale,
        notes,
        test: usesTest,
      });
      const sheetPage = {
        jpeg: await canvasToJpeg(sheet.canvas, 200),
        widthPx: sheet.canvas.width,
        heightPx: sheet.canvas.height,
        widthMm: sheet.widthMm,
        heightMm: sheet.heightMm,
      };
      files.push({ name: "MAPA_TECNICO.pdf", blob: await makePdf([mapPage], "Mapa tecnico"), detail: "1 página" });
      files.push({
        name: "FICHA_TECNICA.pdf",
        blob: await makePdf([sheetPage, mapPage], `Ficha tecnica - ${fileSlug(info.title)}`),
        detail: "2 páginas: ficha e mapa de peças",
      });

      await step("Compactando o pacote…");
      const folder = `PRODUCAO_${usesTest ? "TESTE_" : ""}${fileSlug(name)}_${size}`;
      const zip = await makeZip(files.map((file) => ({ name: `${folder}/${file.name}`, blob: file.blob })));
      downloadBlob(zip, `${folder}.zip`);
      setResult({ folder, zip, files, dpi: usedDpi });
      onToast("Pacote para a gráfica gerado.", "success");
    } catch (problem) {
      console.error("Falha ao gerar o pacote de produção:", problem);
      setError(problem.message || "Não foi possível gerar o pacote.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <section className="section">
        <header className="section-head">
          <h3>Arquivos para produção</h3>
          <p>
            Cada peça sai num arquivo próprio, em tamanho real, redesenhada a partir da arte original.
          </p>
        </header>
        {rows.some((row) => row.measure?.source === "test") && (
          <p className="notice notice-test">
            <i className="fa-solid fa-flask" aria-hidden="true" />
            <span>
              <strong>Medidas de exemplo carregadas.</strong> Vêm de tabelas de peça pronta de lojas na
              internet, só para experimentar. Não são do seu molde: não use em produção. Digite as suas
              medidas por cima para substituir{shop ? " ou desligue em Configurações > Preferências" : ""}.
            </span>
          </p>
        )}
        {noMeasures && (
          <div className="notice prod-start">
            <i className="fa-solid fa-ruler-combined" aria-hidden="true" />
            <div>
              <strong>Ainda não há medidas cadastradas.</strong> Para ver os arquivos de produção agora, use as
              medidas de exemplo (só para testar). Para produzir de verdade, cadastre as medidas do seu molde.
              <div className="btn-row">
                {owner && (
                  <button type="button" className="btn btn-small btn-primary" disabled={enabling} onClick={useSamples}>
                    <i className="fa-solid fa-flask" aria-hidden="true" /> Testar com medidas de exemplo
                  </button>
                )}
                <a className="btn btn-small" href="#/configuracoes/medidas">
                  <i className="fa-solid fa-ruler" aria-hidden="true" /> Cadastrar minhas medidas
                </a>
              </div>
              {!owner && <p className="field-hint">As medidas de exemplo são ligadas pela dona da conta, em Configurações.</p>}
            </div>
          </div>
        )}
        <div className="prod-meta">
          <span>
            <i className="fa-solid fa-shirt" aria-hidden="true" /> {styleLabel} · {audience}
          </span>
          <span>
            <i className="fa-solid fa-layer-group" aria-hidden="true" /> {pieces.length}{" "}
            {pieces.length === 1 ? "peça" : "peças"}
          </span>
        </div>
      </section>

      <section className="section">
        <header className="section-head">
          <h3>Tamanho</h3>
          <p>
            {shop
              ? "As medidas são cadastradas por modelo e por tamanho e ficam salvas na conta da gráfica, para toda a equipe."
              : "As medidas são cadastradas por modelo e por tamanho, e ficam salvas neste navegador."}
          </p>
          {shop && <MeasureStatus status={shopCtx.measureStatus} onRetry={shopCtx.retryMeasures} />}
        </header>
        <div className="size-row" role="group" aria-label="Tamanho da camisa">
          {SIZES.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={size === option}
              className={`chip${size === option ? " is-active" : ""}`}
              onClick={() => setSize(option)}
            >
              {option}
            </button>
          ))}
        </div>
      </section>

      <section className="section">
        <header className="section-head">
          <h3>Conferência das peças</h3>
          <p>Digite a largura e a altura reais de cada peça (o retângulo que envolve o molde).</p>
        </header>

        {hasTyped && (
          <button type="button" className="btn btn-small" onClick={restoreMeasures}>
            <i className="fa-solid fa-rotate-left" aria-hidden="true" /> Apagar as medidas do tamanho {size}
          </button>
        )}
        {pieces.length === 0 ? (
          <p className="muted">Carregando as peças do modelo…</p>
        ) : (
          <div className="prod-list">
            {rows.map((row) => {
              const { piece, measure } = row;
              const inputId = `cm-${piece.id}`;
              return (
                <article
                  key={piece.id}
                  className={`prod-card${row.selected ? "" : " is-off"}${measure ? "" : " is-missing"}`}
                >
                  <div className="prod-head">
                    <label className="prod-check">
                      <input type="checkbox" checked={row.selected} onChange={() => toggle(piece.id)} />
                      <span className="visually-hidden">Incluir {piece.label}</span>
                    </label>
                    <button
                      type="button"
                      className="prod-thumb"
                      title={`Ampliar ${piece.label}`}
                      onClick={() =>
                        setLightbox({ title: piece.label, src: pieceThumb({ ...row, size: 900 }), dark: true })
                      }
                    >
                      {thumbs[piece.id] ? <img src={thumbs[piece.id]} alt="" /> : null}
                    </button>
                    <div className="prod-text">
                      <strong>{piece.label}</strong>
                      <span>
                        {piece.kind === "art"
                          ? row.art
                            ? "Com arte"
                            : "Sem arte: sai na cor da peça"
                          : "Cor lisa"}
                        {" · "}
                        {piece.file}.jpg
                      </span>
                    </div>
                    <button
                      type="button"
                      className="icon-btn"
                      disabled={!measure || Boolean(busy)}
                      title={`Baixar só ${piece.file}.jpg`}
                      aria-label={`Baixar só ${piece.file}.jpg`}
                      onClick={() => downloadOne(row)}
                    >
                      <i className="fa-solid fa-download" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="prod-measure">
                    <CmInput
                      id={`${inputId}-w`}
                      label="Largura"
                      value={row.typed[0]}
                      onChange={(value) => typeMeasure(piece, 0, value)}
                    />
                    <CmInput
                      id={`${inputId}-h`}
                      label="Altura"
                      value={row.typed[1]}
                      onChange={(value) => typeMeasure(piece, 1, value)}
                    />
                  </div>

                  {measure ? (
                    <p className="prod-info">
                      {formatSize(measure)} = {cmToPx(measure.w, dpi)} × {cmToPx(measure.h, dpi)} px em {dpi} DPI
                      {measure.source === "test" && (
                        <span className="test-tag">
                          Teste{measure.derived ? " · largura pela proporção do modelo 3D" : ""}
                        </span>
                      )}
                    </p>
                  ) : (
                    <p className="notice notice-warn">
                      <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                      Sem medida cadastrada para o tamanho {size}. Esta peça não pode ser exportada.
                    </p>
                  )}
                  {row.warnings.map((warning) => (
                    <p key={warning} className="notice notice-warn">
                      <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
                      {warning}
                    </p>
                  ))}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="section">
        <header className="section-head">
          <h3>Exportação</h3>
        </header>
        <div className="field">
          <span className="field-label">Resolução</span>
          <div className="segmented" role="group" aria-label="Resolução dos arquivos">
            {DPI_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={dpi === option}
                className={dpi === option ? "is-active" : ""}
                onClick={() => setDpi(option)}
              >
                {option} DPI
              </button>
            ))}
          </div>
        </div>
        <label className="switch">
          <input type="checkbox" checked={withPng} onChange={(event) => setWithPng(event.target.checked)} />
          <span className="switch-track" aria-hidden="true" />
          <span>Incluir PNG com fundo transparente (só a arte)</span>
        </label>

        <button
          type="button"
          className="btn"
          disabled={!selected.some((row) => row.measure) || Boolean(busy)}
          onClick={previewMap}
        >
          <i className="fa-solid fa-map" aria-hidden="true" /> Ver mapa técnico
        </button>

        {busy ? (
          <div className="progress" role="status">
            <div className="progress-label">
              <span className="spinner" aria-hidden="true" />
              {busy.label}
            </div>
            <div className="progress-track">
              <span style={{ width: `${Math.round((busy.done / busy.total) * 100)}%` }} />
            </div>
          </div>
        ) : (
          <button type="button" className="btn btn-primary btn-block btn-lg" disabled={!ready} onClick={generate}>
            <i className="fa-solid fa-file-zipper" aria-hidden="true" /> Gerar pacote para gráfica
          </button>
        )}

        {blocker && !busy && (
          <p className="notice notice-warn">
            <i className="fa-solid fa-lock" aria-hidden="true" />
            {blocker}
          </p>
        )}
        {missing.length > 0 && !busy && (
          <button type="button" className="btn btn-small" onClick={skipMissing}>
            <i className="fa-solid fa-square-minus" aria-hidden="true" /> Desmarcar as peças sem medida
          </button>
        )}
        {error && (
          <p className="notice notice-error" role="alert">
            <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
            {error}
          </p>
        )}

        {result && (
          <div className="prod-result">
            <p className="notice notice-ok">
              <i className="fa-solid fa-circle-check" aria-hidden="true" />
              Pacote gerado: {result.folder}.zip ({formatBytes(result.zip.size)}), {result.files.length} arquivos.
            </p>
            <button
              type="button"
              className="btn btn-block"
              onClick={() => downloadBlob(result.zip, `${result.folder}.zip`)}
            >
              <i className="fa-solid fa-file-zipper" aria-hidden="true" /> Baixar o ZIP de novo
            </button>
            <ul className="file-list">
              {result.files.map((file) => (
                <li key={file.name}>
                  <span>
                    <strong>{file.name}</strong>
                    <em>
                      {file.detail} · {formatBytes(file.blob.size)}
                    </em>
                  </span>
                  <button
                    type="button"
                    className="icon-btn"
                    title={`Baixar ${file.name}`}
                    aria-label={`Baixar ${file.name}`}
                    onClick={() => downloadBlob(file.blob, file.name)}
                  >
                    <i className="fa-solid fa-download" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {lightbox &&
        createPortal(
        <div className="lightbox" role="dialog" aria-modal="true" aria-label={lightbox.title} onClick={() => setLightbox(null)}>
          <div className="lightbox-bar">
            <strong>{lightbox.title}</strong>
            <button type="button" className="icon-btn" aria-label="Fechar" onClick={() => setLightbox(null)}>
              <i className="fa-solid fa-xmark" aria-hidden="true" />
            </button>
          </div>
          <img
            className={lightbox.dark ? "is-piece" : ""}
            src={lightbox.src}
            alt={lightbox.title}
            onClick={(event) => event.stopPropagation()}
          />
        </div>,
          document.body,
        )}
    </>
  );
}
