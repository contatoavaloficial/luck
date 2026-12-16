/* eslint-env node */
// POST /api/teste — teste grátis de 3 dias, sem cartão.
// Cria a gráfica em teste (um teste por e-mail e por WhatsApp, para sempre) e manda o código de
// acesso para o e-mail. Os 3 dias contam a partir da primeira entrada (veja join_shop no setup.sql).

import { randomUUID } from "node:crypto";
import { sendMetaEvents } from "./_meta.js";
import { alertAdmins, clientIp, emailDomainOk, linkLead, missingConfig, readBody, rpc, sendAccessEmail, sendJson, userFromRequest } from "./_lib.js";

const ERRORS = {
  rate_limited: [429, "Muitos testes a partir desta conexão hoje. Tente amanhã ou fale com a gente pelo WhatsApp."],
  invalid_email: [400, "Confira o e-mail."],
  invalid_name: [400, "Preencha o nome da gráfica e o seu nome."],
  invalid_whatsapp: [400, "Confira o WhatsApp, com DDD."],
  already_customer: [409, "Este e-mail já tem acesso à Aval. Use \"Entrar\" para acessar."],
  trial_used: [409, "Este e-mail ou WhatsApp já usou o teste grátis. Para continuar, escolha um plano."],
};

export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { error: "Método não permitido." });
  const missing = missingConfig(["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]);
  if (missing.length) {
    console.error("teste: faltam variáveis", missing);
    return sendJson(res, 503, { error: "O teste grátis ainda não está disponível. Fale com a gente pelo WhatsApp." });
  }
  let body;
  try {
    body = await readBody(req);
  } catch {
    return sendJson(res, 400, { error: "Pedido inválido." });
  }
  // Campo isca (anti-robô): antes devolvia um "ok" falso e não criava nada. Navegadores com
  // preenchimento automático (ex.: Safari/Instagram) podem preencher o campo e a pessoa ficava
  // esperando um código que nunca saía. Agora só registra no log; e-mail confirmado e o limite
  // por IP já seguram robôs, e testes nunca usados somem em 24 h (purge_unverified_trials).
  if (body.website) console.warn("teste: campo isca preenchido", String(body.website).slice(0, 60));
  if (body.terms !== true) return sendJson(res, 400, { error: "Para começar, aceite os termos de uso." });

  const text = (value, max) => String(value || "").trim().slice(0, max);
  const email = text(body.email, 200).toLowerCase();
  if (!(await emailDomainOk(email))) {
    return sendJson(res, 400, { error: "Esse e-mail não existe. Confira o que vem depois do @ (ex.: gmail.com).", code: "invalid_email" });
  }
  let started;
  try {
    started = await rpc("trial_start", {
      p_email: email,
      p_shop_name: text(body.shopName, 80),
      p_owner_name: text(body.ownerName, 120),
      p_whatsapp: text(body.whatsapp, 30),
      p_ip: clientIp(req),
    });
  } catch (error) {
    const known = ERRORS[error.code];
    if (known) return sendJson(res, known[0], { error: known[1], code: error.code });
    console.error("teste: trial_start", error.message);
    return sendJson(res, 500, { error: "Não foi possível começar agora. Tente de novo em instantes." });
  }
  // Conversão para os anúncios (mesmo id que o pixel do navegador usa).
  // Correção de e-mail digitado errado não é um cadastro novo: não conta de novo para os anúncios.
  const emailChanged = Boolean(started?.emailChanged);
  // CRM dos sócios: origem do lead e aviso por e-mail (correção de e-mail não avisa de novo).
  const linked = linkLead(body, email, true).then(() => (emailChanged ? false : alertAdmins(email, "lead")));
  const eventId = emailChanged ? null : `teste-${randomUUID()}`;
  const conversion = emailChanged ? Promise.resolve() : sendMetaEvents(
    [
      { name: "Lead", id: eventId, email, phone: body.whatsapp, data: { content_name: "teste_3_dias" } },
      { name: "StartTrial", id: eventId, email, phone: body.whatsapp, value: 0, data: { content_name: "teste_3_dias" } },
    ],
    req,
  );
  // Quem já entrou com o código (e-mail confirmado) e caiu em "conta ainda não liberada" não precisa
  // de outro código: o teste fica ligado a esta conta na próxima leitura da gráfica (join_shop).
  const user = await userFromRequest(req).catch(() => null);
  if (user && user.email.toLowerCase() === email) {
    await Promise.all([conversion, linked]);
    return sendJson(res, 200, { ok: true, emailSent: false, verified: true, eventId, emailChanged });
  }
  try {
    await sendAccessEmail(email);
  } catch (error) {
    // O teste já está criado: a pessoa pede o código de novo na tela.
    console.error("teste: e-mail", error.message);
    await Promise.all([conversion, linked]);
    return sendJson(res, 200, { ok: true, emailSent: false, eventId, emailChanged });
  }
  await Promise.all([conversion, linked]);
  return sendJson(res, 200, { ok: true, emailSent: true, eventId, emailChanged });
}
