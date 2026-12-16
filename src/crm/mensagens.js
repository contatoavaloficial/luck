// Mensagens prontas de WhatsApp do CRM dos sócios. Sem dependências: usado pela tela (#/crm)
// e pelo resumo diário por e-mail (api/_lib.js).

/** Número no formato do wa.me (com 55). null se não parece um celular/telefone. */
export function whatsappNumber(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length < 10) return null;
  return digits.length <= 11 ? `55${digits}` : digits;
}

/** Mensagem pronta de WhatsApp para a etapa do contato. */
export function whatsappMessage(contact) {
  const first = (contact.name || "").trim().split(/\s+/)[0];
  const hi = first ? `Oi, ${first}! ` : "Oi! ";
  const me = "Aqui é da Aval, a plataforma de mockup 3D e aprovação de camisas. ";
  switch (contact.stage) {
    case "sem_teste":
      return `${hi}${me}Vi que você criou uma conta, mas o teste grátis de 3 dias não chegou a ser ativado. Quer que eu libere agora pra você testar?`;
    case "cadastrou":
      return `${hi}${me}Vi que você pediu o teste grátis, mas não conseguiu entrar. O código chegou no seu e-mail (às vezes cai no spam)? Te ajudo a entrar agora.`;
    case "entrou":
      return `${hi}${me}Vi que você entrou no teste. Quer que eu te mostre em 5 minutos como montar o primeiro mockup e mandar para o cliente aprovar?`;
    case "usando":
      return `${hi}${me}Tô vendo que você já está usando o editor! Ficou alguma dúvida? Posso te ajudar a mandar o primeiro pedido para aprovação.`;
    case "teste_vencido":
      return `${hi}${me}Seu teste de 3 dias acabou. O que achou? Se quiser continuar, consigo te ajudar a escolher o plano e tudo que você fez continua lá.`;
    case "checkout":
      return `${hi}${me}Vi que você olhou os planos. Ficou alguma dúvida sobre qual escolher ou sobre o pagamento no Pix?`;
    case "tentou_pagar":
      return `${hi}${me}Vi que você começou a assinatura, mas o pagamento não foi concluído. Deu algum problema com o Pix ou o cartão? Te ajudo agora.`;
    case "cliente":
      return `${hi}${me}Obrigado por assinar! Está tudo certo por aí? Qualquer dúvida é só chamar.`;
    default:
      return `${hi}${me}`;
  }
}

export function whatsappLink(contact, text = whatsappMessage(contact)) {
  const number = whatsappNumber(contact?.whatsapp);
  return number ? `https://wa.me/${number}?text=${encodeURIComponent(text)}` : null;
}
