// Passo a passo de cada ferramenta, mostrado na Central de ajuda.
//
// VÍDEOS: quando um tutorial em vídeo for gravado, coloque o arquivo .mp4 em public/tutoriais/
// e o caminho em `video` (ex.: "/tutoriais/artes.mp4"). Vídeo curto (30–60 s), deitado ou em pé.
// Precisa ser arquivo do próprio site: a política de segurança (vercel.json, media-src 'self')
// bloqueia vídeo de YouTube/Drive. Sem vídeo, o guia mostra só os passos, sem espaço vazio.

export const GUIDES = [
  {
    id: "modelo",
    tab: "modelo",
    icon: "fa-shirt",
    title: "Escolher o modelo",
    summary: "Público e tipo de camisa.",
    steps: [
      "Abra a aba Modelo.",
      "Escolha Feminino ou Masculino.",
      "Toque no tipo: manga curta, gola polo, manga comprida ou basquete (regata).",
      "Pode trocar quando quiser: as artes e as cores continuam.",
    ],
    video: "",
  },
  {
    id: "artes",
    tab: "artes",
    icon: "fa-image",
    title: "Colocar a arte",
    summary: "Frente, costas, mangas e gola.",
    steps: [
      "Abra a aba Artes e toque em enviar na parte que vai receber a arte.",
      "Use PNG, JPG, WEBP ou SVG. PNG com fundo transparente fica melhor.",
      "Ajuste tamanho, posição e giro. A câmera vai sozinha para a parte que você está mexendo.",
      "Se a Aval avisar resolução baixa, peça ao cliente um arquivo maior antes de imprimir.",
    ],
    video: "",
  },
  {
    id: "cores",
    tab: "cores",
    icon: "fa-palette",
    title: "Cores da camisa",
    summary: "Corpo, mangas, gola e detalhes.",
    steps: [
      "Abra a aba Cores.",
      "Use uma combinação pronta ou mude parte por parte.",
      "Se o cliente mandou o código da cor (#000000), cole no campo ao lado da cor.",
    ],
    video: "",
  },
  {
    id: "visual",
    tab: "visual",
    icon: "fa-eye",
    title: "Ambiente, luz e apresentação",
    summary: "Deixe o mockup com cara de vitrine.",
    steps: [
      "Na aba Visual, escolha um ambiente 3D (estúdio, cinema, janela e outros) ou fundo liso.",
      "Ajuste a iluminação e o ângulo da câmera.",
      "Tela cheia serve para mostrar no balcão ou no computador do cliente.",
      "Baixar imagem salva uma foto do mockup para postar ou mandar.",
    ],
    video: "",
  },
  {
    id: "producao",
    tab: "producao",
    icon: "fa-ruler-combined",
    title: "Arquivos para produção",
    summary: "Peças 1:1, mapa técnico e ficha em PDF.",
    steps: [
      "Cadastre suas medidas uma vez em Configurações > Medidas.",
      "Na aba Produção, escolha o tamanho e confira as peças.",
      "Baixe o ZIP: arquivo de cada peça no tamanho real, mapa técnico e ficha técnica em PDF.",
    ],
    video: "",
  },
  {
    id: "enviar",
    tab: "enviar",
    icon: "fa-paper-plane",
    title: "Enviar para o cliente aprovar",
    summary: "O link que fecha a venda.",
    steps: [
      "Toque em Enviar para aprovação, preencha o nome do cliente e do projeto.",
      "Mande o link pelo botão do WhatsApp (ou copie).",
      "O cliente abre no celular, gira a camisa em 3D e toca em Aprovar projeto ou Solicitar alteração.",
      "Mudou algo? Ajuste no editor e envie a nova versão: o cliente usa o mesmo link.",
    ],
    video: "",
  },
  {
    id: "painel",
    hash: "#/aprovacoes",
    icon: "fa-clipboard-check",
    title: "Painel de aprovações",
    summary: "Quem aprovou, quem pediu alteração.",
    steps: [
      "Em Aprovações você vê todos os pedidos e a situação de cada um.",
      "Abra um pedido para ver as versões, o histórico e o comentário do cliente.",
      "Criar nova versão leva o pedido de volta para o editor.",
      "O sino avisa na hora quando o cliente responde.",
    ],
    video: "",
  },
  {
    id: "configuracoes",
    hash: "#/configuracoes",
    icon: "fa-gear",
    title: "Configurações da gráfica",
    summary: "Logo, equipe, medidas e mensagens.",
    steps: [
      "Gráfica: nome, logo e WhatsApp que aparecem para o seu cliente.",
      "Equipe: convide quem trabalha com você.",
      "Medidas: sua tabela por modelo e tamanho, usada na produção.",
      "Preferências: modelo padrão do editor e a mensagem que vai com o link.",
    ],
    video: "",
  },
];
