// Publicação do mockup no Supabase Storage.
//
// Cada "Gerar link" cria uma pasta nova no bucket público "mockups":
//   <id>/mockup.json      -> nome, modelo, cores, fundo, luz, ângulo e a lista de artes
//   <id>/<parte>.<ext>    -> a arte de cada parte
// O link do cliente leva só o id (?m=<id>). Nada é sobrescrito nem apagado
// pelo site: um link enviado continua mostrando o que foi publicado.
//
// Configuração: VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no arquivo .env.local
// (veja .env.example e supabase/setup.sql).

import { getToken } from "./auth.js";

const BASE = (import.meta.env.VITE_SUPABASE_URL || "").trim().replace(/\/+$/, "");
const KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || "").trim();
const BUCKET = "mockups";
const MAX_ART_SIDE = 2048; // a textura no 3D usa no máximo 2048 px

export const cloudReady = Boolean(BASE && KEY);

export const PART_FILES = {
  Frente: "frente",
  Verso: "costas",
  "Manga esq.": "manga-esq",
  "Manga dir.": "manga-dir",
};

const publicUrl = (path) => `${BASE}/storage/v1/object/public/${BUCKET}/${path}`;

function newId() {
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789"; // sem caracteres parecidos (l/1, o/0)
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

async function upload(path, body, contentType, token) {
  let response;
  try {
    response = await fetch(`${BASE}/storage/v1/object/${BUCKET}/${path}`, {
      method: "POST",
      headers: {
        apikey: KEY,
        Authorization: `Bearer ${token}`,
        "Content-Type": contentType,
        "cache-control": "max-age=31536000",
        "x-upsert": "false",
      },
      body,
    });
  } catch {
    throw new Error("Sem conexão com o servidor. Confira a internet e tente de novo.");
  }
  if (response.ok) return;

  // O Storage costuma responder 400 e pôr o código verdadeiro no corpo (statusCode).
  let status = response.status;
  let detail = "";
  try {
    const data = await response.json();
    detail = data.message || data.error || "";
    status = Number(data.statusCode) || status;
  } catch {
    // resposta sem JSON
  }
  if (status === 401 || status === 403) {
    throw new Error(
      `O Supabase recusou o envio (${status}). Confira se esta conta é a autorizada no supabase/setup.sql.`,
    );
  }
  if (status === 404) {
    throw new Error(`O bucket "${BUCKET}" não existe no Supabase. Rode o supabase/setup.sql.`);
  }
  if (status === 413) throw new Error("Uma das artes é grande demais para enviar.");
  throw new Error(`Falha no envio (${status}). ${detail}`.trim());
}

/** Reduz a arte ao tamanho útil e converte para um formato leve (mantém transparência). */
export async function artToBlob(img) {
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  const scale = Math.min(1, MAX_ART_SIDE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const toBlob = (type, quality) =>
    new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  // Safari não gera WebP: nesse caso o navegador devolve PNG, que também serve.
  const blob = (await toBlob("image/webp", 0.9)) || (await toBlob("image/png"));
  if (!blob) throw new Error("Não foi possível preparar uma das artes.");
  return blob;
}

/**
 * Envia as artes e a configuração. Devolve o id do mockup publicado.
 * onProgress(feitos, total) é chamado a cada arquivo enviado.
 */
export async function publishMockup({ name, design, view, spinning, arts, contact }, onProgress) {
  if (!cloudReady) throw new Error("Supabase não configurado.");
  const token = await getToken(); // só a conta autorizada envia
  const id = newId();
  const entries = Object.entries(arts).filter(([part, art]) => PART_FILES[part] && art?.img);
  const total = entries.length + 1;
  let done = 0;
  onProgress?.(done, total);

  const savedArts = {};
  await Promise.all(
    entries.map(async ([part, art]) => {
      const blob = await artToBlob(art.img);
      const extension = blob.type === "image/webp" ? "webp" : "png";
      const file = `${PART_FILES[part]}.${extension}`;
      await upload(`${id}/${file}`, blob, blob.type, token);
      savedArts[part] = { file, zoom: art.zoom, ox: art.ox, oy: art.oy, rot: Number(art.rot) || 0 };
      done += 1;
      onProgress?.(done, total);
    }),
  );

  const mockup = {
    version: 1,
    createdAt: new Date().toISOString(),
    name: (name || "").trim().slice(0, 80),
    view,
    spinning: Boolean(spinning),
    design,
    arts: savedArts,
  };
  // WhatsApp da gráfica: o botão "Falar com a malharia" do cliente vai para ela (não para a Aval).
  const phone = String(contact || "").replace(/\D/g, "");
  if (phone.length >= 10 && phone.length <= 13) mockup.contact = phone;
  // O JSON vai por último: o link só passa a existir quando as artes já estão lá.
  await upload(`${id}/mockup.json`, JSON.stringify(mockup), "application/json", token);
  onProgress?.(total, total);
  return id;
}

export const isMockupId = (value) => /^[a-z0-9]{8,32}$/.test(value || "");

/** Lê um mockup publicado. As artes voltam como { url, zoom, ox, oy, rot }. */
export async function fetchMockup(id) {
  if (!BASE) throw new Error("not-configured");
  if (!isMockupId(id)) throw new Error("not-found");

  let response;
  try {
    response = await fetch(publicUrl(`${id}/mockup.json`));
  } catch {
    throw new Error("offline");
  }
  if (!response.ok) throw new Error(response.status >= 500 ? "offline" : "not-found");

  const mockup = await response.json();
  const arts = {};
  Object.entries(mockup.arts || {}).forEach(([part, art]) => {
    if (!PART_FILES[part] || !/^[a-z-]+\.(webp|png)$/.test(art.file || "")) return;
    arts[part] = {
      url: publicUrl(`${id}/${art.file}`),
      zoom: Number(art.zoom) || 1,
      ox: Number(art.ox) || 0,
      oy: Number(art.oy) || 0,
      rot: Number(art.rot) || 0,
    };
  });
  return { ...mockup, arts };
}
