// Medidas reais das peças (em centímetros), por modelo e tamanho.
//
// O modelo 3D não está em escala real, então as medidas NÃO são calculadas:
// elas vêm deste cadastro. Sem medida cadastrada, a peça não é exportada.
//
// Fontes, nesta ordem de prioridade:
//   1. A tabela da gráfica: o que foi digitado na aba Produção ou em Configurações >
//      Medidas. Com conta, fica salva no banco (shops.measures) e vale em todos os
//      aparelhos da equipe; sem conta, só no navegador.
//   2. A tabela oficial (OFFICIAL_MEASUREMENTS), que vale para todas as gráficas.
//   3. As medidas de EXEMPLO (TEST_MEASUREMENTS), só para experimentar o sistema.
//      Com conta, a gráfica liga ou desliga em Configurações > Preferências.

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

/*
 * MEDIDAS DE TESTE — NÃO USAR EM PRODUÇÃO.
 *
 * Valores de tabelas de medidas publicadas por lojas na internet, colocados aqui
 * só para testar a geração dos arquivos. Atenção ao que eles são e ao que não são:
 *
 * - São medidas de PEÇA PRONTA de outras marcas (largura de axila a axila e
 *   comprimento do ombro à barra), não do molde desta malharia. Não incluem
 *   margem de costura nem sangria.
 * - Vieram dos resumos de busca das listagens das lojas; as páginas bloqueiam
 *   leitura automática, então não foram conferidas direto na fonte.
 * - As lojas só publicam largura, comprimento e, às vezes, o comprimento da manga.
 *   Onde há comprimento de manga, a LARGURA da manga é calculada pela proporção
 *   da peça no modelo 3D ("auto"). Gola, vistas, barras e vieses não têm medida
 *   publicada e ficam sem cadastro.
 *
 * Com conta de gráfica, quem decide é a preferência "Medidas de exemplo" (desligada
 * por padrão). USE_TEST_MEASUREMENTS vale só para o editor sem Supabase (demonstração).
 * Ao preencher a tabela oficial, ela passa na frente automaticamente.
 */
export const USE_TEST_MEASUREMENTS = true;

const body = (width, length) => ({ frente: [width, length], costas: [width, length] });
const withSleeves = (width, length, sleeve) => ({
  ...body(width, length),
  "manga-esq": ["auto", sleeve],
  "manga-dir": ["auto", sleeve],
});

export const TEST_MEASUREMENTS = {
  // Camiseta masculina "Atitude" (Casas Bahia): tórax × altura, manga.
  "masc-manga": {
    P: withSleeves(53, 67, 18),
    M: withSleeves(55, 70, 19),
    G: withSleeves(57, 72, 20),
  },
  // Polo masculina Kappa (Centauro): "Dimensões aproximadas (A x L)". EG = XG.
  "masc-polo": {
    P: body(51, 67),
    M: body(53, 69),
    G: body(55, 71),
    GG: body(57, 73),
    XG: body(59, 75),
  },
  // Camiseta manga longa masculina Dry UV, Whats Wear (Netshoes): largura, comprimento, manga.
  "masc-longa": {
    P: withSleeves(50, 69, 56),
    M: withSleeves(52, 70, 58),
    G: withSleeves(54, 71, 58),
    GG: withSleeves(56, 72, 60),
  },
  // Baby look feminina Hipsters (Casas Bahia): busto × altura, comprimento da manga.
  // No tamanho G a busca não trouxe a manga.
  "fem-manga": {
    P: withSleeves(42, 58, 14),
    M: withSleeves(45, 60, 15),
    G: body(48, 63),
    GG: withSleeves(51, 66, 17),
  },
  // Polo feminina slim (Centauro): "Dimensões aproximadas (A x L)".
  "fem-polo": {
    P: body(43, 60),
    M: body(45, 62),
    G: body(47, 64),
    GG: body(49, 66),
  },
  // Camiseta manga longa feminina Dry (Centauro): "Dimensões aproximadas (A x L)".
  "fem-longa": {
    P: body(43, 58),
    M: body(45, 60),
    G: body(47, 62),
    GG: body(49, 64),
  },
  // Regata de basquete (Centauro): altura × largura.
  basquete: {
    P: body(53, 71),
    M: body(55, 73),
    G: body(57, 75),
    GG: body(60, 77),
    XG: body(65, 81),
  },
};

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

/** Resolve uma entrada da tabela: troca "auto" pela proporção da peça no modelo 3D. */
function resolve(pair, piece) {
  if (!Array.isArray(pair) || pair.length !== 2) return null;
  let [w, h] = pair;
  let derived = false;
  if (w === "auto" && Number.isFinite(h) && piece.aspect) {
    w = Math.round(h * piece.aspect * 10) / 10;
    derived = true;
  } else if (h === "auto" && Number.isFinite(w) && piece.aspect) {
    h = Math.round((w / piece.aspect) * 10) / 10;
    derived = true;
  }
  return valid([w, h]) ? { pair: [w, h], derived } : null;
}

function fromTables(key, size, piece, sample) {
  const official = resolve(OFFICIAL_MEASUREMENTS[key]?.[size]?.[piece.id], piece);
  if (official) return { ...official, source: "official" };
  if (sample) {
    const test = resolve(TEST_MEASUREMENTS[key]?.[size]?.[piece.id], piece);
    if (test) return { ...test, source: "test" };
  }
  return null;
}

/**
 * Medida de uma peça: { w, h, source, derived } em cm, ou null se não houver
 * cadastro completo. source: "local" | "official" | "test".
 */
export function getMeasure(local, key, size, piece, sample = USE_TEST_MEASUREMENTS) {
  const typed = local?.[key]?.[size]?.[piece.id];
  if (valid(typed)) return { w: typed[0], h: typed[1], source: "local", derived: false };
  // Algo digitado mas incompleto: a peça fica sem medida até completar.
  if (Array.isArray(typed)) return null;
  const table = fromTables(key, size, piece, sample);
  return table ? { w: table.pair[0], h: table.pair[1], source: table.source, derived: table.derived } : null;
}

/** O que aparece nos campos (pode estar incompleto): [largura, altura], com null onde falta. */
export function getTyped(local, key, size, piece, sample = USE_TEST_MEASUREMENTS) {
  const typed = local?.[key]?.[size]?.[piece.id];
  if (Array.isArray(typed)) return typed;
  return fromTables(key, size, piece, sample)?.pair ?? [null, null];
}

export function setTyped(local, key, size, piece, index, value, sample = USE_TEST_MEASUREMENTS) {
  const current = getTyped(local, key, size, piece, sample);
  const pair = [current[0] ?? null, current[1] ?? null];
  pair[index] = value;
  return {
    ...local,
    [key]: {
      ...local[key],
      [size]: { ...local[key]?.[size], [piece.id]: pair },
    },
  };
}

/** Apaga o que foi digitado para um modelo e tamanho (volta ao que há nas tabelas). */
export function clearTyped(local, key, size) {
  if (!local[key]?.[size]) return local;
  const sizes = { ...local[key] };
  delete sizes[size];
  return { ...local, [key]: sizes };
}

/** Remove o que está vazio ou incompleto demais para guardar (tabela pronta para salvar). */
export function cleanTable(table) {
  const out = {};
  Object.entries(table || {}).forEach(([key, sizes]) => {
    if (!sizes || typeof sizes !== "object") return;
    Object.entries(sizes).forEach(([size, pieces]) => {
      if (!pieces || typeof pieces !== "object") return;
      Object.entries(pieces).forEach(([id, pair]) => {
        if (!Array.isArray(pair) || pair.length !== 2) return;
        const clean = pair.map((n) => (Number.isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : null));
        if (clean[0] === null && clean[1] === null) return;
        out[key] ||= {};
        out[key][size] ||= {};
        out[key][size][id] = clean;
      });
    });
  });
  return out;
}

export const MODEL_KEYS = [
  { key: "masc-manga", label: "Com manga · Masculino", sleeves: true },
  { key: "fem-manga", label: "Com manga · Feminino", sleeves: true },
  { key: "masc-polo", label: "Gola polo · Masculino", sleeves: true },
  { key: "fem-polo", label: "Gola polo · Feminino", sleeves: true },
  { key: "masc-longa", label: "Mangas compridas · Masculino", sleeves: true },
  { key: "fem-longa", label: "Mangas compridas · Feminino", sleeves: true },
  { key: "basquete", label: "Basquete (regata)", sleeves: false },
];

/** Peças principais que aparecem na tabela de Configurações (as outras, na aba Produção). */
export const MAIN_PIECES = [
  { id: "frente", label: "Frente" },
  { id: "costas", label: "Costas" },
  { id: "manga", label: "Mangas", ids: ["manga-esq", "manga-dir"] },
];
