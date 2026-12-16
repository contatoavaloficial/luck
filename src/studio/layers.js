// Documento de camadas do AI Design Studio.
//
// O SVG da IA vira um documento simples, guardado no banco (studio_jobs.document):
//   { version: 1, width, height, layers: [ ...de baixo para cima ] }
// Cada camada:
//   comum   id, name, type ('background' | 'text' | 'vector' | 'image'), visible, locked, opacity, rotation
//   texto   text: { content, font, size, weight, italic, fill, align ('start'|'middle'|'end'), spacing },
//           x/y = ponto de ancoragem na linha de base (como o <text> do SVG)
//   outros  x, y, w, h (caixa na composição) e svg (SVG próprio da camada, com viewBox da caixa),
//           recolor: { '#cor-original': '#cor-nova' }
// As camadas ficam independentes até a exportação: nada é achatado durante a edição.

export const FONTS = [
  { id: "Montserrat Variable", label: "Montserrat" },
  { id: "Inter Variable", label: "Inter" },
  { id: "Anton", label: "Anton (esportiva)" },
  { id: "Bebas Neue", label: "Bebas Neue (esportiva)" },
  { id: "Oswald", label: "Oswald (condensada)" },
  { id: "Teko", label: "Teko (números)" },
  { id: "Russo One", label: "Russo One (impacto)" },
  { id: "Arial", label: "Arial" },
  { id: "Georgia", label: "Georgia (serifada)" },
  { id: "Brush Script MT", label: "Assinatura (cursiva)" },
];

/** Fonte da IA → fonte disponível mais parecida (as fontes da internet não carregam no site). */
export function matchFont(family = "") {
  const f = family.toLowerCase();
  const direct = FONTS.find((font) => f.includes(font.label.split(" (")[0].toLowerCase()));
  if (direct) return direct.id;
  if (/impact|league|condensed|gothic|block|college|varsity|jersey|athletic/.test(f)) return "Anton";
  if (/script|brush|hand|signature|pacifico|dancing|satisfy/.test(f)) return "Brush Script MT";
  if (/serif|times|georgia|playfair|merriweather/.test(f) && !/sans/.test(f)) return "Georgia";
  if (/roboto|open sans|helvetica|arial|lato|poppins|inter/.test(f)) return "Inter Variable";
  return "Montserrat Variable";
}

let fontsReady = null;
/** Carrega as fontes da lista (arquivos do próprio site). */
export function loadFonts() {
  fontsReady ||= Promise.all([
    import("@fontsource/anton/400.css"),
    import("@fontsource/bebas-neue/400.css"),
    import("@fontsource/oswald/400.css"),
    import("@fontsource/oswald/700.css"),
    import("@fontsource/teko/500.css"),
    import("@fontsource/teko/700.css"),
    import("@fontsource/russo-one/400.css"),
  ]).catch(() => null);
  return fontsReady;
}

const SKIP = new Set(["defs", "style", "title", "desc", "metadata", "clipPath", "mask", "linearGradient", "radialGradient", "pattern", "symbol", "filter"]);
const uid = () => Math.random().toString(36).slice(2, 10);

function humanName(el, type, index) {
  const raw = el.getAttribute("id") || el.getAttribute("inkscape:label") || el.getAttribute("data-name") || "";
  const clean = raw.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  if (clean && !/^(g|group|layer|path|svg)\s?\d*$/i.test(clean)) return clean.charAt(0).toUpperCase() + clean.slice(1);
  return { background: "Fundo", text: "Texto", vector: "Elemento", image: "Imagem" }[type] + ` ${index + 1}`;
}

function visibleChildren(el) {
  return Array.from(el.children).filter((child) => !SKIP.has(child.localName));
}

function normalizeColor(value) {
  const v = String(value || "").trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  const m = v.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (m) return `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("")}`;
  return null;
}

/** Cores usadas num pedaço de SVG (para trocar cor por região). */
export function colorsOf(markup) {
  const found = new Set();
  for (const match of String(markup).matchAll(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+[^)]*\)/g)) {
    const color = normalizeColor(match[0]);
    if (color) found.add(color);
  }
  return [...found].slice(0, 12);
}

/** Cores que aparecem de verdade na camada (atributos, estilos e classes). */
function layerColors(el) {
  const found = new Set(colorsOf(el.outerHTML));
  const shapes = [el, ...el.querySelectorAll("path, rect, circle, ellipse, polygon, polyline, line, text, stop")];
  for (const shape of shapes.slice(0, 400)) {
    const style = getComputedStyle(shape);
    [style.fill, style.stroke, style.stopColor].forEach((value) => {
      const color = normalizeColor(value);
      if (color) found.add(color);
    });
  }
  return [...found].slice(0, 12);
}

const matrixOf = (m) => `matrix(${[m.a, m.b, m.c, m.d, m.e, m.f].map((n) => +n.toFixed(5)).join(" ")})`;

/**
 * SVG da IA → documento de camadas. Roda no navegador (precisa medir os elementos).
 * O SVG já chega limpo pelo servidor; aqui ele é montado escondido só para medir.
 */
export async function parseSvgDocument(svgText) {
  await loadFonts();
  const parsed = new DOMParser().parseFromString(svgText, "image/svg+xml");
  const source = parsed.documentElement;
  if (!source || source.localName !== "svg" || parsed.querySelector("parsererror")) {
    throw new Error("O arquivo de camadas veio com defeito.");
  }
  const box = (source.getAttribute("viewBox") || "").split(/[\s,]+/).map(Number);
  const width = box.length === 4 && box[2] > 0 ? box[2] : parseFloat(source.getAttribute("width")) || 1000;
  const height = box.length === 4 && box[3] > 0 ? box[3] : parseFloat(source.getAttribute("height")) || 1000;

  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-20000px;top:0;width:1px;height:1px;overflow:hidden;visibility:hidden;pointer-events:none";
  const svg = document.importNode(source, true);
  svg.setAttribute("width", width);
  svg.setAttribute("height", height);
  host.appendChild(svg);
  document.body.appendChild(host);
  try {
    // Partes compartilhadas (gradientes, recortes, estilos) vão junto em cada camada.
    const shared = Array.from(svg.querySelectorAll("defs, style")).map((el) => el.outerHTML).join("");
    const rootInverse = svg.getScreenCTM()?.inverse();
    if (!rootInverse) throw new Error("Não deu para medir a arte neste navegador.");

    // Desce por grupos que só embrulham tudo (um único <g> com vários filhos).
    let candidates = visibleChildren(svg);
    for (let depth = 0; depth < 3 && candidates.length === 1 && candidates[0].localName === "g" && visibleChildren(candidates[0]).length > 1; depth += 1) {
      candidates = visibleChildren(candidates[0]);
    }

    const layers = [];
    candidates.forEach((el, index) => {
      let bbox;
      try {
        bbox = el.getBBox();
      } catch {
        return;
      }
      if (!(bbox.width > 0 || bbox.height > 0)) return;
      const ctm = rootInverse.multiply(el.getScreenCTM());
      const corners = [
        [bbox.x, bbox.y], [bbox.x + bbox.width, bbox.y], [bbox.x, bbox.y + bbox.height], [bbox.x + bbox.width, bbox.y + bbox.height],
      ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(ctm));
      const x = Math.min(...corners.map((p) => p.x));
      const y = Math.min(...corners.map((p) => p.y));
      const w = Math.max(...corners.map((p) => p.x)) - x;
      const h = Math.max(...corners.map((p) => p.y)) - y;

      const texts = el.localName === "text" ? [el] : Array.from(el.querySelectorAll("text"));
      const others = el.querySelectorAll("path, rect, circle, ellipse, polygon, polyline, line, image, use");
      if (texts.length === 1 && others.length === 0 && texts[0].textContent.trim()) {
        const t = texts[0];
        const style = getComputedStyle(t);
        const tm = rootInverse.multiply(t.getScreenCTM());
        const scale = Math.hypot(tm.a, tm.b) || 1;
        const rotation = Math.round((Math.atan2(tm.b, tm.a) * 180) / Math.PI);
        const first = t.querySelector("tspan[x]") || t;
        const ax = parseFloat(first.getAttribute("x")) || 0;
        const ay = parseFloat(first.getAttribute("y")) || 0;
        const anchorPoint = new DOMPoint(ax, ay).matrixTransform(tm);
        const anchor = style.textAnchor || t.getAttribute("text-anchor") || "start";
        layers.push({
          id: uid(), name: humanName(el, "text", index), type: "text", visible: true, locked: false, opacity: 1,
          rotation, x: anchorPoint.x, y: anchorPoint.y, w, h,
          text: {
            content: Array.from(t.childNodes).map((n) => n.textContent).join("").replace(/\s+/g, " ").trim(),
            font: matchFont(style.fontFamily || t.getAttribute("font-family") || ""),
            originalFont: (style.fontFamily || "").replace(/["']/g, "").split(",")[0],
            size: +(parseFloat(style.fontSize || t.getAttribute("font-size") || 16) * scale).toFixed(2),
            weight: Number(style.fontWeight) || (style.fontWeight === "bold" ? 700 : 400),
            italic: style.fontStyle === "italic",
            fill: normalizeColor(style.fill) || normalizeColor(t.getAttribute("fill")) || "#000000",
            align: ["start", "middle", "end"].includes(anchor) ? anchor : "start",
            spacing: parseFloat(style.letterSpacing) * scale || 0,
          },
        });
        return;
      }
      const parentCtm = rootInverse.multiply(el.parentNode.getScreenCTM());
      const pad = 1;
      const markup =
        `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
        `viewBox="${(x - pad).toFixed(2)} ${(y - pad).toFixed(2)} ${(w + pad * 2).toFixed(2)} ${(h + pad * 2).toFixed(2)}">` +
        `${shared}<g transform="${matrixOf(parentCtm)}">${el.outerHTML}</g></svg>`;
      const hasImage = el.localName === "image" || el.querySelector("image");
      const hasShapes = el.matches("path, rect, circle, ellipse, polygon, polyline, line") || el.querySelector("path, rect, circle, ellipse, polygon, polyline, line, text");
      const covers = w >= width * 0.9 && h >= height * 0.9;
      const type = layers.length === 0 && covers ? "background" : hasImage && !hasShapes ? "image" : "vector";
      layers.push({
        id: uid(), name: humanName(el, type, index), type, visible: true, locked: type === "background", opacity: 1,
        rotation: 0, x: x - pad, y: y - pad, w: w + pad * 2, h: h + pad * 2, svg: markup, recolor: {}, colors: layerColors(el),
        texts: texts.map((t) => t.textContent.trim()).filter(Boolean),
      });
    });
    if (!layers.length) throw new Error("Nenhuma camada foi encontrada na reconstrução.");
    return { version: 1, width, height, layers };
  } finally {
    host.remove();
  }
}

/** SVG da camada com as cores trocadas. */
export function layerMarkup(layer) {
  let markup = layer.svg || "";
  const map = layer.recolor || {};
  const keys = Object.keys(map).filter((k) => map[k] && map[k] !== k);
  if (keys.length) {
    markup = markup.replace(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+[^)]*\)/g, (match) => {
      const color = normalizeColor(match);
      return color && map[color] ? map[color] : match;
    });
  }
  return markup;
}

const urlCache = new Map();
/** Endereço data: da camada (com cache: só recalcula quando muda). */
export function layerUrl(layer) {
  const markup = layerMarkup(layer);
  const key = markup.length + ":" + markup.slice(0, 64) + markup.slice(-256) + JSON.stringify(layer.recolor || {});
  if (!urlCache.has(key)) {
    if (urlCache.size > 200) urlCache.clear();
    urlCache.set(key, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`);
  }
  return urlCache.get(key);
}

/** Centro de giro da camada. */
export function pivotOf(layer) {
  if (layer.type === "text") return { x: layer.x, y: layer.y - layer.text.size * 0.35 };
  return { x: layer.x + layer.w / 2, y: layer.y + layer.h / 2 };
}

export const fontCss = (t) => `${t.italic ? "italic " : ""}${t.weight || 400} ${t.size}px "${t.font}"`;

function loadImg(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Uma camada não pôde ser desenhada."));
    img.src = src;
  });
}

/**
 * Exporta a composição (só as camadas visíveis) como PNG, para o editor 3D e para download.
 * maxSide limita o tamanho (a textura do 3D usa no máximo 2048; a produção usa o maior possível).
 */
export async function exportPng(doc, { maxSide = 3000, transparentBackground = false } = {}) {
  await loadFonts();
  const scale = Math.min(maxSide / Math.max(doc.width, doc.height), 4);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(doc.width * scale);
  canvas.height = Math.round(doc.height * scale);
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  for (const layer of doc.layers) {
    if (!layer.visible || (transparentBackground && layer.type === "background")) continue;
    ctx.save();
    ctx.globalAlpha = layer.opacity ?? 1;
    const pivot = pivotOf(layer);
    if (layer.rotation) {
      ctx.translate(pivot.x, pivot.y);
      ctx.rotate((layer.rotation * Math.PI) / 180);
      ctx.translate(-pivot.x, -pivot.y);
    }
    if (layer.type === "text") {
      const t = layer.text;
      await document.fonts.load(fontCss(t), t.content).catch(() => {});
      ctx.font = fontCss(t);
      ctx.fillStyle = t.fill;
      ctx.textAlign = t.align === "middle" ? "center" : t.align === "end" ? "right" : "left";
      ctx.textBaseline = "alphabetic";
      if ("letterSpacing" in ctx) ctx.letterSpacing = `${t.spacing || 0}px`;
      ctx.fillText(t.content, layer.x, layer.y);
    } else {
      // Desenha a camada em alta resolução (SVG vira bitmap no tamanho final).
      const img = await loadImg(layerUrl(layer));
      ctx.drawImage(img, layer.x, layer.y, layer.w, layer.h);
    }
    ctx.restore();
  }
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Exporta as camadas como um SVG (textos continuam editáveis em outros programas). */
export function exportSvg(doc) {
  const body = doc.layers
    .filter((layer) => layer.visible)
    .map((layer) => {
      const p = pivotOf(layer);
      const rot = layer.rotation ? ` transform="rotate(${layer.rotation} ${p.x.toFixed(2)} ${p.y.toFixed(2)})"` : "";
      const op = layer.opacity !== 1 ? ` opacity="${layer.opacity}"` : "";
      if (layer.type === "text") {
        const t = layer.text;
        return `<text id="${esc(layer.name)}" x="${layer.x.toFixed(2)}" y="${layer.y.toFixed(2)}" font-family="${esc(t.font)}" font-size="${t.size}" font-weight="${t.weight}"${t.italic ? ' font-style="italic"' : ""} fill="${t.fill}" text-anchor="${t.align}" letter-spacing="${t.spacing || 0}"${rot}${op}>${esc(t.content)}</text>`;
      }
      const inner = layerMarkup(layer).replace(/^<svg\b/, `<svg x="${layer.x.toFixed(2)}" y="${layer.y.toFixed(2)}" width="${layer.w.toFixed(2)}" height="${layer.h.toFixed(2)}" preserveAspectRatio="none"`);
      return `<g id="${esc(layer.name)}"${rot}${op}>${inner}</g>`;
    })
    .join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${doc.width} ${doc.height}" width="${doc.width}" height="${doc.height}">\n${body}\n</svg>`;
}
