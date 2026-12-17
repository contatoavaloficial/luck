// Dados e textos do CRM dos sócios (#/crm). As regras de acesso ficam no servidor
// (supabase/setup.sql, seção 11): quem não é sócio recebe "forbidden" em todas as funções.

import { useEffect, useState } from "react";
import { callRpc, hasSession } from "../auth.js";
import { whatsappLink, whatsappMessage } from "./mensagens.js";

export { whatsappLink, whatsappMessage };

export const STAGES = [
  { id: "sem_teste", label: "Criou conta sem teste", short: "Sem teste", color: "#8a8a8a", hint: "Entrou pelo \"Entrar\" sem pedir o teste e ficou em \"conta não liberada\"." },
  { id: "cadastrou", label: "Pediu o teste", short: "Pediu teste", color: "#5b8def", hint: "Preencheu o teste grátis e nunca digitou o código do e-mail." },
  { id: "entrou", label: "Entrou", short: "Entrou", color: "#3fb6c6", hint: "Digitou o código e entrou, mas quase não usou." },
  { id: "usando", label: "Usando", short: "Usando", color: "#12a150", hint: "Usou o editor (3+ ações) ou enviou pedido para aprovação." },
  { id: "teste_vencido", label: "Teste acabou", short: "Teste acabou", color: "#d98b2b", hint: "Entrou, o teste de 3 dias acabou e não pagou." },
  { id: "checkout", label: "Viu planos/pagamento", short: "Viu planos", color: "#c9a227", hint: "Abriu a página de planos ou de pagamento." },
  { id: "tentou_pagar", label: "Tentou pagar", short: "Tentou pagar", color: "#f5b041", hint: "Gerou cobrança (Pix, cartão ou boleto) ou abriu a fatura e não pagou." },
  { id: "cliente", label: "Cliente", short: "Cliente", color: "#00d879", hint: "Plano pago ativo." },
  { id: "cancelou", label: "Cancelou", short: "Cancelou", color: "#e5484d", hint: "Assinatura cancelada." },
  { id: "perdido", label: "Perdido", short: "Perdido", color: "#6b3a3a", hint: "Marcado à mão pelos sócios." },
  { id: "interno", label: "Interno", short: "Interno", color: "#444", hint: "Contas dos sócios e cortesias." },
];
export const STAGE = Object.fromEntries(STAGES.map((stage) => [stage.id, stage]));

const PATHS = {
  "#/": "início / editor",
  "#/teste": "teste grátis",
  "#/assinar": "planos",
  "#/pagar": "pagamento",
  "#/bem-vindo": "boas-vindas",
  "#/aprovacoes": "aprovações",
  "#/aprovacoes/:id": "um pedido",
  "#/configuracoes": "configurações",
  "#/conta": "minha conta",
  "#/crm": "CRM",
};
export const pathLabel = (path) => {
  if (!path) return "";
  if (PATHS[path]) return PATHS[path];
  const base = path.split("/").slice(0, 2).join("/");
  return PATHS[base] ? `${PATHS[base]} (${path.slice(base.length + 1)})` : path;
};

const NAMES = {
  "account.created": "Criou a conta (pediu código pelo e-mail)",
  "account.code_ok": "Digitou o código do e-mail",
  "trial.claimed": "Pediu o teste grátis",
  "shop.joined": "Entrou na gráfica pela primeira vez",
  "checkout.started": "Começou uma assinatura (cobrança gerada)",
  "checkout.paid": "Pagou",
  "order.created": "Criou um pedido de aprovação",
  access: "Acesso de um aparelho",
  "trial.submitted": "Enviou o formulário do teste",
  "trial.error": "Erro ao pedir o teste",
  "trial.form_error": "Formulário do teste incompleto",
  "trial.code_ok": "Entrou com o código (teste)",
  "trial.code_error": "Código do teste recusado",
  "trial.code_resent": "Pediu outro código",
  "login.code_sent": "Pediu código para entrar",
  "login.ok": "Entrou",
  "login.error": "Erro no login",
  "login.blocked": "Viu \"Conta ainda não liberada\"",
  "editor.model": "Trocou o modelo da camisa",
  "editor.art": "Colocou arte",
  "editor.color": "Mudou cores",
  "editor.scene": "Mudou fundo/luz/ambiente",
  "editor.download": "Baixou imagem do mockup",
  "editor.copy_art": "Duplicou arte em outra parte",
  "share.link": "Gerou link de apresentação",
  "order.sent": "Enviou para aprovação",
  "order.send_error": "Erro ao enviar para aprovação",
  "app.error": "Erro no site",
  "guia.guia_iniciado": "Guia: começou",
  "guia.guia_concluido": "Guia: concluiu",
  "guia.guia_pulado": "Guia: pulou",
  "guia.passo_concluido": "Guia: concluiu um passo",
  "guia.primeiros_passos_completos": "Guia: completou os primeiros passos",
  "guia.ajuda_ir_para": "Ajuda: foi para uma tela",
  "guia.ajuda_tutorial_aberto": "Ajuda: abriu um tutorial",
  "guia.ajuda_ver_planos": "Ajuda: foi ver os planos",
  "guia.ajuda_whatsapp": "Ajuda: chamou no WhatsApp",
  "conv.lead": "Conversão: Lead",
  "conv.starttrial": "Conversão: início do teste",
  "conv.completeregistration": "Conversão: cadastro completo",
  "conv.initiatecheckout": "Conversão: abriu o pagamento",
  "conv.purchase": "Conversão: compra",
  "conv.subscribe": "Conversão: assinatura",
  "conv.viewcontent": "Viu planos/teste",
  PAYMENT_CREATED: "Asaas: cobrança criada",
  PAYMENT_CHECKOUT_VIEWED: "Asaas: abriu a fatura",
  PAYMENT_RECEIVED: "Asaas: pagamento recebido",
  PAYMENT_CONFIRMED: "Asaas: pagamento confirmado",
  PAYMENT_OVERDUE: "Asaas: cobrança vencida",
  PAYMENT_DELETED: "Asaas: cobrança apagada",
  PAYMENT_REFUSED: "Asaas: pagamento recusado",
  SUBSCRIPTION_CREATED: "Asaas: assinatura criada",
  SUBSCRIPTION_DELETED: "Asaas: assinatura apagada",
};

/** Texto de uma linha da linha do tempo. */
export function describe(item) {
  const d = item.data || {};
  if (item.what === "page.view") return `Abriu ${pathLabel(item.path)}`;
  if (item.what === "ui.click") return `Clicou em “${d.label || "?"}”${item.path ? ` · ${pathLabel(item.path)}` : ""}`;
  if (item.what === "access") return `Acesso${d.device ? ` · ${d.device}` : ""}`;
  const base = NAMES[item.what] || item.what;
  const extra = [d.plan, d.style, d.code, d.message, d.version ? `versão ${d.version}` : null, d.result, d.passo, d.origem,
    d.total ? `${d.feitos ?? 0} de ${d.total}` : null].filter(Boolean).join(" · ");
  return extra ? `${base} · ${extra}` : base;
}
export const eventName = (name) => NAMES[name] || name;

export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "—");
export const fmtDateTime = (iso) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";
export function ago(iso) {
  if (!iso) return "nunca";
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const days = Math.round(h / 24);
  return `há ${days} ${days === 1 ? "dia" : "dias"}`;
}
export const pct = (part, total) => (total ? `${Math.round((part / total) * 100)}%` : "—");
export const plain = (text) =>
  String(text || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

export function scoreLevel(score) {
  if (score >= 70) return { id: "quente", label: "Quente" };
  if (score >= 35) return { id: "morno", label: "Morno" };
  return { id: "frio", label: "Frio" };
}

/** Assunto e texto prontos de e-mail (mesma conversa do WhatsApp). */
export function emailLink(contact) {
  if (!contact?.email || !/@/.test(contact.email)) return null;
  const subject = contact.stage === "cliente" ? "Tudo certo com a Aval?" : "Seu teste na Aval";
  const body = `${whatsappMessage(contact)}\n\nAbraço,\nEquipe Aval`;
  return `mailto:${contact.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** Tipos de registro na ficha (crm_notes.kind). */
export const NOTE_KINDS = {
  note: { label: "Nota", icon: "fa-solid fa-note-sticky" },
  whatsapp: { label: "WhatsApp", icon: "fa-brands fa-whatsapp" },
  email: { label: "E-mail", icon: "fa-solid fa-envelope" },
  call: { label: "Ligação", icon: "fa-solid fa-phone" },
  done: { label: "Feito", icon: "fa-solid fa-check" },
};

/** Texto do registro automático quando um sócio abre o WhatsApp/e-mail pelo CRM. */
export function contactLogText(contact, kind, reason) {
  const stage = STAGE[contact.stage]?.short || contact.stage || "";
  const what = kind === "whatsapp" ? "Abriu conversa no WhatsApp" : kind === "email" ? "Abriu e-mail" : "Marcou como feito";
  return `${what} pelo CRM${reason ? ` · ${reason}` : stage ? ` · etapa ${stage}` : ""}`;
}

/** Planilha (CSV com ";" e acentos, abre direto no Excel/Google Planilhas em português). */
export function contactsCsv(contacts) {
  const cell = (value) => {
    let text = Array.isArray(value) ? value.join(", ") : String(value ?? "");
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`; // não deixa virar fórmula
    return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const date = (iso) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");
  const head = ["Nome", "E-mail", "WhatsApp", "Gráfica", "Etapa", "Pontos", "Origem", "Campanha", "Anúncio", "Aparelho",
    "Cadastro", "Último acesso", "Último contato", "Ações no editor", "Pedidos", "Visitas", "Pagamento", "Plano", "Situação", "Etiquetas"];
  const phone = (digits) => {
    const d = String(digits || "").replace(/\D/g, "");
    const m = d.match(/^(55)(\d{2})(\d{4,5})(\d{4})$/);
    return m ? `${m[1]} (${m[2]}) ${m[3]}-${m[4]}` : d; // texto, para a planilha não virar número
  };
  const rows = contacts.map((c) => [
    c.name, c.email, phone(c.whatsapp), c.shop_name, STAGE[c.stage]?.label || c.stage, c.score,
    c.source, c.campaign, c.ad, c.device, date(c.signed_up), date(c.last_seen), date(c.last_contact),
    c.editor_actions, c.orders, c.sessions,
    c.paid ? "pagou" : c.pay_attempts ? `${c.pay_attempts} tentativa(s)` : c.checkout_events ? "viu planos" : "",
    c.plan, c.status, c.tags || [],
  ]);
  return `\ufeff${[head, ...rows].map((row) => row.map(cell).join(";")).join("\r\n")}\r\n`;
}

export function downloadCsv(contacts) {
  const blob = new Blob([contactsCsv(contacts)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `aval-contatos-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}


/** Leituras automáticas do funil: onde os leads estão parando e o que fazer. */
export function insights(overview, contacts) {
  const out = [];
  const f = overview?.funnel;
  if (!f) return out;
  const real = contacts.filter((c) => !c.internal);
  const stuck = real.filter((c) => c.stage_auto === "sem_teste");
  if (stuck.length) {
    out.push({ level: "alto", text: `${stuck.length} ${stuck.length === 1 ? "pessoa criou" : "pessoas criaram"} conta pelo "Entrar" sem pedir o teste e ${stuck.length === 1 ? "ficou" : "ficaram"} em "Conta ainda não liberada". Elas queriam testar: chame no WhatsApp/e-mail e libere o teste.` });
  }
  const noCode = real.filter((c) => c.stage_auto === "cadastrou");
  if (noCode.length) {
    out.push({ level: "alto", text: `${noCode.length} ${noCode.length === 1 ? "pediu" : "pediram"} o teste e nunca ${noCode.length === 1 ? "digitou" : "digitaram"} o código do e-mail. Vale chamar no WhatsApp (o número está no cadastro) e conferir se o e-mail caiu no spam.` });
  }
  if (f.entered > 0 && f.used / f.entered < 0.5) {
    out.push({ level: "medio", text: `Só ${pct(f.used, f.entered)} de quem entrou usou o editor de verdade. O primeiro minuto dentro da plataforma precisa guiar até o primeiro mockup.` });
  }
  if (f.used > 0 && f.checkout === 0) {
    out.push({ level: "medio", text: "Ninguém que usou chegou a abrir os planos/pagamento. Falta um convite claro para assinar dentro do teste (e um contato humano no 2º dia)." });
  }
  if (f.tried_pay > f.paid) {
    out.push({ level: "alto", text: `${f.tried_pay - f.paid} ${f.tried_pay - f.paid === 1 ? "tentou" : "tentaram"} pagar e não ${f.tried_pay - f.paid === 1 ? "concluiu" : "concluíram"}. Chame hoje: é o lead mais quente que existe.` });
  }
  if (f.visitors > 20 && f.leads / f.visitors < 0.03) {
    out.push({ level: "medio", text: `Só ${pct(f.leads, f.visitors)} das visitas viraram cadastro. Confira se o anúncio promete o mesmo que a página mostra e se o botão do teste aparece logo na primeira tela do celular.` });
  }
  const errors = (overview.errors || []).reduce((sum, e) => sum + e.times, 0);
  if (errors) out.push({ level: "medio", text: `${errors} erros vistos pelos usuários no período (lista em "Erros"). Cada um pode ter custado um cliente.` });
  if (!out.length) out.push({ level: "ok", text: "Sem alertas no período. Continue acompanhando os contatos novos todo dia." });
  return out;
}

/** O usuário logado é sócio? (cache por aba; o servidor confere de novo em cada função) */
export function useIsAdmin() {
  const [admin, setAdmin] = useState(() => {
    try {
      return sessionStorage.getItem("aval:crm-admin") === "1";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (!hasSession()) return undefined;
    let active = true;
    callRpc("crm_is_admin")
      .then((yes) => {
        if (!active) return;
        setAdmin(yes === true);
        try {
          sessionStorage.setItem("aval:crm-admin", yes === true ? "1" : "0");
        } catch {
          /* sem armazenamento */
        }
      })
      .catch(() => active && setAdmin(false));
    return () => {
      active = false;
    };
  }, []);
  return admin;
}
