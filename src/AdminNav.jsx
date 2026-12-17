import { Fragment, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import NotificationBell from "./notifications/NotificationBell.jsx";
import { openHelp, useGuide } from "./onboarding/onboarding.js";
import { useIsAdmin } from "./crm/crmData.js";
import BrandMark from "./Brand.jsx";
import { AREAS, AREA_GROUPS, STUDIO } from "./areas.js";
import { useShop } from "./shop.js";
import { useStudioAllowed } from "./studio/api.js";
import { openSearch } from "./GlobalSearch.jsx";

/** Áreas que esta gráfica vê (uma área pode ter `visible(shop)` para aparecer só para algumas). */
export function useAreas() {
  const shop = useShop()?.shop;
  // AI Design Studio: só aparece para gráficas liberadas (o servidor decide; antes do lançamento, beta).
  const studio = useStudioAllowed();
  const areas = AREAS.filter((area) => !area.visible || area.visible(shop));
  if (!studio) return areas;
  const at = areas.findIndex((area) => area.id === "editor") + 1;
  return [...areas.slice(0, at), STUDIO, ...areas.slice(at)];
}

const RAIL_KEY = "aval:barra-lateral";
const WIDE = "(min-width: 1200px)";

function savedRailOpen() {
  try {
    const saved = localStorage.getItem(RAIL_KEY);
    if (saved) return saved === "aberta";
  } catch {
    /* sem localStorage: usa o padrão */
  }
  return typeof window === "undefined" || window.matchMedia(WIDE).matches;
}

/** true enquanto a tela for larga o bastante para a barra aberta empurrar o conteúdo. */
function useWide() {
  const [wide, setWide] = useState(() => typeof window === "undefined" || window.matchMedia(WIDE).matches);
  useEffect(() => {
    const query = window.matchMedia(WIDE);
    const onChange = () => setWide(query.matches);
    query.addEventListener?.("change", onChange);
    return () => query.removeEventListener?.("change", onChange);
  }, []);
  return wide;
}

/** Áreas na ordem da barra, com o título do grupo antes da primeira de cada grupo. */
function grouped(areas) {
  const order = AREA_GROUPS.map((group) => group.id);
  return [...areas]
    .sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group))
    .map((area, index, list) => ({
      area,
      title: index === 0 || list[index - 1].group !== area.group
        ? AREA_GROUPS.find((group) => group.id === area.group)?.label
        : null,
    }));
}

/**
 * Barra lateral das áreas (só no computador; em telas estreitas a navegação vira uma gaveta
 * aberta pelo botão da barra de cima). Fica fora das telas, então não pisca ao trocar de área.
 * Aberta (~296px) mostra nomes, explicações e grupos; recolhida mostra só os ícones.
 * No editor (e em telas médias) ela abre por cima do conteúdo, para o 3D não perder espaço.
 */
export function AppRail({ current, go }) {
  const admin = useIsAdmin();
  const areas = useAreas();
  const wide = useWide();
  const overlay = current === "editor" || !wide;
  const [pinned, setPinned] = useState(savedRailOpen);
  const [peek, setPeek] = useState(false);
  const railRef = useRef(null);
  const open = overlay ? peek : pinned;

  useEffect(() => setPeek(false), [current, overlay]);
  // a coluna da barra na grade da página segue a barra fixa aberta (CSS: html[data-rail])
  const pushes = open && !overlay;
  useEffect(() => {
    document.documentElement.dataset.rail = pushes ? "aberta" : "fechada";
    return () => {
      delete document.documentElement.dataset.rail;
    };
  }, [pushes]);
  // por cima do conteúdo: fecha ao clicar fora ou com Esc
  useEffect(() => {
    if (!overlay || !peek) return undefined;
    const onDown = (event) => !railRef.current?.contains(event.target) && setPeek(false);
    const onKey = (event) => event.key === "Escape" && setPeek(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [overlay, peek]);

  function toggle() {
    if (overlay) return setPeek((value) => !value);
    const next = !pinned;
    setPinned(next);
    try {
      localStorage.setItem(RAIL_KEY, next ? "aberta" : "recolhida");
    } catch {
      /* preferência só nesta visita */
    }
  }

  const navigate = (hash) => {
    setPeek(false);
    go(hash);
  };

  return (
    <nav
      ref={railRef}
      className={`rail${open ? " is-open" : ""}${overlay ? " is-overlay" : ""}`}
      aria-label="Áreas da gráfica"
    >
      <div className="rail-head">
        <button type="button" className="rail-brand" title="Início" onClick={() => navigate("#/inicio")}>
          <BrandMark height={18} />
        </button>
      </div>
      <button
        type="button"
        className="rail-search"
        title={open ? undefined : "Pesquisar (Ctrl+K)"}
        aria-label="Pesquisar (Ctrl+K)"
        onClick={() => {
          setPeek(false);
          openSearch();
        }}
      >
        <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
        {open && (
          <>
            <span>Pesquisar</span>
            <kbd>Ctrl K</kbd>
          </>
        )}
      </button>
      <div className="rail-items">
        {grouped(areas).map(({ area, title }) => (
          <Fragment key={area.id}>
            {title && <p className="rail-group">{title}</p>}
            <button
              type="button"
              className={`rail-item admin-nav-item${current === area.id ? " is-active" : ""}`}
              aria-current={current === area.id ? "page" : undefined}
              data-tour={area.tour}
              title={open ? undefined : area.label}
              onClick={() => navigate(area.hash)}
            >
              <i className={`fa-solid ${area.icon}`} aria-hidden="true" />
              <span className="rail-text">
                <span className="rail-label">{open ? area.label : area.short || area.label}</span>
                {open && area.hint && <small className="rail-hint">{area.hint}</small>}
              </span>
            </button>
          </Fragment>
        ))}
      </div>
      <div className="rail-foot">
        {admin && (
          <a className="rail-item admin-nav-item rail-crm" href="#/crm" title={open ? undefined : "CRM (só sócios)"}>
            <i className="fa-solid fa-chart-line" aria-hidden="true" />
            <span className="rail-text">
              <span className="rail-label">CRM</span>
              {open && <small className="rail-hint">Só para os sócios da Aval</small>}
            </span>
          </a>
        )}
        <button
          type="button"
          className="rail-toggle"
          aria-expanded={open}
          aria-label={open ? "Recolher a barra lateral" : "Abrir a barra lateral"}
          title={open ? "Recolher a barra lateral" : "Abrir a barra lateral"}
          onClick={toggle}
        >
          <i className={`fa-solid ${open ? "fa-angles-left" : "fa-angles-right"}`} aria-hidden="true" />
          {open && <span>Recolher</span>}
        </button>
      </div>
    </nav>
  );
}

/**
 * Navegação na barra de cima (celular e tablet): um botão com a área atual que abre a lista das
 * áreas, para caber ao lado dos botões do editor. No computador quem navega é a barra lateral.
 * Junto: o sino de notificações e a ajuda.
 */
export default function AdminNav({ current, go }) {
  const guide = useGuide();
  const pending = guide.owner && guide.done < guide.total;
  const helpLabel = pending ? `Ajuda: primeiros passos ${guide.done} de ${guide.total}` : "Ajuda e suporte";
  // Só os sócios da Aval veem o botão (o servidor confere de novo dentro do CRM).
  const admin = useIsAdmin();
  const areas = useAreas();
  const active = areas.find((area) => area.id === current);
  const [open, setOpen] = useState(false);
  const menuRef = useRef(null);
  const drawerRef = useRef(null);
  // fecha ao tocar fora ou com Esc
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event) => {
      if (!menuRef.current?.contains(event.target) && !drawerRef.current?.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => event.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <>
      <div className={`admin-nav${open ? " is-open" : ""}`} ref={menuRef}>
        <button
          type="button"
          className="area-menu-btn"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={`Áreas: ${active?.label || "menu"}`}
          title="Ir para outra área"
          onClick={() => setOpen((value) => !value)}
        >
          <i className={`fa-solid ${active?.icon || "fa-bars"}`} aria-hidden="true" />
          <span>{active?.short || active?.label || "Menu"}</span>
          <i className="fa-solid fa-chevron-down area-menu-caret" aria-hidden="true" />
        </button>
        {open &&
          createPortal(
            <div className="area-drawer" ref={drawerRef}>
              <button type="button" className="area-drawer-backdrop" aria-label="Fechar o menu" onClick={() => setOpen(false)} />
              <nav className="area-menu" aria-label="Áreas da gráfica">
                <div className="area-menu-head">
                  <BrandMark height={18} />
                  <button type="button" className="icon-btn" aria-label="Fechar o menu" onClick={() => setOpen(false)}>
                    <i className="fa-solid fa-xmark" aria-hidden="true" />
                  </button>
                </div>
                <button
                  type="button"
                  className="rail-search"
                  onClick={() => {
                    setOpen(false);
                    openSearch();
                  }}
                >
                  <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
                  <span>Pesquisar projetos, clientes…</span>
                </button>
                {grouped(areas).map(({ area, title }) => (
                  <Fragment key={area.id}>
                    {title && <p className="rail-group">{title}</p>}
                    <button
                      type="button"
                      className={`admin-nav-item${current === area.id ? " is-active" : ""}`}
                      aria-current={current === area.id ? "page" : undefined}
                      data-tour={area.tour}
                      onClick={() => {
                        setOpen(false);
                        go(area.hash);
                      }}
                    >
                      <i className={`fa-solid ${area.icon}`} aria-hidden="true" />
                      <span className="rail-text">
                        <span className="rail-label">{area.label}</span>
                        {area.hint && <small className="rail-hint">{area.hint}</small>}
                      </span>
                    </button>
                  </Fragment>
                ))}
                {admin && (
                  <a className="admin-nav-item" href="#/crm" onClick={() => setOpen(false)}>
                    <i className="fa-solid fa-chart-line" aria-hidden="true" />
                    <span className="rail-text">
                      <span className="rail-label">CRM (só sócios)</span>
                    </span>
                  </a>
                )}
              </nav>
            </div>,
            document.body,
          )}
      </div>
      <button
        type="button"
        className="notif-bell search-btn"
        aria-label="Pesquisar (Ctrl+K)"
        title="Pesquisar (Ctrl+K)"
        onClick={openSearch}
      >
        <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
      </button>
      <NotificationBell />
      <button
        type="button"
        className={`notif-bell help-btn${pending ? " has-pending" : ""}`}
        data-tour="ajuda"
        aria-label={helpLabel}
        title={helpLabel}
        onClick={openHelp}
      >
        <i className="fa-solid fa-circle-question" aria-hidden="true" />
        {pending && <span className="help-dot" aria-hidden="true" />}
      </button>
    </>
  );
}
