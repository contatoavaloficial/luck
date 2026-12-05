// Minha conta (#/conta): assinatura, senha e aparelhos conectados.
// Também: aviso de pagamento atrasado e a tela de assinatura bloqueada.

import { useCallback, useEffect, useState } from "react";
import Modal from "./Modal.jsx";
import { COMPANY } from "./config.js";
import { callRpc, changePassword, sessionEmail } from "./auth.js";
import { Message } from "./Login.jsx";

const STATUS = {
  active: "Ativa",
  trialing: "Período de teste",
  past_due: "Pagamento atrasado",
  suspended: "Suspensa",
  canceled: "Cancelada",
};

const date = (value) =>
  value ? new Date(value).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" }) : "";

const dateTime = (value) =>
  value ? new Date(value).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", " às") : "";

/** Guarda o nome da gráfica para já vir preenchido na tela de planos. */
const rememberShop = (shop) => () => {
  try {
    sessionStorage.setItem("aval:loja", shop?.name || "");
  } catch {
    // sem armazenamento
  }
};

/** "2 dias e 5 h", "5 h e 12 min", "12 min". */
export function timeLeft(until) {
  const ms = Math.max(0, Date.parse(until) - Date.now());
  const minutes = Math.floor(ms / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days >= 1) return `${days} ${days === 1 ? "dia" : "dias"}${hours ? ` e ${hours} h` : ""}`;
  if (hours >= 1) return `${hours} h${minutes % 60 ? ` e ${minutes % 60} min` : ""}`;
  return `${Math.max(1, minutes)} min`;
}

const whatsappLink = (text) => `https://wa.me/${COMPANY.whatsapp}?text=${encodeURIComponent(text)}`;

function PayButton({ billing, label = "Pagar agora" }) {
  if (!billing?.pay_url) return null;
  return (
    <a className="btn btn-primary btn-block" href={billing.pay_url} target="_blank" rel="noopener noreferrer">
      <i className="fa-solid fa-credit-card" aria-hidden="true" /> {label}
    </a>
  );
}

/** Plano, situação, próxima cobrança e lugares. Pode ser usado também na tela de Configurações. */
export function BillingPanel({ shop }) {
  const [billing, setBilling] = useState(shop?.billing || null);
  useEffect(() => {
    let active = true;
    callRpc("billing_status")
      .then((data) => active && setBilling(data))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  if (!billing) return null;
  const courtesy = billing.plan === "cortesia";
  return (
    <section className="account-section">
      <h3>Assinatura</h3>
      <dl className="account-facts">
        <div>
          <dt>Plano</dt>
          <dd>
            {courtesy ? "Cortesia (sem cobrança)" : billing.plan_name || billing.plan}
            {!courtesy && billing.status !== "trialing" && (billing.cycle === "yearly" ? " · anual" : " · mensal")}
          </dd>
        </div>
        <div>
          <dt>Situação</dt>
          <dd className={`billing-status billing-${billing.status}`}>{STATUS[billing.status] || billing.status}</dd>
        </div>
        {!courtesy && billing.current_period_end && (
          <div>
            <dt>{billing.status === "canceled" ? "Acesso até" : billing.status === "trialing" ? "Teste grátis até" : "Pago até"}</dt>
            <dd>{billing.status === "trialing" ? dateTime(billing.current_period_end) : date(billing.current_period_end)}</dd>
          </div>
        )}
        {billing.warning && billing.read_only_at && !billing.read_only && (
          <div>
            <dt>Acesso normal até</dt>
            <dd>{date(billing.read_only_at)}</dd>
          </div>
        )}
        {billing.warning && billing.blocked_at && (
          <div>
            <dt>Bloqueio em</dt>
            <dd>{date(billing.blocked_at)}</dd>
          </div>
        )}
        <div>
          <dt>Pessoas na equipe</dt>
          <dd>
            {billing.seats_used} de {billing.seat_limit} lugares
          </dd>
        </div>
        <div>
          <dt>Projetos ativos</dt>
          <dd>{billing.max_active_orders ? `${billing.active_orders} de ${billing.max_active_orders}` : `${billing.active_orders ?? 0} (ilimitado)`}</dd>
        </div>
        <div>
          <dt>Aparelhos por pessoa</dt>
          <dd>até {billing.device_limit}</dd>
        </div>
      </dl>
      {shop?.role === "owner" && <PayButton billing={billing} label="Pagar a cobrança em aberto" />}
      {shop?.role === "owner" && billing.status === "trialing" && (
        <a className="btn btn-primary btn-block" href="#/assinar" onClick={rememberShop(shop)}>
          Escolher plano e manter tudo
        </a>
      )}
      {!courtesy && shop?.role === "owner" && (
        <p className="muted small">
          Para trocar a forma de pagamento, mudar de plano, aumentar a equipe ou cancelar,{" "}
          <a href={whatsappLink(`Olá! Sou da gráfica ${shop.name} e quero ajustar minha assinatura da Aval.`)} target="_blank" rel="noopener noreferrer">
            fale com a gente no WhatsApp
          </a>
          .
        </p>
      )}
    </section>
  );
}

function PasswordSection() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [state, setState] = useState({ status: "idle" });

  async function save(event) {
    event.preventDefault();
    if (password !== confirm) return setState({ status: "error", message: "As duas senhas não são iguais." });
    setState({ status: "busy" });
    try {
      await changePassword(password);
      setPassword("");
      setConfirm("");
      setState({ status: "done" });
    } catch (error) {
      setState({ status: "error", message: error.message });
    }
  }

  return (
    <section className="account-section">
      <h3>Senha</h3>
      <p className="muted small">
        Você pode sempre entrar com um código por e-mail. Se preferir, crie uma senha para entrar mais rápido.
      </p>
      <form className="account-form" onSubmit={save}>
        <input type="email" autoComplete="username" value={sessionEmail()} readOnly hidden />
        <div className="field">
          <label htmlFor="new-password">Nova senha (mínimo 8 caracteres)</label>
          <input id="new-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="new-password-2">Repita a nova senha</label>
          <input id="new-password-2" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
        {state.status === "error" && (
          <p className="notice notice-error" role="alert">
            <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
            <span>{state.message}</span>
          </p>
        )}
        {state.status === "done" && (
          <p className="notice notice-ok" role="status">
            <i className="fa-solid fa-check" aria-hidden="true" />
            <span>Senha salva.</span>
          </p>
        )}
        <button type="submit" className="btn" disabled={state.status === "busy" || !password}>
          {state.status === "busy" ? "Salvando…" : "Salvar senha"}
        </button>
      </form>
    </section>
  );
}

function DevicesSection({ shop }) {
  const [devices, setDevices] = useState(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    callRpc("list_devices")
      .then(setDevices)
      .catch((failure) => setError(failure.message));
  }, []);
  useEffect(load, [load]);

  async function revoke(session) {
    try {
      await callRpc("revoke_device", { p_session: session });
      load();
    } catch (failure) {
      setError(failure.message);
    }
  }

  return (
    <section className="account-section">
      <h3>Aparelhos conectados</h3>
      <p className="muted small">
        Cada pessoa pode ficar conectada em até {shop?.billing?.device_limit || 2} aparelhos. Ao entrar num aparelho novo, o
        mais antigo é desconectado. A conta é de uso exclusivo da sua gráfica.
      </p>
      {error && <p className="notice notice-error">{error}</p>}
      {!devices && !error && <span className="spinner" aria-label="Carregando" />}
      {devices && (
        <ul className="device-list">
          {devices.map((device) => (
            <li key={device.session}>
              <i className={`fa-solid ${/iPhone|Android/.test(device.label) ? "fa-mobile-screen" : /iPad/.test(device.label) ? "fa-tablet-screen-button" : "fa-desktop"}`} aria-hidden="true" />
              <span className="device-info">
                <strong>{device.label || "Aparelho"}</strong>
                <span className="muted small">
                  {shop?.role === "owner" ? `${device.email} · ` : ""}
                  {device.current ? "este aparelho" : `último uso ${new Date(device.last_seen).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`}
                </span>
              </span>
              {!device.current && (
                <button type="button" className="btn btn-small" onClick={() => revoke(device.session)}>
                  Desconectar
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Janela "Minha conta". */
export default function Account({ shop, onClose, onLogout }) {
  return (
    <Modal title="Minha conta" onClose={onClose} wide>
      <p className="muted small">
        {sessionEmail()} · {shop.name} · {shop.role === "owner" ? "dona da conta" : "equipe"}
      </p>
      <BillingPanel shop={shop} />
      <PasswordSection />
      <DevicesSection shop={shop} />
      <button type="button" className="btn btn-block" onClick={onLogout}>
        <i className="fa-solid fa-right-from-bracket" aria-hidden="true" /> Sair desta conta
      </button>
    </Modal>
  );
}

/** Faixa de aviso: pagamento atrasado (normal até D7, só leitura até D15) ou teste acabando. */
export function BillingBanner({ shop }) {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  const billing = shop.billing || {};
  const owner = shop.role === "owner";
  const text = billing.read_only
    ? `Conta só para consulta: a assinatura está com o pagamento em aberto. Dá para ver tudo, mas não criar nem enviar.${billing.blocked_at ? ` Bloqueio em ${date(billing.blocked_at)}.` : ""}`
    : `Pagamento da assinatura em aberto.${billing.read_only_at ? ` Acesso normal até ${date(billing.read_only_at)}.` : ""}`;
  return (
    <div className={`billing-banner${billing.read_only ? " is-read-only" : ""}`} role="alert">
      <i className={`fa-solid ${billing.read_only ? "fa-eye" : "fa-circle-exclamation"}`} aria-hidden="true" />
      <span>
        {text}
        {!owner && " Avise a dona da gráfica."}
      </span>
      {owner && billing.pay_url && (
        <a className="btn btn-small btn-primary" href={billing.pay_url} target="_blank" rel="noopener noreferrer">
          Pagar agora
        </a>
      )}
      {!billing.read_only && (
        <button type="button" className="icon-btn" aria-label="Fechar aviso" onClick={() => setHidden(true)}>
          <i className="fa-solid fa-xmark" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/** Faixa do teste grátis: quanto falta e o atalho para os planos. Atualiza sozinha a cada minuto. */
export function TrialBanner({ shop }) {
  const [, tick] = useState(0);
  const billing = shop.billing || {};
  const until = billing.trial_ends_at || billing.current_period_end;
  const urgent = Boolean(until) && Date.parse(until) - Date.now() < 24 * 3600000;
  // Aparece inteira ao abrir; depois de 10 s vira um atalho pequeno (para não cobrir o editor).
  // No último dia ela volta inteira a cada vez que a pessoa abre a Aval.
  const [small, setSmall] = useState(() => {
    try {
      return !urgent && sessionStorage.getItem("aval:faixa-teste") === "mini";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 60000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (small) return undefined;
    const timer = setTimeout(() => {
      setSmall(true);
      try {
        sessionStorage.setItem("aval:faixa-teste", "mini");
      } catch {
        // sem armazenamento
      }
    }, 10000);
    return () => clearTimeout(timer);
  }, [small]);
  if (!until) return null;
  const owner = shop.role === "owner";
  if (small) {
    return (
      <button type="button" className={`trial-chip${urgent ? " is-urgent" : ""}`} onClick={() => setSmall(false)}>
        <i className="fa-solid fa-gift" aria-hidden="true" /> Teste: {timeLeft(until)}
      </button>
    );
  }
  return (
    <div className={`billing-banner is-trial${urgent ? " is-urgent" : ""}`} role="status">
      <i className="fa-solid fa-gift" aria-hidden="true" />
      <span>
        <strong>Teste grátis:</strong> faltam {timeLeft(until)} (até {dateTime(until)}).
        {!owner && " Avise a dona da gráfica para assinar."}
      </span>
      {owner && (
        <a className="btn btn-small btn-primary" href="#/assinar" onClick={rememberShop(shop)}>
          Ver planos
        </a>
      )}
      <button type="button" className="icon-btn" aria-label="Diminuir aviso" onClick={() => setSmall(true)}>
        <i className="fa-solid fa-minus" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Tela quando a assinatura está bloqueada (atraso além da carência, estorno ou cancelamento vencido). */
export function BillingBlocked({ shop, onRetry, onLogout }) {
  const billing = shop.billing || {};
  const owner = shop.role === "owner";
  const text =
    billing.status === "suspended"
      ? "O acesso foi suspenso por estorno ou contestação do pagamento. Fale com a gente para regularizar."
      : billing.status === "trialing"
        ? owner
          ? "Gostou? Escolha um plano e pague no Pix: a liberação é na hora e tudo o que você fez no teste continua aqui. Seus pedidos ficam guardados por 60 dias."
          : "O teste grátis da gráfica terminou. Avise a dona da conta para escolher um plano."
        : billing.status === "canceled"
        ? "A assinatura foi cancelada e o período pago terminou. Seus pedidos e arquivos continuam guardados: assine de novo para voltar a usar."
        : owner
          ? "O pagamento da assinatura está em aberto há mais de 15 dias. Pague a cobrança e o acesso volta na hora. Seus pedidos e arquivos ficam guardados por 60 dias, e os links dos seus clientes seguem funcionando."
          : "A assinatura da gráfica está com o pagamento em aberto. Avise a dona da conta para regularizar.";
  return (
    <Message
      icon={billing.status === "trialing" ? "fa-hourglass-end" : "fa-lock"}
      title={billing.status === "trialing" ? "Seu teste grátis terminou" : "Assinatura bloqueada"}
      text={text}
    >
      {owner && <PayButton billing={billing} />}
      {owner && billing.can_subscribe && (
        <a className="btn btn-primary btn-block" href="#/assinar" onClick={rememberShop(shop)}>
          {billing.status === "trialing" ? "Escolher meu plano" : "Assinar agora"}
        </a>
      )}
      <button type="button" className="btn btn-block" onClick={onRetry}>
        Já paguei, conferir de novo
      </button>
      <a
        className="btn btn-block"
        href={whatsappLink(`Olá! Sou da gráfica ${shop.name} e preciso de ajuda com a assinatura da Aval.`)}
        target="_blank"
        rel="noopener noreferrer"
      >
        <i className="fa-brands fa-whatsapp" aria-hidden="true" /> Falar com a Aval
      </a>
      <button type="button" className="btn btn-block" onClick={onLogout}>
        Sair
      </button>
    </Message>
  );
}
