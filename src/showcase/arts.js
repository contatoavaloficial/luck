// Artes de exemplo da página inicial, desenhadas no navegador (times e empresas fictícios).
// Têm a mesma proporção e o mesmo encaixe das artes do editor: PNG transparente sobre o tecido.
import "@fontsource/anton/400.css";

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

const cache = new Map();

/** { Frente, Verso } no formato que o TShirtModel recebe. */
export async function demoArts({ preset, fabric, team = "TIGRES DA VILA", player = "RAFAEL", number = "10", zoom = 0.72 }) {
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
