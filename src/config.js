// Configurações centrais da Aval: modelos, partes, presets e textos fixos.

export const COMPANY = {
  name: "Aval",
  tagline: "Mostrou. Aprovou.",
  whatsapp: "5585981584808", // WhatsApp Business da Aval
  whatsappLabel: "+55 85 98158-4808",
  email: "luckfrost100@gmail.com",
};

export const GENDERS = [
  { id: "fem", label: "Feminino" },
  { id: "masc", label: "Masculino" },
];

export const STYLES = [
  { id: "manga", label: "Com manga", hint: "Manga curta" },
  { id: "polo", label: "Gola polo", hint: "Colarinho e botões" },
  { id: "longa", label: "Mangas compridas", hint: "Manga longa" },
  { id: "lakers", label: "Basquete", hint: "Regata" },
];

// Nomes antigos de modelo usados em links já enviados.
export const LEGACY_STYLES = { classic: "manga", long: "longa" };

export const CAMERAS = [
  { id: "front", label: "Frente", icon: "fa-shirt" },
  { id: "back", label: "Costas", icon: "fa-rotate-left" },
  { id: "left", label: "Esquerda", short: "Esq.", icon: "fa-arrow-left" },
  { id: "right", label: "Direita", short: "Dir.", icon: "fa-arrow-right" },
  { id: "top", label: "Cima", icon: "fa-arrow-up" },
  { id: "bottom", label: "Baixo", icon: "fa-arrow-down" },
];

// Ângulo da câmera em volta da camisa: azimute (giro) e polar (altura).
export const CAMERA_ANGLES = {
  front: { azimuth: 0, polar: Math.PI / 2 },
  back: { azimuth: Math.PI, polar: Math.PI / 2 },
  left: { azimuth: -Math.PI / 2, polar: Math.PI / 2 },
  right: { azimuth: Math.PI / 2, polar: Math.PI / 2 },
  top: { azimuth: 0, polar: 0.02 },
  bottom: { azimuth: 0, polar: Math.PI - 0.02 },
};

// Partes que recebem arte e/ou cor. "trim" = gola e acabamentos.
export const COLOR_PARTS = [
  { id: "Frente", label: "Frente" },
  { id: "Verso", label: "Costas" },
  { id: "Manga esq.", label: "Manga esquerda" },
  { id: "Manga dir.", label: "Manga direita" },
  { id: "trim", label: "Gola e acabamentos" },
];

export const PART_LABELS = {
  Frente: "Frente",
  Verso: "Costas",
  "Manga esq.": "Manga esquerda",
  "Manga dir.": "Manga direita",
};

const scheme = (body, sleeves, trim) => ({
  Frente: body,
  Verso: body,
  "Manga esq.": sleeves,
  "Manga dir.": sleeves,
  trim,
});

export const DEFAULT_COLORS = scheme("#ffffff", "#ffffff", "#1f1f1f");

export const COLOR_PRESETS = [
  { id: "padrao", label: "Branco clássico", colors: DEFAULT_COLORS },
  { id: "azul", label: "Azul esportivo", colors: scheme("#1f56c8", "#0f2a66", "#ffffff") },
  { id: "preto-dourado", label: "Preto e dourado", colors: scheme("#141414", "#141414", "#c9a227") },
  { id: "vermelho", label: "Vermelho esportivo", colors: scheme("#c8102e", "#161616", "#ffffff") },
  { id: "branco-azul", label: "Branco e azul", colors: scheme("#ffffff", "#2878f0", "#2878f0") },
  { id: "preto-branco", label: "Preto e branco", colors: scheme("#141414", "#ffffff", "#ffffff") },
];

export const BG_SWATCHES = [
  "#e9edf5",
  "#ffffff",
  "#f3e6d8",
  "#d8f0e3",
  "#cfe0ff",
  "#2a3045",
  "#191f2b",
  "#0b0e14",
];

export const DEFAULT_BG = { color: "#e9edf5", blur: 0.6 };

// Iluminação de estúdio: intensidades relativas de cada luz.
export const LIGHTING_PRESETS = [
  { id: "estudio", label: "Estúdio", env: 0.6, key: 1.5, fill: 0.45, rim: 0.7 },
  { id: "suave", label: "Suave", env: 1.05, key: 0.8, fill: 0.7, rim: 0.3 },
  { id: "contraste", label: "Contraste", env: 0.4, key: 2.4, fill: 0.15, rim: 1.2 },
];

export const DEFAULT_LIGHTING = { preset: "estudio", intensity: 1 };

// Ambientes 3D atrás da camisa (src/scene/). "liso" = o fundo de cor de sempre:
// versões antigas, sem ambiente guardado, continuam aparecendo exatamente como antes.
// primary/secondary = cores padrão das luzes de destaque de cada ambiente.
export const ENVIRONMENTS = [
  { id: "liso", label: "Fundo liso", hint: "Cor e desfoque, como sempre" },
  { id: "estudio-premium", label: "Estúdio Premium", hint: "Escuro, recorte de luz atrás", primary: "#ffffff", secondary: "#8fa6bd" },
  { id: "cinema", label: "Luzes Cinematográficas", hint: "Feixes verdes e brancos", primary: "#028d3e", secondary: "#ffffff" },
  { id: "janela", label: "Janela com Luz Natural", hint: "Luz do dia entrando", primary: "#fff1d6", secondary: "#bcd3ff" },
  { id: "quarto", label: "Quarto Moderno", hint: "Aconchegante, luz quente", primary: "#ffb867", secondary: "#7b8ca6" },
  { id: "foto", label: "Estúdio de Fotografia", hint: "Três pontos de luz, catálogo", primary: "#ffffff", secondary: "#ffe6c7" },
  { id: "tech", label: "Ambiente Tecnológico", hint: "Verde, linhas de luz", primary: "#028d3e", secondary: "#3df5a6" },
];

export const DEFAULT_SCENE = {
  env: "liso",
  brightness: 1, // brilho do cenário (0.3 a 1.6)
  primary: null, // null = cor padrão do ambiente
  secondary: null,
  speed: 1, // velocidade das animações (0.2 a 2)
  blur: 0.35, // desfoque do cenário (0 a 1)
  depth: 0.5, // profundidade / paralaxe (0 a 1)
  animate: true,
};

/** Ambiente escolhido, com as cores de destaque já resolvidas. */
export function resolveScene(scene) {
  const merged = { ...DEFAULT_SCENE, ...(scene || {}) };
  const env = ENVIRONMENTS.find((item) => item.id === merged.env) || ENVIRONMENTS[0];
  return {
    ...merged,
    env: env.id,
    primary: merged.primary || env.primary || "#ffffff",
    secondary: merged.secondary || env.secondary || "#ffffff",
  };
}

// Envio de artes
export const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp", "image/svg+xml"];
export const ACCEPTED_LABEL = "PNG, JPG, WEBP ou SVG";
export const MAX_FILE_MB = 25;
export const MIN_GOOD_RESOLUTION = 1000; // lado maior, em px

export const DEFAULT_DESIGN = {
  gender: "masc",
  style: "manga",
  colors: DEFAULT_COLORS,
  bg: DEFAULT_BG,
  lighting: DEFAULT_LIGHTING,
  scene: DEFAULT_SCENE,
  camera: "front",
  spinning: false,
};

export const isMobileDevice = () =>
  typeof window !== "undefined" &&
  (window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 760);

export const previewUrl = (gender, style) =>
  `${import.meta.env.BASE_URL}previews/${style === "lakers" ? "lakers" : `${gender}-${style}`}.webp`;

export const PART_ORDER = ["Frente", "Verso", "Manga esq.", "Manga dir."];

// Ângulo da câmera usado quando o usuário escolhe uma peça.
export const PART_CAMERA = {
  Frente: "front",
  Verso: "back",
  "Manga esq.": "left",
  "Manga dir.": "right",
};
