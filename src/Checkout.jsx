// Pagamento (#/pagar), depois de escolher o plano em #/assinar.
// Pix é o padrão: QR Code e "copia e cola" aqui mesmo, e a tela muda sozinha quando o Pix entra.
// Cartão e boleto abrem a fatura segura do Asaas (não passamos dados de cartão pelo nosso site).

import { useEffect, useRef, useState } from "react";
import BrandMark, { BrandTagline } from "./Brand.jsx";
import { COMPANY } from "./config.js";
import { hasSession } from "./auth.js";
import PageScroll from "./PageScroll.jsx";
import "./CSS/auth-glass.css";
import { trackOnce } from "./pixel.js";

const KEY = "aval:pagamento";
const money = (value) => Number(value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const POLL_MS = 4000;

export function saveCheckout(data) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...data, savedAt: Date.now() }));
  } catch {
    // sem armazenamento: a página de pagamento cai na fatura do Asaas
  }
}

function readCheckout() {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) || "null");
  } catch {
    return null;
  }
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

function Paid({ checkout }) {
  const loggedIn = hasSession();
  const paidId = checkout?.payment?.id;
  useEffect(() => {
    if (!paidId) return;
    const value = Number(checkout?.payment?.value) || 0;
    const data = { value, currency: "BRL", content_name: checkout?.payment?.plan || "assinatura" };
    trackOnce("Purchase", data, paidId);
    trackOnce("Subscribe", data, paidId);
  }, [paidId]); // eslint-disable-line react-hooks/exhaustive-deps
  const existing = checkout?.payment?.existingShop;
  return (
    <main className="login">
      <PageScroll />
      <div className="login-card checkout-done">
        <Brand />
        <i className="fa-solid fa-circle-check login-icon welcome-icon" aria-hidden="true" />
        <h1>Pagamento confirmado!</h1>
        {existing || loggedIn ? (
          <p className="muted">
            Sua assinatura do plano <strong>{checkout?.payment?.plan}</strong> está ativa. Tudo o que você fez no teste continua na
            conta.
          </p>
        ) : (
          <p className="muted">
            Mandamos para <strong>{checkout?.email}</strong> um <strong>código de acesso</strong>. Use para entrar: não precisa criar
            senha.
          </p>
        )}
        <a
          className="btn btn-primary btn-block"
          href="#/entrar"
          onClick={() => {
            try {
              sessionStorage.removeItem(KEY);
            } catch {
              // nada
            }
          }}
        >
          {existing || loggedIn ? "Abrir a Aval" : "Entrar com o código"}
        </a>
        <p className="muted small">O recibo também chega no seu e-mail.</p>
      </div>
    </main>
  );
}

export function CheckoutPage() {
  const [checkout, setCheckout] = useState(readCheckout);
  const [method, setMethod] = useState(() => (readCheckout()?.pix ? "pix" : "card"));
  const [status, setStatus] = useState("pending");
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef(0);
  const payment = checkout?.payment;
  const pix = checkout?.pix;

  useEffect(() => {
    if (payment?.id) trackOnce("InitiateCheckout", { value: Number(payment.value) || 0, currency: "BRL", content_name: payment.plan || "assinatura" }, payment.id);
  }, [payment?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Recarregou a página e o QR Code não veio junto: pede de novo.
  useEffect(() => {
    if (!payment || pix) return;
    fetch(`/api/pagamento?id=${encodeURIComponent(payment.id)}&t=${encodeURIComponent(payment.token)}&pix=1`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (data?.status === "paid") setStatus("paid");
        if (data?.pix) {
          setCheckout((current) => ({ ...current, pix: data.pix }));
          setMethod("pix");
        }
      })
      .catch(() => {});
  }, [payment, pix]);

  // Confere o pagamento a cada poucos segundos enquanto a tela está aberta.
  useEffect(() => {
    if (!payment || status === "paid") return undefined;
    let stop = false;
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch(`/api/pagamento?id=${encodeURIComponent(payment.id)}&t=${encodeURIComponent(payment.token)}`);
        const data = await response.json();
        if (!stop && data.status) setStatus(data.status);
      } catch {
        // sem conexão: tenta na próxima
      }
    };
    const timer = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      stop = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [payment, status]);

  useEffect(() => () => clearTimeout(copyTimer.current), []);

  if (!checkout?.payUrl) {
    return (
      <main className="login">
        <PageScroll />
        <div className="login-card">
          <Brand />
          <h1>Nenhum pagamento aberto</h1>
          <p className="muted">Escolha um plano para gerar o pagamento.</p>
          <a className="btn btn-primary btn-block" href="#/assinar">
            Ver os planos
          </a>
        </div>
      </main>
    );
  }
  if (status === "paid") return <Paid checkout={checkout} />;

  async function copy() {
    try {
      // alguns navegadores deixam a permissão "pendurada": depois de 1 s usa o jeito antigo
      await Promise.race([
        navigator.clipboard.writeText(pix.payload),
        new Promise((_, reject) => setTimeout(() => reject(new Error("demorou")), 1000)),
      ]);
    } catch {
      const area = document.createElement("textarea");
      area.value = pix.payload;
      document.body.append(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    setCopied(true);
    clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(false), 2500);
  }

  const yearly = payment?.cycle === "yearly";
  return (
    <main className="login checkout">
      <PageScroll />
      <div className="login-card checkout-card">
        <Brand />
        <div className="checkout-summary">
          <span className="muted small">Plano {payment?.plan} · {yearly ? "anual" : "mensal"}</span>
          <strong className="checkout-value">{money(payment?.value)}</strong>
          <span className="muted small">
            {payment?.startsOn
              ? `Seus dias pagos vão até ${new Date(`${payment.startsOn}T12:00:00`).toLocaleDateString("pt-BR")}: esta cobrança vence nesse dia (pode pagar antes) e vale ${yearly ? "1 ano" : "1 mês"} a partir dela`
              : `${yearly ? "Vale 1 ano" : "Vale 1 mês"} a partir de hoje · renova ${yearly ? "todo ano" : "todo mês"} · cancele quando quiser`}
          </span>
        </div>

        <div className="segmented pay-methods" role="tablist" aria-label="Forma de pagamento">
          {[
            ["pix", "fa-brands fa-pix", "Pix"],
            ["card", "fa-solid fa-credit-card", "Cartão"],
            ["boleto", "fa-solid fa-barcode", "Boleto"],
          ].map(([id, icon, label]) => (
            <button key={id} type="button" role="tab" aria-selected={method === id} className={method === id ? "is-active" : ""} onClick={() => setMethod(id)}>
              <i className={icon} aria-hidden="true" /> {label}
            </button>
          ))}
        </div>

        {method === "pix" && pix && (
          <section className="pix-box" aria-label="Pagar com Pix">
            <p className="pix-tag">
              <i className="fa-solid fa-bolt" aria-hidden="true" /> Aprovação na hora
            </p>
            <img className="pix-qr" src={pix.image} alt="QR Code do Pix" width="220" height="220" />
            <button type="button" className={`btn btn-primary btn-block${copied ? " is-copied" : ""}`} onClick={copy}>
              <i className={`fa-solid ${copied ? "fa-check" : "fa-copy"}`} aria-hidden="true" /> {copied ? "Código copiado!" : "Copiar código Pix"}
            </button>
            <ol className="pix-steps small">
              <li>Abra o app do seu banco e entre em <strong>Pix</strong>.</li>
              <li>
                Escolha <strong>Pix copia e cola</strong> (cole o código) ou <strong>Ler QR Code</strong>.
              </li>
              <li>Confira o valor de {money(payment?.value)} e confirme.</li>
            </ol>
            <p className="pix-wait" role="status">
              <span className="spinner" aria-hidden="true" /> Aguardando o pagamento. Esta tela muda sozinha quando o Pix cair.
            </p>
          </section>
        )}
        {method === "pix" && !pix && (
          <p className="notice">
            <i className="fa-solid fa-circle-info" aria-hidden="true" />
            <span>O Pix está indisponível neste momento. Use cartão ou boleto, ou tente de novo em alguns minutos.</span>
          </p>
        )}
        {method === "card" && (
          <section className="pay-other">
            <p className="muted">
              Crédito ou débito, na página segura do Asaas, nosso parceiro de pagamentos. A liberação é na hora.
            </p>
            <a className="btn btn-primary btn-block" href={checkout.payUrl}>
              <i className="fa-solid fa-credit-card" aria-hidden="true" /> Pagar com cartão
            </a>
          </section>
        )}
        {method === "boleto" && (
          <section className="pay-other">
            <p className="muted">
              O boleto leva até 2 dias úteis para compensar. O acesso é liberado assim que o banco confirmar.
            </p>
            <a className="btn btn-primary btn-block" href={checkout.payUrl}>
              <i className="fa-solid fa-barcode" aria-hidden="true" /> Gerar boleto
            </a>
          </section>
        )}

        <p className="muted small">
          <i className="fa-solid fa-lock" aria-hidden="true" /> Pagamento processado pelo Asaas. Não guardamos dados de cartão.
          Dúvidas?{" "}
          <a href={`https://wa.me/${COMPANY.whatsapp}`} target="_blank" rel="noopener noreferrer">
            Fale com a gente
          </a>
          .
        </p>
        <p className="muted login-foot">
          <a href="#/assinar">Trocar de plano</a>
        </p>
      </div>
    </main>
  );
}
