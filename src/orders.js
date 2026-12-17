// Pedidos de aprovação: conversa com as funções do banco (supabase/setup.sql).
//
// Quem pode fazer o quê, o controle de versões e a aprovação única são conferidos no
// servidor. Este arquivo só envia os arquivos, chama as funções e traduz as respostas.

import { SUPABASE_KEY, SUPABASE_URL, callRpc, getToken, hasSession } from "./auth.js";
import { PART_FILES, artToBlob } from "./cloud.js";
import { GENDERS, STYLES } from "./config.js";
import { normalizeMockup } from "./link.js";

const BUCKET = "pedidos";
const FILE_NAME = /^[a-z0-9._-]{1,80}$/;
const FOLDER_NAME = /^[a-z0-9]{16,40}$/;
const MAX_ORIGINAL_BYTES = 50 * 1024 * 1024; // limite de cada arquivo no armazenamento
const ORIGINAL_TYPES = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/svg+xml": "svg",
};
const TYPE_BY_EXTENSION = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", svg: "image/svg+xml" };
const OFFLINE = "Sem conexão com o servidor. Confira a internet e tente de novo.";

/* ------------------------------- Situações ------------------------------- */

// As quatro situações de um pedido. Não existem etapas de produção.
export const STATUS = {
  pending: { label: "Pendente", plural: "Aguardando aprovação", icon: "fa-clock" },
  approved: { label: "Aprovado", plural: "Aprovados", icon: "fa-circle-check" },
  changes_requested: { label: "Alteração solicitada", plural: "Alterações solicitadas", icon: "fa-pen-to-square" },
  cancelled: { label: "Cancelado", plural: "Cancelados", icon: "fa-ban" },
  // revisão interna (seção 16 do banco): o link do cliente não abre enquanto durar
  draft: { label: "Rascunho", plural: "Rascunhos", icon: "fa-file-pen" },
  review: { label: "Em revisão", plural: "Em revisão", icon: "fa-user-check" },
};

/** Situação para mostrar: a etapa interna (rascunho/revisão) vem antes da situação do cliente. */
export const displayStatus = (order) => order?.internal_stage || order?.status;
export const STATUS_ORDER = ["pending", "approved", "changes_requested", "cancelled"];

/* -------------------------------- Formatos -------------------------------- */

export const versionLabel = (number) => `Versão ${String(number).padStart(2, "0")}`;

export function formatDate(iso) {
  return iso ? new Date(iso).toLocaleDateString("pt-BR") : "";
}

export function formatDateTime(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  return `${date.toLocaleDateString("pt-BR")} às ${date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
}

/** "Com manga · Masculino" (a regata de basquete não tem gênero). */
export function modelLabel(design) {
  const style = STYLES.find((item) => item.id === design?.style);
  if (!style) return "";
  const gender = GENDERS.find((item) => item.id === design.gender);
  return design.style === "lakers" || !gender ? style.label : `${style.label} · ${gender.label}`;
}

/* --------------------------------- Chamadas --------------------------------- */

const MESSAGES = {
  forbidden_role: "O seu papel na equipe não permite esta ação. Fale com o administrador da conta.",
  not_authenticated: "Sua sessão terminou. Entre de novo.",
  no_shop: "Esta conta não está ligada a nenhuma gráfica.",
  forbidden: "Sua conta não tem permissão para isso.",
  not_found: "Pedido não encontrado.",
  order_cancelled: "Este pedido está cancelado. Reabra o pedido para enviar uma nova versão.",
  missing_file: "Um dos arquivos não chegou ao servidor. Tente enviar de novo.",
  invalid_arts: "Não foi possível registrar as artes. Recarregue a página e tente de novo.",
  invalid_design: "Não foi possível registrar o mockup. Recarregue a página e tente de novo.",
  invalid_folder: "Não foi possível registrar o envio. Recarregue a página e tente de novo.",
  invalid_id: "Não foi possível registrar o envio. Recarregue a página e tente de novo.",
  invalid_whatsapp: "WhatsApp inválido. Use DDI + DDD + número (ex.: 55 93 98410-2544).",
  invalid_name: "Informe um nome com até 80 letras.",
  invalid_email: "E-mail inválido.",
  too_many_files: "Esta versão já tem arquivos demais.",
  files_remain: "Ainda há arquivos deste pedido no armazenamento.",
  invalid_measures: "Não foi possível salvar as medidas. Confira os números e tente de novo.",
  invalid_preferences: "Uma das preferências tem um valor que não é aceito.",
  cannot_remove_self: "Você não pode tirar a si mesma da equipe.",
  read_only: "A assinatura está com o pagamento em aberto e a conta ficou só para consulta. Pague para voltar a criar e enviar.",
  order_limit: "Você chegou ao limite de projetos ativos do seu plano. Finalize ou cancele algum pedido, ou mude para o plano Profissional (ilimitado).",
  not_approved: "Só pedidos aprovados pelo cliente entram na produção.",
  invalid_stage: "Etapa de produção inválida. Recarregue a página.",
  seat_limit: "Todos os lugares do plano estão ocupados. Remova alguém da equipe ou fale com a Aval para aumentar o plano.",
};

export async function rpc(name, args) {
  try {
    return await callRpc(name, args);
  } catch (error) {
    if (MESSAGES[error.message]) {
      // a mensagem vai traduzida; "code" guarda o motivo dado pelo servidor
      const translated = new Error(MESSAGES[error.message]);
      translated.code = error.message;
      throw translated;
    }
    if (/check constraint/.test(error.message)) {
      throw new Error("Confira os campos: algum texto está vazio ou longo demais.");
    }
    throw error;
  }
}

async function uploadFile(path, blob, type, token) {
  let response;
  try {
    response = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${token}`,
        "Content-Type": type,
        // 1 hora: se o pedido for excluído, as cópias guardadas por navegadores e pela
        // rede de distribuição deixam de valer logo (os arquivos de uma versão nunca mudam,
        // então o único motivo para não guardar por mais tempo é a exclusão)
        "cache-control": "max-age=3600",
        "x-upsert": "false",
      },
      body: blob,
    });
  } catch {
    throw new Error(OFFLINE);
  }
  if (response.ok) return;

  // O armazenamento costuma responder 400 e pôr o código verdadeiro no corpo.
  let status = response.status;
  let detail = "";
  try {
    const data = await response.json();
    status = Number(data.statusCode) || status;
    detail = data.message || data.error || "";
  } catch {
    // resposta sem JSON
  }
  if (status === 409) return; // o arquivo já estava lá (nova tentativa do mesmo envio)
  if (status === 401 || status === 403) {
    throw new Error("O servidor recusou o envio dos arquivos. Saia, entre de novo e tente outra vez.");
  }
  if (status === 413) throw new Error("Um dos arquivos é grande demais para enviar (máximo 50 MB).");
  if (status === 415) throw new Error("Um dos arquivos está num formato que o servidor não aceita.");
  throw new Error(`Falha no envio dos arquivos (${status}). ${detail}`.trim());
}

/* ---------------------------- Envio de uma versão ---------------------------- */

function random(length) {
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

/**
 * Identificadores de um envio. São criados antes de enviar para que uma nova tentativa
 * (depois de uma queda de internet, por exemplo) não duplique o pedido nem a versão.
 */
export const newDraft = () => ({ orderId: crypto.randomUUID(), folder: random(20) });

/** Arquivo original de uma arte: o que a gráfica enviou ou, se a arte veio do servidor, o de lá. */
async function originalOf(art) {
  if (art.file) return art.file;
  if (!art.originalUrl) return null;
  try {
    const response = await fetch(art.originalUrl);
    if (!response.ok) return null;
    const blob = await response.blob();
    return new File([blob], art.fileName || "arte", { type: blob.type });
  } catch {
    return null; // sem o original, vai só a cópia do 3D
  }
}

function typeOf(file) {
  return file.type || TYPE_BY_EXTENSION[file.name.split(".").pop()?.toLowerCase()] || "";
}

/**
 * Envia os arquivos de uma versão para a pasta dela e devolve o que registrar no banco.
 * Cada parte leva a arte leve do 3D ("file") e, quando existe, o arquivo original para
 * impressão ("original"). Arte que já está no servidor (art.remote) não é enviada de novo.
 */
async function uploadVersionFiles({ shopId, orderId, folder, arts, preview }, onProgress) {
  const token = await getToken();
  const base = `${shopId}/${orderId}/${folder}`;
  const uploads = [];
  const payload = {};
  const sent = new Map(); // o mesmo arquivo em duas partes (as duas mangas) é enviado uma vez

  for (const [part, art] of Object.entries(arts)) {
    const slug = PART_FILES[part];
    if (!slug || !art?.img) continue;
    const place = { zoom: art.zoom, ox: art.ox, oy: art.oy, rot: Number(art.rot) || 0 };
    if (art.remote) {
      payload[part] = { ...art.remote, ...place };
      continue;
    }
    const key = art.file ? `${art.file.name}|${art.file.size}|${art.file.lastModified}` : `arte-${art.id}`;
    let entry = sent.get(key);
    if (!entry) {
      entry = { name: String(art.fileName || "").slice(0, 120), w: art.width || null, h: art.height || null };
      const light = await artToBlob(art.img);
      entry.file = `${slug}.${light.type === "image/webp" ? "webp" : "png"}`;
      uploads.push({ name: entry.file, blob: light, type: light.type });
      const original = await originalOf(art);
      const type = original ? typeOf(original) : "";
      if (original && ORIGINAL_TYPES[type] && original.size <= MAX_ORIGINAL_BYTES) {
        entry.original = `original-${slug}-${random(16)}.${ORIGINAL_TYPES[type]}`;
        uploads.push({ name: entry.original, blob: original, type });
        if (art.vector) entry.vector = true;
      }
      sent.set(key, entry);
    }
    payload[part] = { ...entry, ...place };
  }

  let previewName = null;
  if (preview) {
    previewName = `mockup.${preview.type === "image/webp" ? "webp" : "png"}`;
    uploads.push({ name: previewName, blob: preview, type: preview.type || "image/png" });
  }

  const total = uploads.length + 1; // + o registro no banco
  let done = 0;
  onProgress?.(done, total);
  await Promise.all(
    uploads.map(async (item) => {
      await uploadFile(`${base}/${item.name}`, item.blob, item.type, token);
      done += 1;
      onProgress?.(done, total);
    }),
  );
  return { arts: payload, preview: previewName, total };
}

/** ENVIAR PARA APROVAÇÃO: cria o pedido com a versão 01 e devolve o código do link. */
export async function createOrder({ draft, shopId, info, design, arts, preview }, onProgress) {
  const files = await uploadVersionFiles({ shopId, orderId: draft.orderId, folder: draft.folder, arts, preview }, onProgress);
  // Modelo só da vitrine: mesmo pedido, mas fora do limite do plano e sem link para cliente.
  if (info.showcase) {
    try {
      const made = await rpc("showcase_create_project", {
        p_id: draft.orderId,
        p_project: info.project,
        p_notes: info.notes || "",
        p_folder: draft.folder,
        p_design: design,
        p_arts: files.arts,
        p_preview: files.preview,
      });
      onProgress?.(files.total, files.total);
      return { ...made, folder: draft.folder, arts: files.arts, showcase: true };
    } catch (error) {
      // banco ainda sem a função: cria como antes (projeto em rascunho do cliente "Vitrine")
      if (!(error?.status === 404 || error?.code === "PGRST202")) throw error;
      const made = await rpc("create_order", {
        p_id: draft.orderId, p_project: info.project, p_client: info.client || "Vitrine", p_description: "",
        p_notes: info.notes || "", p_folder: draft.folder, p_design: design, p_arts: files.arts, p_preview: files.preview,
      });
      await rpc("set_internal_stage", { p_order: made.id, p_stage: "draft", p_note: "" }).catch(() => {});
      onProgress?.(files.total, files.total);
      return { ...made, folder: draft.folder, arts: files.arts };
    }
  }
  const result = await rpc("create_order", {
    p_id: draft.orderId,
    p_project: info.project,
    p_client: info.client,
    p_description: info.description || "",
    p_notes: info.notes || "",
    p_folder: draft.folder,
    p_design: design,
    p_arts: files.arts,
    p_preview: files.preview,
  });
  onProgress?.(files.total, files.total);
  return { ...result, folder: draft.folder, arts: files.arts };
}

/** NOVA VERSÃO de um pedido: a anterior fica no histórico e o pedido volta para pendente. */
export async function addVersion({ draft, shopId, orderId, design, arts, preview, note }, onProgress) {
  const files = await uploadVersionFiles({ shopId, orderId, folder: draft.folder, arts, preview }, onProgress);
  const result = await rpc("add_version", {
    p_order: orderId,
    p_folder: draft.folder,
    p_design: design,
    p_arts: files.arts,
    p_preview: files.preview,
    p_note: note || "",
  });
  onProgress?.(files.total, files.total);
  return { ...result, folder: draft.folder, arts: files.arts };
}

/* ------------------------------ Painel da gráfica ------------------------------ */

export const listOrders = () => rpc("list_orders");
export const getOrder = (id) => rpc("get_order", { p_order: id });
export const updateOrder = (id, info) =>
  rpc("update_order", {
    p_order: id,
    p_project: info.project,
    p_client: info.client,
    p_description: info.description || "",
    p_notes: info.notes || "",
  });
export const cancelOrder = (id, reason) => rpc("cancel_order", { p_order: id, p_reason: reason || "" });
export const reopenOrder = (id) => rpc("reopen_order", { p_order: id });
export const revokeLink = (id) => rpc("revoke_link", { p_order: id });
export const renewLink = (id) => rpc("renew_link", { p_order: id });
/** Registra no histórico que o link foi copiado ("link_copied") ou enviado ("link_sent"). */
/* -------------------------------- Produção -------------------------------- */

// Etapas depois da aprovação (seção 13 do setup.sql). "fila" = aprovado, ainda não começou.
export const PRODUCTION_STAGES = [
  { id: "fila", label: "Aprovado, na fila", short: "Na fila", icon: "fa-inbox" },
  { id: "preparacao", label: "Preparação", short: "Preparação", icon: "fa-scissors" },
  { id: "producao", label: "Em produção", short: "Produção", icon: "fa-industry" },
  { id: "finalizado", label: "Finalizado", short: "Finalizado", icon: "fa-flag-checkered" },
];
export const stageOf = (order) => order?.production_stage || "fila";
/** O banco já tem a produção instalada? (a lista de pedidos traz o campo, mesmo vazio) */
export const hasProduction = (orders) => orders.length === 0 || orders.some((order) => "production_stage" in order);
export const setProduction = (id, { stage, due, owner, note }) =>
  rpc("set_production", {
    p_order: id,
    p_stage: stage === "fila" ? "" : stage,
    p_due: due || null,
    p_owner: owner || "",
    p_note: note || "",
  });

export const logLink = (id, type) => rpc("log_link", { p_order: id, p_type: type }).catch(() => {});

/* --------------------------- Excluir um pedido --------------------------- */

async function storageCall(method, path, body) {
  const token = await getToken();
  const response = await fetch(`${SUPABASE_URL}/storage/v1/object/${path}`, {
    method,
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`armazenamento ${response.status}`);
  return response.json();
}

/**
 * Apaga do armazenamento todos os arquivos de um pedido JÁ excluído.
 * O servidor só deixa apagar arquivos de pedidos excluídos; os de pedidos ativos são intocáveis.
 */
async function purgeOrderFiles(folder, orderId) {
  const list = (prefix) =>
    storageCall("POST", `list/${BUCKET}`, { prefix, limit: 1000, offset: 0, sortBy: { column: "name", order: "asc" } });
  const paths = [];
  for (const entry of await list(folder)) {
    if (entry.id) {
      paths.push(`${folder}/${entry.name}`); // arquivo solto na pasta do pedido
      continue;
    }
    for (const file of await list(`${folder}/${entry.name}`)) {
      if (file.id) paths.push(`${folder}/${entry.name}/${file.name}`);
    }
  }
  for (let i = 0; i < paths.length; i += 100) {
    await storageCall("DELETE", BUCKET, { prefixes: paths.slice(i, i + 100) });
  }
  // o servidor confere que não sobrou nada antes de dar a limpeza por feita
  await rpc("finish_cleanup", { p_order: orderId });
}

/**
 * EXCLUIR PEDIDO: apaga o pedido, as versões, as respostas e o histórico; o link do cliente
 * deixa de funcionar. Em seguida apaga os arquivos. Não dá para desfazer.
 * Devolve { filesRemoved }: false se os arquivos ficaram para a próxima tentativa.
 */
export async function deleteOrder(id) {
  const result = await rpc("delete_order", { p_order: id });
  try {
    await purgeOrderFiles(result.base, id);
    return { filesRemoved: true };
  } catch {
    return { filesRemoved: false }; // o painel tenta de novo ao abrir (retryCleanups)
  }
}

/** Termina de apagar os arquivos de pedidos excluídos cuja limpeza ficou pela metade. */
export async function retryCleanups() {
  const pending = (await rpc("pending_cleanups")) || [];
  for (const item of pending) {
    try {
      await purgeOrderFiles(item.base, item.order);
    } catch {
      // sem conexão ou sem permissão agora: fica para a próxima abertura do painel
    }
  }
}

/* ------------------------------ Arquivos e 3D ------------------------------ */

/** Endereço público de um arquivo de uma versão. */
export function fileUrl(base, folder, file) {
  if (!base || !FOLDER_NAME.test(folder || "") || !FILE_NAME.test(file || "")) return "";
  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${base}/${folder}/${file}`;
}

/**
 * Converte uma versão guardada no formato do visualizador 3D:
 * { mockup, arts } onde cada arte tem o endereço da imagem e a posição.
 */
export function versionToMockup({ name, base, folder, design, arts }) {
  const mockup = normalizeMockup({ name, view: design?.view, spinning: design?.spinning, design });
  const remote = {};
  Object.entries(arts || {}).forEach(([part, art]) => {
    const url = PART_FILES[part] ? fileUrl(base, art?.folder || folder, art?.file) : "";
    if (!url) return;
    remote[part] = { url, zoom: Number(art.zoom) || 1, ox: Number(art.ox) || 0, oy: Number(art.oy) || 0, rot: Number(art.rot) || 0 };
  });
  return { mockup, arts: remote };
}

/* ----------------------------- Página do cliente ----------------------------- */

export async function publicRpc(name, args) {
  if (!SUPABASE_URL) throw new Error("not-configured");
  const call = (bearer) =>
    fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: "POST",
      // As chaves novas do Supabase (sb_publishable_...) não são JWT: vão só no "apikey".
      headers: {
        apikey: SUPABASE_KEY,
        ...(bearer && !bearer.startsWith("sb_") ? { Authorization: `Bearer ${bearer}` } : {}),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
    });
  let response;
  try {
    // A gráfica conferindo o próprio link (logada neste navegador) se identifica, para o
    // servidor não contar a visita como abertura do cliente.
    const own = hasSession() ? await getToken().catch(() => null) : null;
    response = await call(own || SUPABASE_KEY);
    if (response.status === 401 && own) response = await call(SUPABASE_KEY);
  } catch {
    throw new Error("offline");
  }
  if (!response.ok) throw new Error("offline");
  return response.json();
}

/** O que a página de aprovação mostra, ou { error } (link inexistente, revogado, cancelado...). */
export const clientView = (token) => publicRpc("client_view", { p_token: token });

/**
 * Resposta do cliente. O servidor devolve { result }:
 * "ok", "already" (já havia resposta), "outdated" (há versão nova), "invalid", "revoked",
 * "cancelled", "not_found" ou "rate_limited".
 */
export const clientDecide = ({ token, version, action, identity, message }) =>
  publicRpc("client_decide", {
    p_token: token,
    p_version: version,
    p_action: action,
    p_identity: identity,
    p_message: message || "",
  });
