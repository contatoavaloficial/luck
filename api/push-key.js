/* eslint-env node */
// Chave pública (VAPID) que o navegador usa para se inscrever no push.
// Ela é pública por natureza; a privada fica só na Vercel (VAPID_PRIVATE_KEY).
export default function handler(req, res) {
  const key = (process.env.VAPID_PUBLIC_KEY || "").trim();
  res.setHeader("Cache-Control", "public, max-age=300");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.status(200).send(JSON.stringify({ key: key || null }));
}
