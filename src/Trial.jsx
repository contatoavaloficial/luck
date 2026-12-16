// Teste grátis de 3 dias (#/teste): sem cartão e sem CPF. A pessoa preenche 4 campos, recebe um
// código de 6 dígitos no e-mail, digita aqui mesmo e já cai dentro da Aval. Os 3 dias contam a
// partir dessa primeira entrada. Um teste por e-mail e por WhatsApp (o servidor confere).

import { useState } from "react";
import BrandMark, { BrandTagline } from "./Brand.jsx";
import { COMPANY } from "./config.js";
import { getToken, sendLoginCode, verifyLoginCode } from "./auth.js";
import PageScroll from "./PageScroll.jsx";
import { Terms } from "./Signup.jsx";
import "./CSS/auth-glass.css";
import { trackOnce } from "./pixel.js";
import { track as trackUse, visitorId } from "./track.js";
import { suggestEmail } from "./emailTypos.js";

const onlyDigits = (value) => value.replace(/\D/g, "");

export function formatPhone(value) {
  const d = onlyDigits(value).slice(0, 11);
  if (d.length <= 10) return d.replace(/^(\d{2})(\d)/, "($1) $2").replace(/(\d{4})(\d)/, "$1-$2");
  return d.replace(/^(\d{2})(\d)/, "($1) $2").replace(/(\d{5})(\d)/, "$1-$2");
}

function remember(email) {
  try {
    localStorage.setItem("luck:ultimo-email", email);
  } catch {
    // sem armazenamento
  }
}

export const TRIAL_STEPS = [
  ["fa-envelope-open-text", "Você recebe um código no e-mail e entra na hora."],
  ["fa-shirt", "Monta mockups 3D e manda o link de aprovação para clientes de verdade."],
  ["fa-hourglass-half", "São 3 dias completos, contados da sua primeira entrada."],
  ["fa-circle-check", "Gostou? Escolhe um plano e paga no Pix. Tudo o que você fez continua lá."],
];

/**
 * signedInEmail: a pessoa já entrou com o código (e-mail confirmado) mas ainda não tem gráfica.
 * Nesse caso o e-mail vem preenchido, não há segundo código, e onReady() abre a Aval na hora.
 * footer: botões extras no fim (ex.: "Já paguei, conferir de novo" e "Sair").
 */
export function TrialPage({ signedInEmail = "", onReady, footer } = {}) {
  const [form, setForm] = useState({ shopName: "", ownerName: "", email: signedInEmail, whatsapp: "", terms: false, website: "" });
  const [step, setStep] = useState("form"); // form | code
  const [code, setCode] = useState("");
  const [state, setState] = useState({ status: "idle" });
  const set = (key) => (event) => {
    const value = event.target.type === "checkbox" ? event.target.checked : event.target.value;
    setForm((current) => ({ ...current, [key]: value }));
  };
  const email = form.email.trim().toLowerCase();
  const busy = state.status === "busy";
  const suggestion = suggestEmail(form.email);
  const [typoAsked, setTypoAsked] = useState("");
  const emailLooksValid = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
  const useSuggestion = () => {
    setForm((current) => ({ ...current, email: suggestion }));
    setState({ status: "idle" });
  };

  async function start(event) {
    event.preventDefault();
    if (busy) return;
    const problem = !form.shopName.trim()
      ? "Preencha o nome da gráfica."
      : !form.ownerName.trim()
        ? "Preencha o seu nome."
        : !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)
          ? "Confira o e-mail."
          : onlyDigits(form.whatsapp).length < 10
            ? "Confira o WhatsApp, com DDD."
            : !form.terms
              ? "Para começar, aceite os termos de uso."
              : "";
    if (problem) {
      trackUse("trial.form_error", { message: problem });
      return setState({ status: "error", message: problem });
    }
    // Domínio parecido com um conhecido (gmial.com, hotmal.com...): pergunta uma vez antes de mandar.
    if (suggestion && typoAsked !== email) {
      setTypoAsked(email);
      return setState({ status: "error", message: `Confira o e-mail: você quis dizer ${suggestion}? Se o seu está certo mesmo, toque em começar de novo.` });
    }
    setState({ status: "busy" });
    try {
      const headers = { "Content-Type": "application/json" };
      if (signedInEmail) headers.Authorization = `Bearer ${await getToken()}`;
      const response = await fetch("/api/teste", {
        method: "POST",
        headers,
        body: JSON.stringify({ ...form, email, whatsapp: `55${onlyDigits(form.whatsapp)}`, visitor: visitorId() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        trackUse("trial.error", { code: data.code || String(response.status) });
        return setState({ status: "error", message: data.error || "Não foi possível começar agora.", code: data.code });
      }
      trackUse("trial.submitted", { email_sent: data.emailSent !== false, fixed: Boolean(data.emailChanged) });
      remember(email);
      // Só conta para os anúncios um teste novo de verdade (correção de e-mail não tem eventId).
      if (data.eventId) {
        trackOnce("Lead", { content_name: "teste_3_dias" }, data.eventId);
        trackOnce("StartTrial", { content_name: "teste_3_dias", value: 0, currency: "BRL" }, data.eventId);
      }
      if (data.verified && onReady) {
        trackOnce("CompleteRegistration", { content_name: "teste_3_dias", status: true });
        onReady();
        return;
      }
      if (data.emailSent === false) await sendLoginCode(email).catch(() => {});
      setStep("code");
      setState({ status: "idle" });
    } catch (error) {
      setState({ status: "error", message: error.message === "Failed to fetch" ? "Sem conexão. Confira a internet e tente de novo." : error.message });
    }
  }

  async function enter(event) {
    event.preventDefault();
    if (busy) return;
    setState({ status: "busy" });
    try {
      await verifyLoginCode(email, code);
      trackUse("trial.code_ok");
      trackOnce("CompleteRegistration", { content_name: "teste_3_dias", status: true });
      window.location.hash = "#/";
    } catch (error) {
      trackUse("trial.code_error", { message: error.message });
      setState({ status: "error", message: error.message });
    }
  }

  async function resend() {
    setState({ status: "busy" });
    try {
      await sendLoginCode(email);
      trackUse("trial.code_resent");
      setState({ status: "info", message: "Mandamos outro código. Confira também o spam." });
    } catch (error) {
      setState({ status: "error", message: error.message });
    }
  }

  const error = state.status === "error" && (
    <p className="notice notice-error" role="alert">
      <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
      <span>{state.message}</span>
    </p>
  );

  if (step === "code") {
    return (
      <main className="login signup trial">
        <PageScroll />
        <form className="login-card" onSubmit={enter} noValidate>
          <a className="brand" href="#/">
            <span className="brand-text">
              <BrandMark height={30} />
              <BrandTagline />
            </span>
          </a>
          <i className="fa-solid fa-envelope-open-text login-icon welcome-icon" aria-hidden="true" />
          <h1>Confira seu e-mail</h1>
          <p className="muted">
            Mandamos um código de 6 dígitos para <strong>{email}</strong>. Digite abaixo para entrar e começar seus 3 dias grátis.
          </p>
          <div className="field">
            <label htmlFor="tr-code">Código</label>
            <input
              id="tr-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={8}
              placeholder="000000"
              className="code-input"
              value={code}
              onChange={(e) => setCode(onlyDigits(e.target.value))}
              autoFocus
            />
          </div>
          {error}
          {state.status === "info" && <p className="notice">{state.message}</p>}
          <button type="submit" className="btn btn-primary btn-block" disabled={busy || code.length < 6}>
            {busy ? "Entrando…" : "Entrar e começar o teste"}
          </button>
          <div className="login-links">
            <button type="button" className="link-button" disabled={busy} onClick={resend}>
              Mandar outro código
            </button>
            <button
              type="button"
              className="link-button"
              disabled={busy}
              onClick={() => {
                setStep("form");
                setCode("");
                setTypoAsked("");
                setState({ status: "info", message: "Corrija o e-mail e toque em começar. O seu teste continua o mesmo, com o mesmo WhatsApp." });
                setTimeout(() => document.getElementById("tr-email")?.focus(), 50);
              }}
            >
              Errei o e-mail
            </button>
          </div>
          <p className="muted small">Não achou? Olhe a caixa de spam ou promoções.</p>
        </form>
      </main>
    );
  }

  return (
    <main className="login signup trial">
      <PageScroll />
      <form className="login-card signup-card" onSubmit={start} noValidate>
        <a className="brand" href="#/">
          <span className="brand-text">
            <BrandMark height={30} />
            <BrandTagline />
          </span>
        </a>
        <span className="trial-badge">
          <i className="fa-solid fa-gift" aria-hidden="true" /> 3 dias grátis · sem cartão
        </span>
        <h1>{signedInEmail ? "Falta só um passo" : `Teste a ${COMPANY.name} na sua gráfica`}</h1>
        {signedInEmail && (
          <p className="muted">
            Seu e-mail <strong>{signedInEmail}</strong> já está confirmado. Preencha os dados da gráfica e seus 3 dias grátis
            começam agora, sem outro código.
          </p>
        )}
        <ol className="trial-steps">
          {(signedInEmail ? TRIAL_STEPS.slice(1) : TRIAL_STEPS).map(([icon, text]) => (
            <li key={icon}>
              <i className={`fa-solid ${icon}`} aria-hidden="true" />
              <span>{text}</span>
            </li>
          ))}
        </ol>
        <div className="field">
          <label htmlFor="tr-shop">Nome da gráfica</label>
          <input id="tr-shop" type="text" autoComplete="organization" maxLength={80} value={form.shopName} onChange={set("shopName")} />
        </div>
        <div className="field">
          <label htmlFor="tr-name">Seu nome</label>
          <input id="tr-name" type="text" autoComplete="name" maxLength={120} value={form.ownerName} onChange={set("ownerName")} />
        </div>
        <div className="field">
          <label htmlFor="tr-email">E-mail (é por ele que você vai entrar)</label>
          <input id="tr-email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={200} value={form.email} onChange={set("email")} disabled={Boolean(signedInEmail)} />
          {signedInEmail ? null : suggestion ? (
            <p className="email-hint email-hint-warn" role="status">
              Você quis dizer{" "}
              <button type="button" className="link-button" onClick={useSuggestion}>
                {suggestion}
              </button>
              ?
            </p>
          ) : (
            emailLooksValid && (
              <p className="email-hint">
                O código de acesso vai para <strong>{email}</strong>. Confira se está certinho.
              </p>
            )
          )}
        </div>
        <div className="field">
          <label htmlFor="tr-phone">WhatsApp</label>
          <input id="tr-phone" type="text" inputMode="tel" autoComplete="tel-national" placeholder="(00) 00000-0000" value={form.whatsapp} onChange={(e) => setForm((c) => ({ ...c, whatsapp: formatPhone(e.target.value) }))} />
        </div>
        <input type="text" name="hp_campo" tabIndex={-1} autoComplete="off" readOnly className="hp-field" value={form.website} onChange={set("website")} aria-hidden="true" />
        <label className="check-row">
          <input type="checkbox" checked={form.terms} onChange={set("terms")} />
          <span>
            Li e aceito os termos de uso. Um teste por gráfica: o mesmo e-mail ou WhatsApp não ganha outro.
          </span>
        </label>
        <Terms />
        {error}
        {state.status === "info" && <p className="notice">{state.message}</p>}
        {state.code === "trial_used" && (
          <a className="btn btn-block" href="#/assinar">
            Ver os planos
          </a>
        )}
        {state.code === "already_customer" && (
          <a className="btn btn-block" href="#/entrar">
            Entrar
          </a>
        )}
        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
          {busy ? "Preparando seu teste…" : signedInEmail ? "Liberar meus 3 dias grátis" : "Começar meus 3 dias grátis"}
        </button>
        <p className="muted small">
          <i className="fa-solid fa-lock" aria-hidden="true" /> Não pedimos cartão. No fim do teste nada é cobrado sozinho: você
          escolhe se quer assinar.
        </p>
        {footer || (
          <p className="muted login-foot">
            Já decidiu? <a href="#/assinar">Assinar agora</a> · Já usa? <a href="#/entrar">Entrar</a>
          </p>
        )}
      </form>
    </main>
  );
}
