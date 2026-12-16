import { useEffect, useState } from "react";
import Modal from "../Modal.jsx";
import { api, studioOverview, studioUsage } from "./api.js";

const money = (v) => `R$ ${Number(v || 0).toFixed(2).replace(".", ",")}`;
const day = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "");
const when = (iso) => (iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");

const MOVE = { grant: "Entrada", reserve: "Reservado", charge: "Cobrado", refund: "Devolvido", adjust: "Ajuste" };
const LOT = { trial: "Teste grátis", monthly: "Franquia mensal", topup: "Recarga", promo: "Cortesia" };

/** Compra de recarga: escolhe o pacote, paga por Pix (ou cartão/boleto na página do Asaas). */
export function TopupDialog({ overview, onClose, onPaid }) {
  const [step, setStep] = useState({ name: "choose" });
  const [form, setForm] = useState({ name: "", document: "" });
  const packs = overview.packs || [];

  async function buy(pack, extra = {}) {
    setStep({ name: "working", pack });
    try {
      const data = await api({ action: "topup", pack: pack.id, ...extra });
      setStep({ name: "pay", pack, data });
    } catch (error) {
      if (error.need === "document") setStep({ name: "document", pack, message: "" });
      else setStep({ name: "choose", message: error.message });
    }
  }

  // Confere o pagamento e, depois, se os créditos já entraram (o Asaas avisa o servidor).
  useEffect(() => {
    if (step.name !== "pay" && step.name !== "paid") return undefined;
    let active = true;
    const start = overview.balance?.total || 0;
    const timer = setInterval(async () => {
      try {
        if (step.name === "pay") {
          const res = await fetch(`/api/pagamento?id=${encodeURIComponent(step.data.payment)}&t=${encodeURIComponent(step.data.token)}`);
          const body = await res.json();
          if (active && body.status === "paid") setStep((s) => ({ ...s, name: "paid" }));
        } else {
          const fresh = await studioOverview();
          if (active && (fresh.balance?.total || 0) > start) onPaid();
        }
      } catch {
        // tenta de novo no próximo ciclo
      }
    }, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [step.name, step.data, overview.balance, onPaid]);

  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      setStep((s) => ({ ...s, copied: true }));
    } catch {
      // seleção manual
    }
  };

  return (
    <Modal title="Comprar créditos do AI Design Studio" onClose={onClose} busy={step.name === "working"}>
      {step.name === "choose" || step.name === "working" ? (
        <div className="studio-packs">
          {packs.map((pack) => (
            <button key={pack.id} type="button" className="studio-pack" disabled={step.name === "working"} onClick={() => buy(pack)}>
              <strong>{pack.name}</strong>
              <span className="studio-pack-credits">{pack.credits} créditos</span>
              <span className="studio-pack-price">{money(pack.price)}</span>
              <small>{money(pack.price / pack.credits)} por reconstrução</small>
              {step.name === "working" && step.pack?.id === pack.id && <span className="spinner" aria-hidden="true" />}
            </button>
          ))}
          <p className="studio-hint">
            Os créditos da recarga são da gráfica (toda a equipe usa), ficam num saldo separado da franquia mensal e valem por{" "}
            {overview.topup_months || 12} meses a partir da compra. Entram assim que o pagamento é confirmado.
          </p>
          {step.message && <p className="studio-error">{step.message}</p>}
        </div>
      ) : step.name === "document" ? (
        <form
          className="studio-form"
          onSubmit={(event) => {
            event.preventDefault();
            buy(step.pack, form);
          }}
        >
          <p>Para emitir a cobrança, informe o nome e o CPF ou CNPJ de quem paga (só na primeira compra).</p>
          <label className="field">
            <span>Nome ou razão social</span>
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required minLength={3} autoComplete="name" />
          </label>
          <label className="field">
            <span>CPF ou CNPJ</span>
            <input value={form.document} onChange={(e) => setForm({ ...form, document: e.target.value })} required inputMode="numeric" />
          </label>
          <button type="submit" className="btn btn-primary">Gerar cobrança de {money(step.pack.price)}</button>
        </form>
      ) : (
        <div className="studio-pay">
          {step.name === "paid" ? (
            <p className="studio-ok">
              <span className="spinner" aria-hidden="true" /> Pagamento confirmado. Liberando os créditos…
            </p>
          ) : (
            <>
              <p>
                <strong>{step.pack.name}</strong>: {step.data.credits} créditos por {money(step.data.price)}.
              </p>
              {step.data.pix ? (
                <>
                  <img className="studio-pix" src={step.data.pix.image} alt="QR Code do Pix" />
                  <button type="button" className="btn btn-primary" onClick={() => copy(step.data.pix.payload)}>
                    <i className="fa-regular fa-copy" aria-hidden="true" /> {step.copied ? "Copiado!" : "Copiar Pix copia e cola"}
                  </button>
                </>
              ) : (
                <p className="studio-note">O Pix não está disponível agora. Pague por cartão ou boleto.</p>
              )}
              {step.data.invoiceUrl && (
                <a className="btn btn-ghost" href={step.data.invoiceUrl} target="_blank" rel="noreferrer">
                  Pagar com cartão ou boleto
                </a>
              )}
              <p className="studio-hint">
                <span className="spinner" aria-hidden="true" /> Aguardando o pagamento. Pode fechar esta janela: os créditos entram sozinhos.
              </p>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

/** Créditos, consumo por pessoa, movimentações e compras. */
export function CreditsView({ overview, go, onBuy }) {
  const [usage, setUsage] = useState(null);
  const [error, setError] = useState("");
  const owner = overview.role === "owner";
  useEffect(() => {
    if (!owner) return;
    studioUsage().then(setUsage, (e) => setError(e.message));
  }, [owner]);
  const b = overview.balance || {};
  const used = usage ? usage.by_user.reduce((sum, u) => sum + Number(u.used || 0), 0) : null;
  const t = overview.trial || {};

  return (
    <div className="studio-credits-page">
      <button type="button" className="btn btn-ghost btn-small" onClick={() => go("#/studio")}>
        <i className="fa-solid fa-arrow-left" aria-hidden="true" /> Voltar ao Studio
      </button>
      <h1>Créditos do AI Design Studio</h1>
      <div className="studio-stats">
        <div className="stat-card"><span>Disponíveis</span><strong>{b.total || 0}</strong></div>
        <div className="stat-card"><span>Franquia mensal</span><strong>{b.monthly || 0}</strong><small>{overview.monthly?.eligible ? (b.monthly_expires_at ? `renova em ${day(b.monthly_expires_at)}` : "") : "Incluída nos planos pagos"}</small></div>
        <div className="stat-card"><span>Recargas</span><strong>{b.topup || 0}</strong><small>{b.topup_next_expiry ? `próximo vencimento ${day(b.topup_next_expiry)}` : "não expiram com a renovação mensal"}</small></div>
        {(b.trial > 0 || t.active) && <div className="stat-card"><span>Teste grátis</span><strong>{b.trial || 0}</strong><small>até {when(t.ends_at)}</small></div>}
        {b.promo > 0 && <div className="stat-card"><span>Cortesia</span><strong>{b.promo}</strong></div>}
        {used !== null && <div className="stat-card"><span>Usados (total)</span><strong>{used}</strong></div>}
      </div>
      <p className="studio-hint">
        Cada reconstrução completa usa 1 crédito. Edições, prévias e mudanças de texto não usam. Se a IA falhar, o crédito volta. O gasto sai
        primeiro do saldo que vence antes. A franquia mensal não acumula: o que sobrar vence no fim do ciclo.
      </p>
      {owner ? (
        <button type="button" className="btn btn-primary" onClick={onBuy}>
          <i className="fa-solid fa-bolt" aria-hidden="true" /> Comprar recarga
        </button>
      ) : (
        <p className="studio-hint">Só a dona da conta compra recargas e vê o consumo por pessoa.</p>
      )}
      {error && <p className="studio-error">{error}</p>}
      {usage && (
        <div className="studio-tables">
          <section>
            <h2>Consumo por pessoa</h2>
            <table className="studio-table">
              <thead><tr><th>Pessoa</th><th>Créditos usados</th><th>Último uso</th></tr></thead>
              <tbody>
                {usage.by_user.map((u) => <tr key={u.email}><td>{u.email}</td><td>{u.used}</td><td>{when(u.last)}</td></tr>)}
                {!usage.by_user.length && <tr><td colSpan={3}>Ninguém usou ainda.</td></tr>}
              </tbody>
            </table>
          </section>
          <section>
            <h2>Compras</h2>
            <table className="studio-table">
              <thead><tr><th>Data</th><th>Pacote</th><th>Valor</th><th>Situação</th></tr></thead>
              <tbody>
                {usage.topups.map((t2) => (
                  <tr key={t2.id}>
                    <td>{when(t2.created_at)}</td>
                    <td>{t2.credits} créditos</td>
                    <td>{money(t2.price)}</td>
                    <td>
                      {t2.status === "paid" ? `Pago em ${day(t2.paid_at)}` : t2.status === "pending" ? "Aguardando pagamento" : "Cancelado"}
                      {t2.invoice_url && (
                        <>
                          {" · "}
                          <a href={t2.invoice_url} target="_blank" rel="noreferrer">{t2.status === "paid" ? "comprovante" : "pagar"}</a>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
                {!usage.topups.length && <tr><td colSpan={4}>Nenhuma compra ainda.</td></tr>}
              </tbody>
            </table>
          </section>
          <section>
            <h2>Movimentações</h2>
            <table className="studio-table">
              <thead><tr><th>Data</th><th>Tipo</th><th>Saldo</th><th>Quantidade</th><th>Motivo</th></tr></thead>
              <tbody>
                {usage.moves.map((m, i) => (
                  <tr key={i}>
                    <td>{when(m.at)}</td>
                    <td>{MOVE[m.kind] || m.kind}</td>
                    <td>{LOT[m.lot] || ""}</td>
                    <td>{m.amount > 0 ? `+${m.amount}` : m.amount}</td>
                    <td>{m.job ? <a href={`#/studio/${m.job}`}>{m.reason}</a> : m.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}
    </div>
  );
}
