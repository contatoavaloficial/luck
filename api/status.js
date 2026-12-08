/* eslint-env node */
// GET /api/status — confere a configuração do servidor sem expor segredos: se o e-mail de
// avisos consegue entrar no Gmail/SMTP, se o Asaas e a API de Conversões da Meta estão configurados.

import { verifyMail } from "./_mail.js";
import { metaEnabled } from "./_meta.js";
import { missingConfig, sendJson } from "./_lib.js";

export default async function handler(req, res) {
  if (req.method !== "GET") return sendJson(res, 405, { error: "method" });
  const email = await verifyMail();
  return sendJson(res, 200, {
    email,
    asaas: missingConfig(["ASAAS_API_KEY", "ASAAS_WEBHOOK_TOKEN"]).length === 0,
    supabase: missingConfig(["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]).length === 0,
    metaCapi: metaEnabled(),
  });
}
