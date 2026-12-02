// Link do cliente.
// - Com Supabase: o link é curto (?m=<id>) e o mockup, com as artes, vem do servidor.
// - Sem Supabase (ou links antigos): a configuração vai nos parâmetros do endereço,
//   sem as artes, que não cabem num link.

import {
  CAMERA_ANGLES,
  DEFAULT_BG,
  DEFAULT_COLORS,
  DEFAULT_LIGHTING,
  GENDERS,
  LEGACY_STYLES,
  LIGHTING_PRESETS,
  STYLES,
} from "./config.js";

const COLOR_KEYS = {
  Frente: "cF",
  Verso: "cV",
  "Manga esq.": "cE",
  "Manga dir.": "cD",
  trim: "cT",
};

function baseUrl() {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  return url;
}

/** Link de aprovação de um pedido: leva só o código secreto (?p=...). */
export function buildApprovalLink(token) {
  const url = baseUrl();
  url.searchParams.set("p", token);
  return url.toString();
}

/** Endereço de um pedido no Painel de Aprovações (usado nos avisos à gráfica). */
export function buildPanelLink(orderId) {
  const url = baseUrl();
  url.hash = `#/aprovacoes/${orderId}`;
  return url.toString();
}

export function buildCloudLink(id) {
  const url = baseUrl();
  url.searchParams.set("m", id);
  return url.toString();
}

const pick = (value, list, fallback) => (list.includes(value) ? value : fallback);
const clamp = (value, fallback, min, max) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
};
const hexColor = (value) => {
  if (typeof value !== "string") return null;
  const hex = value.startsWith("#") ? value : `#${value}`;
  return /^#[\da-f]{6}$/i.test(hex) ? hex.toLowerCase() : null;
};

/** Garante que um mockup vindo de fora (link ou servidor) só tem valores válidos. */
export function normalizeMockup(raw = {}) {
  const design = raw.design || {};
  const colors = { ...DEFAULT_COLORS };
  Object.keys(colors).forEach((part) => {
    colors[part] = hexColor(design.colors?.[part]) || DEFAULT_COLORS[part];
  });
  return {
    name: String(raw.name || "").slice(0, 80),
    view: pick(raw.view, Object.keys(CAMERA_ANGLES), "front"),
    spinning: Boolean(raw.spinning),
    design: {
      gender: pick(design.gender, GENDERS.map((g) => g.id), "masc"),
      style: pick(LEGACY_STYLES[design.style] || design.style, STYLES.map((s) => s.id), "manga"),
      colors,
      bg: {
        color: hexColor(design.bg?.color) || DEFAULT_BG.color,
        blur: clamp(design.bg?.blur, DEFAULT_BG.blur, 0, 1),
      },
      lighting: {
        preset: pick(design.lighting?.preset, LIGHTING_PRESETS.map((l) => l.id), DEFAULT_LIGHTING.preset),
        intensity: clamp(design.lighting?.intensity, DEFAULT_LIGHTING.intensity, 0.4, 1.6),
      },
    },
  };
}

export function buildClientLink({ name, design, view, spinning }) {
  const url = baseUrl();
  const p = url.searchParams;
  p.set("view", "client");
  if (name?.trim()) p.set("name", name.trim().slice(0, 80));
  p.set("gender", design.gender);
  p.set("shirt", design.style);
  p.set("camera", view);
  p.set("spin", spinning ? "1" : "0");
  Object.entries(COLOR_KEYS).forEach(([part, key]) => {
    p.set(key, design.colors[part].replace("#", ""));
  });
  p.set("bgColor", design.bg.color);
  p.set("bgBlur", String(design.bg.blur));
  p.set("light", design.lighting.preset);
  p.set("li", String(design.lighting.intensity));
  return url.toString();
}

/**
 * Lê o endereço atual.
 * - null: é a área da gráfica (editor e painel).
 * - { approvalToken }: página de aprovação de um pedido.
 * - { cloudId }: link de apresentação publicado no Supabase.
 * - { mockup }: link com tudo nos parâmetros (inclui os links antigos:
 *   color, trimColor, shirt=classic...).
 */
export function parseClientLink() {
  const p = new URLSearchParams(window.location.search);
  if (p.get("p")) return { approvalToken: p.get("p") };
  if (p.get("m")) return { cloudId: p.get("m") };
  if (p.get("view") !== "client") return null;

  const legacyColor = hexColor(p.get("color"));
  const colors = {};
  Object.entries(COLOR_KEYS).forEach(([part, key]) => {
    const fallback = part === "trim" ? hexColor(p.get("trimColor")) : legacyColor;
    colors[part] = hexColor(p.get(key)) || fallback;
  });

  return {
    mockup: normalizeMockup({
      name: p.get("name"),
      view: p.get("camera"),
      spinning: p.get("spin") === "1",
      design: {
        gender: p.get("gender"),
        style: p.get("shirt"),
        colors,
        bg: { color: p.get("bgColor"), blur: p.has("bgBlur") ? p.get("bgBlur") : undefined },
        lighting: { preset: p.get("light"), intensity: p.has("li") ? p.get("li") : undefined },
      },
    }),
  };
}
