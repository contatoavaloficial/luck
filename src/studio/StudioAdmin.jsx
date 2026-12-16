import { useCallback, useEffect, useState } from "react";
import Modal from "../Modal.jsx";
import { adminAdjust, adminBeta, adminConfig, adminOverview, adminSuspend } from "./api.js";

const usd = (v) => `US$ ${Number(v || 0).toFixed(2)}`;
const brl = (v) => `R$ ${Number(v || 0).toFixed(2).replace(".", ",")}`;
const when = (iso) => (iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");
const DOLLAR = 5.6; // só para a estimativa em reais na tela

/** Painel dos sócios: empresas, saldos, custos, falhas, compras, ajustes e configuração. */
export default function StudioAdmin({ go }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState(null);
  const [filter, setFilter] = useState("");

  const load = useCallback(() => adminOverview().then((d) => { setData(d); setError(""); }, (e) => setError(e.message)), []);
  useEffect(() => {
    load();
  }, [load]);

  if (error) return <p className="studio-error">{error}</p>;
  if (!data) return <div className="studio-loading"><span className="spinner spinner-lg" aria-hidden="true" /></div>;
  const cfg = data.config;
  const shops = data.shops.filter((s) => !filter || s.name.toLowerCase().includes(filter.toLowerCase()));
  const failed = data.recent_jobs.filter((j) => j.status === "failed");

  return (
    <div className="studio-admin">
      <button type="button" className="btn btn-ghost btn-small" onClick={() => go("#/studio")}>
        <i className="fa-solid fa-arrow-left" aria-hidden="true" /> Voltar ao Studio
      </button>
      <h1>Studio · painel dos sócios</h1>
      <div className="studio-stats">
        <div className="stat-card"><span>Hoje</span><strong>{data.today.jobs}</strong><small>{data.today.done} prontas · {data.today.failed} falhas · {usd(data.today.cost_usd)} de {usd(cfg.daily_budget_usd)}</small></div>
        <div className="stat-card"><span>30 dias</span><strong>{data.month.jobs}</strong><small>{data.month.done} prontas · {data.month.failed} falhas · média {data.month.avg_seconds || 0} s</small></div>
        <div className="stat-card"><span>Custo de IA (30 dias)</span><strong>{usd(data.month.cost_usd)}</strong><small>≈ {brl(data.month.cost_usd * DOLLAR)} · {data.month.done ? usd(data.month.cost_usd / data.month.done) : "—"} por reconstrução</small></div>
        <div className="stat-card"><span>Receita de recargas</span><strong>{brl(data.revenue.total)}</strong><small>{data.revenue.count} compras · {brl(data.revenue.month)} em 30 dias</small></div>
      </div>

      <section className="studio-admin-config">
        <div className="studio-side-head">
          <h2>Regras</h2>
          <button type="button" className="btn btn-small" onClick={() => setDialog({ kind: "config" })}><i className="fa-solid fa-sliders" aria-hidden="true" /> Alterar</button>
        </div>
        <p>
          {cfg.open_to_all ? "Aberto para todas as gráficas." : "Só para gráficas liberadas (beta) e a dos sócios."} Teste: {cfg.trial_credits} créditos em {cfg.trial_days} dias.
          Franquia: {cfg.monthly_credits}/mês nos planos pagos. Recargas: {cfg.packs.map((p) => `${p.name} ${p.credits} por ${brl(p.price)}`).join(" · ")} (validade {cfg.topup_months} meses).
          Limites: {cfg.max_running_per_shop} ao mesmo tempo e {cfg.max_jobs_per_shop_day}/dia por gráfica; orçamento {usd(cfg.daily_budget_usd)}/dia; alerta acima de {usd(cfg.high_cost_usd)} por reconstrução.
        </p>
      </section>

      <section>
        <div className="studio-side-head">
          <h2>Empresas</h2>
          <input className="studio-search" placeholder="Buscar gráfica" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Buscar gráfica" />
        </div>
        <div className="studio-table-wrap">
          <table className="studio-table">
            <thead><tr><th>Gráfica</th><th>Plano</th><th>Saldo</th><th>Usos</th><th>Falhas</th><th>Custo IA</th><th>Recargas</th><th>Último uso</th><th>Ações</th></tr></thead>
            <tbody>
              {shops.map((s) => (
                <tr key={s.id} className={s.suspended ? "is-suspended" : ""}>
                  <td>{s.name}{s.suspended && <small className="studio-error"> suspensa: {s.suspended_reason}</small>}</td>
                  <td>{s.plan}</td>
                  <td title={`teste ${s.balance.trial} · mensal ${s.balance.monthly} · recarga ${s.balance.topup} · cortesia ${s.balance.promo}`}>{s.balance.total}</td>
                  <td>{s.jobs}</td>
                  <td>{s.failed}</td>
                  <td>{usd(s.cost_usd)}</td>
                  <td>{brl(s.paid)}</td>
                  <td>{when(s.last_job)}</td>
                  <td className="studio-actions">
                    <button type="button" className="btn btn-small" onClick={() => setDialog({ kind: "adjust", shop: s })}>Créditos</button>
                    {!cfg.open_to_all && (
                      <button type="button" className="btn btn-small" onClick={() => adminBeta(s.id, !s.beta).then(load, (e) => setError(e.message))}>
                        {s.beta ? "Tirar do beta" : "Liberar beta"}
                      </button>
                    )}
                    <button type="button" className={`btn btn-small${s.suspended ? "" : " btn-danger"}`} onClick={() => setDialog({ kind: "suspend", shop: s })}>{s.suspended ? "Reativar" : "Suspender"}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2>Reconstruções recentes {failed.length > 0 && <span className="badge is-error">{failed.length} com falha</span>}</h2>
        <div className="studio-table-wrap">
          <table className="studio-table">
            <thead><tr><th>Quando</th><th>Gráfica</th><th>Pessoa</th><th>Situação</th><th>Modelo</th><th>Tamanho</th><th>Tempo</th><th>Tentativas</th><th>Custo</th><th>Crédito</th></tr></thead>
            <tbody>
              {data.recent_jobs.map((j) => (
                <tr key={j.id} className={j.high_cost ? "is-warn" : ""}>
                  <td>{when(j.at)}</td>
                  <td>{j.shop}</td>
                  <td>{j.by}</td>
                  <td>{j.status}{j.error && <small> · {j.error}</small>}</td>
                  <td>{j.model || "—"}{j.mode === "photo" ? " · foto" : ""}</td>
                  <td>{j.size}</td>
                  <td>{j.seconds} s</td>
                  <td>{j.attempts}</td>
                  <td>{usd(j.cost_usd)}{j.high_cost && " ⚠"}</td>
                  <td>{{ charged: "cobrado", refunded: "devolvido", reserved: "reservado" }[j.credit]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="studio-tables">
        <section>
          <h2>Compras</h2>
          <table className="studio-table">
            <thead><tr><th>Quando</th><th>Gráfica</th><th>Pacote</th><th>Valor</th><th>Situação</th></tr></thead>
            <tbody>{data.topups.map((t, i) => <tr key={i}><td>{when(t.at)}</td><td>{t.shop}</td><td>{t.credits} créditos</td><td>{brl(t.price)}</td><td>{t.status}</td></tr>)}</tbody>
          </table>
        </section>
        <section>
          <h2>Registro de ações dos sócios</h2>
          <table className="studio-table">
            <thead><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>Gráfica</th><th>Justificativa</th></tr></thead>
            <tbody>{data.audit.map((a, i) => <tr key={i}><td>{when(a.at)}</td><td>{a.by}</td><td>{a.action}</td><td>{a.shop || "—"}</td><td>{a.reason}</td></tr>)}</tbody>
          </table>
        </section>
      </div>

      {dialog && <AdminDialog dialog={dialog} config={cfg} onClose={() => setDialog(null)} onDone={() => { setDialog(null); load(); }} />}
    </div>
  );
}

function AdminDialog({ dialog, config, onClose, onDone }) {
  const [form, setForm] = useState(() =>
    dialog.kind === "config"
      ? { ...config, packs: JSON.stringify(config.packs), reason: "" }
      : { amount: 5, days: "", reason: "" },
  );
  const [state, setState] = useState({ status: "idle" });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  async function submit() {
    setState({ status: "working" });
    try {
      if (dialog.kind === "adjust") await adminAdjust(dialog.shop.id, Number(form.amount), form.reason, form.days ? Number(form.days) : null);
      else if (dialog.kind === "suspend") await adminSuspend(dialog.shop.id, !dialog.shop.suspended, form.reason);
      else {
        let packs;
        try {
          packs = JSON.parse(form.packs);
        } catch {
          throw new Error("Pacotes: formato inválido.");
        }
        const fields = ["trial_days", "trial_credits", "monthly_credits", "topup_months", "max_running_per_shop", "max_jobs_per_shop_day", "daily_budget_usd", "est_cost_usd", "high_cost_usd", "max_attempts"];
        const patch = { open_to_all: Boolean(form.open_to_all), packs };
        fields.forEach((f) => (patch[f] = Number(form[f])));
        await adminConfig(patch, form.reason);
      }
      onDone();
    } catch (error) {
      setState({ status: "error", message: error.message });
    }
  }

  const title = dialog.kind === "adjust" ? `Créditos de ${dialog.shop.name}` : dialog.kind === "suspend" ? `${dialog.shop.suspended ? "Reativar" : "Suspender"} ${dialog.shop.name}` : "Regras do Studio";
  return (
    <Modal title={title} onClose={onClose} busy={state.status === "working"} onSubmit={submit}
      footer={<><button type="button" className="btn" onClick={onClose}>Cancelar</button><button type="submit" className="btn btn-primary" disabled={state.status === "working"}>Salvar</button></>}>
      {dialog.kind === "adjust" && (
        <>
          <p>Positivo dá créditos de cortesia; negativo corrige o saldo para baixo (tira dos que vencem primeiro). Saldo atual: {dialog.shop.balance.total}.</p>
          <div className="le-row">
            <label className="field"><span>Quantidade</span><input type="number" value={form.amount} onChange={set("amount")} /></label>
            <label className="field"><span>Validade (dias, vazio = sem)</span><input type="number" value={form.days} onChange={set("days")} /></label>
          </div>
        </>
      )}
      {dialog.kind === "config" && (
        <div className="studio-config-form">
          <label className="le-check"><input type="checkbox" checked={Boolean(form.open_to_all)} onChange={set("open_to_all")} /> Liberar o Studio para todas as gráficas</label>
          {[
            ["trial_credits", "Créditos do teste"], ["trial_days", "Dias do teste"], ["monthly_credits", "Franquia mensal"], ["topup_months", "Validade da recarga (meses)"],
            ["max_running_per_shop", "Ao mesmo tempo por gráfica"], ["max_jobs_per_shop_day", "Por gráfica por dia"], ["daily_budget_usd", "Orçamento diário (US$)"],
            ["est_cost_usd", "Custo estimado por reconstrução (US$)"], ["high_cost_usd", "Alerta de custo alto (US$)"], ["max_attempts", "Tentativas por reconstrução"],
          ].map(([k, label]) => (
            <label key={k} className="field"><span>{label}</span><input type="number" step="any" value={form[k]} onChange={set(k)} /></label>
          ))}
          <label className="field"><span>Pacotes (id, name, credits, price)</span><textarea rows={4} value={form.packs} onChange={set("packs")} /></label>
        </div>
      )}
      <label className="field"><span>Justificativa (fica registrada)</span><input value={form.reason} onChange={set("reason")} required minLength={5} data-autofocus /></label>
      {state.status === "error" && <p className="studio-error">{state.message}</p>}
    </Modal>
  );
}
