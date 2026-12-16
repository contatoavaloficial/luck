/* eslint-env node */
// POST /api/assinar — cadastro de uma gráfica nova.
// Cria o cadastro no banco, o cliente e a assinatura no Asaas, e devolve a primeira cobrança:
// o Pix (QR Code e copia e cola) para a página #/pagar do próprio site, e o endereço da fatura
// do Asaas para quem preferir cartão ou boleto. O acesso é liberado quando o pagamento entra
// (veja asaas-webhook.js).

import { SITE_URL, alertAdmins, asaas, clientIp, dropSubscriptions, missingConfig, paymentToken, pixFor, readBody, rpc, sendJson, todayBrasilia, emailDomainOk, linkLead } from "./_lib.js";

const ERRORS = {
  rate_limited: [429, "Muitos cadastros a partir desta conexão. Tente de novo em uma hora."],
  invalid_email: [400, "Confira o e-mail."],
  invalid_document: [400, "Confira o CPF ou CNPJ (só números)."],
  invalid_name: [400, "Preencha o nome da gráfica e o seu nome."],
  invalid_whatsapp: [400, "Confira o WhatsApp, com DDD."],
  invalid_plan: [400, "Plano indisponível. Atualize a página."],
  already_customer: [409, "Este e-mail já tem acesso à Aval. Use \"Entrar\" para acessar."],
};

export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { error: "Método não permitido." });
  const missing = missingConfig(["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "ASAAS_API_KEY"]);
  if (missing.length) {
    console.error("assinar: faltam variáveis", missing);
    return sendJson(res, 503, { error: "O cadastro ainda não está disponível. Fale com a gente pelo WhatsApp." });
  }

  let body;
  try {
    body = await readBody(req);
  } catch {
    return sendJson(res, 400, { error: "Pedido inválido." });
  }
  // Campo invisível: robôs preenchem, pessoas não.
  // Campo isca: só registra (preenchimento automático do navegador pode preenchê-lo; veja api/teste.js).
  if (body.website) console.warn("assinar: campo isca preenchido", String(body.website).slice(0, 60));
  if (body.terms !== true) {
    return sendJson(res, 400, { error: "Para assinar, aceite os termos de uso." });
  }

  const text = (value, max) => String(value || "").trim().slice(0, max);
  if (!(await emailDomainOk(text(body.email, 200).toLowerCase()))) {
    return sendJson(res, 400, { error: "Esse e-mail não existe. Confira o que vem depois do @ (ex.: gmail.com).", code: "invalid_email" });
  }
  let signup;
  try {
    signup = await rpc("signup_start", {
      p_email: text(body.email, 200),
      p_shop_name: text(body.shopName, 80),
      p_owner_name: text(body.ownerName, 120),
      p_whatsapp: text(body.whatsapp, 30),
      p_document: text(body.document, 30),
      p_ip: clientIp(req),
      p_plan: text(body.plan, 30) || "profissional",
      p_cycle: body.cycle === "yearly" ? "yearly" : "monthly",
    });
  } catch (error) {
    const known = ERRORS[error.code];
    if (known) return sendJson(res, known[0], { error: known[1] });
    console.error("assinar: signup_start", error.message);
    return sendJson(res, 500, { error: "Não foi possível concluir agora. Tente de novo em instantes." });
  }
  await linkLead(body, text(body.email, 200).toLowerCase(), false); // CRM dos sócios: origem do lead

  try {
    const customer = await asaas("/customers", {
      method: "POST",
      body: {
        name: text(body.ownerName, 120),
        company: text(body.shopName, 80),
        email: text(body.email, 200).toLowerCase(),
        cpfCnpj: String(body.document || "").replace(/\D/g, ""),
        mobilePhone: String(body.whatsapp || "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "") || undefined,
        externalReference: signup.id,
      },
    });
    const subscriptionBody = {
      customer: customer.id,
      billingType: "UNDEFINED", // a gráfica escolhe: Pix (na nossa página), cartão ou boleto (na fatura do Asaas)
      value: Number(signup.price),
      nextDueDate: signup.starts_on || todayBrasilia(), // reativação: só cobra quando acabam os dias já pagos
      cycle: signup.cycle === "yearly" ? "YEARLY" : "MONTHLY",
      description: `Aval ${signup.name} (${signup.cycle === "yearly" ? "anual" : "mensal"}) — ${text(body.shopName, 80)}`,
      externalReference: signup.id,
    };
    let subscription;
    try {
      // Volta para #/bem-vindo depois de pagar. O Asaas só aceita se o domínio do site
      // estiver cadastrado na conta; se recusar, cria sem o retorno automático.
      subscription = await asaas("/subscriptions", {
        method: "POST",
        body: SITE_URL ? { ...subscriptionBody, callback: { successUrl: `${SITE_URL}/#/bem-vindo`, autoRedirect: true } } : subscriptionBody,
      });
    } catch (error) {
      if (!SITE_URL || error.status !== 400) throw error;
      console.warn("assinar: Asaas recusou o retorno automático, criando sem ele:", error.message);
      subscription = await asaas("/subscriptions", { method: "POST", body: subscriptionBody });
    }
    await rpc("signup_attach", { p_signup: signup.id, p_customer: customer.id, p_subscription: subscription.id });
    // Voltou e escolheu outro plano: apaga no Asaas a assinatura anterior que não foi paga.
    await dropSubscriptions(await rpc("signups_to_drop", { p_email: text(body.email, 200), p_keep: signup.id }).catch(() => []));
    const payments = await asaas(`/subscriptions/${subscription.id}/payments`);
    const first = payments?.data?.[0];
    if (!first?.invoiceUrl) throw new Error("sem cobrança gerada");
    const [pix] = await Promise.all([
      pixFor(first.id),
      // aviso aos sócios: cobrança gerada (lead quente)
      alertAdmins(text(body.email, 200).toLowerCase(), "checkout", { plan: signup.name, value: first.value ?? signup.price, id: first.id }),
    ]);
    return sendJson(res, 200, {
      ok: true,
      payUrl: first.invoiceUrl,
      payment: {
        id: first.id,
        token: paymentToken(first.id),
        value: Number(first.value ?? signup.price),
        dueDate: first.dueDate || null,
        plan: signup.name,
        cycle: signup.cycle,
        existingShop: Boolean(signup.existing_shop),
        startsOn: signup.starts_on || null,
      },
      pix,
    });
  } catch (error) {
    console.error("assinar: asaas", error.message);
    const message =
      error.status === 400
        ? `O sistema de pagamento recusou os dados: ${error.message}`
        : "O sistema de pagamento não respondeu. Tente de novo em instantes.";
    return sendJson(res, 502, { error: message });
  }
}
