import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { COMPANY } from "./config.js";
import {
  callRpc,
  deviceLabel,
  hasSession,
  loadShop,
  login,
  logout,
  requestTrialWelcome,
  sendLoginCode,
  sessionEmail,
  takeLinkNotice,
  verifyLoginCode,
} from "./auth.js";
import Account, { BillingBanner, BillingBlocked, TrialBanner } from "./Account.jsx";
import PageScroll from "./PageScroll.jsx";
import { track } from "./track.js";
import "./CSS/auth-glass.css";
import LoginExperience from "./showcase/LoginExperience.jsx";
import { TrialPage } from "./Trial.jsx";

function ErrorNotice({ text }) {
  if (!text) return null;
  return (
    <p className="notice notice-error" role="alert">
      <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
      <span>{text}</span>
    </p>
  );
}

/**
 * Entrada da gráfica. Padrão: código de 6 dígitos (ou link) por e-mail, sem senha para lembrar.
 * Quem preferir usa e-mail e senha. "Esqueci a senha" = entrar com código e criar uma nova.
 */
function LoginForm({ notice, onEnter }) {
  const [mode, setMode] = useState("code"); // code | password
  const [step, setStep] = useState("email"); // email | verify (no modo código)
  const [email, setEmail] = useState(() => {
    try {
      return localStorage.getItem("luck:ultimo-email") || "";
    } catch {
      return "";
    }
  });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(notice || "");
  const [info, setInfo] = useState("");
  const [resetting, setResetting] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  // Quem nunca entrou neste aparelho (ex.: veio de um anúncio para a página inicial) vê primeiro
  // o teste grátis; o formulário fica atrás de "Já sou cliente". Já abre direto para quem já entrou
  // aqui, tem um aviso para ler ou chegou por um endereço do sistema (#/entrar, #/aprovacoes, links dos e-mails).
  const [open, setOpen] = useState(() => Boolean(email || notice) || !/^#?\/?$/.test(window.location.hash));
  const openedByClick = useRef(false);

  // Quem tocou em "Já sou cliente" já pode digitar o e-mail.
  useLayoutEffect(() => {
    if (open && openedByClick.current) document.getElementById("login-email")?.focus();
  }, [open]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const remember = () => {
    try {
      localStorage.setItem("luck:ultimo-email", email.trim().toLowerCase());
    } catch {
      // sem armazenamento
    }
  };

  async function run(task) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (failure) {
      track("login.error", { message: failure.message });
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  const askCode = () =>
    run(async () => {
      await sendLoginCode(email);
      track("login.code_sent");
      remember();
      setStep("verify");
      setCode("");
      setCooldown(60);
      setInfo(`Mandamos um código para ${email.trim().toLowerCase()}. Confira também a caixa de spam.`);
    });

  function submit(event) {
    event.preventDefault();
    if (mode === "password") {
      run(async () => {
        await login(email, password);
        track("login.ok", { method: "password" });
        remember();
        onEnter();
      });
    } else if (step === "email") {
      askCode();
    } else {
      run(async () => {
        await verifyLoginCode(email, code);
        track("login.ok", { method: "code" });
        onEnter(resetting ? "#/conta" : null);
      });
    }
  }

  const switchMode = (next, reset = false) => {
    setMode(next);
    setStep("email");
    setError("");
    setInfo(reset ? "Entre com um código por e-mail. Depois disso, você cria a senha nova em Minha conta." : "");
    setResetting(reset);
  };

  return (
    <main className="login login-showcase">
      <PageScroll />
      {/* Apresentação e vitrine 3D em volta do formulário (src/showcase/). O formulário é o mesmo. */}
      <LoginExperience>
      {!open ? (
        <form className="login-card login-card-closed" onSubmit={(event) => event.preventDefault()}>
          <h1>Já é cliente da {COMPANY.name}?</h1>
          <p className="muted">Entre com o código que chega no seu e-mail.</p>
          <button
            type="button"
            className="btn btn-block"
            onClick={() => {
              track("login.open_form");
              openedByClick.current = true;
              setOpen(true);
            }}
          >
            <i className="fa-solid fa-right-to-bracket" aria-hidden="true" /> Já sou cliente: entrar
          </button>
        </form>
      ) : (
      <form className="login-card" onSubmit={submit} noValidate>
        <h1>Entrar na sua gráfica</h1>

        <div className="segmented login-modes" role="tablist" aria-label="Forma de entrar">
          <button type="button" role="tab" aria-selected={mode === "code"} className={mode === "code" ? "is-active" : ""} onClick={() => switchMode("code")}>
            Código por e-mail
          </button>
          <button type="button" role="tab" aria-selected={mode === "password"} className={mode === "password" ? "is-active" : ""} onClick={() => switchMode("password")}>
            Senha
          </button>
        </div>

        <div className="field">
          <label htmlFor="login-email">E-mail</label>
          <input
            id="login-email"
            type="email"
            inputMode="email"
            autoComplete="username"
            required
            disabled={mode === "code" && step === "verify"}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>

        {mode === "password" && (
          <div className="field">
            <label htmlFor="login-password">Senha</label>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>
        )}

        {mode === "code" && step === "verify" && (
          <div className="field">
            <label htmlFor="login-code">Código de acesso</label>
            <input
              id="login-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              className="code-input"
              maxLength={10}
              placeholder="000000"
              autoFocus
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
            />
          </div>
        )}

        {info && !error && (
          <p className="notice" role="status">
            <i className="fa-solid fa-envelope" aria-hidden="true" />
            <span>{info}</span>
          </p>
        )}
        <ErrorNotice text={error} />

        <button type="submit" className="btn btn-primary btn-block" disabled={busy || !email.trim()}>
          {busy
            ? "Aguarde…"
            : mode === "password"
              ? "Entrar"
              : step === "email"
                ? "Receber código no e-mail"
                : "Entrar com o código"}
        </button>

        <div className="login-links">
          {mode === "code" && step === "verify" && (
            <>
              <button type="button" className="link-button" disabled={busy || cooldown > 0} onClick={askCode}>
                {cooldown > 0 ? `Mandar outro código (${cooldown}s)` : "Mandar outro código"}
              </button>
              <button type="button" className="link-button" onClick={() => switchMode("code")}>
                Usar outro e-mail
              </button>
            </>
          )}
          {mode === "password" && (
            <button type="button" className="link-button" onClick={() => switchMode("code", true)}>
              Esqueci minha senha
            </button>
          )}
        </div>
        <p className="muted login-foot">
          Ainda não usa a {COMPANY.name}? <a href="#/teste">Teste 3 dias grátis</a>
        </p>
      </form>
      )}
      </LoginExperience>
    </main>
  );
}

export function Message({ icon, title, text, children }) {
  return (
    <main className="login">
      <PageScroll />
      <div className="login-card">
        <i className={`fa-solid ${icon} login-icon`} aria-hidden="true" />
        <h1>{title}</h1>
        <p className="muted">{text}</p>
        {children}
      </div>
    </main>
  );
}

const DEVICE_PING = 5 * 60 * 1000; // confere o aparelho a cada 5 minutos

/**
 * Só mostra o editor para quem entrou com uma conta liberada para alguma gráfica
 * com assinatura em dia. children recebe a função de sair e os dados da gráfica.
 */
export default function LoginGate({ children }) {
  const [state, setState] = useState(() => {
    const notice = takeLinkNotice();
    return hasSession() ? { status: "checking" } : { status: "out", notice };
  });
  const [accountOpen, setAccountOpen] = useState(() => window.location.hash === "#/conta");

  useEffect(() => {
    const onHash = () => setAccountOpen(window.location.hash === "#/conta");
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (state.status !== "checking") return undefined;
    let active = true;
    loadShop()
      .then(async (shop) => {
        if (!active) return;
        if (!shop) {
          track("login.blocked"); // conta sem gráfica: ficou em "Conta ainda não liberada"
          return setState({ status: "blocked" });
        }
        // registra este aparelho (limite de aparelhos por pessoa)
        await callRpc("register_device", { p_label: deviceLabel() }).catch(() => {});
        if (!active) return;
        if (!hasSession()) return setState({ status: "out", notice: "Este aparelho foi desconectado. Entre de novo." });
        // 1ª entrada no teste grátis: e-mail de boas-vindas (só a dona; o servidor manda uma vez)
        if (shop.role === "owner" && shop.billing?.status === "trialing") requestTrialWelcome(shop.id);
        setState({ status: "in", shop });
      })
      .catch((error) => {
        if (!active) return;
        // sessão vencida volta para o login; outros erros permitem tentar de novo
        setState(hasSession() ? { status: "failed", notice: error.message } : { status: "out", notice: error.message || "Sua sessão terminou. Entre de novo." });
      });
    return () => {
      active = false;
    };
  }, [state.status]);

  // Aparelho desconectado ou assinatura bloqueada no meio do uso: volta para a tela certa.
  useEffect(() => {
    const onAccess = (event) => {
      if (event.detail === "session_revoked") {
        setState({ status: "out", notice: "Este aparelho foi desconectado porque a conta entrou em outro aparelho. Entre de novo." });
      } else {
        setState({ status: "checking" });
      }
    };
    window.addEventListener("luck:access", onAccess);
    return () => window.removeEventListener("luck:access", onAccess);
  }, []);

  // Enquanto usa, confirma de tempos em tempos que este aparelho continua liberado.
  useEffect(() => {
    if (state.status !== "in") return undefined;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") callRpc("register_device", { p_label: deviceLabel() }).catch(() => {});
    }, DEVICE_PING);
    return () => clearInterval(timer);
  }, [state.status]);

  const leave = useCallback(() => {
    logout();
    setAccountOpen(false);
    setState({ status: "out" });
  }, []);
  const closeAccount = useCallback(() => {
    if (window.location.hash === "#/conta") window.history.back();
    setAccountOpen(false);
  }, []);
  const refreshShop = useCallback(() => setState({ status: "checking" }), []);

  const leaveButton = (
    <button type="button" className="btn btn-block" onClick={leave}>
      <i className="fa-solid fa-right-from-bracket" aria-hidden="true" /> Sair
    </button>
  );

  if (state.status === "in") {
    const billing = state.shop.billing;
    if (billing && billing.access === false) {
      return <BillingBlocked shop={state.shop} onRetry={refreshShop} onLogout={leave} />;
    }
    return (
      <>
        {children(leave, state.shop)}
        {billing?.warning && <BillingBanner shop={state.shop} />}
        {billing?.status === "trialing" && !billing.warning && <TrialBanner shop={state.shop} />}
        {accountOpen && <Account shop={state.shop} onClose={closeAccount} onLogout={leave} />}
      </>
    );
  }
  if (state.status === "checking") {
    return (
      <main className="login" role="status" aria-label="Carregando">
        <PageScroll />
        <span className="spinner spinner-lg" aria-hidden="true" />
      </main>
    );
  }
  if (state.status === "blocked") {
    // Entrou com o código mas o e-mail ainda não tem gráfica (muito comum vindo de anúncio: a pessoa
    // usou "Entrar" achando que era o cadastro). Em vez de um beco sem saída, o teste começa aqui mesmo.
    return (
      <TrialPage
        signedInEmail={sessionEmail()}
        onReady={refreshShop}
        footer={
          <div className="login-links">
            <p className="muted small">
              Já pagou ou é da equipe de uma gráfica? A dona convida este e-mail em Configurações.
            </p>
            <a className="link-button" href="#/assinar">
              Ver os planos
            </a>
            <button type="button" className="link-button" onClick={refreshShop}>
              Já paguei, conferir de novo
            </button>
            <button type="button" className="link-button" onClick={leave}>
              Sair
            </button>
          </div>
        }
      />
    );
  }
  if (state.status === "failed") {
    return (
      <Message icon="fa-triangle-exclamation" title="Não foi possível abrir o editor" text={state.notice}>
        <button type="button" className="btn btn-primary btn-block" onClick={refreshShop}>
          Tentar de novo
        </button>
        {leaveButton}
      </Message>
    );
  }
  return (
    <LoginForm
      notice={state.notice}
      onEnter={(hash) => {
        if (hash) window.location.hash = hash;
        setState({ status: "checking" });
      }}
    />
  );
}
