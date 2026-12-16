import { useCallback, useEffect, useMemo, useState } from "react";
import PageTopbar from "./PageTopbar.jsx";
import Modal from "./Modal.jsx";
import Toast from "./Toast.jsx";
import { useToast } from "./hooks.js";
import { timeAgo } from "./notifications/api.js";
import {
  PRODUCTION_STAGES,
  fileUrl,
  formatDate,
  hasProduction,
  listOrders,
  modelLabel,
  setProduction,
  stageOf,
  versionLabel,
} from "./orders.js";

const REFRESH_MS = 30000;
const STAGE_IDS = PRODUCTION_STAGES.map((stage) => stage.id);

const plain = (text) =>
  String(text || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const today = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
};
/** Prazo: atrasado, hoje, em X dias. */
function dueInfo(due, stage) {
  if (!due) return null;
  const date = new Date(`${due}T00:00:00`);
  const days = Math.round((date - today()) / 86400000);
  if (stage === "finalizado") return { text: `Prazo ${formatDate(date.toISOString())}`, tone: "" };
  if (days < 0) return { text: `Atrasado ${-days} ${days === -1 ? "dia" : "dias"}`, tone: "late" };
  if (days === 0) return { text: "Entrega hoje", tone: "soon" };
  if (days <= 2) return { text: `Entrega em ${days} ${days === 1 ? "dia" : "dias"}`, tone: "soon" };
  return { text: `Entrega ${date.toLocaleDateString("pt-BR")}`, tone: "" };
}

function StageDialog({ order, onClose, onSave }) {
  const [form, setForm] = useState({
    stage: stageOf(order),
    due: order.production_due || "",
    owner: order.production_owner || "",
    note: "",
  });
  const [status, setStatus] = useState({ state: "idle" });
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));

  async function submit() {
    setStatus({ state: "saving" });
    try {
      await onSave(order, form);
    } catch (error) {
      setStatus({ state: "error", message: error.message });
    }
  }

  return (
    <Modal
      title={`Produção: ${order.project_name}`}
      onClose={onClose}
      onSubmit={submit}
      busy={status.state === "saving"}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={status.state === "saving"}>
            Voltar
          </button>
          <button type="submit" className="btn btn-primary" disabled={status.state === "saving"}>
            {status.state === "saving" ? <span className="spinner" aria-hidden="true" /> : <i className="fa-solid fa-check" aria-hidden="true" />}
            Salvar
          </button>
        </>
      }
    >
      <div className="field">
        <span className="field-label">Etapa</span>
        <div className="stage-picker" role="radiogroup" aria-label="Etapa">
          {PRODUCTION_STAGES.map((stage) => (
            <button
              key={stage.id}
              type="button"
              role="radio"
              aria-checked={form.stage === stage.id}
              className={`stage-option${form.stage === stage.id ? " is-active" : ""}`}
              onClick={() => set({ stage: stage.id })}
            >
              <i className={`fa-solid ${stage.icon}`} aria-hidden="true" />
              {stage.short}
            </button>
          ))}
        </div>
      </div>
      <div className="set-grid">
        <div className="field">
          <label htmlFor="prod-due">Prazo de entrega</label>
          <input id="prod-due" type="date" value={form.due} onChange={(event) => set({ due: event.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="prod-owner">Responsável</label>
          <input
            id="prod-owner"
            type="text"
            maxLength={80}
            placeholder="Quem está cuidando"
            value={form.owner}
            onChange={(event) => set({ owner: event.target.value })}
          />
        </div>
      </div>
      <div className="field">
        <label htmlFor="prod-note">Observação para o histórico (opcional)</label>
        <input
          id="prod-note"
          type="text"
          maxLength={500}
          placeholder="Ex.: tecido separado, aguardando sublimação"
          value={form.note}
          onChange={(event) => set({ note: event.target.value })}
        />
      </div>
      <p className="field-hint">
        Fica registrado no histórico do pedido, com data, hora e quem mudou. A versão em produção é sempre a aprovada pelo
        cliente ({versionLabel(order.current_version)}).
      </p>
      {status.state === "error" && (
        <p className="notice notice-error" role="alert">
          {status.message}
        </p>
      )}
    </Modal>
  );
}

/**
 * Produção: pedidos aprovados pelo cliente, da fila até a entrega.
 * Fluxo: Criação → Revisão → Aprovação (editor e link) → Preparação → Produção → Finalizado (aqui).
 */
export default function ProductionBoard({ shop, go, onLogout }) {
  const [toast, showToast] = useToast();
  const [state, setState] = useState({ status: "loading", orders: [] });
  const [search, setSearch] = useState("");
  const [owner, setOwner] = useState("");
  const [mobileStage, setMobileStage] = useState("fila");
  const [editing, setEditing] = useState(null);
  const [moving, setMoving] = useState(null); // id do pedido mudando de etapa

  const refresh = useCallback(async () => {
    try {
      const orders = await listOrders();
      setState({ status: "ready", orders: orders || [] });
    } catch (error) {
      setState((current) => ({ ...current, status: "error", message: error.message }));
    }
  }, []);

  useEffect(() => {
    refresh();
    const tick = () => document.visibilityState === "visible" && refresh();
    const timer = setInterval(tick, REFRESH_MS);
    window.addEventListener("luck:notification", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("luck:notification", tick);
    };
  }, [refresh]);

  const installed = hasProduction(state.orders);
  const approved = useMemo(() => state.orders.filter((order) => order.status === "approved"), [state.orders]);
  const owners = useMemo(
    () => [...new Set(approved.map((order) => order.production_owner).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [approved],
  );
  const visible = useMemo(() => {
    const term = plain(search.trim());
    return approved.filter(
      (order) =>
        (!term || plain(`${order.project_name} ${order.client_name} ${order.production_owner || ""}`).includes(term)) &&
        (!owner || order.production_owner === owner),
    );
  }, [approved, search, owner]);
  const columns = useMemo(
    () =>
      Object.fromEntries(
        STAGE_IDS.map((id) => [
          id,
          visible
            .filter((order) => stageOf(order) === id)
            // com prazo primeiro (o mais perto antes), depois os mais recentes
            .sort((a, b) => (a.production_due || "9999").localeCompare(b.production_due || "9999") || b.updated_at.localeCompare(a.updated_at)),
        ]),
      ),
    [visible],
  );
  const late = visible.filter((order) => {
    const info = dueInfo(order.production_due, stageOf(order));
    return info?.tone === "late";
  }).length;

  async function save(order, form) {
    const result = await setProduction(order.id, form);
    setState((current) => ({
      ...current,
      orders: current.orders.map((item) => (item.id === order.id ? { ...item, ...result } : item)),
    }));
    setEditing(null);
    if (result?.changed !== false) showToast("Produção atualizada.", "success");
  }

  async function move(order, direction) {
    const index = STAGE_IDS.indexOf(stageOf(order)) + direction;
    if (index < 0 || index >= STAGE_IDS.length || moving) return;
    setMoving(order.id);
    try {
      await save(order, {
        stage: STAGE_IDS[index],
        due: order.production_due,
        owner: order.production_owner,
      });
      setMobileStage(STAGE_IDS[index]);
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setMoving(null);
    }
  }

  return (
    <div className="app app-orders app-production">
      <PageTopbar current="production" go={go} shop={shop} onLogout={onLogout} />
      <main className="orders-main">
        <div className="orders-wrap prod-wrap">
          <div className="orders-title">
            <div>
              <h1>Produção</h1>
              <p className="muted">Pedidos aprovados pelos clientes, da fila até a entrega.</p>
            </div>
            <button type="button" className="btn" onClick={refresh}>
              <i className="fa-solid fa-rotate" aria-hidden="true" /> Atualizar
            </button>
          </div>

          <ol className="flow-steps" aria-label="Fluxo do pedido">
            <li className="is-done">Criação</li>
            <li className="is-done">Revisão</li>
            <li className="is-done">Aprovação</li>
            <li>Preparação</li>
            <li>Produção</li>
            <li>Finalização</li>
          </ol>

          {state.status === "error" && (
            <div className="notice notice-error" role="alert">
              Não foi possível carregar os pedidos: {state.message}
            </div>
          )}

          {state.status !== "loading" && !installed ? (
            <div className="empty-state">
              <i className="fa-solid fa-database" aria-hidden="true" />
              <strong>Falta atualizar o banco de dados</strong>
              <p className="muted">
                O acompanhamento da produção precisa da atualização do banco (seção 13 do supabase/setup.sql). Os seus pedidos
                continuam no Painel de Aprovações.
              </p>
            </div>
          ) : (
            <>
              <div className="orders-toolbar">
                <div className="search-field">
                  <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
                  <input
                    type="search"
                    placeholder="Pesquisar por projeto, cliente ou responsável"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </div>
                {owners.length > 0 && (
                  <label className="home-select">
                    <span className="visually-hidden">Responsável</span>
                    <select value={owner} onChange={(event) => setOwner(event.target.value)}>
                      <option value="">Todos os responsáveis</option>
                      {owners.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              {late > 0 && (
                <div className="notice notice-warn" role="status">
                  <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" /> {late}{" "}
                  {late === 1 ? "pedido está atrasado" : "pedidos estão atrasados"}.
                </div>
              )}

              <div className="segmented prod-tabs" role="tablist" aria-label="Etapa">
                {PRODUCTION_STAGES.map((stage) => (
                  <button
                    key={stage.id}
                    type="button"
                    role="tab"
                    aria-selected={mobileStage === stage.id}
                    className={mobileStage === stage.id ? "is-active" : ""}
                    onClick={() => setMobileStage(stage.id)}
                  >
                    {stage.short} <em>{columns[stage.id].length}</em>
                  </button>
                ))}
              </div>

              <div className="kanban" aria-busy={state.status === "loading"}>
                {PRODUCTION_STAGES.map((stage, stageIndex) => (
                  <section
                    key={stage.id}
                    className={`kanban-col${mobileStage === stage.id ? " is-current" : ""}`}
                    aria-labelledby={`col-${stage.id}`}
                  >
                    <header className="kanban-head">
                      <i className={`fa-solid ${stage.icon}`} aria-hidden="true" />
                      <h2 id={`col-${stage.id}`}>{stage.label}</h2>
                      <span className="kanban-count">{columns[stage.id].length}</span>
                    </header>
                    <div className="kanban-list">
                      {state.status === "loading" && <div className="prod-card skeleton" aria-hidden="true" />}
                      {state.status !== "loading" && columns[stage.id].length === 0 && (
                        <p className="kanban-empty">
                          {stage.id === "fila"
                            ? approved.length
                              ? "Nenhum pedido esperando para começar."
                              : "Quando um cliente aprovar um projeto, ele aparece aqui."
                            : "Nada nesta etapa."}
                        </p>
                      )}
                      {columns[stage.id].map((order) => {
                        const preview = order.preview ? fileUrl(order.base, order.folder, order.preview) : "";
                        const due = dueInfo(order.production_due, stage.id);
                        return (
                          <article key={order.id} className={`prod-card${moving === order.id ? " is-moving" : ""}`}>
                            <button type="button" className="prod-card-main" onClick={() => setEditing(order)}>
                              <span className="prod-thumb">
                                {preview ? <img src={preview} alt="" loading="lazy" /> : <i className="fa-solid fa-shirt" aria-hidden="true" />}
                              </span>
                              <span className="prod-info">
                                <strong>{order.project_name}</strong>
                                <span className="muted">{order.client_name}</span>
                                <span className="muted">
                                  {versionLabel(order.current_version)} aprovada · {modelLabel(order.design)}
                                </span>
                              </span>
                            </button>
                            <div className="prod-tags">
                              {due && <span className={`prod-tag prod-due-${due.tone || "ok"}`}>{due.text}</span>}
                              {order.production_owner && (
                                <span className="prod-tag">
                                  <i className="fa-solid fa-user" aria-hidden="true" /> {order.production_owner}
                                </span>
                              )}
                              <span className="prod-tag prod-tag-time" title="Última mudança">
                                {timeAgo(order.production_updated_at || order.decided_at || order.updated_at)}
                              </span>
                            </div>
                            <div className="prod-actions">
                              <button
                                type="button"
                                className="icon-btn"
                                aria-label={`Voltar para ${PRODUCTION_STAGES[stageIndex - 1]?.short || ""}`}
                                title={stageIndex ? `Voltar para ${PRODUCTION_STAGES[stageIndex - 1].short}` : undefined}
                                disabled={stageIndex === 0 || Boolean(moving)}
                                onClick={() => move(order, -1)}
                              >
                                <i className="fa-solid fa-arrow-left" aria-hidden="true" />
                              </button>
                              <button type="button" className="btn btn-ghost btn-small" onClick={() => go(`#/aprovacoes/${order.id}`)}>
                                <i className="fa-solid fa-file-lines" aria-hidden="true" /> Detalhes
                              </button>
                              {stageIndex < STAGE_IDS.length - 1 ? (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-small"
                                  disabled={Boolean(moving)}
                                  onClick={() => move(order, 1)}
                                >
                                  {PRODUCTION_STAGES[stageIndex + 1].short}
                                  <i className="fa-solid fa-arrow-right" aria-hidden="true" />
                                </button>
                              ) : (
                                <span className="prod-done">
                                  <i className="fa-solid fa-circle-check" aria-hidden="true" /> Entregue
                                </span>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            </>
          )}
        </div>
      </main>
      {editing && <StageDialog order={editing} onClose={() => setEditing(null)} onSave={save} />}
      <Toast toast={toast} />
    </div>
  );
}
