// Escolha do plano e dados para a cobrança (#/assinar) e página depois do pagamento (#/bem-vindo).
// Serve para quem está no teste grátis, quem cancelou e quem quer assinar direto. Depois vem
// a página de pagamento (#/pagar, Checkout.jsx): Pix na hora; cartão ou boleto na fatura do Asaas.

import { useEffect, useState } from "react";
import BrandMark, { BrandTagline } from "./Brand.jsx";
import { COMPANY } from "./config.js";
import { SUPABASE_KEY, SUPABASE_URL, hasSession, sessionEmail } from "./auth.js";
import { saveCheckout } from "./Checkout.jsx";
import PageScroll from "./PageScroll.jsx";
import { visitorId } from "./track.js";
import "./CSS/auth-glass.css";

const money = (value) => Number(value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
// Usados só se a lista do servidor não carregar (a fonte de verdade é a tabela public.plans).
const FALLBACK_PLANS = [
  { id: "essencial", name: "Essencial", price: 149, price_yearly: 1490, seat_limit: 2, max_active_orders: 40, description: "Para começar: 2 pessoas e até 40 projetos ativos." },
  { id: "profissional", name: "Profissional", price: 249, price_yearly: 2490, seat_limit: 5, max_active_orders: null, description: "Equipe de até 5 pessoas e projetos ilimitados." },
  { id: "equipe", name: "Equipe", price: 449, price_yearly: 4490, seat_limit: 15, max_active_orders: null, description: "Para gráficas maiores: até 15 pessoas." },
];

/** Plano pedido no endereço: #/assinar?plano=essencial&ciclo=anual */
function hashParams() {
  const query = window.location.hash.split("?")[1] || "";
  return new URLSearchParams(query);
}

function usePlans() {
  const [plans, setPlans] = useState(FALLBACK_PLANS);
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
      <span className="brand-text">
        <BrandMark height={30} />
        <BrandTagline />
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

export function Terms() {
  return (
    <details className="terms">
      <summary>Ler os termos de uso</summary>
      <ol>
        <li>A assinatura dá à gráfica contratante o direito de usar a {COMPANY.name} para atender os próprios clientes.</li>
        <li>
          O acesso é pessoal e intransferível: cada pessoa da equipe usa o próprio e-mail, dentro do número de lugares do
          plano. É proibido revender, alugar, sublicenciar ou ceder o acesso a outras empresas ou pessoas.
        </li>
        <li>
          Para proteger a conta, registramos os aparelhos conectados e os acessos. Cada pessoa pode ficar conectada num número
          limitado de aparelhos ao mesmo tempo. Uso que indique repasse da conta pode levar à suspensão.
        </li>
        <li>
          A cobrança é automática, mensal ou anual. Em caso de atraso, o acesso continua normal por 7 dias; do 7º ao 15º dia a
          conta fica só para consulta; a partir do 15º dia fica bloqueada até o pagamento. Os pedidos e arquivos ficam
          guardados por 60 dias após o bloqueio.
        </li>
        <li>
          Teste grátis: 3 dias, contados da primeira entrada, sem cartão e sem cobrança automática. Um teste por gráfica (o
          mesmo e-mail ou WhatsApp não ganha outro). Ao assinar, o período pago começa no dia do pagamento.
        </li>
        <li>Você pode cancelar quando quiser; o acesso segue até o fim do período já pago.</li>
        <li>O preço do plano Fundador fica travado enquanto a assinatura estiver ativa.</li>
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
  const [form, setForm] = useState(() => {
    const params = hashParams();
    let email = hasSession() ? sessionEmail() : "";
    let shopName = "";
    try {
      email = email || localStorage.getItem("luck:ultimo-email") || "";
      shopName = (hasSession() && sessionStorage.getItem("aval:loja")) || "";
    } catch {
      // sem armazenamento
    }
    return {
      shopName, ownerName: "", email, whatsapp: "", document: "", terms: false, website: "",
      plan: params.get("plano") || "", cycle: params.get("ciclo") === "anual" ? "yearly" : "monthly",
    };
  });
  const [state, setState] = useState({ status: "idle" });
  const set = (key) => (event) => {
    const value = event.target.type === "checkbox" ? event.target.checked : event.target.value;
    setForm((current) => ({ ...current, [key]: value }));
  };
  // padrão: Fundador enquanto houver vagas; senão, Profissional
  const plan =
    plans.find((item) => item.id === form.plan) ||
    plans.find((item) => item.id === "fundador") ||
    plans.find((item) => item.id === "profissional") ||
    plans[0];
  const yearly = form.cycle === "yearly" && Boolean(plan.price_yearly);
  const total = yearly ? plan.price_yearly : plan.price;
  const inTrial = hasSession();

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
        body: JSON.stringify({ ...form, visitor: visitorId(), plan: plan.id, cycle: yearly ? "yearly" : "monthly", whatsapp: `55${onlyDigits(form.whatsapp)}`, document: onlyDigits(form.document) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.payUrl) throw new Error(data.error || "Não foi possível concluir agora. Tente de novo.");
      const email = form.email.trim().toLowerCase();
      try {
        localStorage.setItem("luck:ultimo-email", form.email.trim().toLowerCase());
      } catch {
        // sem armazenamento
      }
      if (data.payment) {
        saveCheckout({ payment: data.payment, pix: data.pix, payUrl: data.payUrl, email });
        window.location.hash = "#/pagar";
        return;
      }
      setState({ status: "redirect" });
      window.location.href = data.payUrl;
    } catch (error) {
      setState({ status: "error", message: error.message === "Failed to fetch" ? "Sem conexão. Confira a internet e tente de novo." : error.message });
    }
  }

  return (
    <main className="login signup">
      <PageScroll />
      <form className="login-card signup-card" onSubmit={submit} noValidate>
        <Brand />
        <h1>{inTrial ? "Escolha seu plano" : `Assine a ${COMPANY.name}`}</h1>
        {!inTrial && (
          <a className="trial-callout" href="#/teste">
            <i className="fa-solid fa-gift" aria-hidden="true" />
            <span>
              <strong>Quer testar antes?</strong> 3 dias grátis, sem cartão.
            </span>
            <i className="fa-solid fa-arrow-right" aria-hidden="true" />
          </a>
        )}
        <div className="segmented cycle-toggle" role="radiogroup" aria-label="Forma de cobrança">
          <button type="button" role="radio" aria-checked={!yearly} className={!yearly ? "is-active" : ""} onClick={() => setForm((c) => ({ ...c, cycle: "monthly" }))}>
            Mensal
          </button>
          <button type="button" role="radio" aria-checked={yearly} className={yearly ? "is-active" : ""} onClick={() => setForm((c) => ({ ...c, cycle: "yearly" }))}>
            Anual <span className="cycle-badge">2 meses grátis</span>
          </button>
        </div>
        <div className="plan-list" role="radiogroup" aria-label="Plano">
          {plans.map((item) => {
            const selected = item.id === plan.id;
            const price = yearly && item.price_yearly ? item.price_yearly / 12 : item.price;
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={selected}
                className={`plan-card${selected ? " is-active" : ""}${item.id === "fundador" ? " is-featured" : ""}`}
                onClick={() => setForm((c) => ({ ...c, plan: item.id }))}
              >
                <span className="plan-card-head">
                  <strong>{item.name}</strong>
                  {item.id === "fundador" && item.spots_left != null && (
                    <span className="plan-tag">restam {item.spots_left} vagas</span>
                  )}
                </span>
                <span className="plan-card-price">
                  {money(price)}
                  <span className="muted">/mês{yearly && item.price_yearly ? " no anual" : ""}</span>
                </span>
                <span className="muted small">{item.description}</span>
                <span className="plan-card-facts small">
                  <span>
                    <i className="fa-solid fa-user-group" aria-hidden="true" /> {item.seat_limit} pessoas
                  </span>
                  <span>
                    <i className="fa-solid fa-layer-group" aria-hidden="true" />{" "}
                    {item.max_active_orders ? `${item.max_active_orders} projetos ativos` : "projetos ilimitados"}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <ul className="plan-features">
          <li>
            <i className="fa-solid fa-check" aria-hidden="true" /> Mockups 3D e link de aprovação para seus clientes
          </li>
          <li>
            <i className="fa-solid fa-check" aria-hidden="true" /> Pedidos, versões e arquivos guardados só na sua conta
          </li>
          <li>
            <i className="fa-solid fa-check" aria-hidden="true" /> Pix com liberação na hora, cartão ou boleto. Cancele quando quiser
          </li>
        </ul>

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
        <input type="text" name="hp_campo" tabIndex={-1} autoComplete="off" readOnly className="hp-field" value={form.website} onChange={set("website")} aria-hidden="true" />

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
          {state.status === "busy" ? "Preparando o pagamento…" : state.status === "redirect" ? "Abrindo o pagamento…" : `Continuar · ${money(total)}${yearly ? "/ano" : "/mês"}`}
        </button>
        <p className="muted small">
          <i className="fa-solid fa-lock" aria-hidden="true" /> Pagamento processado pelo Asaas. Não guardamos os dados do seu cartão.
        </p>
        <p className="muted login-foot">
          {inTrial ? <a href="#/">Voltar para a Aval</a> : <>Já assina? <a href="#/entrar">Entrar</a></>}
        </p>
      </form>
    </main>
  );
}

export function WelcomePage() {
  return (
    <main className="login">
      <PageScroll />
      <div className="login-card">
        <Brand />
        <i className="fa-solid fa-circle-check login-icon welcome-icon" aria-hidden="true" />
        <h1>Pagamento recebido!</h1>
        <p className="muted">
          Assim que o pagamento é confirmado (Pix e cartão em poucos minutos, boleto em até 2 dias úteis), mandamos para o seu
          e-mail um <strong>código de acesso</strong>. Não precisa criar senha.
        </p>
        <a className="btn btn-primary btn-block" href="#/entrar">
          Entrar com o código
        </a>
        <p className="muted small">
          Não chegou? Na tela de entrada, clique em “Receber código no e-mail”. Dúvidas:{" "}
          <a href={`https://wa.me/${COMPANY.whatsapp}`} target="_blank" rel="noopener noreferrer">
            WhatsApp da {COMPANY.name}
          </a>
          .
        </p>
      </div>
    </main>
  );
}
