import BrandMark from "./Brand.jsx";
import AdminNav from "./AdminNav.jsx";
import { COMPANY } from "./config.js";

/** Barra de cima das áreas de gestão (Início, Aprovações, Produção, Configurações). */
export default function PageTopbar({ current, go, shop, onLogout, children }) {
  return (
    <header className="topbar">
      <div className="brand" title={`${COMPANY.name} — ${COMPANY.tagline}`}>
        <BrandMark height={24} />
      </div>
      <AdminNav current={current} go={go} />
      {children}
      <span className="topbar-shop" title="Gráfica desta conta">
        {shop?.name}
      </span>
      <div className="topbar-actions">
        <button type="button" className="btn btn-ghost" title="Sair" onClick={onLogout}>
          <i className="fa-solid fa-right-from-bracket" aria-hidden="true" />
          <span>Sair</span>
        </button>
      </div>
    </header>
  );
}
