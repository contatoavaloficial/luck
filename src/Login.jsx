import { useEffect, useState } from "react";
import { COMPANY } from "./config.js";
import { hasSession, loadShop, login, logout } from "./auth.js";

function LoginForm({ notice, onEnter }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(notice || "");

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await login(email, password);
      onEnter();
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <form className="login-card" onSubmit={submit}>
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            L
          </span>
          <span className="brand-text">
            <span className="brand-name">{COMPANY.name}</span>
            <span className="brand-tagline">{COMPANY.tagline}</span>
          </span>
        </div>
        <h1>Entrar no editor</h1>
        <div className="field">
          <label htmlFor="login-email">E-mail</label>
          <input
            id="login-email"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>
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
        {error && (
          <p className="notice notice-error" role="alert">
            <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
          {busy ? "Entrando…" : "Entrar"}
        </button>
      </form>
    </main>
  );
}

function Message({ icon, title, text, children }) {
  return (
    <main className="login">
      <div className="login-card">
        <i className={`fa-solid ${icon} login-icon`} aria-hidden="true" />
        <h1>{title}</h1>
        <p className="muted">{text}</p>
        {children}
      </div>
    </main>
  );
}

/**
 * Só mostra o editor para quem entrou com uma conta liberada para alguma gráfica.
 * children recebe a função de sair e os dados da gráfica.
 */
export default function LoginGate({ children }) {
  const [state, setState] = useState(() => ({ status: hasSession() ? "checking" : "out" }));

  useEffect(() => {
    if (state.status !== "checking") return undefined;
    let active = true;
    loadShop()
      .then((shop) => active && setState(shop ? { status: "in", shop } : { status: "blocked" }))
      .catch((error) => {
        if (!active) return;
        // sessão vencida volta para o login; outros erros permitem tentar de novo
        setState(hasSession() ? { status: "failed", notice: error.message } : { status: "out", notice: "Sua sessão terminou. Entre de novo." });
      });
    return () => {
      active = false;
    };
  }, [state.status]);

  const leave = () => {
    logout();
    setState({ status: "out" });
  };
  const leaveButton = (
    <button type="button" className="btn btn-block" onClick={leave}>
      <i className="fa-solid fa-right-from-bracket" aria-hidden="true" /> Sair
    </button>
  );

  if (state.status === "in") return children(leave, state.shop);
  if (state.status === "checking") {
    return (
      <main className="login" role="status" aria-label="Carregando">
        <span className="spinner spinner-lg" aria-hidden="true" />
      </main>
    );
  }
  if (state.status === "blocked") {
    return (
      <Message
        icon="fa-user-lock"
        title="Conta ainda não liberada"
        text="Esta conta existe, mas não está ligada a nenhuma gráfica. Peça a liberação para o responsável pela plataforma."
      >
        {leaveButton}
      </Message>
    );
  }
  if (state.status === "failed") {
    return (
      <Message icon="fa-triangle-exclamation" title="Não foi possível abrir o editor" text={state.notice}>
        <button type="button" className="btn btn-primary btn-block" onClick={() => setState({ status: "checking" })}>
          Tentar de novo
        </button>
        {leaveButton}
      </Message>
    );
  }
  return <LoginForm notice={state.notice} onEnter={() => setState({ status: "checking" })} />;
}
