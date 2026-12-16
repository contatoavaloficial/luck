/* eslint-env node */
// POST /api/asaas-webhook — avisos do Asaas (pagamento confirmado, atraso, estorno, cancelamento).
//
// Configure no Asaas: Integrações > Webhooks > URL https://SEU-SITE/api/asaas-webhook,
// com o "Token de autenticação" igual a ASAAS_WEBHOOK_TOKEN. Eventos: cobranças e assinaturas.

import { sendMetaEvents } from "./_meta.js";
import { SITE_URL, alertAdmins, missingConfig, readBody, rpc, sameSecret, sendAccessEmail, sendJson, sendNotice } from "./_lib.js";

const brDate = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");

export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { error: "method" });
  const missing = missingConfig(["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "ASAAS_WEBHOOK_TOKEN"]);
  if (missing.length) {
    console.error("webhook: faltam variáveis", missing);
    return sendJson(res, 503, { error: "config" });
  }
  // Primeiro de tudo: o aviso veio mesmo do Asaas?
  if (!sameSecret(req.headers["asaas-access-token"], process.env.ASAAS_WEBHOOK_TOKEN.trim())) {
    return sendJson(res, 401, { error: "unauthorized" });
  }

  let body;
  try {
    body = await readBody(req);
  } catch {
    return sendJson(res, 400, { error: "body" });
  }
  const event = String(body.event || "");
  const payment = body.payment && typeof body.payment === "object" ? body.payment : null;
  const subscriptionId = payment?.subscription || body.subscription?.id || null;
  if (!event) return sendJson(res, 400, { error: "event" });
  const eventId = String(body.id || `${event}:${payment?.id || body.subscription?.id || ""}:${payment?.status || ""}`);

  // Recarga de créditos do AI Design Studio (cobrança avulsa, externalReference "studio:<recarga>").
  const studioRef = String(payment?.externalReference || "").match(/^studio:([0-9a-f-]{36})$/);
  if (studioRef && ["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED"].includes(event)) {
    try {
      const credited = await rpc("studio_topup_paid", { p_topup: studioRef[1], p_payment: String(payment.id), p_value: Number(payment.value) || 0 });
      if (credited.action === "credited" && credited.email) {
        await sendNotice(
          credited.email,
          "Aval: créditos do AI Design Studio liberados",
          `Recebemos o pagamento da recarga. ${credited.credits} créditos já estão no saldo da sua gráfica e podem ser usados por toda a equipe.`,
          { button: "Abrir o Studio", link: `${SITE_URL}/#/studio` },
        ).catch((error) => console.error("webhook: e-mail da recarga", error.message));
      }
    } catch (error) {
      console.error("webhook: recarga do studio", error.message);
      return sendJson(res, 500, { error: "db" }); // o Asaas tenta de novo (crédito é idempotente)
    }
  }

  let result;
  try {
    result = await rpc("billing_event", {
      p_event_id: eventId.slice(0, 200),
      p_event: event,
      p_subscription: subscriptionId,
      p_payment: payment
        ? {
            id: payment.id,
            status: payment.status,
            value: payment.value,
            dueDate: payment.dueDate,
            billingType: payment.billingType,
            invoiceUrl: payment.invoiceUrl,
          }
        : {},
    });
  } catch (error) {
    console.error("webhook: billing_event", error.message);
    return sendJson(res, 500, { error: "db" }); // o Asaas tenta de novo
  }

  try {
    if (result.action === "activated" && result.email) {
      await sendAccessEmail(result.email);
      await sendNotice(
        result.email,
        "Aval: pagamento confirmado, bem-vindo!",
        `Olá! Recebemos o seu pagamento e a sua conta na Aval está ativa.\n\nPara entrar, use o código de acesso que mandamos em outro e-mail (confira também o spam). Não precisa criar senha: sempre que quiser, peça um código novo na tela de entrada.\n\nDentro da Aval você monta o mockup 3D da camisa, manda o link para o cliente aprovar e acompanha tudo em um só lugar.\n\nQualquer dúvida, é só responder este e-mail.`,
        { button: "Entrar na Aval", link: `${SITE_URL}/` },
      );
    } else if (result.action === "reactivated" && result.email) {
      await sendNotice(
        result.email,
        "Aval: pagamento confirmado",
        `Olá! Recebemos o seu pagamento e a assinatura da Aval está ativa. Tudo o que você já tinha feito continua na conta.\n\nObrigado por continuar com a gente!`,
        { button: "Abrir a Aval", link: `${SITE_URL}/` },
      );
    } else if (result.action === "overdue" && result.email) {
      await sendNotice(
        result.email,
        "Aval: pagamento da assinatura em aberto",
        `Olá! A cobrança da sua assinatura da Aval venceu e ainda não identificamos o pagamento.\n\nSeu acesso continua normal por 7 dias. Depois disso a conta fica só para consulta e, no 15º dia, é bloqueada até o pagamento.\n\nPague aqui: ${payment?.invoiceUrl || SITE_URL}\n\nSe já pagou, desconsidere esta mensagem.`,
      );
    } else if (result.action === "suspended" && result.email) {
      await sendNotice(result.email, "Aval: acesso suspenso", `O acesso da sua gráfica à Aval foi suspenso por estorno ou contestação do pagamento. Fale com a gente para regularizar.`);
    } else if (result.action === "canceled" && result.email) {
      await sendNotice(result.email, "Aval: assinatura cancelada", `Sua assinatura da Aval foi cancelada. O acesso continua até o fim do período já pago${payment?.dueDate ? ` (${brDate(payment.dueDate)})` : ""}.`);
    }
  } catch (error) {
    // O pagamento já foi registrado; o e-mail pode ser reenviado pela tela de login ("Receber código").
    console.error("webhook: e-mail", error.message);
  }
  if ((result.action === "activated" || result.action === "reactivated") && payment?.id) {
    // Conversão de compra para os anúncios (mesmo id que o pixel usa na página de pagamento).
    const value = Number(payment.value) || undefined;
    await Promise.all([
      sendMetaEvents([
        { name: "Purchase", id: payment.id, email: result.email, value, sourceUrl: `${SITE_URL}/#/pagar` },
        { name: "Subscribe", id: payment.id, email: result.email, value, sourceUrl: `${SITE_URL}/#/pagar` },
      ]),
      alertAdmins(result.email, "paid", { value, id: payment.id }), // aviso aos sócios
    ]);
  }
  return sendJson(res, 200, { ok: true, action: result.action });
}
