/* eslint-env node */
// Textos dos e-mails da jornada do teste grátis (regras de quando cada um sai: seção 12 do
// supabase/setup.sql). Usado por api/conta.js (boas-vindas na 1ª entrada) e api/cobranca.js
// (rotina diária: dia 1, fim do teste e teste acabado).
//
// Quem está no teste não tem suporte no WhatsApp da Aval (só assinantes): dúvidas vão por
// resposta ao e-mail, que cai no Gmail da Aval.

import { SITE_URL, rpc, sendNotice } from "./_lib.js";

const TZ = "America/Sao_Paulo";

/** "sábado, 19/12, às 17h05" no horário de Brasília. */
export function brWhen(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  const weekday = date.toLocaleDateString("pt-BR", { timeZone: TZ, weekday: "long" });
  const day = date.toLocaleDateString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit" });
  const [hour, minute] = date.toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).split(":");
  return `${weekday}, ${day}, às ${hour}h${minute === "00" ? "" : minute}`;
}

const FUNDADOR = "Plano Fundador: R$ 99 por mês, com o preço travado para sempre. Só 20 vagas, até 31/01.";

/**
 * Assunto, texto e botão de cada e-mail. item vem do banco (trial_welcome_claim, trial_nurture_due
 * ou dunning_due): { kind, name, trial_end, has_link, fundador }.
 */
export function trialMail(item) {
  const site = SITE_URL || "https://avalgroup.vercel.app";
  const shop = item.name || "sua gráfica";
  const until = brWhen(item.trial_end);
  const offer = item.fundador === false ? "" : `\n\n${FUNDADOR}`;
  switch (item.kind) {
    case "welcome":
      return {
        subject: "Aval: boas-vindas! Seu 1º mockup em 3 passos",
        text:
          `Olá! A ${shop} já está na Aval. Seu teste grátis vai até ${until}.\n\n` +
          "O jeito mais rápido de ver o valor é usar um pedido de verdade, que está rolando agora:\n" +
          "1. Escolha o modelo e as cores e coloque a arte do cliente.\n" +
          "2. Toque em Enviar e mande o link de aprovação pelo WhatsApp do cliente.\n" +
          "3. O cliente vê a camisa em 3D no celular e aprova (ou pede ajuste) com um toque. A resposta aparece no seu painel.\n\n" +
          "Acaba o vai e volta de foto e o famoso \"mandei a arte e o cliente sumiu\".\n\n" +
          "Ficou com alguma dúvida? É só responder este e-mail.",
        button: "Montar meu 1º mockup",
        link: `${site}/#/entrar`,
      };
    case "d1":
      if (item.has_link) {
        return {
          subject: "Aval: seu cliente já recebeu o link. E agora?",
          text:
            `Olá! A ${shop} já mandou link de aprovação para cliente. É exatamente isso!\n\n` +
            "Daqui para frente:\n" +
            "• Acompanhe as respostas no painel: aprovado ou pedido de ajuste, com o histórico de cada versão.\n" +
            "• Se o cliente pedir ajuste, mande a versão nova no mesmo link. Ele não precisa de outro.\n" +
            "• Faça isso com os próximos pedidos também: quanto mais pedidos passam pela Aval, menos retrabalho.\n\n" +
            `Seu teste vai até ${until}.${offer}\n\nFicou com alguma dúvida? É só responder este e-mail.`,
          button: "Abrir meu painel",
          link: `${site}/#/aprovacoes`,
        };
      }
      return {
        subject: "Aval: falta só mandar o 1º link para um cliente",
        text:
          `Olá! A ${shop} entrou na Aval, mas ainda não mandou nenhum link de aprovação para cliente. É nessa hora que a Aval mostra o valor.\n\n` +
          "Leva uns 3 minutos:\n" +
          "1. Pegue a arte de um pedido que está rolando agora.\n" +
          "2. Monte o mockup: modelo, cores e arte.\n" +
          "3. Toque em Enviar e mande o link pelo WhatsApp do cliente.\n\n" +
          "Sem pedido agora? Mande o link para o seu próprio WhatsApp e veja como o cliente recebe no celular.\n\n" +
          `Seu teste vai até ${until}.\n\nFicou com alguma dúvida? É só responder este e-mail.`,
        button: "Mandar meu 1º link",
        link: `${site}/#/entrar`,
      };
    case "trial_end":
      return {
        subject: "Aval: seu teste grátis está acabando",
        text:
          `Olá! O teste grátis da ${shop} na Aval termina ${until}.\n\n` +
          "Para continuar, escolha um plano e pague no Pix. Leva 1 minuto. Tudo o que você já fez continua igual, " +
          `e os links que estão com os seus clientes não param de funcionar.${offer}\n\n` +
          "Assinando, você também tem suporte direto no WhatsApp da Aval.",
        button: "Escolher meu plano",
        link: `${site}/#/assinar`,
      };
    case "expired":
      return {
        subject: "Aval: seu teste acabou, mas está tudo guardado",
        text:
          `Olá! O teste grátis da ${shop} terminou. Nada foi apagado: seus mockups e pedidos estão guardados, ` +
          "e os links que estão com os seus clientes continuam abrindo.\n\n" +
          `Para voltar a usar, é só escolher um plano e pagar no Pix. Leva 1 minuto e você continua de onde parou.${offer}\n\n` +
          "Se algo não funcionou no teste, responda este e-mail contando o que faltou. A gente lê tudo.",
        button: "Voltar a usar a Aval",
        link: `${site}/#/assinar`,
      };
    default:
      return null;
  }
}

const NOTE = {
  welcome: "boas-vindas do teste grátis (1º mockup em 3 passos)",
  d1: "dia 1 do teste",
  trial_end: "teste grátis acabando (escolher plano)",
  expired: "teste grátis acabou (tudo guardado, voltar a usar)",
};

/**
 * Manda um e-mail da jornada e anota na ficha do CRM (como anotação: não tira a pessoa das tarefas
 * dos sócios). Devolve true se saiu. Nunca lança erro (só registra no log).
 */
export async function sendTrialMail(item) {
  const mail = trialMail(item);
  if (!mail || !item.email) return false;
  let sent = false;
  try {
    sent = await sendNotice(item.email, mail.subject, mail.text, {
      button: mail.button,
      link: mail.link,
      idempotencyKey: item.shop ? `jornada-${item.kind}-${item.shop}` : undefined,
    });
  } catch (error) {
    console.error("jornada: e-mail", item.kind, item.shop, error.message);
  }
  if (sent) {
    const what = item.kind === "d1" && item.has_link ? "dia 1 do teste (já mandou link: próximos passos)" : NOTE[item.kind];
    await rpc("crm_log_contact", { p_email: item.email, p_channel: "note", p_text: `E-mail automático: ${what}.`, p_author: "automático" })
      .catch((error) => console.error("jornada: anotação no CRM", error.message));
  }
  return sent;
}
