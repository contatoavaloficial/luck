import { useCallback, useEffect, useMemo, useState } from "react";
import BrandMark from "./Brand.jsx";
import AdminNav from "./AdminNav.jsx";
import OrderDetail from "./OrderDetail.jsx";
import StatusBadge from "./StatusBadge.jsx";
import Toast from "./Toast.jsx";
import { useToast } from "./hooks.js";
import { COMPANY } from "./config.js";
import {
  STATUS,
  STATUS_ORDER,
  fileUrl,
  formatDate,
  formatDateTime,
  listOrders,
  modelLabel,
  retryCleanups,
  versionLabel,
} from "./orders.js";

const REFRESH_MS = 30000; // o painel se atualiza sozinho para as respostas dos clientes aparecerem
const NO_FILTERS = { search: "", status: "all", client: "", project: "", from: "", to: "" };

/** Compara textos sem ligar para acentos e maiúsculas. */
const plain = (text) =>
  String(text || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

function StatCard({ id, label, icon, count, active, onSelect }) {
  return (
    <button
      type="button"
      className={`stat-card stat-${id}${active ? " is-active" : ""}`}
      aria-pressed={active}
      onClick={() => onSelect(id)}
    >
      <span>
        <i className={`fa-solid ${icon}`} aria-hidden="true" />
        {label}
      </span>
      <strong>{count}</strong>
    </button>
  );
}

function OrderList({ shopOrders, filters, setFilters, state, updatedAt, refresh, go }) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const set = (patch) => setFilters((current) => ({ ...current, ...patch }));

  const counts = useMemo(() => {
    const result = { all: shopOrders.length };
    STATUS_ORDER.forEach((status) => {
      result[status] = shopOrders.filter((order) => order.status === status).length;
    });
    return result;
  }, [shopOrders]);

  const visible = useMemo(() => {
    const search = plain(filters.search.trim());
    const client = plain(filters.client.trim());
    const project = plain(filters.project.trim());
    const from = filters.from ? new Date(`${filters.from}T00:00:00`) : null;
    const to = filters.to ? new Date(`${filters.to}T23:59:59.999`) : null;
    return shopOrders.filter((order) => {
      if (filters.status !== "all" && order.status !== filters.status) return false;
      if (search && !plain(`${order.project_name} ${order.client_name}`).includes(search)) return false;
      if (client && !plain(order.client_name).includes(client)) return false;
      if (project && !plain(order.project_name).includes(project)) return false;
      const created = new Date(order.created_at);
      if (from && created < from) return false;
      if (to && created > to) return false;
      return true;
    });
  }, [shopOrders, filters]);

  const extraFilters = [filters.client, filters.project, filters.from, filters.to].filter(Boolean).length;
  const filtering = extraFilters > 0 || filters.search.trim() || filters.status !== "all";

  return (
    <div className="orders-wrap">
      <div className="orders-title">
        <div>
          <h1>Painel de Aprovações</h1>
          <p className="muted">Projetos enviados aos clientes e a resposta de cada um.</p>
        </div>
        <button type="button" className="btn" onClick={() => refresh(false)}>
          <i className="fa-solid fa-rotate" aria-hidden="true" /> Atualizar
        </button>
      </div>

      <div className="stat-grid" role="group" aria-label="Indicadores">
        <StatCard
          id="all"
          label="Total de pedidos"
          icon="fa-layer-group"
          count={counts.all}
          active={filters.status === "all"}
          onSelect={(status) => set({ status })}
        />
        {STATUS_ORDER.map((status) => (
          <StatCard
            key={status}
            id={status}
            label={STATUS[status].plural}
            icon={STATUS[status].icon}
            count={counts[status]}
            active={filters.status === status}
            onSelect={(value) => set({ status: value })}
          />
        ))}
      </div>

      <div className="orders-toolbar">
        <div className="search-field">
          <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
          <input
            type="search"
            placeholder="Pesquisar por projeto ou cliente"
            aria-label="Pesquisar pedidos"
            value={filters.search}
            onChange={(event) => set({ search: event.target.value })}
          />
        </div>
        <button
          type="button"
          className={`btn${filtersOpen || extraFilters ? " is-active" : ""}`}
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen((open) => !open)}
        >
          <i className="fa-solid fa-sliders" aria-hidden="true" />
          Filtros{extraFilters > 0 && ` (${extraFilters})`}
        </button>
      </div>

      {filtersOpen && (
        <div className="orders-filters">
          <div className="field">
            <label htmlFor="filter-status">Situação</label>
            <select id="filter-status" value={filters.status} onChange={(event) => set({ status: event.target.value })}>
              <option value="all">Todas</option>
              {STATUS_ORDER.map((status) => (
                <option key={status} value={status}>
                  {STATUS[status].label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="filter-client">Nome do cliente</label>
            <input id="filter-client" type="text" value={filters.client} onChange={(event) => set({ client: event.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="filter-project">Nome do projeto</label>
            <input id="filter-project" type="text" value={filters.project} onChange={(event) => set({ project: event.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="filter-from">Criado a partir de</label>
            <input id="filter-from" type="date" value={filters.from} max={filters.to || undefined} onChange={(event) => set({ from: event.target.value })} />
          </div>
          <div className="field">
            <label htmlFor="filter-to">Criado até</label>
            <input id="filter-to" type="date" value={filters.to} min={filters.from || undefined} onChange={(event) => set({ to: event.target.value })} />
          </div>
          <button type="button" className="btn" disabled={!filtering} onClick={() => setFilters(NO_FILTERS)}>
            Limpar filtros
          </button>
        </div>
      )}

      {state.status === "loading" && (
        <div className="empty-state" role="status">
          <span className="spinner spinner-lg" aria-hidden="true" />
          <p>Carregando os pedidos…</p>
        </div>
      )}

      {state.status === "error" && (
        <div className="empty-state" role="alert">
          <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
          <h2>Não foi possível carregar os pedidos</h2>
          <p>{state.message}</p>
          <button type="button" className="btn btn-primary" onClick={() => refresh(false)}>
            Tentar de novo
          </button>
        </div>
      )}

      {state.status === "ready" && shopOrders.length === 0 && (
        <div className="empty-state">
          <i className="fa-solid fa-clipboard-check" aria-hidden="true" />
          <h2>Nenhum pedido ainda</h2>
          <p>Crie uma camiseta no editor e clique em “Enviar para aprovação”. O pedido aparece aqui.</p>
          <button type="button" className="btn btn-primary" onClick={() => go("#/")}>
            <i className="fa-solid fa-shirt" aria-hidden="true" /> Abrir o editor
          </button>
        </div>
      )}

      {state.status === "ready" && shopOrders.length > 0 && visible.length === 0 && (
        <div className="empty-state">
          <i className="fa-solid fa-filter" aria-hidden="true" />
          <h2>Nenhum pedido com esses filtros</h2>
          <button type="button" className="btn" onClick={() => setFilters(NO_FILTERS)}>
            Limpar filtros
          </button>
        </div>
      )}

      {visible.length > 0 && (
        <ul className="order-list">
          <li className="order-list-head" aria-hidden="true">
            <span />
            <span>Projeto e cliente</span>
            <span>Modelo</span>
            <span>Enviado</span>
            <span>Atualizado</span>
            <span>Versão</span>
            <span>Situação</span>
          </li>
          {visible.map((order) => {
            const preview = order.preview ? fileUrl(order.base, order.folder, order.preview) : "";
            const model = modelLabel(order.design);
            return (
              <li key={order.id}>
                <button type="button" className="order-row" onClick={() => go(`#/aprovacoes/${order.id}`)}>
                  <span className="order-thumb">
                    {preview ? <img src={preview} alt="" loading="lazy" /> : <i className="fa-solid fa-shirt" aria-hidden="true" />}
                  </span>
                  <span className="order-main">
                    <strong>{order.project_name}</strong>
                    <span>{order.client_name}</span>
                    <span className="order-meta">
                      {model} · {versionLabel(order.current_version)} · enviado em {formatDate(order.created_at)}
                    </span>
                  </span>
                  <span className="order-cell">{model}</span>
                  <span className="order-cell">{formatDate(order.created_at)}</span>
                  <span className="order-cell">{formatDateTime(order.updated_at)}</span>
                  <span className="order-cell">{versionLabel(order.current_version)}</span>
                  <StatusBadge status={order.internal_stage || order.status} />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {state.status === "ready" && shopOrders.length > 0 && (
        <p className="muted orders-foot">
          {visible.length === shopOrders.length
            ? `${shopOrders.length} ${shopOrders.length === 1 ? "pedido" : "pedidos"}`
            : `${visible.length} de ${shopOrders.length} pedidos`}
          {updatedAt && ` · atualizado às ${updatedAt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`}
        </p>
      )}
    </div>
  );
}

/**
 * PAINEL DE APROVAÇÕES: área da gráfica para acompanhar os pedidos enviados aos clientes.
 * Sem `orderId` mostra a lista; com ele, os detalhes do pedido.
 */
export default function OrdersPanel({ shop, orderId, go, onLogout, onNewVersion }) {
  const [toast, showToast] = useToast();
  const [state, setState] = useState({ status: "loading", orders: [] });
  const [updatedAt, setUpdatedAt] = useState(null);
  const [filters, setFilters] = useState(NO_FILTERS);

  const refresh = useCallback(async (quiet = true) => {
    if (!quiet) setState((current) => (current.status === "ready" ? current : { status: "loading", orders: [] }));
    try {
      const orders = await listOrders();
      // Modelos só da vitrine ficam em Minha vitrine, não na lista de aprovações dos clientes.
      setState({ status: "ready", orders: (orders || []).filter((order) => !order.showcase) });
      setUpdatedAt(new Date());
    } catch (error) {
      // numa atualização silenciosa, uma falha não apaga a lista que já está na tela
      setState((current) =>
        quiet && current.status === "ready" ? current : { status: "error", message: error.message, orders: [] },
      );
    }
  }, []);

  useEffect(() => {
    document.title = `Aprovações — ${COMPANY.name}`;
    return () => {
      document.title = `${COMPANY.name} — ${COMPANY.tagline}`;
    };
  }, []);

  // Pedidos excluídos cuja limpeza de arquivos ficou pela metade: termina agora, sem atrapalhar.
  useEffect(() => {
    retryCleanups().catch(() => {});
  }, []);

  useEffect(() => {
    refresh(false);
    const tick = () => {
      if (document.visibilityState === "visible") refresh(true);
    };
    const timer = setInterval(tick, REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("luck:notification", tick); // cliente respondeu: atualiza na hora
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("luck:notification", tick);
    };
  }, [refresh]);

  return (
    <div className="app app-orders">
      <header className="topbar">
        <div className="brand" title={`${COMPANY.name} — ${COMPANY.tagline}`}>
          <BrandMark height={24} />
        </div>
        <AdminNav current="orders" go={go} />
        <span className="topbar-shop" title="Gráfica desta conta">
          {shop.name}
        </span>
        <div className="topbar-actions">
          <button type="button" className="btn btn-ghost" title="Sair" onClick={onLogout}>
            <i className="fa-solid fa-right-from-bracket" aria-hidden="true" />
            <span>Sair</span>
          </button>
        </div>
      </header>

      <main className="orders-main">
        {orderId ? (
          <OrderDetail
            key={orderId}
            orderId={orderId}
            go={go}
            onNewVersion={onNewVersion}
            onChanged={refresh}
            showToast={showToast}
          />
        ) : (
          <OrderList
            shopOrders={state.orders}
            filters={filters}
            setFilters={setFilters}
            state={state}
            updatedAt={updatedAt}
            refresh={refresh}
            go={go}
          />
        )}
      </main>
      <Toast toast={toast} />
    </div>
  );
}
