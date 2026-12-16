// Áreas da gráfica, na ordem em que aparecem na navegação (barra lateral no computador,
// barra de cima no celular). Para criar uma área nova: some aqui e trate a rota em App.jsx (readRoute).
// Campo opcional `visible(shop)`: a área só aparece para as gráficas em que ele devolver true.
export const AREAS = [
  { id: "home", label: "Início", icon: "fa-house", hash: "#/inicio" },
  { id: "editor", label: "Editor 3D", short: "Editor", icon: "fa-shirt", hash: "#/" },
  { id: "orders", label: "Aprovações", icon: "fa-clipboard-check", hash: "#/aprovacoes", tour: "aprovacoes" },
  { id: "production", label: "Produção", icon: "fa-industry", hash: "#/producao" },
  { id: "settings", label: "Configurações", short: "Ajustes", icon: "fa-gear", hash: "#/configuracoes" },
];

// AI Design Studio (src/studio/): entra logo depois do Editor 3D, só para gráficas liberadas.
export const STUDIO = { id: "studio", label: "AI Design Studio", short: "Studio", icon: "fa-wand-magic-sparkles", hash: "#/studio" };
