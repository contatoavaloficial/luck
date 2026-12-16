// AI Design Studio: conversa com o banco (funções studio_*), com o armazenamento privado "studio"
// e com a rota /api/studio (reconstrução e recargas).

import { useEffect, useState } from "react";
import { SUPABASE_KEY, SUPABASE_URL, callRpc, getToken, hasSession } from "../auth.js";

const MESSAGES = {
  studio_unavailable: "O AI Design Studio ainda não está liberado para a sua gráfica.",
  trial_used: "O teste grátis do Studio já foi usado nesta gráfica.",
  trial_unavailable: "O teste grátis do Studio não está disponível agora.",
  not_found: "Reconstrução não encontrada.",
  not_ready: "A reconstrução ainda não terminou.",
  stale_document: "Esta arte foi alterada em outra aba ou por outra pessoa. Recarregue para ver a versão mais nova.",
  document_too_large: "A composição ficou grande demais para salvar. Remova algumas camadas de imagem.",
  invalid_document: "Não deu para salvar as camadas.",
  not_owner: "Só a dona da conta vê o consumo e as compras.",
  read_only: "A conta está só para consulta (pagamento em atraso).",
  forbidden: "Só os sócios da Aval acessam este painel.",
  reason_required: "Escreva a justificativa (pelo menos 5 letras).",
  insufficient_balance: "A gráfica não tem esse saldo para retirar.",
  invalid_amount: "Quantidade inválida.",
  invalid_packs: "Pacotes inválidos: confira nome, créditos e preço.",
  invalid_field: "Campo inválido.",
};

export async function rpc(name, args) {
  try {
    return await callRpc(name, args);
  } catch (error) {
    const known = MESSAGES[error.message];
    if (known) {
      const translated = new Error(known);
      translated.code = error.message;
      throw translated;
    }
    throw error;
  }
}

export const studioOverview = () => rpc("studio_overview");
export const startTrial = () => rpc("studio_start_trial");
export const getJob = (id) => rpc("studio_job", { p_job: id });
export const saveDocument = (id, document, rev) => rpc("studio_save_document", { p_job: id, p_document: document, p_rev: rev });
export const studioUsage = () => rpc("studio_usage");
export const adminOverview = () => rpc("studio_admin_overview");
export const adminAdjust = (shop, amount, reason, days) =>
  rpc("studio_admin_adjust", { p_shop: shop, p_amount: amount, p_reason: reason, p_days: days || null });
export const adminSuspend = (shop, on, reason) => rpc("studio_admin_suspend", { p_shop: shop, p_on: on, p_reason: reason });
export const adminBeta = (shop, on) => rpc("studio_admin_beta", { p_shop: shop, p_on: on });
export const adminConfig = (patch, reason) => rpc("studio_admin_config", { p_patch: patch, p_reason: reason });

/** Chama /api/studio. Lança Error com a mensagem do servidor (e .status/.need). */
export async function api(body) {
  let response;
  try {
    response = await fetch("/api/studio", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await getToken()}` },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Sem conexão com o servidor. Confira a internet e tente de novo.");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `Erro ${response.status}`);
    error.status = response.status;
    error.need = data.need;
    throw error;
  }
  return data;
}

const objectPath = (path) => path.split("/").map(encodeURIComponent).join("/");

/** Envia a imagem para a pasta privada da gráfica. */
export async function uploadInput(path, blob) {
  const response = await fetch(`${SUPABASE_URL}/storage/v1/object/studio/${objectPath(path)}`, {
    method: "POST",
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${await getToken()}`, "Content-Type": blob.type, "x-upsert": "true" },
    body: blob,
  }).catch(() => null);
  if (!response) throw new Error("Sem conexão com o servidor. Confira a internet e tente de novo.");
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const status = Number(data.statusCode) || response.status;
    if (status === 413) throw new Error("Imagem grande demais (máximo 20 MB).");
    if (status === 401 || status === 403) throw new Error("O servidor recusou o envio. Saia, entre de novo e tente outra vez.");
    throw new Error(`Falha no envio da imagem (${status}).`);
  }
}

const cache = new Map();
/** Baixa um arquivo privado da gráfica (com a sessão) e devolve um Blob. */
export async function downloadFile(path) {
  if (cache.has(path)) return cache.get(path);
  const promise = (async () => {
    const response = await fetch(`${SUPABASE_URL}/storage/v1/object/authenticated/studio/${objectPath(path)}`, {
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${await getToken()}` },
    });
    if (!response.ok) throw new Error("Não deu para abrir o arquivo da reconstrução.");
    return response.blob();
  })();
  cache.set(path, promise);
  promise.catch(() => cache.delete(path));
  return promise;
}

/** Endereço local (blob:) de um arquivo privado, para mostrar na tela. */
export async function fileObjectUrl(path) {
  return URL.createObjectURL(await downloadFile(path));
}

/** Mostra o botão do Studio só para gráficas liberadas (o servidor confere de novo em tudo). */
export function useStudioAllowed() {
  const [allowed, setAllowed] = useState(() => {
    try {
      return sessionStorage.getItem("aval:studio") === "1";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (!hasSession()) return undefined;
    let active = true;
    callRpc("studio_allowed")
      .then((yes) => {
        if (!active) return;
        setAllowed(yes === true);
        try {
          sessionStorage.setItem("aval:studio", yes === true ? "1" : "0");
        } catch {
          /* sem armazenamento */
        }
      })
      .catch(() => {}); // banco sem a função ainda: o botão não aparece
    return () => {
      active = false;
    };
  }, []);
  return allowed;
}
