// Medidas reais das peças (em centímetros), por modelo e tamanho.
//
// O modelo 3D não está em escala real, então as medidas NÃO são calculadas:
// elas vêm deste cadastro. Sem medida cadastrada, a peça não é exportada.
//
// Há duas fontes, nesta ordem de prioridade:
//   1. O que foi digitado na área "Arquivos para produção" (fica salvo no navegador).
//   2. A tabela oficial abaixo (OFFICIAL_MEASUREMENTS), que vale para todos os aparelhos.

export const SIZES = ["PP", "P", "M", "G", "GG", "XG", "XGG"];
export const DEFAULT_SIZE = "M";

/*
 * Tabela oficial da malharia. Formato:
 *
 *   "masc-manga": {
 *     M: { frente: [largura, altura], costas: [largura, altura], "manga-esq": [...], ... },
 *     G: { ... },
 *   },
 *
 * Chaves de modelo: "masc-manga", "masc-polo", "masc-longa", "fem-manga",
 * "fem-polo", "fem-longa" e "basquete".
 * As chaves das peças são os ids mostrados na área de produção
 * (frente, costas, manga-esq, manga-dir, gola, vista-externa, vista-interna,
 * barra-frente, barra-costas, vies-cava-frente-esq, ...).
 *
 * Está vazia de propósito: só entram aqui medidas reais do molde.
 */
export const OFFICIAL_MEASUREMENTS = {};

const STORAGE_KEY = "luck:medidas:v1";

export const modelKey = (design) =>
  design.style === "lakers" ? "basquete" : `${design.gender}-${design.style}`;

export function loadLocalMeasurements() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}

export function saveLocalMeasurements(table) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(table));
    return true;
  } catch {
    return false; // armazenamento bloqueado: as medidas valem só até fechar a página
  }
}

const valid = (pair) =>
  Array.isArray(pair) && pair.length === 2 && pair.every((n) => Number.isFinite(n) && n > 0);

/** Medida de uma peça: { w, h, source } em cm, ou null se não houver cadastro completo. */
export function getMeasure(local, key, size, pieceId) {
  const typed = local?.[key]?.[size]?.[pieceId];
  if (valid(typed)) return { w: typed[0], h: typed[1], source: "local" };
  const official = OFFICIAL_MEASUREMENTS[key]?.[size]?.[pieceId];
  if (valid(official)) return { w: official[0], h: official[1], source: "official" };
  return null;
}

/** O que está digitado (pode estar incompleto): [largura, altura] com null onde falta. */
export function getTyped(local, key, size, pieceId) {
  const typed = local?.[key]?.[size]?.[pieceId];
  if (Array.isArray(typed)) return typed;
  const official = OFFICIAL_MEASUREMENTS[key]?.[size]?.[pieceId];
  return valid(official) ? official : [null, null];
}

export function setTyped(local, key, size, pieceId, index, value) {
  const current = getTyped(local, key, size, pieceId);
  const pair = [current[0] ?? null, current[1] ?? null];
  pair[index] = value;
  return {
    ...local,
    [key]: {
      ...local[key],
      [size]: { ...local[key]?.[size], [pieceId]: pair },
    },
  };
}
