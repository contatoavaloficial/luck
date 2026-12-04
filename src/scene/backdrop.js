// Pintura do fundo de cada ambiente 3D (a "parede" mais distante da cena).
// É desenhado num canvas 2D e vira textura de um plano atrás da camisa; as luzes que
// se mexem (feixes, brilhos, partículas) ficam em camadas 3D na frente dele (SceneEnvironment).
// Tudo é gerado aqui, sem baixar imagens: abre rápido e funciona em qualquer aparelho.

const TAU = Math.PI * 2;

/** Cor "#rrggbb" com transparência, no formato do canvas. */
export function rgba(hex, alpha = 1) {
  const value = parseInt(String(hex).replace("#", ""), 16) || 0;
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha))})`;
}

/** Números "aleatórios" sempre iguais (o fundo não muda a cada vez que é pintado). */
function seeded(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function vGradient(ctx, w, h, stops) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  stops.forEach(([at, color]) => g.addColorStop(at, color));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function glow(ctx, x, y, radius, color, alpha, scaleY = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, scaleY);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  g.addColorStop(0, rgba(color, alpha));
  g.addColorStop(0.45, rgba(color, alpha * 0.45));
  g.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
  ctx.restore();
}

function vignette(ctx, w, h, strength = 0.7) {
  const g = ctx.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.25, w / 2, h * 0.5, Math.max(w, h) * 0.75);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* ------------------------------- Ambientes ------------------------------- */

function premium(ctx, w, h, { primary, secondary }) {
  vGradient(ctx, w, h, [
    [0, "#17191e"],
    [0.62, "#0b0c0f"],
    [0.78, "#060708"],
    [1, "#030304"],
  ]);
  // Softboxes laterais: faixas altas de luz suave.
  [0.1, 0.9].forEach((x) => {
    const g = ctx.createLinearGradient(w * (x - 0.06), 0, w * (x + 0.06), 0);
    g.addColorStop(0, rgba(secondary, 0));
    g.addColorStop(0.5, rgba(secondary, 0.22));
    g.addColorStop(1, rgba(secondary, 0));
    ctx.fillStyle = g;
    ctx.fillRect(w * (x - 0.06), h * 0.08, w * 0.12, h * 0.7);
  });
  // Recorte atrás da camisa.
  glow(ctx, w / 2, h * 0.42, h * 0.55, primary, 0.2);
  // Chão: linha do horizonte e reflexo discreto.
  ctx.fillStyle = "rgba(255,255,255,0.035)";
  ctx.fillRect(0, h * 0.78, w, 1.5);
  glow(ctx, w / 2, h * 0.86, w * 0.32, primary, 0.08, 0.18);
  vignette(ctx, w, h, 0.75);
}

function cinema(ctx, w, h, { primary, secondary }) {
  vGradient(ctx, w, h, [
    [0, "#060908"],
    [0.7, "#020403"],
    [1, "#000000"],
  ]);
  glow(ctx, w / 2, h * 0.45, h * 0.6, primary, 0.26);
  glow(ctx, w * 0.2, h * 0.3, h * 0.35, secondary, 0.06);
  glow(ctx, w * 0.82, h * 0.25, h * 0.35, primary, 0.1);
  // Bokeh: pontos de luz desfocados ao fundo.
  const rand = seeded(7);
  for (let i = 0; i < 26; i += 1) {
    const x = rand() * w;
    const y = rand() * h * 0.75;
    const r = h * (0.012 + rand() * 0.03);
    glow(ctx, x, y, r, rand() > 0.6 ? secondary : primary, 0.12 + rand() * 0.18);
  }
  vignette(ctx, w, h, 0.85);
}

function janela(ctx, w, h, { primary, secondary }) {
  // Parede clara e quente.
  vGradient(ctx, w, h, [
    [0, "#b9ae9f"],
    [0.7, "#a59a8a"],
    [0.74, "#8d8273"],
    [1, "#5e4c3b"],
  ]);
  // Chão de madeira.
  const floor = ctx.createLinearGradient(0, h * 0.74, 0, h);
  floor.addColorStop(0, "#8b6e53");
  floor.addColorStop(1, "#4d3b2b");
  ctx.fillStyle = floor;
  ctx.fillRect(0, h * 0.74, w, h * 0.26);
  ctx.fillStyle = "rgba(255,255,255,0.18)";
  ctx.fillRect(0, h * 0.735, w, h * 0.012); // rodapé
  // Janela: céu, caixilho e brilho em volta.
  const wx = w * 0.29;
  const wy = h * 0.08;
  const ww = w * 0.42;
  const wh = h * 0.56;
  glow(ctx, w / 2, wy + wh / 2, w * 0.42, primary, 0.25, 0.85);
  const sky = ctx.createLinearGradient(0, wy, 0, wy + wh);
  sky.addColorStop(0, secondary);
  sky.addColorStop(0.7, rgba("#f4f1ea", 0.92));
  sky.addColorStop(1, rgba(primary, 0.9));
  ctx.fillStyle = sky;
  ctx.fillRect(wx, wy, ww, wh);
  ctx.fillStyle = "#efe7dc";
  const bar = Math.max(4, w * 0.008);
  ctx.fillRect(wx - bar, wy - bar, ww + bar * 2, bar * 1.4);
  ctx.fillRect(wx - bar, wy + wh - bar * 0.4, ww + bar * 2, bar * 1.6);
  ctx.fillRect(wx - bar, wy, bar, wh);
  ctx.fillRect(wx + ww, wy, bar, wh);
  ctx.fillRect(wx + ww / 2 - bar / 2, wy, bar, wh);
  ctx.fillRect(wx, wy + wh * 0.45, ww, bar * 0.8);
  // Cortinas.
  [wx - w * 0.07, wx + ww + w * 0.01].forEach((x) => {
    const c = ctx.createLinearGradient(x, 0, x + w * 0.06, 0);
    c.addColorStop(0, "rgba(240,232,220,0.25)");
    c.addColorStop(0.5, "rgba(250,245,236,0.75)");
    c.addColorStop(1, "rgba(240,232,220,0.3)");
    ctx.fillStyle = c;
    ctx.fillRect(x, wy - h * 0.04, w * 0.06, wh + h * 0.12);
  });
  // Mancha de sol no chão.
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.fillStyle = rgba(primary, 0.22);
  ctx.beginPath();
  ctx.moveTo(w * 0.36, h * 0.76);
  ctx.lineTo(w * 0.64, h * 0.76);
  ctx.lineTo(w * 0.8, h * 0.98);
  ctx.lineTo(w * 0.3, h * 0.98);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  vignette(ctx, w, h, 0.4);
}

function quarto(ctx, w, h, { primary, secondary }) {
  vGradient(ctx, w, h, [
    [0, "#3b3530"],
    [0.75, "#2b2622"],
    [0.77, "#211d1a"],
    [1, "#15120f"],
  ]);
  glow(ctx, w * 0.5, h * 0.45, w * 0.5, primary, 0.1, 0.7);
  // Cabeceira atrás da camisa.
  ctx.fillStyle = rgba(secondary, 0.35);
  roundRect(ctx, w * 0.24, h * 0.5, w * 0.52, h * 0.27, h * 0.03);
  ctx.fill();
  ctx.fillStyle = "rgba(0,0,0,0.18)";
  for (let i = 1; i < 6; i += 1) ctx.fillRect(w * (0.24 + (0.52 * i) / 6), h * 0.52, 2, h * 0.24);
  // Cama (colcha clara) na frente da cabeceira.
  ctx.fillStyle = "#d9d1c4";
  roundRect(ctx, w * 0.2, h * 0.7, w * 0.6, h * 0.12, h * 0.02);
  ctx.fill();
  // Criado-mudo e abajur (esquerda).
  ctx.fillStyle = "#4a3a2c";
  ctx.fillRect(w * 0.07, h * 0.62, w * 0.11, h * 0.16);
  glow(ctx, w * 0.125, h * 0.47, h * 0.38, primary, 0.55);
  ctx.fillStyle = rgba(primary, 0.95);
  ctx.beginPath();
  ctx.moveTo(w * 0.1, h * 0.5);
  ctx.lineTo(w * 0.15, h * 0.5);
  ctx.lineTo(w * 0.142, h * 0.43);
  ctx.lineTo(w * 0.108, h * 0.43);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#2a221b";
  ctx.fillRect(w * 0.123, h * 0.5, w * 0.004, h * 0.12);
  // Quadro (esquerda, alto).
  ctx.fillStyle = "#1c1916";
  ctx.fillRect(w * 0.08, h * 0.14, w * 0.12, h * 0.2);
  ctx.fillStyle = rgba(secondary, 0.5);
  ctx.fillRect(w * 0.09, h * 0.155, w * 0.1, h * 0.17);
  // Prateleira com livros (direita).
  ctx.fillStyle = "#4a3a2c";
  ctx.fillRect(w * 0.8, h * 0.3, w * 0.15, h * 0.012);
  const rand = seeded(3);
  let x = w * 0.81;
  while (x < w * 0.93) {
    const bw = w * (0.008 + rand() * 0.008);
    const bh = h * (0.06 + rand() * 0.04);
    ctx.fillStyle = ["#6b4f3a", "#8d7b63", "#3f4a57", "#a39272"][Math.floor(rand() * 4)];
    ctx.fillRect(x, h * 0.3 - bh, bw, bh);
    x += bw + 2;
  }
  // Planta (direita, no chão).
  ctx.fillStyle = "#5b4636";
  ctx.fillRect(w * 0.84, h * 0.66, w * 0.07, h * 0.12);
  ctx.fillStyle = "#2f4a32";
  for (let i = 0; i < 9; i += 1) {
    ctx.save();
    ctx.translate(w * 0.875, h * 0.66);
    ctx.rotate(-1.1 + i * 0.27);
    ctx.beginPath();
    ctx.ellipse(0, -h * 0.09, w * 0.012, h * 0.09, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  // Tapete.
  glow(ctx, w / 2, h * 0.92, w * 0.36, "#a89a86", 0.25, 0.15);
  vignette(ctx, w, h, 0.6);
}

function foto(ctx, w, h, { primary, secondary }) {
  // Fundo infinito de papel: claro no centro, cai suave para as bordas.
  const g = ctx.createRadialGradient(w / 2, h * 0.5, h * 0.1, w / 2, h * 0.55, w * 0.7);
  g.addColorStop(0, "#ececec");
  g.addColorStop(0.55, "#c9c9c9");
  g.addColorStop(1, "#7d7d7d");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  glow(ctx, w * 0.25, h * 0.35, h * 0.6, primary, 0.25);
  glow(ctx, w * 0.78, h * 0.4, h * 0.5, secondary, 0.2);
  // Tripés e softboxes nas bordas.
  [
    [0.06, 1],
    [0.94, -1],
  ].forEach(([x, dir]) => {
    ctx.strokeStyle = "rgba(30,30,30,0.55)";
    ctx.lineWidth = Math.max(2, w * 0.003);
    ctx.beginPath();
    ctx.moveTo(w * x, h * 0.3);
    ctx.lineTo(w * x, h * 0.9);
    ctx.moveTo(w * x, h * 0.9);
    ctx.lineTo(w * (x - 0.03), h * 0.98);
    ctx.moveTo(w * x, h * 0.9);
    ctx.lineTo(w * (x + 0.03), h * 0.98);
    ctx.stroke();
    ctx.save();
    ctx.translate(w * x, h * 0.25);
    ctx.rotate(dir * 0.35);
    ctx.fillStyle = "#1d1d1d";
    ctx.fillRect(-w * 0.045, -h * 0.1, w * 0.09, h * 0.2);
    ctx.fillStyle = rgba(dir > 0 ? primary : secondary, 0.95);
    ctx.fillRect(-w * 0.038, -h * 0.088, w * 0.076, h * 0.176);
    ctx.restore();
  });
  vignette(ctx, w, h, 0.35);
}

function tech(ctx, w, h, { primary, secondary }) {
  vGradient(ctx, w, h, [
    [0, "#030806"],
    [0.66, "#020504"],
    [1, "#000000"],
  ]);
  const horizon = h * 0.7;
  glow(ctx, w / 2, horizon, w * 0.45, primary, 0.35, 0.12);
  glow(ctx, w / 2, h * 0.42, h * 0.5, primary, 0.14);
  // Grade em perspectiva no chão.
  ctx.strokeStyle = rgba(primary, 0.35);
  ctx.lineWidth = 1;
  for (let i = -14; i <= 14; i += 1) {
    ctx.beginPath();
    ctx.moveTo(w / 2 + i * w * 0.012, horizon);
    ctx.lineTo(w / 2 + i * w * 0.12, h);
    ctx.stroke();
  }
  for (let i = 1; i < 10; i += 1) {
    const y = horizon + (h - horizon) * Math.pow(i / 10, 1.8);
    ctx.globalAlpha = 0.25 + i * 0.05;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = rgba(secondary, 0.8);
  ctx.fillRect(0, horizon - 1, w, 1.5);
  // Painéis e pontos abstratos nas laterais.
  const rand = seeded(11);
  for (let i = 0; i < 40; i += 1) {
    const side = rand() > 0.5 ? 1 : 0;
    const x = side ? w * (0.75 + rand() * 0.25) : w * rand() * 0.25;
    const y = rand() * horizon * 0.95;
    ctx.fillStyle = rgba(rand() > 0.7 ? secondary : primary, 0.15 + rand() * 0.35);
    ctx.fillRect(x, y, w * (0.01 + rand() * 0.05), 1.5);
  }
  vignette(ctx, w, h, 0.8);
}

const PAINTERS = {
  "estudio-premium": premium,
  cinema,
  janela,
  quarto,
  foto,
  tech,
};

/**
 * Desfoque que funciona em qualquer navegador (o filtro do canvas não existe no Safari):
 * reduz a imagem em etapas e amplia de volta com suavização.
 */
function softBlur(canvas, amount) {
  if (amount <= 0.01) return canvas;
  const factor = 1 + amount * 14;
  let current = canvas;
  let w = canvas.width;
  let h = canvas.height;
  const steps = [];
  while (canvas.width / w < factor && w > 16) {
    w = Math.max(8, Math.round(w / 2));
    h = Math.max(8, Math.round(h / 2));
    const next = document.createElement("canvas");
    next.width = w;
    next.height = h;
    const ctx = next.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(current, 0, 0, w, h);
    steps.push(next);
    current = next;
  }
  for (let i = steps.length - 2; i >= -1; i -= 1) {
    const target = i >= 0 ? steps[i] : document.createElement("canvas");
    if (i < 0) {
      target.width = canvas.width;
      target.height = canvas.height;
    }
    const ctx = target.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, target.width, target.height);
    ctx.drawImage(current, 0, 0, target.width, target.height);
    current = target;
  }
  return current;
}

/** Fundo pronto de um ambiente, já desfocado. */
export function paintBackdrop(envId, colors, { width = 1280, height = 800, blur = 0 } = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const painter = PAINTERS[envId];
  if (painter) painter(canvas.getContext("2d"), width, height, colors);
  return softBlur(canvas, blur);
}

/** Miniatura do ambiente para o botão de escolha (com a silhueta da camisa no meio). */
export function backdropThumb(envId, colors, width = 168, height = 104) {
  const canvas = paintBackdrop(envId, colors, { width: width * 2, height: height * 2, blur: 0.1 });
  return canvas.toDataURL("image/webp", 0.8);
}
