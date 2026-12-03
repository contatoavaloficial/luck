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
            <dd>{date(billing.current_period_end)}</dd>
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
        <a className="btn btn-primary btn-block" href="#/assinar">
          Assinar agora e manter tudo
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

/** Tela quando a assinatura está bloqueada (atraso além da carência, estorno ou cancelamento vencido). */
export function BillingBlocked({ shop, onRetry, onLogout }) {
  const billing = shop.billing || {};
  const owner = shop.role === "owner";
  const text =
    billing.status === "suspended"
      ? "O acesso foi suspenso por estorno ou contestação do pagamento. Fale com a gente para regularizar."
      : billing.status === "trialing"
        ? "Seu teste grátis terminou. Assine para continuar: tudo o que você fez no teste continua na conta."
        : billing.status === "canceled"
        ? "A assinatura foi cancelada e o período pago terminou. Seus pedidos e arquivos continuam guardados: assine de novo para voltar a usar."
        : owner
          ? "O pagamento da assinatura está em aberto há mais de 15 dias. Pague a cobrança e o acesso volta na hora. Seus pedidos e arquivos ficam guardados por 60 dias, e os links dos seus clientes seguem funcionando."
          : "A assinatura da gráfica está com o pagamento em aberto. Avise a dona da conta para regularizar.";
  return (
    <Message icon="fa-lock" title="Assinatura bloqueada" text={text}>
      {owner && <PayButton billing={billing} />}
      {owner && billing.can_subscribe && (
        <a className="btn btn-primary btn-block" href="#/assinar">
          Assinar agora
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
