// Biblioteca da gráfica: arquivos reaproveitáveis (logos, patrocinadores, texturas, artes e fontes).
// O arquivo vai para o armazenamento "biblioteca/<gráfica>/<nome aleatório>" e o registro é
// feito por add_library_item, que confere no servidor se o arquivo está na pasta da gráfica.

import { SUPABASE_KEY, SUPABASE_URL, callRpc, getToken } from "./auth.js";

const BUCKET = "biblioteca";
const OFFLINE = "Sem conexão com o servidor. Confira a internet e tente de novo.";
export const LIBRARY_MAX_MB = 15;

export const LIBRARY_KINDS = [
  { id: "logo", label: "Logos", one: "Logo", icon: "fa-shield-halved" },
  { id: "patrocinador", label: "Patrocinadores", one: "Patrocinador", icon: "fa-handshake" },
  { id: "textura", label: "Texturas", one: "Textura", icon: "fa-border-all" },
  { id: "arte", label: "Artes", one: "Arte", icon: "fa-image" },
  { id: "fonte", label: "Fontes", one: "Fonte", icon: "fa-font" },
];

const IMAGE_TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
const FONT_TYPES = { woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", otf: "font/otf" };

const MESSAGES = {
  forbidden_role: "O seu papel na equipe não permite esta ação. Fale com o administrador da conta.",
  missing_file: "O arquivo não chegou ao servidor. Tente enviar de novo.",
  invalid_kind: "Escolha o tipo do item.",
  library_full: "A biblioteca chegou ao limite de 2.000 itens. Apague os que não usa mais.",
  too_many_tags: "Use no máximo 12 etiquetas.",
  forbidden: "Só a dona da conta ou quem enviou pode apagar este item.",
  not_found: "Este item não existe mais. Atualize a página.",
};

/** true quando o erro é "o banco ainda não tem a biblioteca" (falta rodar o SQL novo). */
export const notInstalled = (error) => error?.status === 404 || error?.code === "PGRST202";

async function rpc(name, args) {
  try {
    return await callRpc(name, args);
  } catch (error) {
    if (MESSAGES[error.message]) {
      const translated = new Error(MESSAGES[error.message]);
      translated.code = error.message;
      throw translated;
    }
    throw error;
  }
}

export const publicUrl = (file) => `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${file}`;
export const listLibrary = () => rpc("list_library");
export const useLibraryItem = (id) => rpc("use_library_item", { p_id: id }).catch(() => {});
export const updateLibraryItem = (id, { name, kind, tags }) =>
  rpc("update_library_item", { p_id: id, p_name: name, p_kind: kind, p_tags: tags });

/** Tipo do arquivo pelo próprio arquivo ou pela extensão; null se não for aceito. */
export function fileType(file, kind) {
  const extension = String(file?.name || "").split(".").pop().toLowerCase();
  if (kind === "fonte") return FONT_TYPES[extension] || null;
  const type = file?.type && Object.values(IMAGE_TYPES).includes(file.type) ? file.type : IMAGE_TYPES[extension];
  return type || null;
}

export const acceptFor = (kind) => (kind === "fonte" ? ".woff2,.woff,.ttf,.otf" : ".png,.jpg,.jpeg,.webp");

function imageSize(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      resolve(null);
      URL.revokeObjectURL(url);
    };
    img.src = url;
  });
}

const randomName = (extension) => {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return `${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}.${extension}`;
};

/** Envia um arquivo e registra na biblioteca. Lança Error com mensagem para o usuário. */
export async function addToLibrary({ shopId, file, kind, name, tags = [] }) {
  const type = fileType(file, kind);
  if (!type) {
    throw new Error(kind === "fonte" ? "Envie a fonte em WOFF2, WOFF, TTF ou OTF." : "Envie a imagem em PNG, JPG ou WEBP.");
  }
  if (file.size > LIBRARY_MAX_MB * 1024 * 1024) throw new Error(`Arquivo muito grande (máximo ${LIBRARY_MAX_MB} MB).`);
  const size = kind === "fonte" ? null : await imageSize(file);
  if (kind !== "fonte" && !size) throw new Error("O arquivo não é uma imagem válida.");

  const extension = type.split("/")[1].replace("jpeg", "jpg");
  const stored = randomName(extension);
  const token = await getToken();
  let response;
  try {
    response = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${shopId}/${stored}`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${token}`,
        "Content-Type": type,
        "cache-control": "max-age=31536000",
        "x-upsert": "false",
      },
      body: file,
    });
  } catch {
    throw new Error(OFFLINE);
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const status = Number(data.statusCode) || response.status;
    if (status === 413) throw new Error(`Arquivo muito grande (máximo ${LIBRARY_MAX_MB} MB).`);
    if (status === 404 || /bucket/i.test(data.message || "")) {
      const error = new Error("A biblioteca ainda não foi instalada no banco de dados.");
      error.status = 404;
      throw error;
    }
    throw new Error("Não foi possível enviar o arquivo. Tente de novo.");
  }
  return rpc("add_library_item", {
    p_kind: kind,
    p_name: (name || file.name.replace(/\.[^.]+$/, "")).slice(0, 120),
    p_file: stored,
    p_mime: type,
    p_width: size?.width ?? null,
    p_height: size?.height ?? null,
    p_size: file.size,
    p_tags: tags,
  });
}

/** Apaga o item e depois o arquivo (o servidor só libera o arquivo quando o registro saiu). */
export async function deleteLibraryItem(id) {
  const path = await rpc("delete_library_item", { p_id: id });
  const token = await getToken();
  await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`, {
    method: "DELETE",
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` },
  }).catch(() => {});
}

/** Baixa a imagem do item como File, para entrar no editor pelo mesmo caminho de um envio. */
export async function itemAsFile(item) {
  let response;
  try {
    response = await fetch(publicUrl(item.file));
  } catch {
    throw new Error(OFFLINE);
  }
  if (!response.ok) throw new Error("Não foi possível baixar o arquivo da biblioteca.");
  const blob = await response.blob();
  const extension = item.file.split(".").pop();
  return new File([blob], `${item.name}.${extension}`, { type: item.mime || blob.type, lastModified: Date.now() });
}

const loadedFonts = new Map();
/** Registra uma fonte da biblioteca no navegador e devolve a família para o canvas. */
export async function loadLibraryFont(item) {
  const family = `aval-lib-${item.id}`;
  if (!loadedFonts.has(item.id)) {
    // baixa os bytes e entrega ao FontFace (a política de segurança do site só aceita
    // fontes do próprio domínio por url(); dados já baixados não passam por ela)
    loadedFonts.set(
      item.id,
      fetch(publicUrl(item.file))
        .then((response) => {
          if (!response.ok) throw new Error("Não foi possível baixar a fonte.");
          return response.arrayBuffer();
        })
        .then((data) => new FontFace(family, data).load())
        .then((loaded) => document.fonts.add(loaded))
        .catch((error) => {
          loadedFonts.delete(item.id);
          throw error;
        }),
    );
  }
  await loadedFonts.get(item.id);
  return `"${family}"`;
}
