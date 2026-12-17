/* eslint-env node */
// GET /vitrine/<endereço>[/<modelo>]  (a Vercel reescreve para /api/vitrine?slug=...&code=...)
//
// Devolve a mesma página do site (index.html) com o título, a descrição e a imagem da vitrine
// ou do modelo nos metadados Open Graph. Assim o link compartilhado no WhatsApp, Instagram e
// Facebook mostra o nome da gráfica e a foto da camisa. O conteúdo da página continua sendo
// montado no navegador (src/vitrine/PublicShowcase.jsx).
//
// Só lê o que a vitrine pública já mostra (função showcase_meta, chave pública do Supabase).
// Se algo falhar, responde a página normal: a vitrine nunca deixa de abrir por causa disso.

import { readFile } from "node:fs/promises";
import { SUPABASE_URL } from "./_lib.js";

const env = (name) => (process.env[name] || "").trim();
const ANON_KEY = env("SUPABASE_ANON_KEY") || env("VITE_SUPABASE_ANON_KEY");
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const CODE_RE = /^[a-z0-9]{8}$/;
const PATH_RE = /^[0-9a-f-]{36}\/[0-9a-z._/-]{1,200}$/;

const escapeHtml = (text) =>
  String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const clip = (text, max) => {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
};

function storageUrl(bucket, path) {
  return path && PATH_RE.test(path) && !path.includes("..") ? `${SUPABASE_URL}/storage/v1/object/public/${bucket}/${path}` : "";
}

const cardImage = (card) =>
  card?.cover ? storageUrl("vitrine", card.cover) : card?.preview ? storageUrl("pedidos", `${card.base}/${card.folder}/${card.preview}`) : "";

async function fetchMeta(slug, code) {
  if (!SUPABASE_URL || !ANON_KEY) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/showcase_meta`, {
      method: "POST",
      headers: { apikey: ANON_KEY, "Content-Type": "application/json", ...(ANON_KEY.startsWith("sb_") ? {} : { Authorization: `Bearer ${ANON_KEY}` }) },
      body: JSON.stringify({ p_slug: slug, p_code: code || null }),
      signal: controller.signal,
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchIndex(origin) {
  // a página publicada vai junto com a função (vercel.json > functions > includeFiles)
  try {
    return await readFile(new URL("../dist/index.html", import.meta.url), "utf8");
  } catch {
    // sem a cópia local, busca a página no próprio site
  }
  const response = await fetch(`${origin}/index.html`, { headers: { "x-aval-vitrine": "1" } });
  if (!response.ok) throw new Error(`index ${response.status}`);
  return response.text();
}

/** Troca título, descrição e Open Graph do index.html (exportada para os testes). */
export function injectMeta(html, { title, description, image, url, color }) {
  const tags = [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:url" content="${escapeHtml(url)}" />`,
    image ? `<meta property="og:image" content="${escapeHtml(image)}" />` : "",
    `<meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}" />`,
    color && /^#[0-9a-f]{6}$/i.test(color) ? `<meta name="theme-color" content="${color}" />` : "",
  ]
    .filter(Boolean)
    .join("\n    ");
  return html
    .replace(/<title>[\s\S]*?<\/title>\s*/i, "")
    .replace(/<meta\s+(name="description"|property="og:[a-z_:]+"|name="twitter:[a-z_:]+"|name="theme-color")[^>]*>\s*/gi, "")
    .replace(/<\/head>/i, `    ${tags}\n  </head>`);
}

export function describe(meta, slug, code, origin) {
  const url = `${origin}/vitrine/${slug}${code ? `/${code}` : ""}`;
  if (!meta) {
    return { title: "Vitrine — Aval", description: "Vitrine de uniformes com visualização em 3D.", image: `${origin}/brand/og-aval.png`, url };
  }
  const item = code ? meta.item : null;
  if (item) {
    return {
      title: `${clip(item.title, 70)} — ${clip(meta.name, 60)}`,
      description: clip(item.description || `Veja o modelo ${item.title} em 3D e peça pelo WhatsApp da ${meta.name}.`, 200),
      image: cardImage(item) || storageUrl("vitrine", meta.cover) || storageUrl("marcas", meta.logo),
      url,
      color: meta.color,
    };
  }
  return {
    title: `${clip(meta.name, 70)} — Vitrine de uniformes`,
    description: clip(meta.description || `Modelos de uniformes da ${meta.name}. Veja em 3D e peça pelo WhatsApp.`, 200),
    image: storageUrl("vitrine", meta.cover) || cardImage(meta.first) || storageUrl("marcas", meta.logo),
    url,
    color: meta.color,
  };
}

export default async function handler(req, res) {
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").replace(/[^a-z0-9.:-]/gi, "");
  const origin = `https://${host}`;
  const query = new URL(req.url, origin).searchParams;
  const slug = String(query.get("slug") || "").toLowerCase();
  const rawCode = String(query.get("code") || "").toLowerCase();
  const code = CODE_RE.test(rawCode) ? rawCode : null;

  let html;
  try {
    html = await fetchIndex(origin);
  } catch {
    res.statusCode = 302;
    res.setHeader("Location", "/");
    return res.end();
  }
  const meta = SLUG_RE.test(slug) ? await fetchMeta(slug, code) : null;
  const page = injectMeta(html, describe(meta, slug, code, origin));
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  // a vitrine muda quando a gráfica publica: cache curto na rede da Vercel
  res.setHeader("Cache-Control", "public, max-age=0, s-maxage=120, stale-while-revalidate=600");
  return res.end(page);
}
