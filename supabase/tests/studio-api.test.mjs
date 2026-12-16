/* eslint-env node */
// Testa a rota /api/studio (reconstrução, retomada, recarga) e o webhook da recarga, com o banco
// local (PGlite), o armazenamento, o Gemini e o Asaas simulados. Não chama nenhum serviço de verdade.
// Uso: npm run test:studio

import { randomUUID } from "node:crypto";
import { createLocalDb } from "./base-local.mjs";

Object.assign(process.env, {
  EMAIL_DNS_CHECK: "off",
  SUPABASE_URL: "https://db.local",
  SUPABASE_SERVICE_ROLE_KEY: "service-key",
  ASAAS_API_KEY: "asaas-key",
  ASAAS_WEBHOOK_TOKEN: "segredo-do-webhook",
  SITE_URL: "https://aval.test",
  CRM_ALERTS: "off",
});

const db = await createLocalDb();
await db.exec("grant usage on schema public, auth to service_role");
const storage = new Map();
const calls = [];
const reply = (status, data) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

// Resposta do Gemini no formato da API (generateContent) — controlada por cada teste.
let gemini = () => ({ status: 503, body: { error: { message: "ocupado" } } });
const svgCamisa = `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 1200" width="900" height="1200">
<style>@import url('https://fonts.googleapis.com/css2?family=Anton');</style>
<g id="fundo"><rect width="900" height="1200" fill="#0b3d91"/></g>
<g id="logo-radio" onclick="alert(1)"><path d="M0 0L10 10Z" fill="#fff"/><image href="https://mal.com/x.png"/><image href="data:image/png;base64,iVBORw0KGgo="/></g>
<script>alert('x')</script>
<g id="numero-78"><text x="450" y="800" font-size="300" fill="#ffd200">78</text></g>
<g id="frase"><text x="450" y="1100" font-size="40" fill="#fff">104.9 FM</text></g></svg>`;
const geminiOk = () => ({
  status: 200,
  body: {
    candidates: [{ content: { parts: [
      { text: "pensando", thought: true },
      { inlineData: { mimeType: "image/svg+xml", data: Buffer.from(svgCamisa).toString("base64") } },
      { inlineData: { mimeType: "image/png", data: Buffer.from("PNGDATA").toString("base64") } },
    ] }, finishReason: "STOP" }],
    usageMetadata: { promptTokenCount: 48, candidatesTokenCount: 2268, thoughtsTokenCount: 2443, candidatesTokensDetails: [{ modality: "IMAGE", tokenCount: 1680 }, { modality: "TEXT", tokenCount: 588 }] },
  },
});

globalThis.fetch = async (input, options = {}) => {
  const url = String(input);
  calls.push({ url, options });
  const rpcMatch = url.match(/\/rest\/v1\/rpc\/(\w+)$/);
  if (rpcMatch) {
    const body = JSON.parse(options.body);
    const keys = Object.keys(body);
    try {
      await db.exec("set role service_role");
      const args = keys.map((key, i) => `${key} => $${i + 1}`).join(", ");
      const values = keys.map((key) => (body[key] !== null && typeof body[key] === "object" ? JSON.stringify(body[key]) : body[key]));
      const rows = (await db.query(`select public.${rpcMatch[1]}(${args}) as r`, values)).rows;
      return reply(200, rows[0].r);
    } catch (error) {
      return reply(400, { message: error.message });
    } finally {
      await db.exec("reset role");
    }
  }
  if (url.endsWith("/auth/v1/user")) {
    const token = (options.headers.Authorization || "").replace("Bearer ", "");
    const users = { "t-dona": U.dona, "t-equipe": U.equipe };
    return users[token] ? reply(200, { id: users[token], email: `${token}@x.com` }) : reply(401, {});
  }
  const st = url.match(/\/storage\/v1\/object\/studio\/(.+)$/);
  if (st) {
    const path = decodeURIComponent(st[1]);
    if (options.method === "POST") {
      storage.set(path, Buffer.from(options.body));
      return reply(200, { Key: path });
    }
    return storage.has(path) ? new Response(storage.get(path)) : reply(404, {});
  }
  if (url.includes("generativelanguage.googleapis.com")) {
    const out = gemini(JSON.parse(options.body), options.headers);
    return reply(out.status, out.body);
  }
  if (url.endsWith("/v3/customers")) return reply(200, { id: "cus_studio" });
  if (url.endsWith("/v3/payments")) return reply(200, { id: "pay_studio1", invoiceUrl: "https://asaas/i/s1" });
  if (url.endsWith("/v3/payments/pay_studio1/pixQrCode")) return reply(200, { encodedImage: "iVBOR", payload: "pix-studio", expirationDate: "2026-12-20" });
  return reply(404, {});
};

const U = { dona: randomUUID(), equipe: randomUUID() };
await db.query("insert into auth.users (id, email, email_confirmed_at) values ($1, 'dona@g.com', now()), ($2, 'eq@g.com', now())", [U.dona, U.equipe]);
const shop = (await db.query("insert into public.shops (name, plan, status, current_period_end) values ('Gráfica', 'gratis', 'trialing', now() + interval '3 days') returning id")).rows[0].id;
await db.query("insert into public.shop_members (user_id, shop_id, role) values ($1, $3, 'owner'), ($2, $3, 'staff')", [U.dona, U.equipe, shop]);
await db.query("insert into public.studio_beta (shop_id) values ($1)", [shop]);

const { default: studio, processJob } = await import("../../api/studio.js");
const { default: webhook } = await import("../../api/asaas-webhook.js");
const { sanitizeSvg } = await import("../../api/_studio-svg.js");
const { nearestRatio, costOf } = await import("../../api/_studio-ai.js");

function call(handler, { body = {}, token = "t-dona", headers = {} } = {}) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200, headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      end(data) { resolve({ status: this.statusCode, body: JSON.parse(data) }); },
    };
    handler({ method: "POST", body, url: "/", headers: { authorization: token ? `Bearer ${token}` : "", ...headers } }, res);
  });
}
let passed = 0;
const failures = [];
function check(name, condition, detail = "") {
  if (condition) passed += 1;
  else failures.push(`${name}${detail ? ` → ${detail}` : ""}`);
}
const row = async (id) => (await db.query("select * from public.studio_jobs where id = $1", [id])).rows[0];
const balance = async () => Number((await db.query("select coalesce(sum(remaining),0)::int n from public.studio_credit_lots where shop_id = $1 and (expires_at is null or expires_at > now())", [shop])).rows[0].n);
async function waitDone(id) {
  for (let i = 0; i < 200; i += 1) {
    const r = await row(id);
    if (r && ["done", "failed", "queued"].includes(r.status) && r.lease_until === null) return r;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return row(id);
}
function upload() {
  const id = randomUUID();
  const path = `${shop}/${id}/entrada.png`;
  storage.set(path, Buffer.from("imagem"));
  return { jobId: id, path, mime: "image/png", w: 900, h: 1200, bytes: 6, mode: "art", name: "Rádio Tubá" };
}

/* SVG: limpeza e validação */
const clean = sanitizeSvg(svgCamisa);
check("SVG válido é aceito com tamanho", clean.ok && clean.width === 900 && clean.height === 1200);
check("SVG perde script, on* e link externo", !/script|onclick|mal\.com|@import|googleapis/i.test(clean.svg), clean.svg);
check("SVG mantém textos e imagem embutida", clean.stats.texts === 2 && /data:image\/png/.test(clean.svg));
check("resposta sem SVG é recusada", !sanitizeSvg("<html>oi</html>").ok && !sanitizeSvg("").ok);
check("proporção mais próxima (900x1200 = 3:4)", nearestRatio(900, 1200) === "3:4" && nearestRatio(1000, 1000) === "1:1");
check("custo pelo uso de tokens (~US$ 0,07)", Math.abs(costOf({ input_tokens: 48, image_tokens: 1680, text_tokens: 588, thought_tokens: 2443 }) - 0.0730) < 0.001);

/* Sem IA configurada */
check("sem login é recusado", (await call(studio, { token: "" })).status === 401);
const semIa = await call(studio, { body: { action: "start", ...upload() } });
check("sem chave da IA: avisa e não cobra", semIa.status === 503 && /não foi configurada/.test(semIa.body.error), JSON.stringify(semIa));

process.env.STUDIO_PROVIDER = "simulado";
process.env.STUDIO_TEST_EMAILS = "outra@x.com";
const fora = await call(studio, { body: { action: "start", ...upload() } });
check("modo de teste: conta fora da lista não usa", fora.status === 503, JSON.stringify(fora));
delete process.env.STUDIO_PROVIDER;
delete process.env.STUDIO_TEST_EMAILS;

process.env.GEMINI_API_KEY = "chave-teste";
await call(studio, { body: {} }); // nada
check("sem créditos: 402", (await call(studio, { body: { action: "start", ...upload() } })).status === 402);
await db.query("set role postgres").catch(() => {});
await db.query("insert into public.studio_accounts (shop_id, trial_started_at, trial_ends_at) values ($1, now(), now() + interval '3 days')", [shop]);
await db.query("insert into public.studio_credit_lots (shop_id, kind, amount, remaining, expires_at, source_ref) values ($1, 'trial', 5, 5, now() + interval '3 days', 'trial')", [shop]);

/* Fluxo completo com o Gemini (simulado no formato real da API) */
gemini = (body, headers) => {
  const cfg = body.generationConfig;
  const ok = cfg.imageConfig.task === "SVG_LAYERING" && cfg.imageConfig.aspectRatio === "3:4" && body.contents[0].parts[0].inlineData.mimeType === "image/png" && headers["x-goog-api-key"] === "chave-teste";
  return ok ? geminiOk() : { status: 400, body: { error: { message: "pedido errado" } } };
};
const u1 = upload();
const s1 = await call(studio, { body: { action: "start", ...u1 } });
check("início responde na hora (202) e já processa", s1.status === 202 && s1.body.job.status === "running", JSON.stringify(s1));
const r1 = await waitDone(u1.jobId);
check("reconstrução concluída", r1.status === "done" && r1.credit_state === "charged", JSON.stringify(r1));
check("SVG limpo e prévia guardados na pasta da tarefa", storage.has(r1.svg_path) && !/script/.test(storage.get(r1.svg_path).toString()) && storage.has(r1.preview_path));
check("custo e uso registrados", Number(r1.cost_usd) > 0.06 && r1.usage.image_tokens === 1680 && r1.model === "gemini-nano-banana-3", JSON.stringify(r1.usage));
check("confiança e avisos", r1.confidence === "alta" && Array.isArray(r1.warnings));
check("gastou 1 crédito", (await balance()) === 4);
check("repetir o início não cobra de novo", (await call(studio, { body: { action: "start", ...u1 } })).status === 202 && (await balance()) === 4);

/* Falha passageira: volta para a fila; retomar não cobra de novo; tentativas esgotadas devolvem */
gemini = () => ({ status: 503, body: { error: { message: "ocupado" } } });
const u2 = upload();
await call(studio, { body: { action: "start", ...u2 } });
let r2 = await waitDone(u2.jobId);
check("IA ocupada: tarefa volta para a fila", r2.status === "queued" && r2.credit_state === "reserved" && (await balance()) === 3, JSON.stringify(r2));
await call(studio, { body: { action: "resume", jobId: u2.jobId }, token: "t-equipe" });
r2 = await waitDone(u2.jobId);
await call(studio, { body: { action: "resume", jobId: u2.jobId } });
r2 = await waitDone(u2.jobId);
check("depois de 3 tentativas: falhou e devolveu o crédito", r2.status === "failed" && r2.credit_state === "refunded" && (await balance()) === 4, JSON.stringify(r2));

/* Resultado sem SVG e recusa definitiva */
gemini = () => ({ status: 200, body: { candidates: [{ finishReason: "SAFETY", content: { parts: [] } }] } });
const u3 = upload();
await call(studio, { body: { action: "start", ...u3 } });
const r3 = await waitDone(u3.jobId);
check("IA recusou: falha na hora e devolve", r3.status === "failed" && r3.credit_state === "refunded" && /recusou/.test(r3.error) && (await balance()) === 4, JSON.stringify(r3));
gemini = () => ({ status: 200, body: { candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/svg+xml", data: Buffer.from("<svg>sem nada</svg>").toString("base64") } }] } }] } });
const u4 = upload();
await call(studio, { body: { action: "start", ...u4 } });
const r4 = await waitDone(u4.jobId);
check("SVG com defeito não é entregue (tenta de novo, sem cobrar)", r4.status === "queued" && r4.svg_path === null && /defeito/.test(r4.error), JSON.stringify(r4));

/* Entrada de outra gráfica ou inválida */
check("arquivo de outra pasta é recusado", (await call(studio, { body: { action: "start", ...upload(), path: `${randomUUID()}/${randomUUID()}/x.png` } })).status === 400);
check("formato não aceito é recusado", (await call(studio, { body: { action: "start", ...upload(), mime: "image/gif" } })).status === 400);

/* Recarga (Asaas simulado) */
const eq = await call(studio, { body: { action: "topup", pack: "basico" }, token: "t-equipe" });
check("funcionário não compra recarga", eq.status === 403, JSON.stringify(eq));
const semDoc = await call(studio, { body: { action: "topup", pack: "basico" } });
check("sem cliente no Asaas pede CPF/CNPJ", semDoc.status === 422 && semDoc.body.need === "document");
const t1 = await call(studio, { body: { action: "topup", pack: "basico", document: "52998224725", name: "Ana Dona" } });
check("recarga gera cobrança com Pix", t1.status === 200 && t1.body.pix?.payload === "pix-studio" && t1.body.price === 30 && t1.body.credits === 5, JSON.stringify(t1));
const pay = calls.find((c) => c.url.endsWith("/v3/payments"));
const payBody = JSON.parse(pay.options.body);
check("cobrança avulsa com referência da recarga", payBody.value === 30 && payBody.externalReference === `studio:${t1.body.topup}` && payBody.billingType === "UNDEFINED");
check("clique duplo reaproveita a mesma cobrança", (await call(studio, { body: { action: "topup", pack: "basico" } })).body.payment === "pay_studio1" && calls.filter((c) => c.url.endsWith("/v3/payments")).length === 1);
check("créditos não entram antes do pagamento (1 reservado na fila)", (await balance()) === 3);
const hook = (event, id = "evt_1") =>
  call(webhook, { token: "", headers: { "asaas-access-token": "segredo-do-webhook" }, body: { id, event, payment: { id: "pay_studio1", status: "CONFIRMED", value: 30, externalReference: `studio:${t1.body.topup}` } } });
check("aviso de pagamento libera 5 créditos", (await hook("PAYMENT_CONFIRMED")).status === 200 && (await balance()) === 8);
check("aviso repetido não duplica", (await hook("PAYMENT_RECEIVED", "evt_2")).status === 200 && (await hook("PAYMENT_CONFIRMED", "evt_1")).status === 200 && (await balance()) === 8);
check("webhook sem token é recusado", (await call(webhook, { token: "", body: { event: "PAYMENT_CONFIRMED" } })).status === 401);

/* processJob nunca lança, mesmo sem a imagem */
const lost = upload();
storage.delete(lost.path);
gemini = geminiOk;
await call(studio, { body: { action: "start", ...lost } });
const rl = await waitDone(lost.jobId);
check("imagem sumida: falha e devolve", rl.status === "failed" && rl.credit_state === "refunded", JSON.stringify(rl));
check("processJob exportado", typeof processJob === "function");

console.log(`\n${passed} verificações da rota do Studio passaram, ${failures.length} falharam.`);
if (failures.length) {
  failures.forEach((f) => console.log(`  FALHOU: ${f}`));
  process.exit(1);
}
process.exit(0);
