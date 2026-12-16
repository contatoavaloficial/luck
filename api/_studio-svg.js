/* eslint-env node */
// Conferência e limpeza do SVG que a IA devolve (AI Design Studio).
//
// A IA nem sempre devolve um SVG válido, e um SVG pode carregar código. Antes de guardar:
//   * confere que é mesmo um <svg> com tamanho/viewBox;
//   * tira tudo que executa ou busca coisas fora (script, foreignObject, on*="", links externos,
//     @import de fontes da internet), deixando só imagens embutidas (data:image/...);
//   * conta textos, grupos e imagens para avaliar a confiança e avisar a gráfica.

const MAX_SVG_BYTES = 20 * 1024 * 1024;

/** Limpa o SVG. Devolve { ok, svg, width, height, stats, problem }. */
export function sanitizeSvg(raw) {
  let svg = String(raw || "").replace(/^\uFEFF/, "").trim();
  if (!svg) return { ok: false, problem: "vazio" };
  if (Buffer.byteLength(svg) > MAX_SVG_BYTES) return { ok: false, problem: "grande demais" };
  // Cabeçalho XML / DOCTYPE (DOCTYPE pode declarar entidades): fora.
  svg = svg.replace(/<\?xml[^>]*\?>/gi, "").replace(/<!DOCTYPE[\s\S]*?>/gi, "").trim();
  const start = svg.search(/<svg[\s>]/i);
  const end = svg.toLowerCase().lastIndexOf("</svg>");
  if (start < 0 || end < start) return { ok: false, problem: "não é SVG" };
  svg = svg.slice(start, end + 6);

  svg = svg
    .replace(/<script[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<script[^>]*\/>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, "")
    .replace(/<(iframe|embed|object|audio|video|animate\w*|set)\b[\s\S]*?(<\/\1\s*>|\/>)/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/@import[^;]*;?/gi, "");
  // href / xlink:href: só referência interna (#id) ou imagem embutida.
  svg = svg.replace(/\s((?:xlink:)?href)\s*=\s*("([^"]*)"|'([^']*)')/gi, (match, attr, _q, d1, d2) => {
    const value = (d1 ?? d2 ?? "").trim();
    if (value.startsWith("#") || /^data:image\/(png|jpe?g|webp|gif|svg\+xml)[;,]/i.test(value)) return match;
    return "";
  });
  // url(...) em estilos: só #id ou data:.
  svg = svg.replace(/url\(\s*(['"]?)(?!#|data:)[^)]*\1\s*\)/gi, "none");
  if (/javascript:/i.test(svg)) svg = svg.replace(/javascript:/gi, "");

  const open = svg.match(/^<svg\b[^>]*>/i)?.[0] || "";
  const attr = (name) => open.match(new RegExp(`\\s${name}\\s*=\\s*["']([^"']+)["']`, "i"))?.[1];
  const viewBox = (attr("viewBox") || "").split(/[\s,]+/).map(Number);
  let width = parseFloat(attr("width"));
  let height = parseFloat(attr("height"));
  if (viewBox.length === 4 && viewBox.every(Number.isFinite) && viewBox[2] > 0 && viewBox[3] > 0) {
    width = viewBox[2];
    height = viewBox[3];
  }
  if (!(width > 0 && height > 0)) return { ok: false, problem: "sem tamanho" };
  if (!/xmlns\s*=/.test(open)) svg = svg.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');

  const count = (re) => (svg.match(re) || []).length;
  const stats = {
    texts: count(/<text\b/gi),
    groups: count(/<g\b/gi),
    images: count(/<image\b/gi),
    paths: count(/<(path|rect|circle|ellipse|polygon|polyline|line)\b/gi),
    bytes: Buffer.byteLength(svg),
  };
  const elements = stats.texts + stats.images + stats.paths;
  if (elements === 0) return { ok: false, problem: "sem elementos" };
  return { ok: true, svg, width, height, stats };
}

/** Confiança e avisos para a gráfica, a partir do que veio. */
export function assessResult(stats, mode) {
  const warnings = [];
  let confidence = "alta";
  if (stats.texts === 0) {
    warnings.push("Nenhum texto editável foi encontrado. Se a arte tem textos ou números, eles vieram como imagem.");
    confidence = "media";
  }
  if (stats.images >= 1 && stats.paths === 0 && stats.texts === 0) {
    warnings.push("A arte veio quase toda como uma imagem só. Dá para mover e redimensionar, mas não separar os elementos.");
    confidence = "baixa";
  }
  if (stats.groups + stats.texts + stats.images < 3) {
    warnings.push("Poucas camadas separadas. Confira se todos os elementos ficaram independentes.");
    if (confidence === "alta") confidence = "media";
  }
  if (mode === "photo") {
    warnings.push("Reconstrução a partir de fotografia: partes escondidas por dobras, sombra ou ângulo foram aproximadas. Confira antes de mandar para a produção.");
    if (confidence === "alta") confidence = "media";
  }
  return { confidence, warnings };
}
