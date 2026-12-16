/* eslint-env node */
// POST /api/studio — AI Design Studio (precisa estar logado: Authorization: Bearer <token>).
//
//   { action: "start", jobId, path, mime, w, h, bytes, mode, name }
//       A imagem já foi enviada pelo site para o bucket privado "studio" (<gráfica>/<jobId>/...).
//       Reserva 1 crédito (studio_start_job), responde na hora e continua processando em segundo
//       plano (waitUntil): a pessoa pode sair da página e voltar depois.
//   { action: "resume", jobId }
//       A tela chama quando a tarefa parou (prazo da execução venceu): tenta de novo SEM cobrar.
//   { action: "topup", pack, document?, name? }
//       Recarga de créditos (só a dona): cobrança avulsa no Asaas (Pix, cartão ou boleto).
//       Os créditos só entram quando o Asaas confirma o pagamento (api/asaas-webhook.js).
//
// Variáveis: as de api/_lib.js e api/_studio-ai.js (GEMINI_API_KEY).

import { waitUntil } from "@vercel/functions";
import { SUPABASE_URL, asaas, missingConfig, paymentToken, pixFor, readBody, rpc, sendJson, userFromRequest } from "./_lib.js";
import { AiError, providerName, reconstruct } from "./_studio-ai.js";
import { assessResult, sanitizeSvg } from "./_studio-svg.js";

export const config = { maxDuration: 300 };

const env = (name) => (process.env[name] || "").trim();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);

const ERRORS = {
  no_shop: [403, "Sua conta não está ligada a uma gráfica."],
  read_only: [403, "A conta está só para consulta (pagamento em atraso). Regularize para usar o Studio."],
  subscription_inactive: [403, "A assinatura não está ativa."],
  studio_unavailable: [403, "O AI Design Studio ainda não está liberado para a sua gráfica."],
  studio_suspended: [403, "O uso do Studio foi suspenso nesta gráfica. Fale com a gente."],
  invalid_input: [400, "Arquivo inválido. Envie a imagem de novo."],
  too_many_running: [429, "Já há reconstruções em andamento. Espere terminar para começar outra."],
  daily_limit: [429, "Limite de reconstruções de hoje atingido. Tente amanhã."],
  budget_exceeded: [503, "O Studio atingiu o limite de uso de hoje. Tente mais tarde."],
  no_credits: [402, "Sem créditos. Compre uma recarga ou aguarde a renovação mensal."],
  not_owner: [403, "Só a dona da conta pode comprar créditos."],
  invalid_pack: [400, "Pacote inválido."],
  not_found: [404, "Reconstrução não encontrada."],
};

function fail(res, error, where) {
  const known = ERRORS[error.code] || Object.entries(ERRORS).find(([code]) => String(error.message).includes(code))?.[1];
  if (known) return sendJson(res, known[0], { error: known[1], code: error.code });
  console.error(`studio: ${where}`, error.message);
  return sendJson(res, 500, { error: "Não foi possível agora. Tente de novo." });
}

export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { error: "Método não permitido." });
  if (missingConfig(["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]).length) {
    return sendJson(res, 503, { error: "Indisponível agora." });
  }
  const user = await userFromRequest(req).catch(() => null);
  if (!user) return sendJson(res, 401, { error: "Entre de novo na sua conta." });
  let body;
  try {
    body = await readBody(req);
  } catch {
    return sendJson(res, 400, { error: "Pedido inválido." });
  }
  if (body.action === "start") return start(res, user, body);
  if (body.action === "resume") return resume(res, user, body);
  if (body.action === "topup") return topup(res, user, body);
  return sendJson(res, 400, { error: "Pedido inválido." });
}

// Modo de teste (STUDIO_PROVIDER=simulado ou gratis): só as contas de STUDIO_TEST_EMAILS (separadas por vírgula).
function testModeBlocked(user) {
  if (!["simulado", "gratis"].includes(providerName())) return false;
  const list = (process.env.STUDIO_TEST_EMAILS || "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  return list.length > 0 && !list.includes(String(user.email || "").toLowerCase());
}

async function start(res, user, body) {
  if (!providerName() || testModeBlocked(user)) return sendJson(res, 503, { error: "A inteligência artificial do Studio ainda não foi configurada." });
  const jobId = String(body.jobId || "");
  const path = String(body.path || "");
  const mime = String(body.mime || "");
  const w = Math.round(Number(body.w));
  const h = Math.round(Number(body.h));
  const bytes = Math.round(Number(body.bytes));
  if (!UUID.test(jobId) || !MIMES.has(mime) || !(w >= 64 && h >= 64 && w <= 8192 && h <= 8192) || !(bytes > 0 && bytes <= 20 * 1024 * 1024)) {
    return sendJson(res, 400, { error: "Imagem inválida. Use PNG, JPG ou WebP." });
  }
  let job;
  try {
    job = await rpc("studio_start_job", {
      p_user: user.id, p_job: jobId, p_mode: body.mode === "photo" ? "photo" : "art",
      p_name: String(body.name || "").slice(0, 80), p_input: path, p_mime: mime, p_w: w, p_h: h, p_bytes: bytes,
    });
  } catch (error) {
    return fail(res, error, "start");
  }
  const claimed = await rpc("studio_claim_job", { p_job: jobId, p_user: user.id, p_seconds: 300 }).catch(() => null);
  if (claimed) waitUntil(processJob(claimed));
  return sendJson(res, 202, { job: { ...job, status: claimed ? "running" : job.status } });
}

async function resume(res, user, body) {
  const jobId = String(body.jobId || "");
  if (!UUID.test(jobId)) return sendJson(res, 400, { error: "Pedido inválido." });
  let claimed;
  try {
    claimed = await rpc("studio_claim_job", { p_job: jobId, p_user: user.id, p_seconds: 300 });
  } catch (error) {
    return fail(res, error, "resume");
  }
  if (claimed) waitUntil(processJob(claimed));
  return sendJson(res, 200, { resumed: Boolean(claimed) });
}

/* --------------------------- processamento (em segundo plano) --------------------------- */

const stage = (id, name) => rpc("studio_job_stage", { p_job: id, p_stage: name }).catch(() => {});

/** Uma tentativa completa. Nunca lança: o resultado (ou o erro) vai para o banco. */
export async function processJob(job) {
  const started = Date.now();
  const folder = job.input_path.split("/").slice(0, 2).join("/");
  let partial = {};
  try {
    const image = await storageGet(job.input_path);
    await stage(job.id, "reconstruindo");
    const result = await reconstruct({ image, mime: job.input_mime, width: job.input_w, height: job.input_h, mode: job.mode });
    partial = result;
    await stage(job.id, "validando");
    const clean = sanitizeSvg(result.svg);
    if (!clean.ok) throw new AiError("O resultado da IA veio com defeito.", true, `SVG inválido: ${clean.problem}`);
    const { confidence, warnings } = assessResult(clean.stats, job.mode);
    if (result.provider === "simulado") {
      warnings.unshift("Modo de teste: a IA não foi usada. Esta é uma arte de exemplo, não a sua imagem.");
    }
    if (result.provider === "gratis") {
      warnings.unshift("Versão de teste grátis: a IA redesenhou a arte de forma aproximada. A versão paga separa as camadas com muito mais fidelidade.");
    }
    await stage(job.id, "salvando");
    const svgPath = `${folder}/camadas-${job.attempts}.svg`;
    await storagePut(svgPath, Buffer.from(clean.svg, "utf8"), "image/svg+xml");
    let previewPath = null;
    if (result.preview) {
      previewPath = `${folder}/previa-${job.attempts}.png`;
      await storagePut(previewPath, result.preview, "image/png");
    }
    await rpc("studio_finish_job", {
      p_job: job.id, p_ok: true, p_error: null, p_retry: false,
      p_result: {
        svg_path: svgPath, preview_path: previewPath, warnings, confidence,
        provider: result.provider, model: result.model, cost_usd: result.cost_usd,
        usage: { ...result.usage, svg: clean.stats }, duration_ms: Date.now() - started,
      },
    });
  } catch (error) {
    const retry = error instanceof AiError ? error.retry : true;
    const usageFrom = error.partial || partial;
    console.error("studio: tarefa", job.id, error.message, error.detail || "");
    await rpc("studio_finish_job", {
      p_job: job.id, p_ok: false, p_retry: retry,
      p_error: error instanceof AiError ? error.message : "Erro técnico ao reconstruir.",
      p_result: {
        provider: usageFrom.provider, model: usageFrom.model, cost_usd: usageFrom.cost_usd || 0,
        usage: { ...(usageFrom.usage || {}), [`erro_${job.attempts}`]: String(error.detail || error.message).slice(0, 200) },
        duration_ms: Date.now() - started,
      },
    }).catch((e) => console.error("studio: registrar falha", e.message));
  }
}

/* ------------------------------ armazenamento (service_role) ------------------------------ */

function storageHeaders(extra = {}) {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  return { apikey: key, ...(key.startsWith("sb_") ? {} : { Authorization: `Bearer ${key}` }), ...extra };
}
const objectUrl = (path) => `${SUPABASE_URL}/storage/v1/object/studio/${path.split("/").map(encodeURIComponent).join("/")}`;

async function storageGet(path) {
  const response = await fetch(objectUrl(path), { headers: storageHeaders() });
  if (!response.ok) throw new AiError("A imagem enviada não foi encontrada.", false, `storage ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

async function storagePut(path, data, type) {
  const response = await fetch(objectUrl(path), {
    method: "POST",
    headers: storageHeaders({ "Content-Type": type, "x-upsert": "true" }),
    body: data,
  });
  if (!response.ok) throw new Error(`storage put ${response.status}`);
}

/* ---------------------------------------- recargas ---------------------------------------- */

async function topup(res, user, body) {
  if (missingConfig(["ASAAS_API_KEY"]).length) return sendJson(res, 503, { error: "Pagamento indisponível agora." });
  let item;
  try {
    item = await rpc("studio_topup_create", { p_user: user.id, p_pack: String(body.pack || "").slice(0, 20) });
  } catch (error) {
    return fail(res, error, "topup");
  }
  try {
    if (!item.payment) {
      let customer = item.customer;
      if (!customer) {
        const document = String(body.document || "").replace(/\D/g, "");
        const name = String(body.name || "").trim().slice(0, 120);
        if (!/^(\d{11}|\d{14})$/.test(document) || name.length < 3) {
          return sendJson(res, 422, { error: "Informe o nome e o CPF ou CNPJ para emitir a cobrança.", need: "document" });
        }
        customer = (await asaas("/customers", {
          method: "POST",
          body: { name, cpfCnpj: document, email: item.owner_email, externalReference: `studio-shop:${item.id}`, notificationDisabled: true },
        })).id;
      }
      const due = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
      const payment = await asaas("/payments", {
        method: "POST",
        body: {
          customer, billingType: "UNDEFINED", value: Number(item.price), dueDate: due,
          description: `Aval AI Design Studio: ${item.name} (${item.credits} créditos) — ${item.shop_name}`,
          externalReference: `studio:${item.id}`,
        },
      });
      await rpc("studio_topup_attach", { p_topup: item.id, p_customer: customer, p_payment: payment.id, p_invoice: payment.invoiceUrl || null });
      item = { ...item, payment: payment.id, invoice_url: payment.invoiceUrl };
    }
    const pix = await pixFor(item.payment);
    return sendJson(res, 200, {
      topup: item.id, credits: item.credits, price: Number(item.price), payment: item.payment,
      token: paymentToken(item.payment), invoiceUrl: item.invoice_url, pix,
    });
  } catch (error) {
    console.error("studio: recarga asaas", error.message);
    return sendJson(res, 502, { error: "O sistema de pagamento não respondeu. Nada foi cobrado. Tente de novo." });
  }
}
