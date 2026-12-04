// Vitrine da tela de login: lista dos modelos 3D reais da plataforma.
//
// Os modelos vêm dos mesmos dados do editor (GENDERS e STYLES em config.js e os
// arquivos de public/models/), então a vitrine nunca mostra um modelo que não existe.
// Este arquivo não importa three.js: a lista e as miniaturas aparecem antes do 3D.
import { GENDERS, STYLES } from "../config.js";

const BASE = import.meta.env.BASE_URL || "/";

// Nome comercial de cada estilo na vitrine (o editor usa os rótulos de STYLES).
const SHOWCASE_NAMES = {
  manga: "Camiseta manga curta",
  polo: "Camisa polo",
  longa: "Camiseta manga longa",
  lakers: "Regata de basquete",
};

const genderLabel = (id) => GENDERS.find((item) => item.id === id)?.label || "";

function entry(gender, style) {
  const id = style.id === "lakers" ? "basquete" : `${gender}-${style.id}`;
  return {
    id,
    gender,
    style: style.id,
    name: SHOWCASE_NAMES[style.id] || style.label,
    detail: style.id === "lakers" ? "Esportiva · Regata" : `${genderLabel(gender)} · ${style.hint}`,
    // Miniatura com fundo escuro, tirada do próprio modelo 3D (ver docs/login-vitrine.md).
    thumb: `${BASE}showcase/${id}.webp`,
  };
}

/** Modelos na ordem da vitrine: masculinos, femininos e o de basquete (que não tem gênero). */
export const SHOWCASE_MODELS = [
  ...["masc", "fem"].flatMap((gender) =>
    STYLES.filter((style) => style.id !== "lakers").map((style) => entry(gender, style)),
  ),
  ...STYLES.filter((style) => style.id === "lakers").map((style) => entry("masc", style)),
];

// Modelo da abertura: o mais leve (masculina manga curta, ~0,5 MB).
export const DEFAULT_SHOWCASE_ID = "masc-manga";

export const findShowcaseModel = (id) =>
  SHOWCASE_MODELS.find((model) => model.id === id) || SHOWCASE_MODELS[0];
