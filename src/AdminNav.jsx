import NotificationBell from "./notifications/NotificationBell.jsx";
import { openHelp, useGuide } from "./onboarding/onboarding.js";
import { useIsAdmin } from "./crm/crmData.js";
import { useStudioAllowed } from "./studio/api.js";

const AREAS = [
  { id: "editor", label: "Editor", icon: "fa-shirt", hash: "#/" },
  { id: "orders", label: "Aprovações", icon: "fa-clipboard-check", hash: "#/aprovacoes" },
  { id: "settings", label: "Configurações", icon: "fa-gear", hash: "#/configuracoes" },
];

/** Navegação entre as áreas da gráfica: editor 3D, Painel de Aprovações, Configurações (+ o sino de notificações e a ajuda). */
export default function AdminNav({ current, go }) {
  const guide = useGuide();
  const pending = guide.owner && guide.done < guide.total;
  const helpLabel = pending ? `Ajuda: primeiros passos ${guide.done} de ${guide.total}` : "Ajuda e suporte";
  // Só os sócios da Aval veem o botão (o servidor confere de novo dentro do CRM).
  const admin = useIsAdmin();
  // AI Design Studio: só aparece para gráficas liberadas (antes do lançamento, beta).
  const studio = useStudioAllowed();
  const areas = studio ? [...AREAS.slice(0, 2), { id: "studio", label: "AI Design Studio", icon: "fa-wand-magic-sparkles", hash: "#/studio" }, ...AREAS.slice(2)] : AREAS;
  return (
    <>
      <nav className="admin-nav" aria-label="Áreas da gráfica">
        {areas.map((area) => (
          <button
            key={area.id}
            type="button"
            className={`admin-nav-item${current === area.id ? " is-active" : ""}`}
            aria-current={current === area.id ? "page" : undefined}
            data-tour={area.id === "orders" ? "aprovacoes" : undefined}
            title={area.label}
            onClick={() => go(area.hash)}
          >
            <i className={`fa-solid ${area.icon}`} aria-hidden="true" />
            <span>{area.label}</span>
          </button>
        ))}
        {admin && (
          <a className="admin-nav-item" href="#/crm" title="CRM (só sócios)">
            <i className="fa-solid fa-chart-line" aria-hidden="true" />
            <span>CRM</span>
          </a>
        )}
      </nav>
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
