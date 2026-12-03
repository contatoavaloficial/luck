// Cadastro de uma gráfica nova (#/assinar) e página depois do pagamento (#/bem-vindo).
// O pagamento é feito na página segura do Asaas (cartão, Pix ou boleto). Quando ele é
// confirmado, a dona recebe por e-mail o código de acesso.

import { useEffect, useState } from "react";
import { COMPANY } from "./config.js";
import { SUPABASE_KEY, SUPABASE_URL } from "./auth.js";

const money = (value) => Number(value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const FALLBACK_PLAN = { id: "mensal", name: "LUCK Mensal", price: 100, seat_limit: 3, device_limit: 2 };

function usePlans() {
  const [plans, setPlans] = useState([FALLBACK_PLAN]);
  useEffect(() => {
    if (!SUPABASE_URL) return;
    fetch(`${SUPABASE_URL}/rest/v1/rpc/list_plans`, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
      body: "{}",
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => Array.isArray(data) && data.length && setPlans(data))
      .catch(() => {});
  }, []);
  return plans;
}

function Brand() {
  return (
    <a className="brand" href="#/">
      <span className="brand-mark" aria-hidden="true">
        L
      </span>
      <span className="brand-text">
        <span className="brand-name">{COMPANY.name}</span>
        <span className="brand-tagline">{COMPANY.tagline}</span>
      </span>
    </a>
  );
}

const onlyDigits = (value) => value.replace(/\D/g, "");

function formatDocument(value) {
  const d = onlyDigits(value).slice(0, 14);
  if (d.length <= 11) return d.replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d{1,2})$/, "$1-$2");
  return d.replace(/^(\d{2})(\d)/, "$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d)/, ".$1/$2").replace(/(\d{4})(\d)/, "$1-$2");
}

function formatPhone(value) {
  const d = onlyDigits(value).slice(0, 11);
  if (d.length <= 10) return d.replace(/^(\d{2})(\d)/, "($1) $2").replace(/(\d{4})(\d)/, "$1-$2");
  return d.replace(/^(\d{2})(\d)/, "($1) $2").replace(/(\d{5})(\d)/, "$1-$2");
}

/** Confere os dígitos verificadores de CPF/CNPJ (evita erro de digitação antes de ir ao pagamento). */
function validDocument(value) {
  const d = onlyDigits(value);
  if (/^(\d)\1+$/.test(d)) return false;
  if (d.length === 11) {
    const calc = (len) => {
      let sum = 0;
      for (let i = 0; i < len; i += 1) sum += Number(d[i]) * (len + 1 - i);
      const rest = (sum * 10) % 11;
      return rest === 10 ? 0 : rest;
    };
    return calc(9) === Number(d[9]) && calc(10) === Number(d[10]);
  }
  if (d.length === 14) {
    const calc = (len) => {
      const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
      const sum = weights.reduce((acc, w, i) => acc + Number(d[i]) * w, 0);
      const rest = sum % 11;
      return rest < 2 ? 0 : 11 - rest;
    };
    return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
  }
  return false;
}

function Terms() {
  return (
    <details className="terms">
      <summary>Ler os termos de uso</summary>
      <ol>
        <li>A assinatura dá à gráfica contratante o direito de usar o {COMPANY.name} para atender os próprios clientes.</li>
        <li>
          O acesso é pessoal e intransferível: cada pessoa da equipe usa o próprio e-mail, dentro do número de lugares do
          plano. É proibido revender, alugar, sublicenciar ou ceder o acesso a outras empresas ou pessoas.
        </li>
        <li>
          Para proteger a conta, registramos os aparelhos conectados e os acessos. Cada pessoa pode ficar conectada num número
          limitado de aparelhos ao mesmo tempo. Uso que indique repasse da conta pode levar à suspensão.
        </li>
        <li>
          A cobrança é mensal e automática. Em caso de atraso, o acesso continua por 5 dias; depois disso fica bloqueado até o
          pagamento, sem perda dos pedidos e arquivos já salvos.
        </li>
        <li>Você pode cancelar quando quiser; o acesso segue até o fim do período já pago.</li>
        <li>
          Os dados dos seus clientes e as artes enviadas pertencem à sua gráfica e só são vistos pela sua equipe e pelo cliente
          que recebe o link.
        </li>
      </ol>
    </details>
  );
}

export function SignupPage() {
  const plans = usePlans();
  const [form, setForm] = useState({ shopName: "", ownerName: "", email: "", whatsapp: "", document: "", plan: "mensal", terms: false, website: "" });
  const [state, setState] = useState({ status: "idle" });
  const set = (key) => (event) => {
    const value = event.target.type === "checkbox" ? event.target.checked : event.target.value;
    setForm((current) => ({ ...current, [key]: value }));
  };
  const plan = plans.find((item) => item.id === form.plan) || plans[0];

  async function submit(event) {
    event.preventDefault();
    if (state.status === "busy") return;
    const problem = !form.shopName.trim()
      ? "Preencha o nome da gráfica."
      : !form.ownerName.trim()
        ? "Preencha o seu nome."
        : !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())
          ? "Confira o e-mail."
          : onlyDigits(form.whatsapp).length < 10
            ? "Confira o WhatsApp, com DDD."
            : !validDocument(form.document)
              ? "CPF ou CNPJ inválido. Confira os números."
              : !form.terms
                ? "Para assinar, aceite os termos de uso."
                : "";
    if (problem) return setState({ status: "error", message: problem });

    setState({ status: "busy" });
    try {
      const response = await fetch("/api/assinar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, plan: plan.id, whatsapp: `55${onlyDigits(form.whatsapp)}`, document: onlyDigits(form.document) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.payUrl) throw new Error(data.error || "Não foi possível concluir agora. Tente de novo.");
      try {
        localStorage.setItem("luck:ultimo-email", form.email.trim().toLowerCase());
      } catch {
        // sem armazenamento
      }
      setState({ status: "redirect" });
      window.location.href = data.payUrl;
    } catch (error) {
      setState({ status: "error", message: error.message === "Failed to fetch" ? "Sem conexão. Confira a internet e tente de novo." : error.message });
    }
  }

  return (
    <main className="login signup">
      <form className="login-card signup-card" onSubmit={submit} noValidate>
        <Brand />
        <h1>Assine o {COMPANY.name}</h1>
        <div className="plan-box">
          <div className="plan-price">
            <strong>{money(plan.price)}</strong>
            <span className="muted">/mês</span>
          </div>
          <ul className="plan-features">
            <li>
              <i className="fa-solid fa-check" aria-hidden="true" /> Mockups 3D e link de aprovação para seus clientes
            </li>
            <li>
              <i className="fa-solid fa-check" aria-hidden="true" /> Pedidos, versões e arquivos guardados só na sua conta
            </li>
            <li>
              <i className="fa-solid fa-check" aria-hidden="true" /> Até {plan.seat_limit} pessoas da sua equipe
            </li>
            <li>
              <i className="fa-solid fa-check" aria-hidden="true" /> Cartão, Pix ou boleto. Cancele quando quiser
            </li>
          </ul>
          {plans.length > 1 && (
            <div className="segmented" role="radiogroup" aria-label="Plano">
              {plans.map((item) => (
                <button key={item.id} type="button" role="radio" aria-checked={item.id === plan.id} className={item.id === plan.id ? "is-active" : ""} onClick={() => setForm((c) => ({ ...c, plan: item.id }))}>
                  {item.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="field">
          <label htmlFor="su-shop">Nome da gráfica</label>
          <input id="su-shop" type="text" autoComplete="organization" maxLength={80} value={form.shopName} onChange={set("shopName")} />
        </div>
        <div className="field">
          <label htmlFor="su-name">Seu nome</label>
          <input id="su-name" type="text" autoComplete="name" maxLength={120} value={form.ownerName} onChange={set("ownerName")} />
        </div>
        <div className="field">
          <label htmlFor="su-email">E-mail (é por ele que você vai entrar)</label>
          <input id="su-email" type="email" inputMode="email" autoComplete="email" maxLength={200} value={form.email} onChange={set("email")} />
        </div>
        <div className="field">
          <label htmlFor="su-phone">WhatsApp</label>
          <input id="su-phone" type="text" inputMode="tel" autoComplete="tel-national" placeholder="(00) 00000-0000" value={form.whatsapp} onChange={(e) => setForm((c) => ({ ...c, whatsapp: formatPhone(e.target.value) }))} />
        </div>
        <div className="field">
          <label htmlFor="su-doc">CPF ou CNPJ (para a nota da cobrança)</label>
          <input id="su-doc" type="text" inputMode="numeric" value={form.document} onChange={(e) => setForm((c) => ({ ...c, document: formatDocument(e.target.value) }))} />
        </div>
        {/* campo isca para robôs (fica escondido) */}
        <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hp-field" value={form.website} onChange={set("website")} aria-hidden="true" />

        <label className="check-row">
          <input type="checkbox" checked={form.terms} onChange={set("terms")} />
          <span>
            Li e aceito os termos de uso. O acesso é exclusivo da minha gráfica e não pode ser revendido ou repassado.
          </span>
        </label>
        <Terms />

        {state.status === "error" && (
          <p className="notice notice-error" role="alert">
            <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
            <span>{state.message}</span>
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block" disabled={state.status === "busy" || state.status === "redirect"}>
          {state.status === "busy" ? "Preparando o pagamento…" : state.status === "redirect" ? "Abrindo o pagamento…" : `Ir para o pagamento · ${money(plan.price)}`}
        </button>
        <p className="muted small">
          <i className="fa-solid fa-lock" aria-hidden="true" /> Pagamento processado pelo Asaas. Não guardamos os dados do seu cartão.
        </p>
        <p className="muted login-foot">
          Já assina? <a href="#/">Entrar</a>
        </p>
      </form>
    </main>
  );
}

export function WelcomePage() {
  return (
    <main className="login">
      <div className="login-card">
        <Brand />
        <i className="fa-solid fa-circle-check login-icon welcome-icon" aria-hidden="true" />
        <h1>Pagamento recebido!</h1>
        <p className="muted">
          Assim que o pagamento é confirmado (Pix e cartão em poucos minutos, boleto em até 2 dias úteis), mandamos para o seu
          e-mail um <strong>código de acesso</strong>. Não precisa criar senha.
        </p>
        <a className="btn btn-primary btn-block" href="#/">
          Entrar com o código
        </a>
        <p className="muted small">
          Não chegou? Na tela de entrada, clique em “Receber código no e-mail”. Dúvidas:{" "}
          <a href={`https://wa.me/${COMPANY.whatsapp}`} target="_blank" rel="noopener noreferrer">
            WhatsApp do {COMPANY.name}
          </a>
          .
        </p>
      </div>
    </main>
  );
}
