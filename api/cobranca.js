/* eslint-env node */
// GET /api/cobranca — rotina diária de cobrança (agendada no vercel.json).
//
// Manda os avisos da régua de atraso, contada do vencimento:
//   D0  pelo webhook (asaas-webhook.js), no momento em que o Asaas marca a cobrança vencida;
//   D3  segundo lembrete;
//   D7  a conta passa a ficar só para consulta;
//   D15 a conta é bloqueada até o pagamento (dados guardados por 60 dias).
// Também manda os e-mails do teste grátis (api/_jornada.js: dia 1, fim do teste, teste acabado) e apaga no Asaas as assinaturas de
// cadastros que nunca pagaram (5 dias), para o Asaas não cobrar quem desistiu. Por último, manda aos
// sócios o resumo diário do CRM (quem chamar hoje).
//
// Pode rodar mais de uma vez por dia sem repetir e-mail: o banco guarda o último aviso de
// cada gráfica (shops.dunning_stage). Se CRON_SECRET estiver configurada, a Vercel manda
// "Authorization: Bearer <CRON_SECRET>" e só esse chamado é aceito.

import { SITE_URL, dropSubscriptions, missingConfig, rpc, sameSecret, sendDigest, sendJson, sendNotice } from "./_lib.js";
import { sendTrialMail } from "./_jornada.js";

const brDate = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");

function message(item) {
  const pay = item.pay_url || SITE_URL;
  switch (item.kind) {
    case "d3":
      return [
        "Aval: lembrete de pagamento",
        `Olá! A assinatura da ${item.name} na Aval está com o pagamento em aberto há 3 dias.\n\nPara não ter o acesso limitado, pague aqui: ${pay}\n\nSe já pagou, desconsidere.`,
      ];
    case "d7":
      return [
        "Aval: sua conta está só para consulta",
        `Olá! Como a assinatura da ${item.name} continua em aberto, a conta agora está só para consulta: dá para ver pedidos e arquivos, mas não criar nem enviar novos.\n\nEm ${brDate(item.blocked_at)} o acesso será bloqueado. Pague aqui e tudo volta na hora: ${pay}`,
      ];
    case "d15":
      return [
        "Aval: acesso bloqueado",
        `Olá! O acesso da ${item.name} à Aval foi bloqueado por falta de pagamento. Seus pedidos e arquivos ficam guardados por 60 dias, e os links já enviados aos clientes continuam abrindo.\n\nPara voltar a usar, pague aqui: ${pay}`,
      ];
    default:
      return null;
  }
}

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") return sendJson(res, 405, { error: "method" });
  const secret = (process.env.CRON_SECRET || "").trim();
  if (secret && !sameSecret(req.headers.authorization, `Bearer ${secret}`)) {
    return sendJson(res, 401, { error: "unauthorized" });
  }
  const missing = missingConfig(["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]);
  if (missing.length) return sendJson(res, 503, { error: "config", missing });

  let due;
  try {
    due = await rpc("dunning_due", {});
  } catch (error) {
    console.error("cobranca: dunning_due", error.message);
    return sendJson(res, 500, { error: "db" });
  }
  // Jornada do teste grátis (boas-vindas de reserva, dia 1, teste acabado): seção 12 do setup.sql.
  let journey = { fundador: true, items: [] };
  try {
    journey = (await rpc("trial_nurture_due", {})) || journey;
  } catch (error) {
    console.error("cobranca: jornada do teste", error.message);
  }
  let sent = 0;
  for (const item of journey.items || []) {
    if (await sendTrialMail(item)) sent += 1;
  }
  for (const item of due || []) {
    if (item.kind === "trial_end") {
      // já acabou (a rotina não rodou a tempo): quem avisa é o e-mail "teste acabado" da jornada
      if (new Date(item.trial_end) > new Date() && (await sendTrialMail({ ...item, fundador: journey.fundador }))) sent += 1;
      continue;
    }
    const mail = message(item);
    if (!mail || !item.email) continue;
    try {
      if (await sendNotice(item.email, mail[0], mail[1])) sent += 1;
    } catch (error) {
      console.error("cobranca: e-mail", item.shop, error.message);
    }
  }
  let dropped = 0;
  try {
    dropped = await dropSubscriptions(await rpc("signups_to_drop", {}));
  } catch (error) {
    console.error("cobranca: limpeza de cadastros sem pagamento", error.message);
  }
  let purged = 0;
  try {
    purged = await rpc("purge_unverified_trials", { p_hours: 24 });
  } catch (error) {
    console.error("cobranca: limpeza de testes sem uso", error.message);
  }
  let oldEvents = 0;
  try {
    oldEvents = await rpc("crm_purge_events", { p_days: 365 }); // eventos de uso com mais de 1 ano
  } catch (error) {
    console.error("cobranca: limpeza de eventos antigos", error.message);
  }
  let studio = 0;
  try {
    studio = await rpc("studio_sweep", {}); // AI Design Studio: reconstruções presas devolvem o crédito
  } catch (error) {
    console.error("cobranca: studio", error.message);
  }
  let digest = false;
  try {
    digest = await sendDigest(); // resumo diário do CRM para os sócios (uma vez por dia)
  } catch (error) {
    console.error("cobranca: resumo do CRM", error.message);
  }
  return sendJson(res, 200, { ok: true, due: (due || []).length, journey: (journey.items || []).length, sent, dropped, purged, oldEvents, studio, digest });
}
