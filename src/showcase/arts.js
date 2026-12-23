// Artes de exemplo da página inicial, desenhadas no navegador (times e empresas fictícios).
// Têm a mesma proporção e o mesmo encaixe das artes do editor: PNG transparente sobre o tecido.
import "@fontsource/anton/400.css";
import "@fontsource-variable/montserrat/wght-italic.css";

const W = 600;
const H = 760;
const SCALE = 1.6;
const INK = "#141414";
const WHITE = "#ffffff";
const YELLOW = "#ffc400";

/** Brilho do tecido, de 0 a 255. */
function luminance(hex) {
  const value = parseInt(hex.slice(1), 16);
  return 0.2126 * ((value >> 16) & 255) + 0.7152 * ((value >> 8) & 255) + 0.0722 * (value & 255);
}

/** Tintas que aparecem bem no tecido: [texto, número]. */
function inks(fabric) {
  const light = luminance(fabric);
  if (light > 150) return [INK, INK];
  if (light < 80) return [WHITE, WHITE];
  return [INK, WHITE];
}

function text(ctx, value, y, size, color, max = 520) {
  ctx.font = `${size}px Anton, sans-serif`;
  ctx.fillStyle = color;
  ctx.fillText(value, W / 2, y, max);
}

const SHIELD = "M300 20 410 60v95c0 75-52 118-110 145-58-27-110-70-110-145V60z";
const SHIELD_IN = "M300 46 387 78v77c0 58-39 92-87 116-48-24-87-58-87-116V78z";
const CLAWS =
  "M250 92c14 50 14 90 2 130 24-38 28-84 14-130zM293 84c14 58 14 104 0 152 28-46 32-100 18-152zM338 92c12 46 10 82-4 116 26-32 32-72 20-116z";

const DRAW = {
  time: {
    front(ctx, { team, number, ink, num }) {
      ctx.fillStyle = ink === WHITE ? WHITE : INK;
      ctx.fill(new Path2D(SHIELD));
      ctx.fillStyle = ink === WHITE ? INK : WHITE;
      ctx.fill(new Path2D(SHIELD_IN));
      ctx.fillStyle = ink === WHITE ? WHITE : INK;
      ctx.fill(new Path2D(CLAWS));
      text(ctx, team, 392, 84, ink, 440);
      text(ctx, number, 640, 260, num);
      text(ctx, "PADARIA CENTRAL", 712, 42, ink, 300);
    },
    back(ctx, { player, number, ink, num }) {
      text(ctx, player, 150, 104, ink, 460);
      text(ctx, number, 560, 430, num);
    },
  },
  corrida: {
    front(ctx, { ink, num, second }) {
      text(ctx, "CORRIDA", 250, 96, ink);
      text(ctx, "DA CIDADE", 345, 84, second);
      ctx.fillStyle = num;
      ctx.fillRect(110, 378, 380, 8);
      text(ctx, "10 KM", 560, 180, num);
      text(ctx, "EDIÇÃO 2027", 630, 46, second);
    },
  },
  empresa: {
    front(ctx, { ink, fabric }) {
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.arc(430, 240, 40, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = "54px Anton, sans-serif";
      ctx.fillStyle = fabric;
      ctx.fillText("C", 430, 261);
      ctx.font = "23px Anton, sans-serif";
      ctx.fillStyle = ink;
      ctx.fillText("CAFÉ CENTRAL", 430, 312);
    },
    back(ctx, { ink }) {
      text(ctx, "CAFÉ CENTRAL", 190, 74, ink);
    },
  },
};

/*
 * Uniformes completos da abertura: a arte cobre a peça inteira (frente, costas e mangas).
 * Times e patrocinadores são fictícios; não usar marcas de terceiros aqui.
 */
const FULL_H = 818;
const SLEEVE = 600;

const LIME = "#cdde52";
const LIME_DARK = "#b9ca41";
const PINE = "#1f5a3c";
const RED = "#c3142d";
const BLACK = "#151515";

/** Texto itálico pesado, no estilo dos patrocínios de camisa. */
function sponsor(ctx, value, y, size, color, max = 360) {
  ctx.font = `italic 900 ${size}px "Montserrat Variable", sans-serif`;
  ctx.fillStyle = color;
  ctx.fillText(value, W / 2, y, max);
}

/** Desenha um escudo (feito em 220 x 260, a partir de x=190, y=20) no ponto e tamanho pedidos. */
function crest(ctx, x, y, height, [border, field, mark], path) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(height / 245, height / 245);
  ctx.translate(-300, -142);
  ctx.fillStyle = border;
  ctx.fill(new Path2D(SHIELD));
  ctx.fillStyle = field;
  ctx.fill(new Path2D(SHIELD_IN));
  ctx.fillStyle = mark;
  ctx.fill(new Path2D(path));
  ctx.restore();
}

const BOLT = "M322 74 240 172h48l-22 78 94-112h-52z";

/** Faixas em V feitas de linhas que afinam de cima para baixo, tom sobre tom. */
function chevrons(ctx, height) {
  ctx.fillStyle = LIME;
  ctx.fillRect(0, 0, W, height);
  ctx.strokeStyle = LIME_DARK;
  for (let band = -3; band * 150 < height; band += 1) {
    for (let line = 0; line < 9; line += 1) {
      const y = band * 150 + line * 11;
      ctx.lineWidth = 8.5 - line * 0.85;
      ctx.beginPath();
      ctx.moveTo(-20, y);
      ctx.lineTo(W / 2, y + 230);
      ctx.lineTo(W + 20, y);
      ctx.stroke();
    }
  }
}

/** Listras horizontais que ficam mais finas em direção à barra. */
function hoops(ctx, height, first = 92) {
  ctx.fillStyle = BLACK;
  ctx.fillRect(0, 0, W, height);
  ctx.fillStyle = RED;
  let size = first;
  for (let y = 0; y < height; ) {
    ctx.fillRect(0, y, W, size);
    y += size * 2;
    size = Math.max(26, size * 0.86);
  }
}

const FULL = {
  goleiro: {
    front(ctx) {
      chevrons(ctx, FULL_H);
      crest(ctx, 436, 232, 92, [PINE, "#ffffff", PINE], CLAWS);
      ctx.font = "34px Anton, sans-serif";
      ctx.fillStyle = PINE;
      ctx.fillText("GOLEIRO", 164, 244);
      sponsor(ctx, "PADARIA", 356, 34, PINE);
      sponsor(ctx, "central", 432, 104, PINE);
    },
    back(ctx, { player, number }) {
      chevrons(ctx, FULL_H);
      text(ctx, player, 178, 66, PINE, 300);
      text(ctx, number, 470, 300, PINE);
      sponsor(ctx, "tigres da vila", 540, 34, PINE);
    },
    sleeve(ctx) {
      ctx.fillStyle = LIME;
      ctx.fillRect(0, 0, W, SLEEVE);
    },
  },
  listrada: {
    front(ctx) {
      hoops(ctx, FULL_H);
      crest(ctx, 436, 232, 96, ["#ffffff", BLACK, "#ffc400"], BOLT);
      ctx.font = "34px Anton, sans-serif";
      ctx.fillStyle = "#ffffff";
      ctx.fillText("TROVÃO", 164, 244);
      sponsor(ctx, "sua marca", 420, 82, "#ffffff", 350);
    },
    back(ctx, { player, number }) {
      hoops(ctx, FULL_H);
      text(ctx, player, 178, 66, "#ffffff", 300);
      ctx.strokeStyle = BLACK;
      ctx.lineWidth = 16;
      ctx.lineJoin = "round";
      ctx.font = "300px Anton, sans-serif";
      ctx.strokeText(number, W / 2, 480);
      text(ctx, number, 480, 300, "#ffffff");
    },
    sleeve(ctx) {
      hoops(ctx, SLEEVE, 92);
    },
  },
};

async function fullArts(preset, player, number) {
  const key = ["uniforme", preset, player, number].join("|");
  if (cache.has(key)) return cache.get(key);
  await Promise.all([
    document.fonts?.load("40px Anton"),
    document.fonts?.load('italic 900 40px "Montserrat Variable"'),
  ]).catch(() => {});
  const make = (side, draw, height) => {
    const canvas = document.createElement("canvas");
    canvas.width = W * SCALE;
    canvas.height = height * SCALE;
    const ctx = canvas.getContext("2d");
    ctx.scale(SCALE, SCALE);
    ctx.textAlign = "center";
    draw(ctx, { player, number });
    return { id: `${key}|${side}`, img: canvas, zoom: 1, ox: 0, oy: 0 };
  };
  const drawing = FULL[preset];
  const arts = {
    Frente: make("front", drawing.front, FULL_H),
    Verso: make("back", drawing.back, FULL_H),
    "Manga esq.": make("sleeve", drawing.sleeve, SLEEVE),
  };
  arts["Manga dir."] = arts["Manga esq."];
  cache.set(key, arts);
  return arts;
}

const cache = new Map();

/** { Frente, Verso } (e mangas, nos uniformes completos) no formato que o TShirtModel recebe. */
export async function demoArts({ preset, fabric, team = "TIGRES DA VILA", player = "RAFAEL", number = "10", zoom = 0.72 }) {
  if (FULL[preset]) return fullArts(preset, player, number);
  const drawing = DRAW[preset];
  if (!drawing) return {};
  const [ink, num] = inks(fabric);
  // o logo da empresa usa a cor do tecido no miolo; nas outras artes só as tintas importam
  const key = [preset, ink, num, team, player, number, zoom, preset === "empresa" ? fabric : ""].join("|");
  if (cache.has(key)) return cache.get(key);
  await document.fonts?.load("40px Anton").catch(() => {});
  const values = { ink, num, fabric, team, player, number, second: ink === WHITE ? YELLOW : ink };
  const make = (side, draw) => {
    const canvas = document.createElement("canvas");
    canvas.width = W * SCALE;
    canvas.height = H * SCALE;
    const ctx = canvas.getContext("2d");
    ctx.scale(SCALE, SCALE);
    ctx.textAlign = "center";
    draw(ctx, values);
    return { id: `${key}|${side}`, img: canvas, zoom, ox: 0, oy: side === "front" ? -0.05 : 0 };
  };
  const arts = {};
  if (drawing.front) arts.Frente = make("front", drawing.front);
  if (drawing.back) arts.Verso = make("back", drawing.back);
  if (cache.size > 24) cache.clear();
  cache.set(key, arts);
  return arts;
}
