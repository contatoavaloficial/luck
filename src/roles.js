// Papéis da equipe e o que cada um pode fazer (seção 16 do supabase/setup.sql).
// O servidor confere tudo de novo; aqui é só para mostrar os botões que funcionam.

import { useEffect, useState } from "react";
import { callRpc } from "./auth.js";

export const ROLES = {
  owner: { label: "Administrador", hint: "Tudo, inclusive equipe, plano e papéis" },
  staff: { label: "Designer", hint: "Cria e envia projetos, versões e links" },
  reviewer: { label: "Revisor", hint: "Revisa, comenta e libera para o cliente" },
  production: { label: "Produção", hint: "Acompanha e move os pedidos aprovados" },
};

export const roleLabel = (role) => ROLES[role]?.label || "Equipe";

const MESSAGES = {
  forbidden_role: "O seu papel na equipe não permite esta ação. Fale com o administrador da conta.",
  invalid_role: "Papel inválido.",
  cannot_change_self: "Você não pode mudar o próprio papel.",
  note_required: "Escreva o que precisa ser ajustado.",
  not_pending: "Só projetos aguardando aprovação podem voltar para rascunho ou revisão.",
  empty_comment: "Escreva o comentário.",
  rate_limited: "Muitos comentários em pouco tempo. Aguarde um pouco.",
  not_found: "Não encontrado. Atualize a página.",
  forbidden: "Só o administrador da conta pode fazer isso.",
};

export const notInstalled = (error) => error?.status === 404 || error?.code === "PGRST202";

async function rpc(name, args) {
  try {
    return await callRpc(name, args);
  } catch (error) {
    if (MESSAGES[error.message]) {
      const translated = new Error(MESSAGES[error.message]);
      translated.code = error.message;
      throw translated;
    }
    throw error;
  }
}

export const setMemberRole = (user, role) => rpc("set_member_role", { p_user: user, p_role: role });
export const setInviteRole = (email, role) => rpc("set_invite_role", { p_email: email, p_role: role });
export const setInternalStage = (order, stage, note = "") =>
  rpc("set_internal_stage", { p_order: order, p_stage: stage || "", p_note: note });
export const addOrderComment = (order, text) => rpc("add_order_comment", { p_order: order, p_text: text });

/** Sem a seção 16 no banco: os papéis antigos (dona e equipe) fazem tudo como antes. */
const fallback = (role) => ({
  role,
  edit: true,
  review: role === "owner",
  production: true,
  comment: false,
  manage_team: role === "owner",
  installed: false,
});

let cached = null;
/** Permissões da conta logada (uma consulta por visita; `refreshPermissions` refaz). */
export function loadPermissions(role) {
  cached ||= rpc("my_permissions")
    .then((data) => ({ ...data, installed: true }))
    .catch((error) => {
      if (!notInstalled(error)) cached = null;
      return fallback(role);
    });
  return cached;
}
export const refreshPermissions = () => {
  cached = null;
};

export function usePermissions(role) {
  const [permissions, setPermissions] = useState(() => fallback(role));
  useEffect(() => {
    let active = true;
    loadPermissions(role).then((data) => active && setPermissions(data));
    return () => {
      active = false;
    };
  }, [role]);
  return permissions;
}
