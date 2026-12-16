/* eslint-env node */
// POST /api/conta — a dona muda de plano ou cancela a assinatura pelo próprio site.
// Corpo: { action: "change", plan, cycle } ou { action: "cancel" }. Precisa estar logada
// (Authorization: Bearer <token da sessão>). O banco confere se é a dona e se o plano cabe.
//
// Mudar de plano: limites mudam na hora; o valor novo vale a partir da próxima cobrança.
// Cancelar: a assinatura é apagada no Asaas (nada mais é cobrado) e o acesso segue até o fim
// do período pago.
//
// { action: "boas_vindas" }: o site chama na entrada de quem está no teste grátis. Manda o e-mail
// de boas-vindas uma vez só (o banco confere: só a dona, só no teste, só a 1ª vez).

import { asaas, missingConfig, readBody, rpc, sendJson, userFromRequest } from "./_lib.js";
import { sendTrialMail } from "./_jornada.js";

const ERRORS = {
  not_owner: [403, "Só a dona da conta pode mudar a assinatura."],
  no_subscription: [409, "Esta conta não tem uma assinatura ativa para mudar."],
  pay_first: [409, "Há uma cobrança em aberto. Pague primeiro e depois mude de plano (ou cancele)."],
  invalid_plan: [400, "Este plano não está disponível."],
  same_plan: [400, "Você já está neste plano."],
  too_many_seats: [409, "A equipe tem mais pessoas do que o plano novo permite. Remova pessoas em Equipe e tente de novo."],
  too_many_orders: [409, "Há mais projetos ativos do que o plano novo permite. Conclua ou cancele alguns e tente de novo."],
  invalid_action: [400, "Pedido inválido."],
};

export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { error: "Método não permitido." });
  if (missingConfig(["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]).length) {
    return sendJson(res, 503, { error: "Indisponível agora. Fale com a gente pelo WhatsApp." });
  }
  const user = await userFromRequest(req).catch(() => null);
  if (!user) return sendJson(res, 401, { error: "Entre de novo na sua conta." });
  let body;
  try {
    body = await readBody(req);
  } catch {
    return sendJson(res, 400, { error: "Pedido inválido." });
  }
  if (body.action === "boas_vindas") return welcome(res, user);
  if (missingConfig(["ASAAS_API_KEY"]).length) {
    return sendJson(res, 503, { error: "Indisponível agora. Fale com a gente pelo WhatsApp." });
  }
  const action = body.action === "cancel" ? "cancel" : body.action === "change" ? "change" : "";
  const args = {
    p_user: user.id,
    p_action: action,
    p_plan: String(body.plan || "").slice(0, 30) || null,
    p_cycle: body.cycle === "yearly" ? "yearly" : "monthly",
  };

  let check;
  try {
    check = await rpc("billing_manage", { ...args, p_apply: false });
  } catch (error) {
    const known = ERRORS[error.code];
    if (known) return sendJson(res, known[0], { error: known[1] });
    console.error("conta: conferir", error.message);
    return sendJson(res, 500, { error: "Não foi possível agora. Tente de novo." });
  }

  try {
    if (action === "cancel") {
      await asaas(`/subscriptions/${check.subscription}`, { method: "DELETE" });
    } else {
      await asaas(`/subscriptions/${check.subscription}`, {
        method: "POST",
        body: {
          value: Number(check.price),
          cycle: check.cycle === "yearly" ? "YEARLY" : "MONTHLY",
          description: `Aval ${check.name} (${check.cycle === "yearly" ? "anual" : "mensal"}) — ${check.shop_name}`,
          updatePendingPayments: true,
        },
      });
    }
  } catch (error) {
    // Assinatura que já não existe no Asaas: cancelar segue (o objetivo é não cobrar mais).
    if (!(action === "cancel" && error.status === 404)) {
      console.error("conta: asaas", error.message);
      return sendJson(res, 502, { error: "O sistema de pagamento não respondeu. Nada foi mudado. Tente de novo." });
    }
  }

  try {
    const done = await rpc("billing_manage", { ...args, p_apply: true });
    return sendJson(res, 200, { ok: true, ...done });
  } catch (error) {
    console.error("conta: aplicar", error.message);
    return sendJson(res, 500, { error: "A mudança foi feita no pagamento, mas não apareceu aqui. Fale com a gente." });
  }
}

/** Boas-vindas do teste grátis (1ª entrada da dona). Responde 200 mesmo sem mandar: o site não insiste. */
async function welcome(res, user) {
  let item = null;
  try {
    item = await rpc("trial_welcome_claim", { p_user: user.id });
  } catch (error) {
    console.error("conta: boas-vindas", error.message);
  }
  const sent = item ? await sendTrialMail(item) : false;
  return sendJson(res, 200, { ok: true, sent });
}
