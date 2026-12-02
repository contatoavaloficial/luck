// Login do editor (Supabase Auth, e-mail e senha).
//
// A tela de login esconde o editor, mas quem protege de verdade é a regra do
// servidor (supabase/setup.sql): sem o token da conta autorizada, o Supabase
// recusa o envio. A página do cliente (?m=...) não passa por aqui.

const BASE = (import.meta.env.VITE_SUPABASE_URL || "").trim().replace(/\/+$/, "");
const KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || "").trim();
const STORE = "luck:sessao:v1";
const MARGIN = 120; // renova 2 min antes de vencer

const EXPIRED =
  "Sua sessão terminou. Abra o site em outra aba, entre de novo e volte aqui: seu trabalho continua nesta tela.";
const OFFLINE = "Sem conexão com o servidor. Confira a internet e tente de novo.";

let memory = null; // usado se o navegador bloquear o armazenamento

function readSession() {
  try {
    return JSON.parse(localStorage.getItem(STORE)) || memory;
  } catch {
    return memory;
  }
}

function saveSession(session) {
  memory = session;
  try {
    if (session) localStorage.setItem(STORE, JSON.stringify(session));
    else localStorage.removeItem(STORE);
  } catch {
    // sem armazenamento: a sessão vale só até fechar a página
  }
}

async function requestToken(grant, body) {
  let response;
  try {
    response = await fetch(`${BASE}/auth/v1/token?grant_type=${grant}`, {
      method: "POST",
      headers: { apikey: KEY, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(OFFLINE);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.msg || data.error_description || `Erro ${response.status}`);
    error.status = response.status;
    error.code = data.error_code;
    throw error;
  }
  saveSession({
    access: data.access_token,
    refresh: data.refresh_token,
    expires: Math.floor(Date.now() / 1000) + data.expires_in,
  });
  return data.access_token;
}

export async function login(email, password) {
  try {
    await requestToken("password", { email: email.trim(), password });
  } catch (error) {
    if (error.code === "invalid_credentials") throw new Error("E-mail ou senha incorretos.");
    if (error.code === "email_not_confirmed") throw new Error("Este e-mail ainda não foi confirmado no Supabase.");
    if (error.status === 429) throw new Error("Muitas tentativas. Aguarde alguns minutos.");
    throw error.status ? new Error("Não foi possível entrar agora. Tente de novo.") : error;
  }
}

let refreshing = null;

/** Token válido da conta logada, renovado quando preciso. Sem sessão, lança erro. */
export async function getToken() {
  const session = readSession();
  if (!session?.access) throw new Error(EXPIRED);
  if (session.expires - MARGIN > Date.now() / 1000) return session.access;

  refreshing ||= requestToken("refresh_token", { refresh_token: session.refresh })
    .catch((error) => {
      if (error.status === 400 || error.status === 401 || error.status === 403) {
        // Outra aba pode ter renovado a sessão neste meio-tempo: só apaga a que falhou.
        if (readSession()?.refresh === session.refresh) saveSession(null);
        throw new Error(EXPIRED);
      }
      throw error.status ? new Error("O servidor de login não respondeu. Tente de novo.") : error;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

export const hasSession = () => Boolean(readSession()?.access);

// Endereço e chave pública do projeto, para os outros módulos (envio de arquivos, página do cliente).
export { BASE as SUPABASE_URL, KEY as SUPABASE_KEY };

/**
 * Chama uma função do banco (supabase/setup.sql) com a conta logada.
 * As regras são conferidas no servidor; aqui só se traduz o erro.
 */
export async function callRpc(name, args = {}) {
  const token = await getToken();
  let response;
  try {
    response = await fetch(`${BASE}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: { apikey: KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
  } catch {
    throw new Error(OFFLINE);
  }
  const data = await response.json().catch(() => null);
  if (response.ok) return data;
  if (response.status === 401) {
    // o servidor não reconhece mais esta sessão
    saveSession(null);
    throw new Error(EXPIRED);
  }
  const error = new Error(data?.message || `Erro ${response.status}`);
  error.code = data?.code;
  error.status = response.status;
  // função inexistente: o setup.sql ainda não foi rodado neste projeto do Supabase
  if (response.status === 404 || data?.code === "PGRST202") {
    error.message = "O banco de dados do LUCK ainda não foi instalado no Supabase (falta rodar o supabase/setup.sql).";
  }
  throw error;
}

/** Gráfica da conta logada: { id, name, whatsapp, role }, ou null se a conta não foi liberada. */
export const loadShop = () => callRpc("join_shop");

export async function logout() {
  const session = readSession();
  saveSession(null);
  if (!session?.access) return;
  try {
    await fetch(`${BASE}/auth/v1/logout?scope=local`, {
      method: "POST",
      headers: { apikey: KEY, Authorization: `Bearer ${session.access}` },
    });
  } catch {
    // sem internet: a sessão já saiu deste navegador
  }
}
