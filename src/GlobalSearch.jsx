import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { STATUS, fileUrl, listOrders, versionLabel } from "./orders.js";
import { useAreas } from "./AdminNav.jsx";
import { useIsAdmin } from "./crm/crmData.js";

/** Compara textos sem ligar para acentos e maiúsculas. */
const plain = (text) =>
  String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const SETTINGS = [
  { id: "grafica", label: "Dados da gráfica", hint: "Nome, logo e WhatsApp", icon: "fa-store" },
  { id: "equipe", label: "Equipe", hint: "Quem acessa a conta", icon: "fa-users" },
  { id: "medidas", label: "Medidas", hint: "Tabela por modelo e tamanho", icon: "fa-ruler-combined" },
  { id: "preferencias", label: "Preferências", hint: "Padrões do editor e mensagens", icon: "fa-sliders" },
  { id: "plano", label: "Plano e conta", hint: "Assinatura, senha e aparelhos", icon: "fa-credit-card" },
];

/** Abre a pesquisa de qualquer lugar (botões da barra lateral e da barra de cima). */
export const openSearch = () => window.dispatchEvent(new CustomEvent("aval:pesquisa"));

/** Pesquisa global: projetos e clientes (dados reais da gráfica), áreas e configurações. Ctrl+K / ⌘K. */
export default function GlobalSearch({ go }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("aval:pesquisa", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("aval:pesquisa", onOpen);
    };
  }, []);

  if (!open) return null;
  return createPortal(<SearchPalette go={go} onClose={() => setOpen(false)} />, document.body);
}

function SearchPalette({ go, onClose }) {
  const areas = useAreas();
  const admin = useIsAdmin();
  const [query, setQuery] = useState("");
  const [orders, setOrders] = useState(null);
  const [failed, setFailed] = useState(false);
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    let active = true;
    listOrders()
      .then((rows) => active && setOrders(rows || []))
      .catch(() => active && setFailed(true));
    inputRef.current?.focus();
    return () => {
      active = false;
    };
  }, []);

  const results = useMemo(() => {
    const words = plain(query).split(/\s+/).filter(Boolean);
    const matches = (text) => words.every((word) => plain(text).includes(word));
    const items = [];

    const places = [
      ...areas.map((area) => ({ key: `area-${area.id}`, icon: area.icon, label: area.label, hint: area.hint, hash: area.hash })),
      ...SETTINGS.map((item) => ({ key: `ajuste-${item.id}`, icon: item.icon, label: item.label, hint: `Configurações · ${item.hint}`, hash: `#/configuracoes/${item.id}` })),
      ...(admin ? [{ key: "crm", icon: "fa-chart-line", label: "CRM", hint: "Só para os sócios da Aval", hash: "#/crm" }] : []),
    ];
    const foundPlaces = words.length ? places.filter((item) => matches(`${item.label} ${item.hint}`)) : places.slice(0, 6);
    foundPlaces.forEach((item) => items.push({ ...item, group: "Ir para" }));

    const list = orders || [];
    const foundOrders = (words.length
      ? list.filter((order) => matches(`${order.project_name} ${order.client_name} ${STATUS[order.status]?.label || ""} ${order.production_owner || ""}`))
      : [...list].sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))))
      .slice(0, 8);
    foundOrders.forEach((order) =>
      items.push({
        key: `pedido-${order.id}`,
        group: words.length ? "Projetos" : "Projetos recentes",
        thumb: order.preview ? fileUrl(order.base, order.folder, order.preview) : "",
        icon: "fa-shirt",
        label: order.project_name || "Sem nome",
        hint: [order.client_name, order.current_version ? versionLabel(order.current_version) : "", STATUS[order.status]?.label]
          .filter(Boolean)
          .join(" · "),
        hash: `#/aprovacoes/${order.id}`,
      }),
    );

    if (words.length) {
      const clients = new Map();
      list.forEach((order) => {
        const name = (order.client_name || "").trim();
        if (!name || !matches(name)) return;
        const current = clients.get(plain(name));
        if (!current) clients.set(plain(name), { name, count: 1, last: order });
        else {
          current.count += 1;
          if (String(order.updated_at) > String(current.last.updated_at)) current.last = order;
        }
      });
      [...clients.values()].slice(0, 5).forEach((client) =>
        items.push({
          key: `cliente-${plain(client.name)}`,
          group: "Clientes",
          icon: "fa-user",
          label: client.name,
          hint: `${client.count} ${client.count === 1 ? "projeto" : "projetos"} · abre o mais recente`,
          hash: `#/aprovacoes/${client.last.id}`,
        }),
      );
    }
    return items;
  }, [query, orders, areas, admin]);

  useEffect(() => setCursor(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector(".is-cursor")?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  function choose(item) {
    onClose();
    go(item.hash);
  }

  function onKeyDown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setCursor((value) => Math.min(value + 1, results.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setCursor((value) => Math.max(value - 1, 0));
    } else if (event.key === "Enter" && results[cursor]) {
      event.preventDefault();
      choose(results[cursor]);
    }
  }

  let lastGroup = "";
  return (
    <div className="search-backdrop" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="search-palette" role="dialog" aria-modal="true" aria-label="Pesquisar na Aval">
        <div className="search-input">
          <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            placeholder="Pesquisar projetos, clientes, áreas e configurações"
            aria-label="Pesquisar"
            aria-controls="search-results"
            aria-activedescendant={results[cursor] ? `busca-${results[cursor].key}` : undefined}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
          />
          <kbd>Esc</kbd>
        </div>
        <ul id="search-results" className="search-results" role="listbox" ref={listRef}>
          {results.map((item, index) => {
            const title = item.group !== lastGroup ? item.group : null;
            lastGroup = item.group;
            return (
              <li key={item.key} role="presentation">
                {title && <p className="search-group">{title}</p>}
                <button
                  type="button"
                  id={`busca-${item.key}`}
                  role="option"
                  aria-selected={index === cursor}
                  className={`search-item${index === cursor ? " is-cursor" : ""}`}
                  onMouseMove={() => setCursor(index)}
                  onClick={() => choose(item)}
                >
                  <span className="search-icon">
                    {item.thumb ? <img src={item.thumb} alt="" loading="lazy" /> : <i className={`fa-solid ${item.icon}`} aria-hidden="true" />}
                  </span>
                  <span className="search-text">
                    <strong>{item.label}</strong>
                    {item.hint && <small>{item.hint}</small>}
                  </span>
                  <i className="fa-solid fa-arrow-turn-down search-enter" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
        {orders === null && !failed && (
          <p className="search-status">
            <span className="spinner" aria-hidden="true" /> Carregando projetos…
          </p>
        )}
        {failed && <p className="search-status">Não foi possível carregar os projetos agora. Áreas e configurações continuam aqui.</p>}
        {orders !== null && query.trim() && results.length === 0 && (
          <p className="search-status">Nada encontrado para “{query.trim()}”.</p>
        )}
        <footer className="search-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> navegar</span>
          <span><kbd>Enter</kbd> abrir</span>
          <span><kbd>Ctrl</kbd><kbd>K</kbd> abre de qualquer tela</span>
        </footer>
      </div>
    </div>
  );
}
