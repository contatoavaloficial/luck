/*
 * Uniformes de exemplo da página inicial, desenhados em canvas. Cada arte cobre a peça inteira
 * (frente, costas e mangas), como um arquivo de sublimação. Times, empresas e patrocinadores são
 * fictícios: não usar aqui marcas de clubes, fornecedoras ou empresas de verdade.
 *
 * Coordenadas: x = 0 é o meio da peça; y vai de 0 (ombro) a 818 (barra). Sem importar CSS, para o
 * script das capturas (scripts/telas-pagina-inicial.mjs) usar as mesmas artes.
 */

const H = 818;
const DISPLAY = "Anton, sans-serif";
const ITALIC = '"Montserrat Variable", sans-serif';
const BLACK = "#151515";
const WHITE = "#ffffff";

/* ---------- Cor ---------- */

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

export function luminance(hex) {
  const [r, g, b] = channels(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Mistura duas cores: amount 0 = a, 1 = b. */
function mix(a, b, amount) {
  const other = channels(b);
  return `#${channels(a)
    .map((value, i) => Math.round(value + (other[i] - value) * amount).toString(16).padStart(2, "0"))
    .join("")}`;
}

/** Paleta tirada da cor do tecido: tom do desenho, tom forte e tinta dos textos. */
function palette(fabric) {
  const light = luminance(fabric);
  const pale = light > 150;
  return {
    base: fabric,
    tone: light < 45 ? mix(fabric, WHITE, 0.1) : mix(fabric, BLACK, pale ? 0.09 : 0.16),
    deep: light < 45 ? mix(fabric, WHITE, 0.2) : mix(fabric, BLACK, pale ? 0.2 : light > 90 ? 0.72 : 0.42),
    ink: pale ? BLACK : WHITE,
    paper: pale ? WHITE : BLACK,
  };
}

/* ---------- Peças do desenho ---------- */

function fill(ctx, color, w, h) {
  ctx.fillStyle = color;
  ctx.fillRect(-w / 2, 0, w, h);
}

function write(ctx, value, x, y, size, color, { font = DISPLAY, max = 340, spacing = 0, outline, weight = "" } = {}) {
  ctx.font = `${weight} ${size}px ${font}`.trim();
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${spacing}px`;
  if (outline) {
    ctx.strokeStyle = outline[0];
    ctx.lineWidth = outline[1];
    ctx.lineJoin = "round";
    ctx.strokeText(value, x, y, max);
  }
  ctx.fillStyle = color;
  ctx.fillText(value, x, y, max);
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
}

/** Texto itálico pesado, no estilo dos patrocínios de camisa. */
const sponsor = (ctx, value, x, y, size, color, max = 340) => write(ctx, value, x, y, size, color, { font: ITALIC, weight: "italic 900", max });

const SHIELD = "M0-122 110-82v95c0 75-52 118-110 145-58-27-110-70-110-145v-95z";
const SHIELD_IN = "M0-96 87-64v77c0 58-39 92-87 116-48-24-87-58-87-116v-77z";
const MARKS = {
  claws: "M-50-50c14 50 14 90 2 130 24-38 28-84 14-130zM-7-58c14 58 14 104 0 152 28-46 32-100 18-152zM38-50c12 46 10 82-4 116 26-32 32-72 20-116z",
  bolt: "M22-68-60 30h48l-22 78L60-4H8z",
  wing: "M-62-34C-20-40 30-30 64-52 58-22 40-6 14 2c14 2 26 0 38-6C40 22 18 34-10 34c8 6 16 8 26 8C-20 62-50 30-62-34z",
  book: "M-58-34c20-10 40-8 58 6 18-14 38-16 58-6v76c-20-8-40-6-58 8-18-14-38-16-58-8z",
};

function crest(ctx, x, y, height, mark, [border, field, sign]) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(height / 280, height / 280);
  ctx.fillStyle = border;
  ctx.fill(new Path2D(SHIELD));
  ctx.fillStyle = field;
  ctx.fill(new Path2D(SHIELD_IN));
  ctx.fillStyle = sign;
  ctx.fill(new Path2D(MARKS[mark]));
  ctx.restore();
}

/** Faixas em V feitas de linhas que afinam, tom sobre tom. */
function chevrons(ctx, w, h, color) {
  ctx.strokeStyle = color;
  for (let band = -3; band * 150 < h; band += 1) {
    for (let line = 0; line < 9; line += 1) {
      const y = band * 150 + line * 11;
      ctx.lineWidth = 8.5 - line * 0.85;
      ctx.beginPath();
      ctx.moveTo(-320, y - 15);
      ctx.lineTo(0, y + 230);
      ctx.lineTo(320, y - 15);
      ctx.stroke();
    }
  }
}

/** Listras horizontais que ficam mais finas em direção à barra. */
function hoops(ctx, w, h, a, b, first = 92) {
  fill(ctx, b, w, h);
  ctx.fillStyle = a;
  let size = first;
  for (let y = 0; y < h; ) {
    ctx.fillRect(-w / 2, y, w, size);
    y += size * 2;
    size = Math.max(26, size * 0.86);
  }
}

/** Garras que entram pelas laterais, alternando os lados. */
function claws(ctx, w, h, color, reach, step, thick, shift = 0) {
  ctx.fillStyle = color;
  for (let i = -1; i * step < h + step; i += 1) {
    for (const side of [-1, 1]) {
      const y = i * step + shift + (side > 0 ? step / 2 : 0);
      const wave = 1 + 0.28 * Math.sin(i * 2.3 + side);
      const edge = (side * w) / 2;
      const tip = edge - side * reach * wave;
      ctx.beginPath();
      ctx.moveTo(edge, y);
      ctx.quadraticCurveTo(edge - side * reach * 0.5, y + 6, tip, y + thick * 1.7);
      ctx.quadraticCurveTo(edge - side * reach * 0.45, y + thick * 1.25, edge, y + thick);
      ctx.fill();
    }
  }
}

/** Curvas de nível: linhas onduladas paralelas, como um mapa de percurso. */
function contours(ctx, w, h, from, to, gap = 17) {
  ctx.lineWidth = 3.4;
  for (let y = -120; y < h + 120; y += gap) {
    ctx.strokeStyle = mix(from, to, Math.min(1, Math.max(0, y / h)));
    ctx.beginPath();
    for (let x = -w / 2; x <= w / 2; x += 10) {
      const at = y + 46 * Math.sin(x / 88 + y / 170) + 20 * Math.sin(x / 41 - y / 95);
      if (x === -w / 2) ctx.moveTo(x, at);
      else ctx.lineTo(x, at);
    }
    ctx.stroke();
  }
}

/** Triângulos que somem para cima, com variação de tom fixa (sempre o mesmo desenho). */
function facets(ctx, w, h, colors, start) {
  const size = 74;
  const cols = Math.ceil(w / size) + 1;
  for (let row = 0; row * size < h; row += 1) {
    for (let col = 0; col < cols * 2; col += 1) {
      const noise = Math.abs(Math.sin(row * 12.9898 + col * 78.233) * 43758.5453) % 1;
      const depth = (row * size - start) / (h - start);
      if (depth < 0 || noise > depth * 1.5) continue;
      const x = -w / 2 + ((col >> 1) - (row % 2) / 2) * size;
      const y = row * size;
      ctx.fillStyle = colors[Math.floor(noise * 997) % colors.length];
      ctx.beginPath();
      if (col % 2) {
        ctx.moveTo(x, y);
        ctx.lineTo(x + size, y);
        ctx.lineTo(x + size / 2, y + size);
      } else {
        ctx.moveTo(x + size / 2, y + size);
        ctx.lineTo(x + size, y);
        ctx.lineTo(x + size * 1.5, y + size);
      }
      ctx.fill();
    }
  }
}

function backNumber(ctx, { player, number }, color, outline, y = 178) {
  write(ctx, player, 0, y, 58, color, { max: 270, spacing: 3 });
  write(ctx, number, 0, y + 285, 270, color, { max: 270, outline });
}

function cuff(ctx, w, h, color, size = 0.13) {
  ctx.fillStyle = color;
  ctx.fillRect(-w / 2, h * (1 - size), w, h * size);
}

/* ---------- Coleção ---------- */

/*
 * paint(ctx, w, h, p)   estampa do tecido, usada em todas as peças
 * front / back          escudo, textos e números (recebem a escala da peça)
 * sleeve                acabamento da manga, por cima da estampa
 */
const KITS = {
  // Futebol: garras tom sobre tom
  time: {
    paint(ctx, w, h, p) {
      fill(ctx, p.base, w, h);
      claws(ctx, w, h, p.tone, w * 0.44, 92, 34);
      claws(ctx, w, h, p.deep, w * 0.2, 92, 26, 40);
    },
    front(ctx, v, p) {
      crest(ctx, 134, 226, 104, "claws", [p.ink, p.paper, p.ink]);
      write(ctx, v.number, -134, 252, 72, p.ink);
      sponsor(ctx, "PADARIA", 0, 352, 32, p.ink);
      sponsor(ctx, "central", 0, 426, 100, p.ink);
    },
    back(ctx, v, p) {
      backNumber(ctx, v, p.ink);
      sponsor(ctx, "tigres da vila", 0, 520, 32, p.ink);
    },
    sleeve(ctx, w, h, p) {
      cuff(ctx, w, h, p.ink);
    },
  },
  goleiro: {
    fabric: "#cdde52",
    ink: "#1f5a3c",
    paint(ctx, w, h, p) {
      fill(ctx, p.base, w, h);
      chevrons(ctx, w, h, "#b9ca41");
    },
    front(ctx, v, p) {
      crest(ctx, 134, 226, 104, "claws", [p.ink, WHITE, p.ink]);
      write(ctx, v.number, -134, 252, 72, p.ink);
      sponsor(ctx, "PADARIA", 0, 352, 32, p.ink);
      sponsor(ctx, "central", 0, 426, 100, p.ink);
    },
    back(ctx, v, p) {
      backNumber(ctx, v, p.ink);
      sponsor(ctx, "tigres da vila", 0, 520, 32, p.ink);
    },
    sleeve(ctx, w, h, p) {
      cuff(ctx, w, h, p.ink);
    },
  },
  listrada: {
    fabric: "#c3142d",
    ink: WHITE,
    paint(ctx, w, h, p, part) {
      hoops(ctx, w, h, p.base, BLACK, part === "sleeve" ? h * 0.34 : 92);
    },
    front(ctx) {
      crest(ctx, 134, 226, 104, "bolt", [WHITE, BLACK, "#ffc400"]);
      write(ctx, "TROVÃO", -134, 242, 34, WHITE);
      sponsor(ctx, "sua marca", 0, 420, 78, WHITE);
    },
    back(ctx, v) {
      backNumber(ctx, v, WHITE, [BLACK, 14]);
    },
  },
  // Corrida e eventos: linhas de percurso
  corrida: {
    centered: true, // texto no meio do peito: na polo, desce para não cair nos botões
    paint(ctx, w, h, p) {
      fill(ctx, p.base, w, h);
      contours(ctx, w, h, p.tone, mix(p.base, p.ink === WHITE ? "#19c7c1" : "#0a7f86", 0.75));
    },
    front(ctx, v, p) {
      write(ctx, "CIRCUITO DAS ÁGUAS", 0, 218, 24, p.ink, { spacing: 5 });
      sponsor(ctx, "corrida", 0, 296, 82, p.ink);
      sponsor(ctx, "da cidade", 0, 352, 54, p.ink);
      write(ctx, "10K", 0, 536, 176, p.ink);
      write(ctx, "EDIÇÃO 2027", 0, 580, 24, p.ink, { spacing: 7 });
    },
    back(ctx, v, p) {
      sponsor(ctx, "eu corro", 0, 230, 62, p.ink);
      sponsor(ctx, "a cidade", 0, 290, 62, p.ink);
    },
  },
  // Empresa: polo sóbria, com recorte lateral
  empresa: {
    paint(ctx, w, h, p, part) {
      fill(ctx, p.base, w, h);
      if (part === "sleeve") return;
      ctx.fillStyle = p.deep;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo((side * w) / 2, 250);
        ctx.quadraticCurveTo(side * w * 0.3, 470, side * w * 0.36, h);
        ctx.lineTo((side * w) / 2, h);
        ctx.fill();
      }
    },
    front(ctx, v, p) {
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(102, 232, 30, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = p.ink;
      ctx.fill(new Path2D("M86 222h26v14a13 13 0 0 1-26 0zM114 225h4a7 7 0 0 1 0 14h-5v-4h4a3 3 0 0 0 0-6h-3zM85 252h29v4h-29z"));
      write(ctx, "café central", 102, 288, 23, p.ink, { font: ITALIC, weight: "700" });
    },
    back(ctx, v, p) {
      write(ctx, "café central", 0, 176, 44, p.ink, { font: ITALIC, weight: "700" });
    },
    sleeve(ctx, w, h, p) {
      cuff(ctx, w, h * 0.92, p.ink, 0.06);
    },
  },
  // Basquete: risca fina e recortes laterais
  basquete: {
    paint(ctx, w, h, p) {
      fill(ctx, p.base, w, h);
      ctx.fillStyle = p.tone;
      for (let x = -w / 2; x < w / 2; x += 26) ctx.fillRect(x, 0, 5, h);
      for (const [offset, color] of [
        [0.3, "#f4b41a"],
        [0.33, p.deep],
      ]) {
        ctx.fillStyle = color;
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo((side * w) / 2, 210);
          ctx.quadraticCurveTo(side * w * (offset - 0.04), 420, side * w * (offset + 0.03), h);
          ctx.lineTo((side * w) / 2, h);
          ctx.fill();
        }
      }
    },
    front(ctx, v, p) {
      sponsor(ctx, "falcões", 0, 322, 84, p.ink, 330);
      write(ctx, v.number, 0, 566, 240, p.ink, { max: 260, outline: ["#f4b41a", 12] });
    },
    back(ctx, v, p) {
      backNumber(ctx, v, p.ink, ["#f4b41a", 12], 280);
    },
  },
  // Ciclismo e sublimação: facetas em degradê
  pedal: {
    centered: true,
    paint(ctx, w, h, p) {
      fill(ctx, p.base, w, h);
      facets(ctx, w, h, [p.tone, p.deep, BLACK, mix(p.base, BLACK, 0.7)], h * 0.42);
    },
    front(ctx, v, p) {
      write(ctx, "PEDAL CLUBE", 0, 224, 26, p.ink, { spacing: 8 });
      sponsor(ctx, "rota 7", 0, 318, 112, p.ink);
    },
    back(ctx, v, p) {
      sponsor(ctx, "rota 7", 0, 250, 92, p.ink);
    },
  },
  // Escola: faixa diagonal
  escola: {
    paint(ctx, w, h, p, part) {
      fill(ctx, p.base, w, h);
      claws(ctx, w, h, p.tone, w * 0.6, 120, 14);
      if (part !== "front") return;
      ctx.fillStyle = p.paper;
      ctx.beginPath();
      ctx.moveTo(-w / 2, 120);
      ctx.lineTo(-w / 2, 240);
      ctx.lineTo(w / 2, 660);
      ctx.lineTo(w / 2, 540);
      ctx.fill();
      ctx.fillStyle = p.ink;
      ctx.beginPath();
      ctx.moveTo(-w / 2, 250);
      ctx.lineTo(-w / 2, 264);
      ctx.lineTo(w / 2, 684);
      ctx.lineTo(w / 2, 670);
      ctx.fill();
    },
    front(ctx, v, p) {
      crest(ctx, 134, 226, 108, "book", [p.ink, p.base, p.ink]);
      ctx.save();
      ctx.translate(0, 390);
      ctx.rotate(Math.atan2(420, 600));
      sponsor(ctx, "interclasse", 0, 24, 62, p.ink, 330);
      ctx.restore();
    },
    back(ctx, v, p) {
      backNumber(ctx, v, p.ink);
    },
    sleeve(ctx, w, h, p) {
      cuff(ctx, w, h, p.paper);
    },
  },
};

/** Proporção e encaixe por modelo de camisa (largura / altura de cada peça no 3D). */
const SHAPES = {
  manga: { front: 0.73, back: 0.7, sleeve: 2.7, scale: 1, drop: 0 },
  polo: { front: 0.75, back: 0.71, sleeve: 2.7, scale: 1, drop: 18 },
  longa: { front: 0.73, back: 0.71, sleeve: 0.62, scale: 1, drop: 0 },
  lakers: { front: 0.714, back: 1.291, sleeve: 0, scale: 0.82, drop: 62 },
};

/** Cor da gola e dos acabamentos que combina com o uniforme. */
export function kitTrim(name, fabric) {
  const kit = KITS[name];
  if (!kit) return undefined;
  const colors = palette(kit.fabric || fabric);
  return { time: colors.ink, goleiro: kit.ink, empresa: fabric, basquete: "#f4b41a", escola: colors.paper }[name] || BLACK;
}

export const isKit = (name) => Boolean(KITS[name]);

/** Desenha uma peça ("front", "back" ou "sleeve") num canvas novo. */
export function drawKit(name, part, { fabric, style = "manga", player = "RAFAEL", number = "10", scale = 1.6 }) {
  const kit = KITS[name];
  const shape = SHAPES[style] || SHAPES.manga;
  const aspect = shape[part];
  const w = part === "sleeve" ? 600 : Math.round(H * aspect);
  const h = part === "sleeve" ? Math.round(600 / aspect) : H;
  const colors = palette(kit.fabric || fabric);
  if (kit.ink) colors.ink = kit.ink;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  ctx.translate(w / 2, 0);
  ctx.textAlign = "center";
  kit.paint(ctx, w, h, colors, part);
  if (part === "sleeve") kit.sleeve?.(ctx, w, h, colors);
  else {
    // encolhe em torno do peito, para caber em modelos de frente mais estreita
    ctx.translate(0, 330 * (1 - shape.scale) + (style === "polo" && kit.centered ? 105 : shape.drop));
    ctx.scale(shape.scale, shape.scale);
    kit[part](ctx, { player, number }, colors);
  }
  return canvas;
}

export const hasSleeves = (style) => Boolean((SHAPES[style] || SHAPES.manga).sleeve);
