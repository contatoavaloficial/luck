// Guia de primeiros passos: o que cada pessoa já viu e já fez na Aval.
//
// Fica guardado neste navegador, separado por gráfica + e-mail (duas pessoas da mesma gráfica
// têm o próprio guia). Nada aqui vai para o servidor: se o navegador apagar os dados, o pior
// que acontece é o guia aparecer de novo, e ele pode ser pulado.
//
// Cada mudança também sai como o evento de janela "aval:guia" ({ acao, passo, ... }), para
// quem quiser registrar (CRM interno, Pixel) sem este módulo precisar saber.

import { useSyncExternalStore } from "react";
import "./onboarding.css";

/** Primeiros passos que levam a gráfica até o resultado: mockup na mão do cliente. */
export const MILESTONES = [
  { id: "modelo", label: "Escolher o modelo da camisa", tab: "modelo" },
  { id: "arte", label: "Colocar a arte do cliente", tab: "artes" },
  { id: "cores", label: "Deixar com as cores do pedido", tab: "cores" },
  { id: "enviado", label: "Enviar o link para o cliente aprovar", tab: "enviar" },
  { id: "painel", label: "Acompanhar a resposta no painel", hash: "#/aprovacoes" },
];

const VERSION = 1;
const EMPTY = { tour: null, steps: {} };
let owner = "";
let state = EMPTY;
const listeners = new Set();

const storageKey = () => `aval:guia:v${VERSION}:${owner}`;

function read() {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey()) || "null");
    if (raw && typeof raw === "object") return { ...EMPTY, ...raw, steps: { ...(raw.steps || {}) } };
  } catch {
    // dado quebrado ou sem armazenamento: começa do zero
  }
  return EMPTY;
}

function write(next) {
  state = next;
  try {
    localStorage.setItem(storageKey(), JSON.stringify(next));
  } catch {
    // sem armazenamento (aba anônima no iPhone, por exemplo): vale só enquanto a página estiver aberta
  }
  listeners.forEach((fn) => fn());
}

export function emit(acao, extra = {}) {
  try {
    window.dispatchEvent(new CustomEvent("aval:guia", { detail: { acao, ...extra } }));
  } catch {
    // navegador antigo sem CustomEvent: só não avisa
  }
}

/** Liga o guia à pessoa logada. Sem dono (editor sem conta), nada é marcado. */
export function setGuideOwner(shopId, email) {
  const next = shopId ? `${shopId}:${(email || "").toLowerCase()}` : "";
  if (next === owner) return;
  owner = next;
  state = owner ? read() : EMPTY;
  listeners.forEach((fn) => fn());
}

/** Marca um primeiro passo como feito (só a primeira vez conta). */
export function markStep(id) {
  if (!owner || state.steps[id] || !MILESTONES.some((item) => item.id === id)) return;
  write({ ...state, steps: { ...state.steps, [id]: Date.now() } });
  const done = MILESTONES.filter((item) => state.steps[item.id]).length;
  emit("passo_concluido", { passo: id, feitos: done, total: MILESTONES.length });
  if (done === MILESTONES.length) emit("primeiros_passos_completos");
}

/** Resultado do guia: "done" (até o fim), "skipped" (pulou) ou null (nunca viu). */
export function setTourResult(result, extra = {}) {
  if (!owner) return;
  write({ ...state, tour: result, tourAt: Date.now() });
  emit(result === "done" ? "guia_concluido" : "guia_pulado", extra);
}

const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const snapshot = () => state;

/** { tour, steps, done, total, owner } sempre atualizado. */
export function useGuide() {
  const current = useSyncExternalStore(subscribe, snapshot, snapshot);
  const done = MILESTONES.filter((item) => current.steps[item.id]).length;
  return { ...current, done, total: MILESTONES.length, owner: Boolean(owner) };
}

/**
 * Suporte direto no WhatsApp da Aval: só para quem já paga (ou conta cortesia da Aval).
 * No teste grátis, não. Sem informação de cobrança (banco antigo), mostra.
 */
export const hasSupport = (shop) => shop?.billing?.status !== "trialing";

/** Pedidos entre partes do app que não se enxergam (barra de cima, editor, central de ajuda). */
export const openHelp = () => window.dispatchEvent(new Event("aval:ajuda"));
export const startTour = () => window.dispatchEvent(new Event("aval:tour"));
export const openEditorTab = (tab) => window.dispatchEvent(new CustomEvent("aval:aba", { detail: tab }));
