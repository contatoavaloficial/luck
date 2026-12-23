// Artes da página inicial no formato que o TShirtModel recebe. Os desenhos ficam em kits.js.
import "@fontsource/anton/400.css";
import "@fontsource-variable/montserrat/wght-italic.css";
import { drawKit, hasSleeves, isKit } from "./kits.js";

const cache = new Map();

/** { Frente, Verso, mangas } de um uniforme de exemplo, na cor de tecido e no modelo pedidos. */
export async function demoArts({ preset, fabric, style, player = "RAFAEL", number = "10" }) {
  if (!isKit(preset)) return {};
  const key = [preset, fabric, style, player, number].join("|");
  if (cache.has(key)) return cache.get(key);
  await Promise.all([
    document.fonts?.load("40px Anton"),
    document.fonts?.load('italic 900 40px "Montserrat Variable"'),
  ]).catch(() => {});
  const make = (part) => ({ id: `${key}|${part}`, img: drawKit(preset, part, { fabric, style, player, number }), zoom: 1, ox: 0, oy: 0 });
  const arts = { Frente: make("front"), Verso: make("back") };
  if (hasSleeves(style)) arts["Manga esq."] = arts["Manga dir."] = make("sleeve");
  if (cache.size > 16) cache.clear();
  cache.set(key, arts);
  return arts;
}
