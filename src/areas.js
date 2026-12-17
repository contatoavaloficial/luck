// Áreas da gráfica, na ordem em que aparecem na navegação (barra lateral no computador,
// gaveta no celular). Para criar uma área nova: some aqui e trate a rota em App.jsx (readRoute).
// Campo opcional `visible(shop)`: a área só aparece para as gráficas em que ele devolver true.
// `group` agrupa as áreas na barra lateral aberta; `hint` é a linha explicativa embaixo do nome.
// Grupos do pedido do Cauã (17/12): Visão geral, Criação, Vitrine, Comercial, Operação, Administração.
// Só entram áreas que funcionam de verdade: nada de tela vazia "em breve" no menu.
export const AREA_GROUPS = [
  { id: "geral", label: "Visão geral" },
  { id: "criar", label: "Criação" },
  { id: "vitrine", label: "Vitrine" },
  { id: "comercial", label: "Comercial" },
  { id: "pedidos", label: "Operação" },
  { id: "conta", label: "Administração" },
];

export const AREAS = [
  { id: "home", label: "Início", icon: "fa-house", hash: "#/inicio", group: "geral", hint: "Visão geral e indicadores" },
  { id: "editor", label: "Editor 3D", short: "Editor", icon: "fa-shirt", hash: "#/", group: "criar", hint: "Montar o mockup da camisa" },
  { id: "library", label: "Biblioteca", icon: "fa-photo-film", hash: "#/biblioteca", group: "criar", hint: "Logos, patrocinadores e fontes" },
  { id: "vitrine", label: "Minha vitrine", short: "Vitrine", icon: "fa-store", hash: "#/vitrine", group: "vitrine", hint: "Showcase: catálogo com link e WhatsApp" },
  { id: "orders", label: "Aprovações", icon: "fa-clipboard-check", hash: "#/aprovacoes", tour: "aprovacoes", group: "comercial", hint: "Links e respostas dos clientes" },
  { id: "production", label: "Produção", icon: "fa-industry", hash: "#/producao", group: "pedidos", hint: "Da fila até a entrega" },
  { id: "settings", label: "Configurações", short: "Ajustes", icon: "fa-gear", hash: "#/configuracoes", group: "conta", hint: "Ajustes da gráfica e da equipe" },
];

// AI Design Studio (src/studio/): entra logo depois do Editor 3D, só para gráficas liberadas.
export const STUDIO = {
  id: "studio", label: "AI Design Studio", short: "Studio", icon: "fa-wand-magic-sparkles", hash: "#/studio",
  group: "criar", hint: "Arte editável a partir de uma imagem",
};
