// Login do editor (Supabase Auth): código de 6 dígitos / link por e-mail, ou e-mail e senha.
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

function storeTokens(data) {
  saveSession({
    access: data.access_token,
    refresh: data.refresh_token,
    expires: Math.floor(Date.now() / 1000) + Number(data.expires_in || 3600),
  });
}

// Link de acesso do e-mail: o Supabase volta para o site com os tokens no endereço
// (#access_token=...&refresh_token=...). Guarda a sessão e limpa o endereço.
let linkNotice = "";
(function consumeLinkTokens() {
  if (typeof window === "undefined") return;
  const hash = window.location.hash.replace(/^#/, "");
  if (!/(^|&)(access_token|error_code)=/.test(hash)) return;
  const params = new URLSearchParams(hash);
  if (params.get("access_token") && params.get("refresh_token")) {
    storeTokens({
      access_token: params.get("access_token"),
      refresh_token: params.get("refresh_token"),
      expires_in: params.get("expires_in"),
    });
  } else if (params.get("error_code")) {
    linkNotice =
      params.get("error_code") === "otp_expired"
        ? "Este link de acesso já foi usado ou venceu. Peça um código novo."
        : "Não foi possível entrar pelo link. Peça um código novo.";
  }
  try {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  } catch {
    window.location.hash = "";
  }
})();
/** Há um aviso de link vencido esperando o login? (só consulta) */
export const hasLinkNotice = () => Boolean(linkNotice);
export const takeLinkNotice = () => {
  const notice = linkNotice;
  linkNotice = "";
  return notice;
};

async function authFetch(path, body, { method = "POST", token } = {}) {
  let response;
  try {
    response = await fetch(`${BASE}/auth/v1/${path}`, {
      method,
      headers: {
        apikey: KEY,
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(OFFLINE);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.msg || data.error_description || data.message || `Erro ${response.status}`);
    error.status = response.status;
    error.code = data.error_code || data.code;
    throw error;
  }
  return data;
}

/** Manda para o e-mail um código de 6 dígitos (e um link) para entrar sem senha. */
export async function sendLoginCode(email) {
  const redirect = encodeURIComponent(window.location.origin + window.location.pathname);
  try {
    await authFetch(`otp?redirect_to=${redirect}`, { email: email.trim().toLowerCase(), create_user: true });
  } catch (error) {
    if (error.status === 429 || error.code === "over_email_send_rate_limit") {
      throw new Error("Já mandamos um código há pouco. Aguarde um minuto e tente de novo.");
    }
    if (error.code === "email_address_invalid" || error.code === "validation_failed") {
      throw new Error("Confira o e-mail.");
    }
    if (error.code === "signup_disabled" || error.code === "otp_disabled") {
      throw new Error("Este e-mail não tem acesso. Confira se é o e-mail usado na assinatura ou no convite.");
    }
    throw error.status ? new Error("Não foi possível mandar o código agora. Tente de novo.") : error;
  }
}

/** Confere o código recebido por e-mail e entra. */
export async function verifyLoginCode(email, code) {
  const token = String(code || "").replace(/\D/g, "");
  if (token.length < 6) throw new Error("Digite os números do código que chegou no e-mail.");
  try {
    storeTokens(await authFetch("verify", { type: "email", email: email.trim().toLowerCase(), token }));
  } catch (error) {
    if (error.code === "otp_expired" || error.status === 403 || error.status === 400) {
      throw new Error("Código incorreto ou vencido. Confira ou peça um novo.");
    }
    if (error.status === 429) throw new Error("Muitas tentativas. Aguarde alguns minutos.");
    throw error.status ? new Error("Não foi possível entrar agora. Tente de novo.") : error;
  }
}

/** Cria ou troca a senha da conta logada. */
export async function changePassword(password) {
  if (String(password || "").length < 8) throw new Error("Use uma senha com pelo menos 8 caracteres.");
  const token = await getToken();
  try {
    await authFetch("user", { password }, { method: "PUT", token });
  } catch (error) {
    if (error.code === "weak_password") throw new Error("Senha fraca. Misture letras, números e símbolos.");
    if (error.code === "same_password") throw new Error("A senha nova precisa ser diferente da atual.");
    if (error.code === "reauthentication_needed") {
      throw new Error("Por segurança, saia, entre com um código por e-mail e troque a senha logo em seguida.");
    }
    throw error.status ? new Error("Não foi possível trocar a senha agora. Tente de novo.") : error;
  }
}

/** E-mail da conta logada (lido do token). */
export function sessionEmail() {
  try {
    const payload = readSession()?.access?.split(".")[1];
    return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))).email || "";
  } catch {
    return "";
  }
}

/** Nome curto do aparelho, para a lista de aparelhos conectados. */
export function deviceLabel() {
  const ua = navigator.userAgent || "";
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android"
    : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "aparelho";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /SamsungBrowser/.test(ua) ? "Samsung Internet"
    : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "navegador";
  return `${browser} no ${os}`;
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
  storeTokens(data);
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
  // Aparelho desconectado (limite de aparelhos) ou assinatura bloqueada: a tela de login decide o que mostrar.
  if (data?.message === "session_revoked") {
    saveSession(null);
    error.message = "Este aparelho foi desconectado porque a conta entrou em outro aparelho. Entre de novo.";
    window.dispatchEvent(new CustomEvent("luck:access", { detail: "session_revoked" }));
  } else if (data?.message === "subscription_inactive") {
    error.message = "A assinatura da gráfica está bloqueada. Regularize o pagamento para continuar.";
    window.dispatchEvent(new CustomEvent("luck:access", { detail: "subscription_inactive" }));
  }
  // função inexistente: o setup.sql ainda não foi rodado neste projeto do Supabase
  if (response.status === 404 || data?.code === "PGRST202") {
    error.message = "O banco de dados da Aval ainda não foi instalado no Supabase (falta rodar o supabase/setup.sql).";
  }
  throw error;
}

/** Gráfica da conta logada: { id, name, whatsapp, role }, ou null se a conta não foi liberada. */
export const loadShop = () => callRpc("join_shop");

/**
 * Pede o e-mail de boas-vindas do teste grátis (api/conta.js). O servidor manda uma vez só; aqui
 * só evita chamar de novo neste aparelho. Nunca atrapalha a entrada.
 */
export async function requestTrialWelcome(shopId) {
  const key = `luck:boas-vindas:${shopId}`;
  try {
    if (!shopId || localStorage.getItem(key)) return;
    const response = await fetch("/api/conta", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${await getToken()}` },
      body: JSON.stringify({ action: "boas_vindas" }),
    });
    if (response.ok) localStorage.setItem(key, "1");
  } catch {
    // sem rede ou sem servidor (ambiente local): a rotina diária manda depois
  }
}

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
