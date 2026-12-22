import React, { Suspense, lazy, useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { SUPABASE_KEY, SUPABASE_URL, hasLinkNotice, hasSession } from "./auth.js";
import { parseClientLink } from "./link.js";
import { startPixel } from "./pixel.js";
import { startTracking } from "./track.js";

// Vitrine pública de uma gráfica (/vitrine/<endereço>): página leve, sem o painel da Aval,
// sem o pixel da Meta e sem o rastreamento de uso da Aval (o visitante é cliente da gráfica).
const isShowcase = /^\/vitrine\//.test(window.location.pathname);
// (chamadas separadas: cada uma pré-carrega só os próprios arquivos e estilos)
const loadApp = () => import("./App.jsx");
const App = lazy(loadApp);
const PublicShowcase = lazy(() => import("./vitrine/PublicShowcase.jsx"));
const LandingPage = lazy(() => import("./showcase/LandingPage.jsx"));

if (!isShowcase) {
  startPixel();
  startTracking();
}

/** Visitante sem conta na página inicial: abre direto nela, sem baixar o sistema antes. */
const isVisitor = () =>
  /^#?\/?$/.test(window.location.hash) && Boolean(SUPABASE_URL && SUPABASE_KEY) && !hasSession() && !hasLinkNotice() && !parseClientLink();

/** Ao sair da página inicial (entrar, teste, assinar...), o sistema assume e continua até recarregar. */
function Site() {
  const [visitor, setVisitor] = useState(isVisitor);
  useEffect(() => {
    if (!visitor) return undefined;
    const onHash = () => setVisitor(isVisitor());
    window.addEventListener("hashchange", onHash);
    // Com a página pronta, adianta o sistema: "Entrar" e "Testar grátis" abrem sem espera.
    const timer = navigator.connection?.saveData ? 0 : setTimeout(() => loadApp().catch(() => {}), 6000);
    return () => {
      window.removeEventListener("hashchange", onHash);
      clearTimeout(timer);
    };
  }, [visitor]);
  return visitor ? <LandingPage /> : <App />;
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <Suspense fallback={null}>{isShowcase ? <PublicShowcase /> : <Site />}</Suspense>
  </React.StrictMode>
);
