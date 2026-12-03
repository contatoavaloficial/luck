// Utilitários de arquivo da produção, sem bibliotecas externas:
// DPI gravado dentro do JPG/PNG, ZIP (sem compressão) e PDF com páginas de imagem.

/* --------------------------------- CRC-32 --------------------------------- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes, seed = 0) {
  let crc = ~seed >>> 0;
  for (let i = 0; i < bytes.length; i += 1) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return ~crc >>> 0;
}

/* ------------------------- DPI dentro dos arquivos ------------------------- */

/**
 * Grava a resolução no cabeçalho do JPG. É isso que faz o programa da gráfica
 * abrir o arquivo no tamanho físico certo (cm), e não só em pixels.
 */
export async function setJpegDpi(blob, dpi) {
  const head = new Uint8Array(await blob.slice(0, 20).arrayBuffer());
  const isJpeg = head[0] === 0xff && head[1] === 0xd8;
  if (!isJpeg) return blob;
  const hasJfif =
    head[2] === 0xff && head[3] === 0xe0 &&
    head[6] === 0x4a && head[7] === 0x46 && head[8] === 0x49 && head[9] === 0x46;

  if (hasJfif) {
    head[13] = 1; // unidade: pontos por polegada
    head[14] = dpi >> 8;
    head[15] = dpi & 0xff;
    head[16] = dpi >> 8;
    head[17] = dpi & 0xff;
    return new Blob([head.slice(0, 18), blob.slice(18)], { type: "image/jpeg" });
  }
  // Sem bloco JFIF: insere um logo depois do início do arquivo.
  const app0 = new Uint8Array([
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01,
    dpi >> 8, dpi & 0xff, dpi >> 8, dpi & 0xff, 0x00, 0x00,
  ]);
  return new Blob([blob.slice(0, 2), app0, blob.slice(2)], { type: "image/jpeg" });
}

/** Grava a resolução no PNG (bloco pHYs, em pixels por metro). */
export async function setPngDpi(blob, dpi) {
  const head = new Uint8Array(await blob.slice(0, 33).arrayBuffer());
  const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
  if (!isPng) return blob;
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9); // tamanho dos dados
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  view.setUint32(8, ppm);
  view.setUint32(12, ppm);
  chunk[16] = 1; // unidade: metro
  view.setUint32(17, crc32(chunk.subarray(4, 17)));
  // O pHYs entra logo depois do IHDR (33 primeiros bytes).
  return new Blob([blob.slice(0, 33), chunk, blob.slice(33)], { type: "image/png" });
}

/* ----------------------------------- ZIP ----------------------------------- */

const encoder = new TextEncoder();

function dosDateTime(date) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, day };
}

/**
 * Monta um ZIP sem compressão (JPG, PNG e PDF já são comprimidos).
 * files: [{ name, blob }]. Devolve um Blob.
 */
export async function makeZip(files) {
  const { time, day } = dosDateTime(new Date());
  const parts = [];
  const central = [];
  let offset = 0;

  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = new Uint8Array(await file.blob.arrayBuffer());
    const crc = crc32(data);

    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // versão mínima
    lv.setUint16(6, 0x0800, true); // nomes em UTF-8
    lv.setUint16(8, 0, true); // método 0 = sem compressão
    lv.setUint16(10, time, true);
    lv.setUint16(12, day, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);

    const entry = new Uint8Array(46 + name.length);
    const cv = new DataView(entry.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, day, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    entry.set(name, 46);

    parts.push(local, file.blob);
    central.push(entry);
    offset += local.length + data.length;
  }

  const centralSize = central.reduce((sum, entry) => sum + entry.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  return new Blob([...parts, ...central, end], { type: "application/zip" });
}

/* ----------------------------------- PDF ----------------------------------- */

/**
 * PDF em que cada página é uma imagem JPG ocupando a folha inteira.
 * pages: [{ jpeg: Blob, widthPx, heightPx, widthMm, heightMm }]
 */
export async function makePdf(pages, title = "Ficha técnica") {
  const chunks = [];
  const offsets = [];
  let length = 0;
  const push = (data) => {
    const bytes = typeof data === "string" ? encoder.encode(data) : data;
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (id, body) => {
    offsets[id] = length;
    push(`${id} 0 obj\n${body}\nendobj\n`);
  };
  const pt = (mm) => ((mm / 25.4) * 72).toFixed(2);
  const safeTitle = title.replace(/[^\x20-\x7e]/g, "").replace(/[()\\]/g, "");

  push("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n");
  // 1 = catálogo, 2 = lista de páginas, 3 = informações; cada página usa 3 objetos.
  const pageIds = pages.map((_, i) => 4 + i * 3);
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>`);
  object(3, `<< /Title (${safeTitle}) /Producer (Aval) >>`);

  for (let i = 0; i < pages.length; i += 1) {
    const page = pages[i];
    const pageId = pageIds[i];
    const contentId = pageId + 1;
    const imageId = pageId + 2;
    const width = pt(page.widthMm);
    const height = pt(page.heightMm);
    const jpeg = new Uint8Array(await page.jpeg.arrayBuffer());
    const content = `q ${width} 0 0 ${height} 0 0 cm /Im0 Do Q`;

    object(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] ` +
        `/Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    object(contentId, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);

    offsets[imageId] = length;
    push(
      `${imageId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${page.widthPx} /Height ${page.heightPx} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
    );
    push(jpeg);
    push("\nendstream\nendobj\n");
  }

  const count = 4 + pages.length * 3;
  const xref = length;
  let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let id = 1; id < count; id += 1) table += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  push(table);
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  return new Blob(chunks, { type: "application/pdf" });
}

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
