// Renderização dos arquivos de produção.
//
// Nada aqui é captura de tela: cada peça é redesenhada do zero, no tamanho real,
// a partir do arquivo original da arte e das mesmas regras de posição do editor.

import { loadImage } from "../artFiles.js";
import { COMPANY } from "../config.js";
import { setJpegDpi, setPngDpi } from "./files.js";

const INCH_CM = 2.54;
const FONT = '"Inter Variable", Inter, "Segoe UI", Arial, sans-serif';
const INK = "#10131b";
const GREY = "#5b6677";
const LINE = "#c9d1dc";
const BLUE = "#2878f0";
const BRAND_GREEN = "#08a957"; // verde da paleta que lê bem no papel branco (o #00d879 some na impressão)
const BRAND_FONT = '"Montserrat Variable", Montserrat, ' + FONT;

export const cmToPx = (cm, dpi) => Math.max(1, Math.round((cm / INCH_CM) * dpi));
const formatCm = (value) => String(Math.round(value * 10) / 10).replace(".", ",");
export const formatSize = (measure) => `${formatCm(measure.w)} × ${formatCm(measure.h)} cm`;

const toBlob = (canvas, type, quality) =>
  new Promise((resolve) => {
    try {
      canvas.toBlob(resolve, type, quality);
    } catch {
      resolve(null);
    }
  });

function makeCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  return ctx && canvas.width === width && canvas.height === height ? { canvas, ctx } : null;
}

/* ------------------------------ Arte e posição ------------------------------ */

/** Abre a arte na resolução total (o arquivo original), não a cópia leve do editor. */
export async function openArtSource(art) {
  if (art.file && art.vector) {
    // SVG: é vetor, então é redesenhado nítido em qualquer tamanho.
    const url = URL.createObjectURL(art.file);
    try {
      const image = await loadImage(url);
      return { image, release: () => URL.revokeObjectURL(url) };
    } catch {
      URL.revokeObjectURL(url);
    }
  }
  if (art.file && window.createImageBitmap) {
    try {
      const image = await createImageBitmap(art.file);
      return { image, release: () => image.close() };
    } catch {
      // formato que o navegador não abre assim: usa a cópia do editor
    }
  }
  return { image: art.img, release() {} };
}

/**
 * Onde a arte fica dentro da peça de W × H (qualquer unidade).
 * Mesma regra do editor: a arte preenche a peça ("cover"), vezes o Tamanho,
 * deslocada por Horizontal/Vertical. A arte nunca é deformada.
 *
 * Se a medida cadastrada tiver proporção um pouco diferente da peça do modelo 3D,
 * a arte mantém a cobertura do mockup nos dois sentidos (sobra um pouco para fora
 * num deles), em vez de deixar uma faixa sem estampa.
 */
export function artPlacement(piece, art, W, H) {
  const iw = art.img.naturalWidth || art.img.width;
  const ih = art.img.naturalHeight || art.img.height;
  const modelAspect = piece.aspect || W / H;
  const scale = Math.max(modelAspect / iw, 1 / ih) * (art.zoom ?? 1);
  const widthFraction = (iw * scale) / modelAspect; // fração da largura da peça no mockup
  const heightFraction = ih * scale; // fração da altura da peça no mockup
  const w = Math.max(widthFraction * W, (heightFraction * H * iw) / ih);
  const h = (w * ih) / iw;
  const rot = Number(art.rot) || 0; // giro em graus, em torno do centro da arte
  return { x: (0.5 + (art.ox ?? 0)) * W - w / 2, y: (0.5 + (art.oy ?? 0)) * H - h / 2, w, h, rot };
}

/** Resolução real da arte depois de impressa (pixels do arquivo ÷ polegadas no tecido). */
export function effectiveArtDpi(piece, art, measure) {
  if (art.vector) return Infinity;
  const placed = artPlacement(piece, art, measure.w, measure.h);
  return Math.round((art.width || art.img.naturalWidth) / (placed.w / INCH_CM));
}

/** Diferença entre a proporção cadastrada e a da peça no modelo 3D (0.05 = 5%). */
export function aspectMismatch(piece, measure) {
  if (!piece.aspect) return 0;
  return Math.abs(measure.w / measure.h / piece.aspect - 1);
}

function drawComposition(ctx, { piece, art, color, W, H, image, transparent }) {
  if (!transparent) {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, W, H);
  }
  if (art && image) {
    const { x, y, w, h, rot } = artPlacement(piece, art, W, H);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    if (rot) ctx.rotate((rot * Math.PI) / 180);
    ctx.drawImage(image, -w / 2, -h / 2, w, h);
    ctx.restore();
  }
}

/* --------------------------- Arquivos de impressão --------------------------- */

const FALLBACK_DPI = [300, 240, 200, 150, 120, 96, 72];

/**
 * Gera os arquivos de impressão de uma peça, em escala 1:1.
 * JPG: arte sobre a cor da peça. PNG (opcional): só a arte, com fundo transparente.
 * Se o aparelho não aguentar a imagem no DPI pedido, tenta um menor e informa qual usou.
 */
export async function exportPiece({ piece, art, color, measure, dpi, withPng }) {
  const source = art ? await openArtSource(art) : null;
  try {
    for (const tryDpi of FALLBACK_DPI.filter((value) => value <= dpi)) {
      const W = cmToPx(measure.w, tryDpi);
      const H = cmToPx(measure.h, tryDpi);
      const surface = makeCanvas(W, H);
      if (!surface) continue;

      drawComposition(surface.ctx, { piece, art, color, W, H, image: source?.image });
      const jpgRaw = await toBlob(surface.canvas, "image/jpeg", 0.95);
      if (!jpgRaw) {
        surface.canvas.width = 0;
        continue;
      }
      const result = { dpi: tryDpi, width: W, height: H, jpg: await setJpegDpi(jpgRaw, tryDpi) };

      if (withPng && art && source) {
        surface.ctx.clearRect(0, 0, W, H);
        drawComposition(surface.ctx, { piece, art, W, H, image: source.image, transparent: true });
        const pngRaw = await toBlob(surface.canvas, "image/png");
        if (pngRaw) result.png = await setPngDpi(pngRaw, tryDpi);
      }
      surface.canvas.width = 0; // libera a memória da imagem grande
      return result;
    }
    throw new Error(`Não foi possível gerar ${piece.label}: imagem grande demais para este aparelho.`);
  } finally {
    source?.release();
  }
}

/* ------------------------- Prévia no formato do molde ------------------------- */

function tracePiece(ctx, shape, x, y, w, h) {
  const t = shape.triangles;
  ctx.beginPath();
  for (let i = 0; i < t.length; i += 6) {
    ctx.moveTo(x + t[i] * w, y + t[i + 1] * h);
    ctx.lineTo(x + t[i + 2] * w, y + t[i + 3] * h);
    ctx.lineTo(x + t[i + 4] * w, y + t[i + 5] * h);
    ctx.closePath();
  }
}

const MASK_SIDE = 1024;

/**
 * Máscara do molde, desenhada uma única vez por peça e reaproveitada.
 * (Alguns moldes têm dezenas de milhares de triângulos: refazer o recorte a cada
 * miniatura deixava a tela travada.)
 */
function shapeMask(piece) {
  const { shape } = piece;
  if (shape.mask) return shape.mask;
  const aspect = piece.aspect || 1;
  const canvas = document.createElement("canvas");
  canvas.width = aspect >= 1 ? MASK_SIDE : Math.max(1, Math.round(MASK_SIDE * aspect));
  canvas.height = aspect >= 1 ? Math.max(1, Math.round(MASK_SIDE / aspect)) : MASK_SIDE;
  // willReadFrequently mantém o desenho no processador, que lida bem com caminhos enormes.
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#000";
  const t = shape.triangles;
  const CHUNK = 6 * 4000;
  for (let start = 0; start < t.length; start += CHUNK) {
    tracePiece(ctx, { triangles: t.subarray(start, Math.min(t.length, start + CHUNK)) }, 0, 0, canvas.width, canvas.height);
    ctx.fill();
  }
  // Fecha as frestas finíssimas que o antisserrilhado deixa entre triângulos vizinhos.
  ctx.globalCompositeOperation = "source-over";
  ctx.drawImage(canvas, 0, 0);
  ctx.drawImage(canvas, 0, 0);
  shape.mask = canvas;
  return canvas;
}

function strokeOutline(ctx, shape, x, y, w, h) {
  const o = shape.outline;
  ctx.beginPath();
  for (let i = 0; i < o.length; i += 4) {
    ctx.moveTo(x + o[i] * w, y + o[i + 1] * h);
    ctx.lineTo(x + o[i + 2] * w, y + o[i + 3] * h);
  }
  ctx.stroke();
}

/**
 * Desenha a peça recortada no formato do molde (quando o modelo traz o contorno),
 * com a arte aplicada e a linha de contorno.
 */
export function drawPiecePreview(ctx, { piece, art, color, x, y, w, h, lineWidth = 2, lineColor = INK }) {
  const W = Math.max(1, Math.round(w));
  const H = Math.max(1, Math.round(h));
  const surface = makeCanvas(W, H);
  if (!surface) return;
  drawComposition(surface.ctx, { piece, art, color, W, H, image: art?.img });
  if (piece.shape) {
    surface.ctx.globalCompositeOperation = "destination-in";
    surface.ctx.imageSmoothingQuality = "high";
    surface.ctx.drawImage(shapeMask(piece), 0, 0, W, H);
  }
  ctx.drawImage(surface.canvas, x, y);
  surface.canvas.width = 0;

  ctx.save();
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  if (piece.shape) strokeOutline(ctx, piece.shape, x, y, W, H);
  else ctx.strokeRect(x, y, W, H);
  ctx.restore();
}

/** Miniatura da peça para a tela de conferência. */
export function pieceThumb({ piece, art, color, measure, size = 240 }) {
  const aspect = measure ? measure.w / measure.h : piece.aspect || 3;
  const w = aspect >= 1 ? size : Math.round(size * aspect);
  const h = aspect >= 1 ? Math.round(size / aspect) : size;
  const surface = makeCanvas(w + 8, h + 8);
  if (!surface) return "";
  drawPiecePreview(surface.ctx, { piece, art, color, x: 4, y: 4, w, h, lineWidth: 2, lineColor: "#8fa0b8" });
  return surface.canvas.toDataURL("image/png");
}

/* ------------------------------ Texto no canvas ------------------------------ */

function text(ctx, value, x, y, { size = 30, weight = 400, color = INK, align = "left", spacing = 0, font = FONT } = {}) {
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${spacing}px`;
  ctx.fillText(value, x, y);
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
}

function fitText(ctx, value, maxWidth, style) {
  ctx.font = `${style.weight || 400} ${style.size}px ${FONT}`;
  if (ctx.measureText(value).width <= maxWidth) return value;
  let cut = value;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut}…`;
}

function wrapText(ctx, value, maxWidth, style) {
  ctx.font = `${style.weight || 400} ${style.size}px ${FONT}`;
  const lines = [];
  let line = "";
  value.split(" ").forEach((word) => {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  });
  if (line) lines.push(line);
  return lines;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function brand(ctx, x, y, size) {
  // Selo da Aval: quadrado preto com o check verde, "aval" e o slogan com "Aprovou." em verde.
  ctx.fillStyle = "#000";
  roundRect(ctx, x, y, size, size, size * 0.24);
  ctx.fill();
  ctx.save();
  ctx.strokeStyle = BRAND_GREEN;
  ctx.lineWidth = size * 0.15;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x + size * 0.24, y + size * 0.48);
  ctx.lineTo(x + size * 0.43, y + size * 0.7);
  ctx.lineTo(x + size * 0.78, y + size * 0.3);
  ctx.stroke();
  ctx.restore();
  const tx = x + size * 1.3;
  text(ctx, COMPANY.name.toLowerCase(), tx, y + size * 0.5, { size: size * 0.56, weight: 800, font: BRAND_FONT });
  const first = "Mostrou. ";
  const tagSize = size * 0.3;
  text(ctx, first, tx, y + size * 0.92, { size: tagSize, weight: 500, color: INK, font: BRAND_FONT });
  ctx.font = `500 ${tagSize}px ${BRAND_FONT}`;
  const offset = ctx.measureText(first).width;
  text(ctx, "Aprovou.", tx + offset, y + size * 0.92, { size: tagSize, weight: 700, color: BRAND_GREEN, font: BRAND_FONT });
}

/* -------------------------------- Mapa técnico -------------------------------- */

const MAP = { width: 3508, height: 2480, dpi: 300 }; // A4 deitado a 300 DPI
const MAP_SCALES = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100];

function layoutMap(items, pxPerCm, area) {
  const gapX = 110;
  const gapY = 90;
  const dimTop = 84;
  const dimLeft = 104;
  const labelHeight = 276;
  const labelMinWidth = 760;

  const rows = [];
  let row = { cells: [], width: 0, height: 0 };
  [...items]
    .sort((a, b) => b.measure.h - a.measure.h)
    .forEach((item) => {
      const w = item.measure.w * pxPerCm;
      const h = item.measure.h * pxPerCm;
      const cellWidth = Math.max(w + dimLeft, labelMinWidth);
      const cellHeight = h + dimTop + labelHeight;
      if (row.cells.length && row.width + gapX + cellWidth > area.width) {
        rows.push(row);
        row = { cells: [], width: 0, height: 0 };
      }
      const x = row.cells.length ? row.width + gapX : 0;
      row.cells.push({ item, x, w, h, dimTop, dimLeft, cellWidth });
      row.width = x + cellWidth;
      row.height = Math.max(row.height, cellHeight);
    });
  if (row.cells.length) rows.push(row);

  const height = rows.reduce((sum, r) => sum + r.height, 0) + gapY * (rows.length - 1);
  const fits = height <= area.height && rows.every((r) => r.width <= area.width);
  return { rows, height, fits, gapY };
}

function dimensionLine(ctx, x1, y1, x2, y2, label, vertical) {
  ctx.save();
  ctx.strokeStyle = GREY;
  ctx.fillStyle = GREY;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  const tick = 16;
  if (vertical) {
    ctx.moveTo(x1 - tick, y1);
    ctx.lineTo(x1 + tick, y1);
    ctx.moveTo(x2 - tick, y2);
    ctx.lineTo(x2 + tick, y2);
  } else {
    ctx.moveTo(x1, y1 - tick);
    ctx.lineTo(x1, y1 + tick);
    ctx.moveTo(x2, y2 - tick);
    ctx.lineTo(x2, y2 + tick);
  }
  ctx.stroke();
  if (vertical) {
    ctx.translate(x1 - 26, (y1 + y2) / 2);
    ctx.rotate(-Math.PI / 2);
    text(ctx, label, 0, 0, { size: 38, weight: 600, color: INK, align: "center" });
  } else {
    text(ctx, label, (x1 + x2) / 2, y1 - 24, { size: 38, weight: 600, color: INK, align: "center" });
  }
  ctx.restore();
}

/**
 * Mapa técnico: todas as peças lado a lado, na mesma escala, com medidas e identificação.
 * items: [{ piece, art, color, measure, fileName, px: [w, h], dpi }]
 */
/** Faixa vermelha que identifica um material feito com medidas de teste. */
function testBanner(ctx, x, y, width, height) {
  ctx.fillStyle = "#d92d2d";
  roundRect(ctx, x, y, width, height, height * 0.22);
  ctx.fill();
  text(ctx, "MEDIDAS DE TESTE — NÃO USAR EM PRODUÇÃO", x + width / 2, y + height * 0.68, {
    size: height * 0.5,
    weight: 800,
    color: "#fff",
    align: "center",
    spacing: height * 0.04,
  });
}

export function buildMap({ title, model, size, date, items, test }) {
  const surface = makeCanvas(MAP.width, MAP.height);
  if (!surface) throw new Error("Não foi possível montar o mapa técnico neste aparelho.");
  const { canvas, ctx } = surface;
  const margin = 110;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, MAP.width, MAP.height);

  // Cabeçalho
  brand(ctx, margin, 96, 120);
  text(ctx, "MAPA TÉCNICO DE PEÇAS", MAP.width - margin, 150, { size: 46, weight: 800, align: "right", spacing: 3 });
  text(ctx, fitText(ctx, title, 1500, { size: 40, weight: 600 }), MAP.width - margin, 212, {
    size: 40,
    weight: 600,
    color: BLUE,
    align: "right",
  });
  text(ctx, `${model} · Tamanho ${size} · ${date}`, MAP.width - margin, 266, { size: 32, color: GREY, align: "right" });
  ctx.fillStyle = INK;
  ctx.fillRect(margin, 300, MAP.width - margin * 2, 4);

  // Peças na mesma escala
  const top = test ? 450 : 370;
  if (test) testBanner(ctx, margin, 326, MAP.width - margin * 2, 76);
  const area = { x: margin, y: top, width: MAP.width - margin * 2, height: MAP.height - top - 170 };
  const fullScale = MAP.dpi / INCH_CM; // pixels por cm em 1:1
  let scale = MAP_SCALES[MAP_SCALES.length - 1];
  let layout = layoutMap(items, fullScale / scale, area);
  for (const candidate of MAP_SCALES) {
    const attempt = layoutMap(items, fullScale / candidate, area);
    if (attempt.fits) {
      scale = candidate;
      layout = attempt;
      break;
    }
  }

  let y = area.y + Math.max(0, (area.height - layout.height) / 2);
  layout.rows.forEach((row) => {
    const offsetX = area.x + Math.max(0, (area.width - row.width) / 2);
    row.cells.forEach((cell) => {
      const { item } = cell;
      const px = offsetX + cell.x + cell.dimLeft;
      const py = y + cell.dimTop;

      ctx.save();
      ctx.setLineDash([14, 12]);
      ctx.strokeStyle = LINE;
      ctx.lineWidth = 3;
      ctx.strokeRect(px, py, cell.w, cell.h);
      ctx.restore();

      drawPiecePreview(ctx, {
        piece: item.piece,
        art: item.art,
        color: item.color,
        x: px,
        y: py,
        w: cell.w,
        h: cell.h,
        lineWidth: 4,
      });
      dimensionLine(ctx, px, py - 30, px + cell.w, py - 30, `${formatCm(item.measure.w)} cm`, false);
      dimensionLine(ctx, px - 34, py, px - 34, py + cell.h, `${formatCm(item.measure.h)} cm`, true);

      const labelWidth = cell.cellWidth - cell.dimLeft;
      const ly = py + cell.h + 70;
      const label = item.piece.label.toUpperCase();
      let labelSize = 44;
      ctx.font = `800 ${labelSize}px ${FONT}`;
      while (labelSize > 30 && ctx.measureText(label).width > labelWidth) {
        labelSize -= 2;
        ctx.font = `800 ${labelSize}px ${FONT}`;
      }
      text(ctx, fitText(ctx, label, labelWidth, { size: labelSize, weight: 800 }), px, ly, {
        size: labelSize,
        weight: 800,
      });
      text(ctx, `${formatSize(item.measure)} · Qtd: 1`, px, ly + 48, { size: 32, weight: 600, color: BLUE });
      text(ctx, item.art ? "Com arte · lado direito do tecido" : "Cor lisa · sem arte", px, ly + 92, {
        size: 28,
        color: GREY,
      });
      text(ctx, fitText(ctx, `Arquivo: ${item.fileName}`, labelWidth, { size: 28 }), px, ly + 132, {
        size: 28,
        color: GREY,
      });
      text(ctx, `Escala 1:1 · ${item.dpi} DPI`, px, ly + 172, { size: 28, color: GREY });
    });
    y += row.height + layout.gapY;
  });

  // Rodapé
  ctx.fillStyle = LINE;
  ctx.fillRect(margin, MAP.height - 150, MAP.width - margin * 2, 3);
  text(
    ctx,
    `Escala do mapa 1:${scale} · Arquivos de impressão em escala 1:1 · Esquerda e direita: camisa vista de frente`,
    margin,
    MAP.height - 92,
    { size: 30, color: GREY },
  );
  text(ctx, `Gerado pela ${COMPANY.name} em ${date}`, MAP.width - margin, MAP.height - 92, {
    size: 30,
    color: GREY,
    align: "right",
  });

  return { canvas, scale, widthMm: 297, heightMm: 210 };
}

/* ------------------------------ Ficha técnica ------------------------------ */

const SHEET = { width: 1654, height: 2339 }; // A4 em pé a 200 DPI

/**
 * Página 1 da ficha técnica: cabeçalho, mockup, informações técnicas,
 * tabela de peças e arquivos, e observações de produção.
 */
export function buildSheet({
  title,
  model,
  audience,
  size,
  date,
  items,
  files,
  mockups,
  dpi,
  mapScale,
  notes,
  test,
}) {
  const surface = makeCanvas(SHEET.width, SHEET.height);
  if (!surface) throw new Error("Não foi possível montar a ficha técnica neste aparelho.");
  const { canvas, ctx } = surface;
  const m = 110;
  const right = SHEET.width - m;
  const width = SHEET.width - m * 2;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, SHEET.width, SHEET.height);

  // Cabeçalho
  brand(ctx, m, 90, 84);
  text(ctx, "FICHA TÉCNICA DE PRODUÇÃO", right, 134, { size: 30, weight: 800, align: "right", spacing: 2 });
  text(ctx, `Gerada em ${date}`, right, 172, { size: 22, color: GREY, align: "right" });
  ctx.fillStyle = INK;
  ctx.fillRect(m, 206, width, 3);

  // Dados do projeto
  let y = 270;
  if (test) {
    testBanner(ctx, m, 226, width, 50);
    y += 56;
  }
  text(ctx, "PROJETO", m, y, { size: 19, weight: 700, color: GREY, spacing: 2 });
  text(ctx, fitText(ctx, title, width, { size: 46, weight: 800 }), m, y + 54, { size: 46, weight: 800 });
  y += 110;
  const facts = [
    ["Modelo", model],
    ["Público", audience],
    ["Tamanho", size],
    ["Peças", String(items.length)],
  ];
  const factWidth = width / facts.length;
  facts.forEach(([label, value], i) => {
    const x = m + factWidth * i;
    text(ctx, label.toUpperCase(), x, y, { size: 18, weight: 700, color: GREY, spacing: 2 });
    text(ctx, fitText(ctx, value, factWidth - 24, { size: 30, weight: 600 }), x, y + 40, { size: 30, weight: 600 });
  });
  y += 84;

  // Mockup (frente e costas) + informações técnicas
  const shot = 330;
  const shots = (mockups || []).filter((item) => item.image);
  shots.forEach((item, i) => {
    const x = m + i * (shot + 24);
    ctx.save();
    roundRect(ctx, x, y, shot, shot, 18);
    ctx.clip();
    ctx.drawImage(item.image, x, y, shot, shot);
    ctx.restore();
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 2;
    roundRect(ctx, x, y, shot, shot, 18);
    ctx.stroke();
    text(ctx, item.label, x + shot / 2, y + shot + 34, { size: 22, color: GREY, align: "center" });
  });

  const infoX = shots.length ? m + shots.length * (shot + 24) + 20 : m;
  const info = [
    ["Resolução", `${dpi} DPI`],
    ["Escala de impressão", "1:1 (tamanho real)"],
    ["Escala do mapa", `1:${mapScale}`],
    ["Formatos", files.some((file) => file.name.endsWith(".png")) ? "JPG e PNG" : "JPG"],
    ["Cores", "sRGB"],
    ["Arquivos no pacote", String(files.length)],
  ];
  text(ctx, "INFORMAÇÕES TÉCNICAS", infoX, y + 26, { size: 19, weight: 700, color: GREY, spacing: 2 });
  info.forEach(([label, value], i) => {
    const rowY = y + 74 + i * 50;
    text(ctx, label, infoX, rowY, { size: 24, color: GREY });
    text(ctx, value, right, rowY, { size: 24, weight: 600, align: "right" });
    ctx.fillStyle = "#e6eaf0";
    ctx.fillRect(infoX, rowY + 14, right - infoX, 2);
  });
  y += shot + 84;

  // Tabela de peças
  text(ctx, "PEÇAS E ARQUIVOS", m, y, { size: 19, weight: 700, color: GREY, spacing: 2 });
  y += 26;
  const cols = [
    { label: "Peça", x: m + 18, w: 430 },
    { label: "Medida real", x: m + 460, w: 250 },
    { label: "Pixels", x: m + 720, w: 250 },
    { label: "Qtd", x: m + 980, w: 70 },
    { label: "Arquivo", x: m + 1060, w: width - 1078 },
  ];
  ctx.fillStyle = INK;
  roundRect(ctx, m, y, width, 54, 10);
  ctx.fill();
  cols.forEach((col) => text(ctx, col.label, col.x, y + 36, { size: 22, weight: 700, color: "#fff" }));
  y += 54;
  items.forEach((item, i) => {
    const rowHeight = 56;
    if (i % 2 === 1) {
      ctx.fillStyle = "#f3f5f8";
      ctx.fillRect(m, y, width, rowHeight);
    }
    const values = [
      item.piece.label,
      formatSize(item.measure),
      `${item.px[0]} × ${item.px[1]}`,
      "1",
      item.png ? `${item.fileName} + PNG` : item.fileName,
    ];
    cols.forEach((col, c) => {
      const style = { size: 22, weight: c === 0 ? 600 : 400 };
      text(ctx, fitText(ctx, values[c], col.w, style), col.x, y + 37, style);
    });
    y += rowHeight;
  });
  ctx.fillStyle = LINE;
  ctx.fillRect(m, y, width, 2);
  y += 60;

  // Observações
  text(ctx, "OBSERVAÇÕES PARA PRODUÇÃO", m, y, { size: 19, weight: 700, color: GREY, spacing: 2 });
  y += 42;
  notes.forEach((note) => {
    const lines = wrapText(ctx, note, width - 34, { size: 22 });
    ctx.fillStyle = BLUE;
    ctx.beginPath();
    ctx.arc(m + 8, y - 7, 5, 0, Math.PI * 2);
    ctx.fill();
    lines.forEach((line) => {
      if (y < SHEET.height - 150) text(ctx, line, m + 34, y, { size: 22, color: INK });
      y += 32;
    });
    y += 8;
  });

  // Rodapé
  ctx.fillStyle = LINE;
  ctx.fillRect(m, SHEET.height - 118, width, 2);
  text(ctx, `${COMPANY.name} — ${COMPANY.tagline} · WhatsApp ${COMPANY.whatsappLabel}`, m, SHEET.height - 74, {
    size: 21,
    color: GREY,
  });
  text(ctx, "Página 1 de 2 · mapa de peças na página seguinte", right, SHEET.height - 74, {
    size: 21,
    color: GREY,
    align: "right",
  });

  return { canvas, widthMm: 210, heightMm: 297 };
}

export async function canvasToJpeg(canvas, dpi, quality = 0.92) {
  const blob = await toBlob(canvas, "image/jpeg", quality);
  if (!blob) throw new Error("Não foi possível gerar a imagem.");
  return setJpegDpi(blob, dpi);
}
