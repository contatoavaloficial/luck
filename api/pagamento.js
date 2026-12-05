/* eslint-env node */
// GET /api/pagamento?id=pay_...&t=... — situação da cobrança, para a página #/pagar saber
// quando o Pix entrou. Só responde para a cobrança que o próprio servidor entregou (t = assinatura).
// Com &pix=1 devolve de novo o QR Code (quando a pessoa recarrega a página).

import { asaas, missingConfig, paymentToken, pixFor, sameSecret, sendJson } from "./_lib.js";

const PAID = new Set(["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"]);

export default async function handler(req, res) {
  if (req.method !== "GET") return sendJson(res, 405, { error: "Método não permitido." });
  if (missingConfig(["ASAAS_API_KEY"]).length) return sendJson(res, 503, { error: "Pagamento indisponível." });
  const url = new URL(req.url, "http://local");
  const id = String(url.searchParams.get("id") || "");
  const token = String(url.searchParams.get("t") || "");
  if (!/^pay_[A-Za-z0-9_-]{1,60}$/.test(id) || !sameSecret(token, paymentToken(id))) {
    return sendJson(res, 404, { error: "Cobrança não encontrada." });
  }
  try {
    const payment = await asaas(`/payments/${id}`);
    const status = PAID.has(payment.status)
      ? "paid"
      : payment.status === "OVERDUE"
        ? "overdue"
        : payment.status === "PENDING"
          ? "pending"
          : "other";
    const body = { status, billingType: payment.billingType || null };
    if (url.searchParams.get("pix") === "1" && status !== "paid") body.pix = await pixFor(id);
    return sendJson(res, 200, body);
  } catch (error) {
    console.error("pagamento:", error.message);
    return sendJson(res, 502, { error: "Não deu para conferir agora." });
  }
}
