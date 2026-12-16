/* eslint-env node */
// AI Processing Engine do AI Design Studio: escolhe e chama o serviço de IA.
//
// Provedores (STUDIO_PROVIDER):
//   gemini    Google Gemini, modelo gemini-nano-banana-3, tarefa SVG_LAYERING (uma chamada só devolve
//             SVG com camadas, textos editáveis e fundo reconstruído, mais uma prévia PNG).
//             Precisa de GEMINI_API_KEY (chave paga do Google AI Studio).
//   simulado  SÓ PARA TESTES (testes automáticos ou o site antes da IA paga, com o Studio escondido).
//             Não usa IA: devolve um SVG fixo de exemplo e avisa na tela.
//             Nunca é escolhido sozinho em produção.
// Sem GEMINI_API_KEY e sem STUDIO_PROVIDER=simulado, o Studio responde "IA não configurada".
//
// Outras variáveis (opcionais):
//   GEMINI_MODEL                 padrão gemini-nano-banana-3
//   GEMINI_THINKING              MINIMAL | MEDIUM (padrão) | HIGH
//   GEMINI_PRICE_INPUT/TEXT/IMAGE   dólares por 1 milhão de tokens (padrão 1.50 / 7.50 / 30.00)
//   STUDIO_AI_TIMEOUT_MS         espera máxima pela IA (padrão 270000; a função da Vercel tem 300 s)

const env = (name) => (process.env[name] || "").trim();
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export function providerName() {
  const chosen = env("STUDIO_PROVIDER").toLowerCase();
  if (chosen === "simulado") return "simulado";
  if (chosen === "gratis" && env("GEMINI_API_KEY")) return "gratis";
  if (env("GEMINI_API_KEY")) return "gemini";
  return null;
}

/** Erro com a informação de "vale tentar de novo?" (rede, 429, 5xx: sim; pedido inválido: não). */
export class AiError extends Error {
  constructor(message, retry, detail) {
    super(message);
    this.retry = retry;
    this.detail = detail;
  }
}

// Proporções aceitas pelo modelo; escolhe a mais próxima da imagem enviada.
const RATIOS = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9", "1:4", "4:1"];
export function nearestRatio(w, h) {
  const target = Math.log(w / h);
  let best = "1:1";
  let bestDiff = Infinity;
  for (const ratio of RATIOS) {
    const [a, b] = ratio.split(":").map(Number);
    const diff = Math.abs(Math.log(a / b) - target);
    if (diff < bestDiff) [best, bestDiff] = [ratio, diff];
  }
  return best;
}

const PROMPT_ART = [
  "Convert this exact artwork into an editable layered SVG.",
  "Reproduce it faithfully: same composition, positions, proportions, sizes and colors. Do not add, remove, restyle or redraw anything.",
  "Every piece of text, number, name and phrase must be a live <text> element (closest matching font, same color, size and position), each in its own group.",
  "Put each logo, symbol, emblem, signature and graphic element in its own named <g> with a short descriptive id (for example id=\"logo-radio\", id=\"numero-78\", id=\"frase-inferior\").",
  "Reconstruct the background as its own bottom layer, filling areas hidden behind other elements.",
  "Prefer vector paths for flat shapes and logos; embed raster images only for photographic content.",
].join(" ");

const PROMPT_PHOTO = [
  "This is a photograph of a printed garment (shirt/jersey).",
  "Extract ONLY the printed artwork and rebuild it as a flat, front-facing editable layered SVG:",
  "correct perspective and fabric distortion, ignore folds, wrinkles, shadows, lighting, fabric texture, seams, the mannequin or the person.",
  "Keep the artwork's composition, positions, proportions and colors. Do not invent elements that are not visible.",
  "Every text and number must be a live <text> element in its own group. Each logo or graphic element in its own named <g> with a descriptive id.",
  "The background layer is the garment's base color only.",
].join(" ");

/**
 * Reconstrói a imagem em camadas. Devolve { svg, preview (Buffer|null), model, provider, usage, cost_usd }.
 * Lança AiError.
 */
export async function reconstruct({ image, mime, width, height, mode }) {
  const provider = providerName();
  if (provider === "simulado") return simulated({ width, height });
  if (provider === "gratis") return gemini({ image, mime, width, height, mode, free: true });
  if (provider !== "gemini") throw new AiError("A IA ainda não foi configurada.", false);
  return gemini({ image, mime, width, height, mode });
}

// free: modo de teste grátis (nível gratuito da chave). Um modelo de texto "redesenha" a arte
// escrevendo o SVG; é aproximado, mas os textos saem editáveis. Sem custo.
async function gemini({ image, mime, width, height, mode, free = false }) {
  const model = free ? env("GEMINI_FREE_MODEL") || "gemini-3-flash-preview" : env("GEMINI_MODEL") || "gemini-nano-banana-3";
  const w = Math.round(width);
  const h = Math.round(height);
  const freeText = ` Use exactly viewBox="0 0 ${w} ${h}" width="${w}" height="${h}". Draw logos and graphics as vector shapes/paths as close to the original as you can. Output only the SVG code, nothing else.`;
  const body = {
    contents: [
      {
        role: "user",
        parts: [{ inlineData: { mimeType: mime, data: image.toString("base64") } }, { text: (mode === "photo" ? PROMPT_PHOTO : PROMPT_ART) + (free ? freeText : "") }],
      },
    ],
    generationConfig: free ? { responseModalities: ["TEXT"] } : {
      responseModalities: ["TEXT", "IMAGE"],
      thinkingConfig: { thinkingLevel: env("GEMINI_THINKING") || "MEDIUM" },
      imageConfig: { task: "SVG_LAYERING", aspectRatio: nearestRatio(width, height), imageSize: "2K" },
    },
  };
  const timeout = Number(env("STUDIO_AI_TIMEOUT_MS")) || 270_000;
  let response;
  try {
    response = await fetch(`${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": env("GEMINI_API_KEY") },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    const slow = error.name === "TimeoutError" || error.name === "AbortError";
    throw new AiError(slow ? "A IA demorou demais para responder." : "Não deu para falar com a IA.", true, error.message);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = data?.error?.message || `HTTP ${response.status}`;
    // Cota zerada / sem faturamento ou chave inválida: problema da conta, não da imagem.
    // Não adianta tentar de novo; o crédito volta e os sócios veem o motivo no painel.
    if ((response.status === 429 && /limit: 0\b/.test(message)) || response.status === 401 || response.status === 403) {
      throw new AiError("A inteligência artificial do Studio está indisponível no momento. Seu crédito foi devolvido.", false, `${response.status} ${message}`.slice(0, 300));
    }
    const retry = response.status === 429 || response.status >= 500;
    throw new AiError(retry ? "A IA está ocupada agora." : "A IA recusou esta imagem.", retry, `${response.status} ${message}`.slice(0, 300));
  }
  const candidate = data?.candidates?.[0];
  const parts = candidate?.content?.parts || [];
  let svg = null;
  let preview = null;
  for (const part of parts) {
    const inline = part.inlineData || part.inline_data;
    if (!inline?.data || part.thought) continue;
    const type = String(inline.mimeType || inline.mime_type || "");
    if (type.includes("svg")) svg = Buffer.from(inline.data, "base64").toString("utf8");
    else if (type.startsWith("image/") && !preview) preview = Buffer.from(inline.data, "base64");
  }
  // Algumas respostas trazem o SVG como texto.
  if (!svg) {
    const text = parts.filter((p) => typeof p.text === "string" && !p.thought).map((p) => p.text).join("\n");
    const match = text.match(/<svg[\s\S]*<\/svg>/i);
    if (match) svg = match[0];
  }
  const usage = usageOf(data?.usageMetadata);
  const result = { svg, preview, model, provider: free ? "gratis" : "gemini", usage, cost_usd: free ? 0 : costOf(usage) };
  if (!svg) {
    const reason = candidate?.finishReason || data?.promptFeedback?.blockReason || "sem SVG";
    const blocked = /SAFETY|BLOCK|PROHIBITED|RECITATION/i.test(String(reason));
    const error = new AiError(blocked ? "A IA recusou esta imagem." : "A IA não devolveu as camadas.", !blocked, String(reason));
    error.partial = result; // o custo da tentativa é registrado mesmo sem resultado
    throw error;
  }
  return result;
}

function usageOf(meta = {}) {
  const details = meta.candidatesTokensDetails || [];
  const image = details.filter((d) => d.modality === "IMAGE").reduce((sum, d) => sum + (d.tokenCount || 0), 0);
  const candidates = meta.candidatesTokenCount || 0;
  return {
    input_tokens: meta.promptTokenCount || 0,
    image_tokens: image,
    text_tokens: Math.max(0, candidates - image),
    thought_tokens: meta.thoughtsTokenCount || 0,
  };
}

export function costOf(usage) {
  const price = (name, fallback) => Number(env(name)) || fallback;
  const cost =
    (usage.input_tokens * price("GEMINI_PRICE_INPUT", 1.5) +
      (usage.text_tokens + usage.thought_tokens) * price("GEMINI_PRICE_TEXT", 7.5) +
      usage.image_tokens * price("GEMINI_PRICE_IMAGE", 30)) /
    1_000_000;
  return Math.round(cost * 10000) / 10000;
}

/** Só para testes automáticos: SVG fixo, com fundo, logo, textos e número, no tamanho da imagem. */
function simulated({ width, height }) {
  const w = Math.round(width);
  const h = Math.round(height);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
  <g id="fundo"><rect x="0" y="0" width="${w}" height="${h}" fill="#0b3d91"/></g>
  <g id="logo-radio"><circle cx="${w / 2}" cy="${h * 0.22}" r="${Math.min(w, h) * 0.12}" fill="#ffd200"/><path d="M${w / 2 - 40} ${h * 0.22} l40 -40 l40 40 z" fill="#0b3d91"/></g>
  <g id="texto-fm"><text x="${w / 2}" y="${h * 0.42}" font-family="Montserrat" font-size="${Math.round(h * 0.06)}" font-weight="700" fill="#ffffff" text-anchor="middle">104.9 FM</text></g>
  <g id="numero-78"><text x="${w / 2}" y="${h * 0.7}" font-family="Montserrat" font-size="${Math.round(h * 0.22)}" font-weight="800" fill="#ffd200" text-anchor="middle">78</text></g>
  <g id="frase-inferior"><text x="${w / 2}" y="${h * 0.9}" font-family="Inter" font-size="${Math.round(h * 0.035)}" fill="#ffffff" text-anchor="middle">A rádio que toca você</text></g>
</svg>`;
  return { svg, preview: null, model: "simulado", provider: "simulado", usage: {}, cost_usd: 0 };
}
