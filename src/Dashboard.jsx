import { useCallback, useEffect, useMemo, useState } from "react";
import ShowcaseOnboarding from "./vitrine/ShowcaseOnboarding.jsx";
import PageTopbar from "./PageTopbar.jsx";
import StatusBadge from "./StatusBadge.jsx";
import { PRODUCTION_STAGES, STATUS, fileUrl, hasProduction, listOrders, modelLabel, stageOf, versionLabel } from "./orders.js";
import { describe, listNotifications, timeAgo } from "./notifications/api.js";

const REFRESH_MS = 60000;
const PERIODS = [
  { id: "7", label: "7 dias" },
  { id: "30", label: "30 dias" },
  { id: "90", label: "90 dias" },
  { id: "all", label: "Tudo" },
];
const NO_FILTERS = { period: "30", client: "", status: "all", owner: "" };

const orders0 = (list) => list || [];

function greeting(now = new Date()) {
  const hour = now.getHours();
  if (hour < 5) return "Boa noite";
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

/** "3,5 h", "2 dias" */
function duration(hours) {
  if (hours == null || Number.isNaN(hours)) return "—";
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 48) return `${hours.toFixed(hours < 10 ? 1 : 0).replace(".", ",")} h`;
  return `${Math.round(hours / 24)} dias`;
}

function Kpi({ icon, label, value, hint, tone = "", onClick }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag type={onClick ? "button" : undefined} className={`kpi${tone ? ` kpi-${tone}` : ""}`} onClick={onClick}>
      <span className="kpi-label">
        <i className={`fa-solid ${icon}`} aria-hidden="true" />
        {label}
      </span>
      <strong className="kpi-value">{value}</strong>
      {hint && <span className="kpi-hint">{hint}</span>}
    </Tag>
  );
}

/**
 * Início: resumo da operação da gráfica a partir dos pedidos reais (lista de pedidos do banco)
 * e das respostas dos clientes (notificações). Nada aqui é inventado: sem pedidos, mostra o vazio.
 */
export default function Dashboard({ shop, go, onLogout }) {
  const [state, setState] = useState({ status: "loading", orders: [] });
  const [activity, setActivity] = useState({ status: "loading", items: [] });
  const [filters, setFilters] = useState(NO_FILTERS);
  const set = (patch) => setFilters((current) => ({ ...current, ...patch }));

  const refresh = useCallback(async (quiet = false) => {
    if (!quiet) setState((current) => ({ ...current, status: current.orders.length ? "refreshing" : "loading" }));
    try {
      const all = orders0(await listOrders());
      // Modelos só da vitrine não são pedidos de cliente: ficam fora dos números de aprovação.
      setState({ status: "ready", orders: all.filter((order) => !order.showcase), any: all.length > 0 });
    } catch (error) {
      setState((current) => ({ ...current, status: "error", message: error.message }));
    }
    try {
      const page = await listNotifications(null, 8);
      setActivity({ status: "ready", items: page?.items || [] });
    } catch {
      setActivity({ status: "error", items: [] });
    }
  }, []);

  useEffect(() => {
    refresh();
    const tick = () => document.visibilityState === "visible" && refresh(true);
    const timer = setInterval(tick, REFRESH_MS);
    window.addEventListener("luck:notification", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("luck:notification", tick);
    };
  }, [refresh]);

  const orders = state.orders;
  const production = hasProduction(orders);
  const clients = useMemo(
    () => [...new Set(orders.map((order) => order.client_name).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [orders],
  );
  const owners = useMemo(
    () => [...new Set(orders.map((order) => order.created_by_email).filter(Boolean))].sort(),
    [orders],
  );

  const visible = useMemo(() => {
    const since = filters.period === "all" ? null : Date.now() - Number(filters.period) * 86400000;
    return orders.filter((order) => {
      if (since && new Date(order.updated_at).getTime() < since) return false;
      if (filters.client && order.client_name !== filters.client) return false;
      if (filters.status !== "all" && order.status !== filters.status) return false;
      if (filters.owner && order.created_by_email !== filters.owner) return false;
      return true;
    });
  }, [orders, filters]);

  const stats = useMemo(() => {
    const by = (status) => visible.filter((order) => order.status === status).length;
    const approved = visible.filter((order) => order.status === "approved");
    const decided = approved.length + by("changes_requested");
    const approvalHours = approved
      .filter((order) => order.decided_at)
      .map((order) => (new Date(order.decided_at) - new Date(order.created_at)) / 3600000)
      .filter((hours) => hours >= 0);
    const active = visible.filter((order) => order.status !== "cancelled");
    return {
      total: visible.length,
      running: by("pending") + by("changes_requested"),
      pending: by("pending"),
      changes: by("changes_requested"),
      approved: approved.length,
      producing: approved.filter((order) => ["preparacao", "producao"].includes(stageOf(order))).length,
      queue: approved.filter((order) => stageOf(order) === "fila").length,
      finished: approved.filter((order) => stageOf(order) === "finalizado").length,
      approvalRate: decided ? Math.round((approved.length / decided) * 100) : null,
      approvalTime: approvalHours.length ? approvalHours.reduce((a, b) => a + b, 0) / approvalHours.length : null,
      versions: active.length ? active.reduce((sum, order) => sum + (order.versions || 1), 0) / active.length : null,
      firstTry: approved.length ? Math.round((approved.filter((order) => order.current_version === 1).length / approved.length) * 100) : null,
    };
  }, [visible]);

  const recent = visible.slice(0, 8);
  const filtering = filters.client || filters.status !== "all" || filters.owner || filters.period !== NO_FILTERS.period;

  return (
    <div className="app app-orders app-home">
      <PageTopbar current="home" go={go} shop={shop} onLogout={onLogout} />
      <main className="orders-main">
        <div className="orders-wrap home-wrap">
          <section className="home-hero">
            <div>
              <p className="eyebrow">Visão geral</p>
              <h1>
                {greeting()}, <span className="home-name">{shop.name}</span>
              </h1>
              <p className="muted">Resumo da operação: projetos, aprovações dos clientes e produção.</p>
            </div>
            <div className="home-actions">
              <button type="button" className="btn btn-primary" onClick={() => go("#/")}>
                <i className="fa-solid fa-plus" aria-hidden="true" /> Criar projeto
              </button>
              <button type="button" className="btn" onClick={() => go("#/aprovacoes")}>
                <i className="fa-solid fa-clipboard-check" aria-hidden="true" /> Aprovações
              </button>
              <button type="button" className="btn" onClick={() => go("#/producao")}>
                <i className="fa-solid fa-industry" aria-hidden="true" /> Produção
              </button>
            </div>
          </section>

          {state.status !== "loading" && state.status !== "error" && (
            <ShowcaseOnboarding shop={shop} hasProjects={Boolean(state.any)} go={go} />
          )}

          <div className="home-filters" role="group" aria-label="Filtros do resumo">
            <div className="segmented home-period" role="tablist" aria-label="Período">
              {PERIODS.map((period) => (
                <button
                  key={period.id}
                  type="button"
                  role="tab"
                  aria-selected={filters.period === period.id}
                  className={filters.period === period.id ? "is-active" : ""}
                  onClick={() => set({ period: period.id })}
                >
                  {period.label}
                </button>
              ))}
            </div>
            <label className="home-select">
              <span className="visually-hidden">Cliente</span>
              <select value={filters.client} onChange={(event) => set({ client: event.target.value })}>
                <option value="">Todos os clientes</option>
                {clients.map((client) => (
                  <option key={client} value={client}>
                    {client}
                  </option>
                ))}
              </select>
            </label>
            <label className="home-select">
              <span className="visually-hidden">Situação</span>
              <select value={filters.status} onChange={(event) => set({ status: event.target.value })}>
                <option value="all">Todas as situações</option>
                {Object.entries(STATUS).map(([id, info]) => (
                  <option key={id} value={id}>
                    {info.plural}
                  </option>
                ))}
              </select>
            </label>
            {owners.length > 1 && (
              <label className="home-select">
                <span className="visually-hidden">Responsável</span>
                <select value={filters.owner} onChange={(event) => set({ owner: event.target.value })}>
                  <option value="">Toda a equipe</option>
                  {owners.map((owner) => (
                    <option key={owner} value={owner}>
                      {owner}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {filtering && (
              <button type="button" className="btn btn-ghost btn-small" onClick={() => setFilters(NO_FILTERS)}>
                Limpar filtros
              </button>
            )}
          </div>

          {state.status === "error" && (
            <div className="notice notice-error" role="alert">
              Não foi possível carregar os projetos: {state.message}{" "}
              <button type="button" className="btn btn-small" onClick={() => refresh()}>
                Tentar de novo
              </button>
            </div>
          )}

          <div className={`kpi-grid${state.status === "loading" ? " is-loading" : ""}`} aria-busy={state.status === "loading"}>
            <Kpi icon="fa-layer-group" label="Projetos" value={stats.total} hint="no período" onClick={() => go("#/aprovacoes")} />
            <Kpi icon="fa-arrows-spin" label="Em andamento" value={stats.running} hint="aguardando ou em alteração" />
            <Kpi icon="fa-clock" label="Aguardando aprovação" value={stats.pending} tone="warn" onClick={() => go("#/aprovacoes")} />
            <Kpi icon="fa-pen-to-square" label="Alterações pedidas" value={stats.changes} tone="alert" onClick={() => go("#/aprovacoes")} />
            <Kpi icon="fa-circle-check" label="Aprovados" value={stats.approved} tone="ok" />
            {production && (
              <Kpi
                icon="fa-industry"
                label="Em produção"
                value={stats.producing}
                hint={`${stats.queue} na fila · ${stats.finished} finalizados`}
                tone="accent"
                onClick={() => go("#/producao")}
              />
            )}
          </div>

          <div className="home-grid">
            <section className="home-card home-recent" aria-labelledby="home-recent-title">
              <header className="home-card-head">
                <h2 id="home-recent-title">Projetos recentes</h2>
                <button type="button" className="btn btn-ghost btn-small" onClick={() => go("#/aprovacoes")}>
                  Ver todos <i className="fa-solid fa-arrow-right" aria-hidden="true" />
                </button>
              </header>
              {state.status === "loading" ? (
                <div className="project-grid">
                  {[0, 1, 2, 3].map((index) => (
                    <div key={index} className="project-card skeleton" aria-hidden="true" />
                  ))}
                </div>
              ) : recent.length === 0 ? (
                <div className="empty-state">
                  <i className="fa-solid fa-shirt" aria-hidden="true" />
                  <strong>{orders.length ? "Nenhum projeto com esses filtros" : "Nenhum projeto ainda"}</strong>
                  <p className="muted">
                    {orders.length
                      ? "Mude o período ou limpe os filtros."
                      : "Monte a primeira camisa no editor 3D e envie para o cliente aprovar."}
                  </p>
                  {!orders.length && (
                    <button type="button" className="btn btn-primary" onClick={() => go("#/")}>
                      <i className="fa-solid fa-shirt" aria-hidden="true" /> Abrir o editor
                    </button>
                  )}
                </div>
              ) : (
                <div className="project-grid">
                  {recent.map((order) => {
                    const preview = order.preview ? fileUrl(order.base, order.folder, order.preview) : "";
                    return (
                      <button key={order.id} type="button" className="project-card" onClick={() => go(`#/aprovacoes/${order.id}`)}>
                        <span className="project-thumb">
                          {preview ? <img src={preview} alt="" loading="lazy" /> : <i className="fa-solid fa-shirt" aria-hidden="true" />}
                        </span>
                        <span className="project-info">
                          <strong>{order.project_name}</strong>
                          <span className="muted">
                            {order.client_name} · {versionLabel(order.current_version)}
                          </span>
                          <span className="project-meta">
                            <StatusBadge status={order.internal_stage || order.status} />
                            <span className="muted">{timeAgo(order.updated_at)}</span>
                          </span>
                          <span className="muted project-model">{modelLabel(order.design)}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            <div className="home-side">
              <section className="home-card" aria-labelledby="home-activity-title">
                <header className="home-card-head">
                  <h2 id="home-activity-title">Atividades recentes</h2>
                </header>
                {activity.status === "loading" ? (
                  <p className="muted">Carregando…</p>
                ) : activity.items.length === 0 ? (
                  <p className="muted">As respostas dos clientes (aprovações e pedidos de alteração) aparecem aqui.</p>
                ) : (
                  <ul className="activity-list">
                    {activity.items.map((item) => {
                      const text = describe(item);
                      return (
                        <li key={item.id}>
                          <button type="button" onClick={() => item.order_id && go(`#/aprovacoes/${item.order_id}`)}>
                            <i
                              className={`fa-solid ${item.kind === "approved" ? "fa-circle-check is-ok" : "fa-pen-to-square is-alert"}`}
                              aria-hidden="true"
                            />
                            <span>
                              <strong>{text.title}</strong>
                              <span className="muted">{timeAgo(item.created_at)}</span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section className="home-card" aria-labelledby="home-prod-title">
                <header className="home-card-head">
                  <h2 id="home-prod-title">Produtividade</h2>
                  <span className="muted">no período</span>
                </header>
                <dl className="metric-list">
                  <div>
                    <dt>Taxa de aprovação</dt>
                    <dd>{stats.approvalRate == null ? "—" : `${stats.approvalRate}%`}</dd>
                  </div>
                  <div>
                    <dt>Aprovados de primeira</dt>
                    <dd>{stats.firstTry == null ? "—" : `${stats.firstTry}%`}</dd>
                  </div>
                  <div>
                    <dt>Tempo médio até aprovar</dt>
                    <dd>{duration(stats.approvalTime)}</dd>
                  </div>
                  <div>
                    <dt>Versões por projeto</dt>
                    <dd>{stats.versions == null ? "—" : stats.versions.toFixed(1).replace(".", ",")}</dd>
                  </div>
                </dl>
              </section>

              {production && (
                <section className="home-card" aria-labelledby="home-flow-title">
                  <header className="home-card-head">
                    <h2 id="home-flow-title">Produção</h2>
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => go("#/producao")}>
                      Abrir <i className="fa-solid fa-arrow-right" aria-hidden="true" />
                    </button>
                  </header>
                  <ol className="flow-mini">
                    {PRODUCTION_STAGES.map((stage) => {
                      const count = visible.filter((order) => order.status === "approved" && stageOf(order) === stage.id).length;
                      return (
                        <li key={stage.id} className={count ? "has-items" : ""}>
                          <i className={`fa-solid ${stage.icon}`} aria-hidden="true" />
                          <span>{stage.short}</span>
                          <strong>{count}</strong>
                        </li>
                      );
                    })}
                  </ol>
                </section>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

