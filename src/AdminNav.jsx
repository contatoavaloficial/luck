import { useEffect, useRef, useState } from "react";
import NotificationBell from "./notifications/NotificationBell.jsx";
import { openHelp, useGuide } from "./onboarding/onboarding.js";
import { useIsAdmin } from "./crm/crmData.js";
import BrandMark from "./Brand.jsx";
import { AREAS, STUDIO } from "./areas.js";
import { useShop } from "./shop.js";
import { useStudioAllowed } from "./studio/api.js";

/** Áreas que esta gráfica vê (uma área pode ter `visible(shop)` para aparecer só para algumas). */
function useAreas() {
  const shop = useShop()?.shop;
  // AI Design Studio: só aparece para gráficas liberadas (o servidor decide; antes do lançamento, beta).
  const studio = useStudioAllowed();
  const areas = AREAS.filter((area) => !area.visible || area.visible(shop));
  if (!studio) return areas;
  const at = areas.findIndex((area) => area.id === "editor") + 1;
  return [...areas.slice(0, at), STUDIO, ...areas.slice(at)];
}

/**
 * Barra lateral das áreas (só no computador; o CSS a esconde em telas estreitas, onde a
 * navegação fica na barra de cima). Fica fora das telas, então não pisca ao trocar de área.
 */
export function AppRail({ current, go }) {
  const admin = useIsAdmin();
  const areas = useAreas();
  return (
    <nav className="rail" aria-label="Áreas da gráfica">
      <button type="button" className="rail-brand" title="Início" onClick={() => go("#/inicio")}>
        <BrandMark height={18} />
      </button>
      <div className="rail-items">
        {areas.map((area) => (
          <button
            key={area.id}
            type="button"
            className={`rail-item admin-nav-item${current === area.id ? " is-active" : ""}`}
            aria-current={current === area.id ? "page" : undefined}
            data-tour={area.tour}
            title={area.label}
            onClick={() => go(area.hash)}
          >
            <i className={`fa-solid ${area.icon}`} aria-hidden="true" />
            <span>{area.short || area.label}</span>
          </button>
        ))}
      </div>
      {admin && (
        <a className="rail-item admin-nav-item rail-crm" href="#/crm" title="CRM (só sócios)">
          <i className="fa-solid fa-chart-line" aria-hidden="true" />
          <span>CRM</span>
        </a>
      )}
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
  // fecha ao tocar fora ou com Esc
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event) => {
      if (!menuRef.current?.contains(event.target)) setOpen(false);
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
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={`Áreas: ${active?.label || "menu"}`}
          title="Ir para outra área"
          onClick={() => setOpen((value) => !value)}
        >
          <i className={`fa-solid ${active?.icon || "fa-bars"}`} aria-hidden="true" />
          <span>{active?.short || active?.label || "Menu"}</span>
          <i className="fa-solid fa-chevron-down area-menu-caret" aria-hidden="true" />
        </button>
        {open && (
          <nav className="area-menu" aria-label="Áreas da gráfica">
            {areas.map((area) => (
              <button
                key={area.id}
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
                <span>{area.label}</span>
              </button>
            ))}
            {admin && (
              <a className="admin-nav-item" href="#/crm" onClick={() => setOpen(false)}>
                <i className="fa-solid fa-chart-line" aria-hidden="true" />
                <span>CRM (só sócios)</span>
              </a>
            )}
          </nav>
        )}
      </div>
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
