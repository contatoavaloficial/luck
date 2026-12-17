import React, { Suspense, lazy } from "react";
import ReactDOM from "react-dom/client";
import { startPixel } from "./pixel.js";
import { startTracking } from "./track.js";

// Vitrine pública de uma gráfica (/vitrine/<endereço>): página leve, sem o painel da Aval,
// sem o pixel da Meta e sem o rastreamento de uso da Aval (o visitante é cliente da gráfica).
const isShowcase = /^\/vitrine\//.test(window.location.pathname);
// (duas chamadas separadas: cada uma pré-carrega só os próprios arquivos e estilos)
const Root = lazy(isShowcase ? () => import("./vitrine/PublicShowcase.jsx") : () => import("./App.jsx"));

if (!isShowcase) {
  startPixel();
  startTracking();
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <Suspense fallback={null}>
      <Root />
    </Suspense>
  </React.StrictMode>
);
