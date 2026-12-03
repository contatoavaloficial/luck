import NotificationBell from "./notifications/NotificationBell.jsx";

const AREAS = [
  { id: "editor", label: "Editor", icon: "fa-shirt", hash: "#/" },
  { id: "orders", label: "Aprovações", icon: "fa-clipboard-check", hash: "#/aprovacoes" },
  { id: "settings", label: "Configurações", icon: "fa-gear", hash: "#/configuracoes" },
];

/** Navegação entre as áreas da gráfica: editor 3D, Painel de Aprovações, Configurações (+ o sino de notificações). */
export default function AdminNav({ current, go }) {
  return (
    <>
      <nav className="admin-nav" aria-label="Áreas da gráfica">
        {AREAS.map((area) => (
          <button
            key={area.id}
            type="button"
            className={`admin-nav-item${current === area.id ? " is-active" : ""}`}
            aria-current={current === area.id ? "page" : undefined}
            title={area.label}
            onClick={() => go(area.hash)}
          >
            <i className={`fa-solid ${area.icon}`} aria-hidden="true" />
            <span>{area.label}</span>
          </button>
        ))}
      </nav>
      <NotificationBell />
    </>
  );
}
