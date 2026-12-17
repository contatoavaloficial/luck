/**
 * Texto como arte: desenha o texto num PNG transparente com a proporção da peça
 * e devolve um File. O arquivo segue o mesmo caminho de uma arte enviada
 * (prévia, Aplicar, envio ao cliente e arquivos de produção).
 */

export const TEXT_FONTS = [
  { id: "montserrat", label: "Montserrat", family: '"Montserrat Variable", Montserrat, sans-serif' },
  { id: "inter", label: "Inter", family: '"Inter Variable", Inter, sans-serif' },
  { id: "serif", label: "Serifada", family: 'Georgia, "Times New Roman", serif' },
  { id: "mono", label: "Monoespaçada", family: 'ui-monospace, "Courier New", monospace' },
];

const LONG_SIDE = 2048;

/** Maior tamanho de fonte em que todas as linhas cabem na área útil. */
function fitSize(ctx, lines, font, maxW, maxH) {
  let size = Math.floor(maxH / lines.length / 1.2);
  while (size > 8) {
    ctx.font = `${font.weight} ${size}px ${font.family}`;
    const widest = Math.max(...lines.map((line) => ctx.measureText(line).width));
    if (widest <= maxW && size * 1.2 * lines.length <= maxH) return size;
    size = Math.floor(size * 0.94);
  }
  return size;
}

export async function renderTextArt({ text, fontId = "montserrat", family: customFamily = "", bold = true, color = "#ffffff", outline = "", aspect = 1 }) {
  const lines = String(text || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 6);
  if (!lines.length) throw new Error("Escreva o texto.");

  // fonte da biblioteca da gráfica (já registrada no navegador) ou uma das fontes do sistema
  const family = customFamily || (TEXT_FONTS.find((f) => f.id === fontId) || TEXT_FONTS[0]).family;
  const font = { family, weight: bold ? 800 : 500 };
  try {
    await document.fonts?.load(`${font.weight} 64px ${family}`, lines.join(" "));
  } catch {
    /* fonte do sistema: segue com o que houver */
  }

  const ratio = Math.min(Math.max(Number(aspect) || 1, 0.2), 5);
  const width = ratio >= 1 ? LONG_SIDE : Math.round(LONG_SIDE * ratio);
  const height = ratio >= 1 ? Math.round(LONG_SIDE / ratio) : LONG_SIDE;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  const size = fitSize(ctx, lines, font, width * 0.8, height * 0.5);
  ctx.font = `${font.weight} ${size}px ${family}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  const lineH = size * 1.2;
  const top = height / 2 - (lineH * (lines.length - 1)) / 2;
  lines.forEach((line, index) => {
    const y = top + index * lineH;
    if (outline) {
      ctx.strokeStyle = outline;
      ctx.lineWidth = Math.max(2, size * 0.12);
      ctx.strokeText(line, width / 2, y);
    }
    ctx.fillStyle = color;
    ctx.fillText(line, width / 2, y);
  });

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Não foi possível criar a imagem do texto.");
  const name = `Texto - ${lines[0].replace(/[^\p{L}\p{N} ._-]/gu, "").slice(0, 40) || "arte"}.png`;
  return new File([blob], name, { type: "image/png", lastModified: Date.now() });
}
