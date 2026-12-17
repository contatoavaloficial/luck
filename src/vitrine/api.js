// Showcase (vitrine pública de cada gráfica). Tudo é conferido no servidor
// (supabase/setup.sql, seção 17): cada chamada do painel só enxerga a gráfica da conta logada,
// e o visitante só recebe a vitrine publicada e os modelos publicados.
//
// Os modelos da vitrine são REFERÊNCIAS a uma versão de um projeto do editor 3D: a imagem do
// card é o mockup que a versão já guarda e o 3D usa as mesmas artes e o mesmo motor do editor.

import { SUPABASE_KEY, SUPABASE_URL, getToken } from "../auth.js";
import { fileUrl, publicRpc, rpc } from "../orders.js";

export { notInstalled } from "../library.js";

/* ------------------------------ painel da gráfica ------------------------------ */

export const loadShowcase = () => rpc("showcase_admin");
export const loadProjects = () => rpc("showcase_projects");
export const slugFree = (slug) => rpc("showcase_slug_free", { p_slug: slug });
export const saveShowcase = (patch) => rpc("showcase_save", { p: patch });
export const saveCategory = (id, name, active = true) =>
  rpc("showcase_save_category", { p_id: id || null, p_name: name, p_active: active });
export const deleteCategory = (id) => rpc("showcase_delete_category", { p_id: id });
export const saveItem = ({ id, orderId, version, title, description, category, cover, published }) =>
  rpc("showcase_save_item", {
    p_id: id || null,
    p_order: orderId,
    p_version: version,
    p_title: title,
    p_description: description || "",
    p_category: category || null,
    p_cover: cover || null,
    p_published: published,
  });
export const setPublished = (id, published) => rpc("showcase_set_published", { p_id: id, p_published: published });
export const removeItem = (id) => rpc("showcase_remove_item", { p_id: id });
export const reorder = (kind, ids) => rpc("showcase_reorder", { p_kind: kind, p_ids: ids });
export const loadStats = (days = 30) => rpc("showcase_stats", { p_days: days });

/** Mensagens claras para os motivos que o servidor devolve. */
export const SHOWCASE_ERRORS = {
  invalid_slug: "Endereço inválido. Use de 3 a 40 letras minúsculas, números e hífen (sem acentos).",
  slug_taken: "Este endereço já é de outra gráfica. Escolha outro.",
  whatsapp_required: "Informe o WhatsApp comercial antes de publicar: é para ele que os clientes vão escrever.",
  invalid_whatsapp: "WhatsApp inválido. Use DDD + número, por exemplo (85) 98158-4808.",
  invalid_input: "Algum campo está num formato que não é aceito. Confira cores, site e redes sociais.",
  missing_file: "A imagem não terminou de enviar. Tente de novo.",
  category_exists: "Já existe uma categoria com esse nome.",
  invalid_name: "Dê um nome à categoria.",
  too_many_categories: "Limite de 30 categorias.",
  invalid_title: "Dê um nome comercial ao modelo.",
  project_not_found: "Projeto ou versão não encontrados (ou o projeto foi cancelado).",
  category_not_found: "Categoria não encontrada. Recarregue a página.",
  already_in_showcase: "Esta versão já está na vitrine. Edite o modelo que já existe.",
  showcase_full: "Limite de 500 modelos na vitrine.",
  not_found: "Não encontrado. Recarregue a página.",
  forbidden_role: "O seu papel na equipe não permite mudar a vitrine.",
};

export const errorText = (error) => SHOWCASE_ERRORS[error?.code] || SHOWCASE_ERRORS[error?.message] || error?.message || "Algo deu errado.";

/* ------------------------------ visitante (sem login) ------------------------------ */

export const fetchPage = (slug) => publicRpc("showcase_page", { p_slug: slug });
export const fetchModel = (slug, code) => publicRpc("showcase_model", { p_slug: slug, p_code: code });
/** Registra visita/clique. Nunca atrapalha a página: falhou, segue sem registrar. */
export function track(slug, code, type) {
  publicRpc("showcase_track", { p_slug: slug, p_code: code || null, p_type: type }).catch(() => {});
}

/* ------------------------------ endereços e imagens ------------------------------ */

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const CODE_RE = /^[a-z0-9]{8}$/;

/** Lê /vitrine/<slug>[/<código>] do endereço. */
export function parseShowcasePath(pathname = window.location.pathname) {
  const match = pathname.match(/^\/vitrine\/([^/?#]+)(?:\/([^/?#]+))?\/?$/);
  if (!match) return null;
  const slug = decodeURIComponent(match[1]).toLowerCase();
  const code = match[2] ? decodeURIComponent(match[2]).toLowerCase() : null;
  return { slug, code, valid: SLUG_RE.test(slug) && (!code || CODE_RE.test(code)) };
}

const origin = () => window.location.origin;
export const showcaseUrl = (slug) => `${origin()}/vitrine/${slug}`;
export const modelUrl = (slug, code) => `${origin()}/vitrine/${slug}/${code}`;

export function slugify(text) {
  return (text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

/** Imagem do card: a capa própria, se houver; senão o mockup da versão (sem cópia). */
export function cardImage(item) {
  if (item?.cover && /^[0-9a-f-]{36}\/[a-z0-9._-]{1,100}$/.test(item.cover)) {
    return `${SUPABASE_URL}/storage/v1/object/public/vitrine/${item.cover}`;
  }
  return item?.preview ? fileUrl(item.base, item.folder, item.preview) : "";
}

export function vitrineFileUrl(path) {
  if (!path || !/^[0-9a-f-]{36}\/[a-z0-9._-]{1,100}$/.test(path)) return "";
  return `${SUPABASE_URL}/storage/v1/object/public/vitrine/${path}`;
}

/* ------------------------------ WhatsApp ------------------------------ */

/** Só dígitos, com DDI. Número brasileiro sem DDI (10 ou 11 dígitos) ganha o 55. */
/** Site digitado de qualquer jeito ("www.loja.com", "Https://...", "http://..."): sempre https://. */
export function normalizeSite(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  return `https://${text.replace(/^[a-z]+:\/\//i, "")}`;
}

/** Usuário de rede social digitado de qualquer jeito ("@loja", "loja", link do perfil): só o usuário. */
export function normalizeHandle(raw, network = "instagram") {
  let text = String(raw || "").trim();
  const site = network === "facebook" ? /^(https?:\/\/)?(www\.|m\.)?(facebook|fb)\.com\//i : /^(https?:\/\/)?(www\.)?instagr(am\.com|\.am)\//i;
  text = text.replace(site, "").split(/[/?#]/)[0];
  return text.replace(/^@+/, "").replace(/\s+/g, "");
}

export function normalizePhone(raw) {
  let digits = String(raw || "").replace(/\D/g, "").replace(/^0+/, "");
  if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
  return digits;
}

export function validPhone(digits) {
  if (!/^[1-9][0-9]{9,14}$/.test(digits)) return false;
  if (digits.startsWith("55")) return digits.length === 12 || digits.length === 13;
  return true;
}

export function formatPhone(digits) {
  const d = String(digits || "");
  if (d.startsWith("55") && (d.length === 12 || d.length === 13)) {
    const local = d.slice(4);
    return `(${d.slice(2, 4)}) ${local.slice(0, local.length - 4)}-${local.slice(-4)}`;
  }
  return d ? `+${d}` : "";
}

/**
 * Link oficial do WhatsApp (wa.me) para o número DA GRÁFICA DA VITRINE, com a mensagem pronta.
 * kind: "interest" (Quero uma dessa) | "order" (Fazer uma encomenda)
 */
export function whatsappMessage(kind, { shopName, title, code, url }) {
  const intro =
    kind === "order"
      ? `Olá! Gostaria de solicitar um orçamento do modelo ${title} que encontrei no Showcase de vocês.\nGostaria de receber informações sobre quantidades, tamanhos, personalização e valores.`
      : `Olá! Encontrei o modelo ${title} na vitrine de vocês e gostaria de saber mais sobre ele.`;
  return `${intro}\n\nGráfica: ${shopName}\nModelo: ${title} (código ${code})\nLink: ${url}\nOrigem: vitrine Aval`;
}

export function whatsappLink(phone, text) {
  const digits = normalizePhone(phone);
  if (!validPhone(digits)) return "";
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/* ------------------------------ cores e legibilidade ------------------------------ */

function luminance(hex) {
  const value = /^#[0-9a-f]{6}$/i.test(hex || "") ? hex : "#000000";
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(value.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** Texto legível sobre uma cor (preto ou branco, o que contrastar mais). */
export const readableOn = (hex) => (contrast(hex, "#ffffff") >= contrast(hex, "#0b0f0d") ? "#ffffff" : "#0b0f0d");

/* ------------------------------ imagens enviadas ------------------------------ */

const OFFLINE = "Sem conexão com o servidor. Confira a internet e tente de novo.";

/** Reduz a imagem (lado maior até `max` px) e converte para WEBP leve. */
async function shrink(file, max) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Não foi possível abrir esta imagem."));
      image.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.85));
    if (!blob) throw new Error("Não foi possível preparar esta imagem.");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Envia uma capa (da vitrine ou de um modelo) para vitrine/<gráfica>/. Devolve o nome do arquivo. */
export async function uploadCover(shopId, file, max = 1600) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error("Use uma imagem PNG, JPG ou WEBP.");
  if (file.size > 15 * 1024 * 1024) throw new Error("Imagem grande demais (máximo 15 MB).");
  const blob = await shrink(file, max);
  if (blob.size > 5 * 1024 * 1024) throw new Error("Imagem grande demais mesmo depois de reduzida.");
  const token = await getToken();
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const name = `capa-${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}.webp`;
  let response;
  try {
    response = await fetch(`${SUPABASE_URL}/storage/v1/object/vitrine/${shopId}/${name}`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${token}`,
        "Content-Type": "image/webp",
        "cache-control": "max-age=31536000",
        "x-upsert": "false",
      },
      body: blob,
    });
  } catch {
    throw new Error(OFFLINE);
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const status = Number(data.statusCode) || response.status;
    if (status === 404) throw new Error("O espaço de imagens da vitrine ainda não foi criado no banco (falta rodar a atualização).");
    if (status === 401 || status === 403) throw new Error("O servidor recusou a imagem. Saia, entre de novo e tente outra vez.");
    throw new Error(`Falha ao enviar a imagem (${status}).`);
  }
  return name;
}

/** Imagem do QR Code (PNG em data URL) para o link. A biblioteca só carrega quando pedida. */
export async function qrDataUrl(text, size = 640) {
  const { default: QRCode } = await import("qrcode");
  return QRCode.toDataURL(text, { width: size, margin: 2, errorCorrectionLevel: "M", color: { dark: "#0b0f0d", light: "#ffffff" } });
}
