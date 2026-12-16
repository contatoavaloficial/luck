import {
  ACCEPTED_LABEL,
  ACCEPTED_TYPES,
  MAX_FILE_MB,
  MIN_GOOD_RESOLUTION,
} from "./config.js";

const MAX_STORED_SIDE = 3000; // acima disso a imagem é reduzida (a textura usa no máx. 2048)
const EXTENSIONS = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", svg: "image/svg+xml" };

let nextArtId = 1;

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Não foi possível ler o arquivo."));
    reader.readAsDataURL(file);
  });
}

export function loadImage(src, crossOrigin) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // Imagens de outro servidor precisam disto para poderem virar textura no 3D.
    if (crossOrigin) img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("O arquivo não é uma imagem válida."));
    img.src = src;
  });
}

/** Monta a arte usada pelo visualizador a partir de um mockup publicado. */
export async function loadRemoteArt({ url, zoom, ox, oy, rot = 0 }) {
  const img = await loadImage(url, true);
  return { id: nextArtId++, img, src: url, zoom, ox, oy, rot };
}

/**
 * Valida e prepara um arquivo enviado. Lança Error com mensagem para o usuário.
 * Retorna { id, img, src, width, height, fileName, lowRes, zoom, ox, oy }.
 */
export async function loadArtFile(file) {
  if (!file) throw new Error("Nenhum arquivo selecionado.");
  const extension = file.name.split(".").pop()?.toLowerCase();
  const type = file.type || EXTENSIONS[extension] || "";
  if (!ACCEPTED_TYPES.includes(type)) {
    throw new Error(`Formato não aceito. Envie ${ACCEPTED_LABEL}.`);
  }
  if (file.size > MAX_FILE_MB * 1024 * 1024) {
    throw new Error(`Arquivo muito grande (máximo ${MAX_FILE_MB} MB).`);
  }

  let src = await readAsDataUrl(file);
  let img = await loadImage(src);
  const isSvg = type === "image/svg+xml";
  const originalWidth = img.naturalWidth || 1024;
  const originalHeight = img.naturalHeight || 1024;
  const longest = Math.max(originalWidth, originalHeight);

  // SVG vira imagem em boa resolução; imagens enormes são reduzidas para
  // não pesar na memória nem no salvamento do projeto.
  if (isSvg || longest > MAX_STORED_SIDE) {
    const scale = (isSvg ? 2048 : MAX_STORED_SIDE) / longest;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(originalWidth * scale);
    canvas.height = Math.round(originalHeight * scale);
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    src = canvas.toDataURL("image/webp", 0.92);
    img = await loadImage(src);
  }

  return {
    id: nextArtId++,
    img,
    src,
    width: originalWidth,
    height: originalHeight,
    fileName: file.name,
    // Arquivo original: a produção redesenha a arte a partir dele, em resolução total.
    file,
    vector: isSvg,
    lowRes: !isSvg && longest < MIN_GOOD_RESOLUTION,
    zoom: 1,
    ox: 0,
    oy: 0,
  };
}
