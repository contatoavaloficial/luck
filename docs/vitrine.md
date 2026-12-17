# Showcase (vitrine das gráficas)

Catálogo público de cada gráfica, com os modelos do editor 3D e contato pelo WhatsApp da própria gráfica.
Disponível em todos os planos, sem limite de modelos (decisão do Cauã, 17/12/2026).

## Como funciona

- **Um ecossistema só.** Um modelo da vitrine é uma *referência* a uma versão de um projeto
  (`showcase_items.order_id + version_number → order_versions`). Nenhum arquivo é copiado:
  a foto do card é o `preview` da versão (bucket `pedidos`) e o 3D usa as mesmas artes e o mesmo
  motor do editor (`MockupStage` + `versionToMockup`).
- **Remover da vitrine** apaga só a referência. Projeto cancelado some da vitrine pública (e volta
  ao reabrir); projeto excluído leva a referência junto (chave estrangeira `on delete cascade`).
- **Adicionar ao Showcase no editor** (aba Enviar e botão "Showcase" na barra de cima):
  - mockup já salvo e sem alterações → publica a versão atual;
  - mockup novo → vira um projeto com cliente "Vitrine" (em Rascunho quando a seção 16 existe);
  - ligado a um projeto "Vitrine" com alterações → nova versão dele;
  - ligado a um pedido de cliente com alterações → projeto "Vitrine" separado (o pedido do cliente
    nunca ganha versão nova por causa da vitrine).

## Endereços

| Endereço | O que é |
|---|---|
| `#/vitrine`, `#/vitrine/modelos`, `#/vitrine/categorias`, `#/vitrine/identidade` | painel "Minha vitrine" (logado) |
| `/vitrine/<endereço>` | vitrine pública (sem login) |
| `/vitrine/<endereço>/<código>` | página do modelo com o 3D |

`vercel.json` reescreve `/vitrine/*` para `api/vitrine.js`, que devolve o `index.html` com título,
descrição e imagem (Open Graph) da vitrine ou do modelo. `src/main.jsx` abre só a página pública
(`src/vitrine/PublicShowcase.jsx`), sem o painel, sem o pixel da Meta e sem o rastreamento da Aval.

## Banco (seção 17 do `supabase/setup.sql`)

Tabelas `showcase_settings`, `showcase_categories`, `showcase_items`, `showcase_events` (RLS ligado,
sem acesso direto; tudo por funções). Bucket público `vitrine` (capas), envio só na pasta da gráfica.

- Painel: `showcase_admin`, `showcase_projects`, `showcase_slug_free`, `showcase_save`,
  `showcase_save_category`, `showcase_delete_category`, `showcase_save_item`, `showcase_set_published`,
  `showcase_remove_item`, `showcase_reorder`, `showcase_stats` (papéis owner/staff para mudar).
- Visitante: `showcase_page`, `showcase_model`, `showcase_track` (só grava, com limite por conexão,
  sem IP), `showcase_meta` (prévia do link). Só vitrine publicada, de gráfica com acesso, e só
  modelos publicados de projetos ativos; nunca nome do cliente, notas ou arquivo de impressão.
- Publicar exige WhatsApp; número brasileiro com DDI 55 precisa ter 12 ou 13 dígitos.

## WhatsApp

`https://wa.me/<número da gráfica>?text=<mensagem>` com nome da gráfica, nome e código do modelo,
link do produto e "Origem: vitrine Aval". Duas mensagens: "Quero uma dessa" e "Fazer uma encomenda".
Nenhum pedido é criado automaticamente; o clique vira só estatística (`whatsapp_interest`/`whatsapp_order`).
Preparado para o Aval Flow: os eventos já guardam gráfica, modelo e tipo de contato.

## Testes

- `npm run test:vitrine` (81 verificações no banco: publicação, visitante, 3D, WhatsApp, isolamento
  entre gráficas, remoção, falhas). Também roda dentro de `npm run test:db`.
- `node scripts/vitrine-fluxo.mjs [pasta]` (40 verificações no navegador com o banco local, celular,
  tablet e computador, com capturas).

## Refinamento visual (17/12/2026)

Inspirado em galerias de fotógrafos (Fottufy, Zenfolio, Lightfolio e ShootProof, consultadas em 17/12;
a "Fotvault" não foi encontrada na web). Só visual: nada muda no banco, nos links nem nas regras de publicação.

- Grade: foto grande sem "caixa" em volta, nome e categoria embaixo, selo discreto "Ver em 3D",
  contagem de modelos; celular em 2 colunas; capa mais baixa no computador (até 210 px).
- Página do modelo: Anterior/Próximo, faixa "Outros modelos" (miniaturas estáticas, sem 3D),
  foto do modelo na frente até o 3D aparecer (`onReady` opcional do `MockupStage`), e no
  celular/tablet os botões "Quero uma dessa" e "Fazer uma encomenda" ficam presos embaixo da tela.
- Conferido por `scripts/vitrine-fluxo.mjs` (62 verificações).
- Cores: a vitrine pública usa sempre as cores do painel da Aval (#090D0B, verde #00D879), pedido do Cauã em 17/12. As cores e o fundo salvos no banco (primary_color, secondary_color, theme) continuam guardados, mas não aparecem mais na tela nem no formulário. A capa fica dentro da largura do conteúdo, com a marca da gráfica embaixo dela.
