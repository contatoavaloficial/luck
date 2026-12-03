// Dados e configurações da gráfica logada (tela Configurações, medidas, preferências).
//
// Tudo é conferido no servidor (supabase/setup.sql, seção 8): cada chamada só enxerga
// a gráfica da conta logada, e só a dona muda nome, logo, equipe e preferências.

import { createContext, useContext } from "react";
import { SUPABASE_KEY, SUPABASE_URL, getToken } from "./auth.js";
import { rpc } from "./orders.js";

/** { shop, updateShop }: a gráfica logada e como mudar o que está guardado dela na tela. */
export const ShopContext = createContext(null);
export const useShop = () => useContext(ShopContext);

/** Preferências que valem quando a gráfica ainda não escolheu nada. */
export const DEFAULT_PREFERENCES = {
  default_gender: "masc",
  default_style: "manga",
  default_size: "M",
  default_dpi: 300,
  sample_measures: false,
  client_message: "",
};

export const DEFAULT_CLIENT_MESSAGE =
  "Olá, {cliente}! Segue o projeto \"{projeto}\" para você conferir e aprovar: {link}";

export const preferencesOf = (shop) => ({ ...DEFAULT_PREFERENCES, ...(shop?.preferences || {}) });

/** Mensagem ao cliente com os campos preenchidos ({cliente}, {projeto}, {link}, {grafica}). */
export function clientMessage(template, { client, project, link, shop }) {
  const text = (template || "").trim() || DEFAULT_CLIENT_MESSAGE;
  const filled = text
    .replace(/\{cliente\}/gi, client || "")
    .replace(/\{projeto\}/gi, project || "")
    .replace(/\{grafica\}/gi, shop || "")
    .replace(/\{link\}/gi, link || "");
  // o link vai sempre, mesmo que a mensagem personalizada tenha esquecido dele
  return /\{link\}/i.test(text) ? filled : `${filled} ${link}`.trim();
}

/** Endereço público do logo (marcas/<gráfica>/<arquivo>). */
export function logoUrl(path) {
  if (!path || !/^[0-9a-f-]{36}\/[a-z0-9._-]{1,80}$/.test(path)) return "";
  return `${SUPABASE_URL}/storage/v1/object/public/marcas/${path}`;
}

export const loadSettings = () => rpc("shop_settings");
export const updateShopInfo = (name, whatsapp) => rpc("update_shop", { p_name: name, p_whatsapp: whatsapp || "" });
export const savePreferences = (prefs) => rpc("save_preferences", { p_prefs: prefs });
export const saveMeasures = (measures) => rpc("save_measures", { p_measures: measures });
export const inviteMember = (email) => rpc("invite_member", { p_email: email });
export const removeMember = (userId) => rpc("remove_member", { p_user: userId });
export const cancelInvite = (email) => rpc("cancel_invite", { p_email: email });
export const removeLogo = () => rpc("set_logo", { p_file: "" });

const OFFLINE = "Sem conexão com o servidor. Confira a internet e tente de novo.";
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;

/** Reduz a imagem para no máximo 512 px (lado maior), em PNG para manter a transparência. */
async function shrinkLogo(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Não foi possível abrir esta imagem."));
      image.src = url;
    });
    const scale = Math.min(1, 512 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Não foi possível preparar esta imagem.");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Envia um logo novo e o deixa como o logo da gráfica. Devolve o caminho salvo. */
export async function uploadLogo(shopId, file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error("Use uma imagem PNG, JPG ou WEBP.");
  if (file.size > 15 * 1024 * 1024) throw new Error("Imagem grande demais (máximo 15 MB).");
  const blob = await shrinkLogo(file);
  if (blob.size > LOGO_MAX_BYTES) throw new Error("Imagem grande demais mesmo depois de reduzida.");
  const token = await getToken();
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const name = `logo-${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}.png`;
  let response;
  try {
    response = await fetch(`${SUPABASE_URL}/storage/v1/object/marcas/${shopId}/${name}`, {
      method: "POST",
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${token}`,
        "Content-Type": "image/png",
        "cache-control": "max-age=31536000",
        "x-upsert": "false",
      },
      body: blob,
    });
  } catch {
    throw new Error(OFFLINE);
  }
  if (!response.ok) {
    // o armazenamento costuma responder 400 com o código verdadeiro no corpo
    const data = await response.json().catch(() => ({}));
    const status = Number(data.statusCode) || response.status;
    if (status === 401 || status === 403) throw new Error("Só a dona da gráfica pode trocar o logo.");
    if (status === 413) throw new Error("Imagem grande demais para enviar.");
    throw new Error(`Falha ao enviar o logo (${status}).`);
  }
  return rpc("set_logo", { p_file: name });
}
