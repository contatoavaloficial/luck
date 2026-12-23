# Página inicial da Aval (`#/`)

Vale desde o redesign de 22/12/2026 (briefing "Projeto de redesign, landing page Aval Group"). O
histórico das versões anteriores, com abertura de 7 s e login junto, está no fim deste arquivo.

## Como a página carrega
- Visitante sem sessão em `#/`: `src/main.jsx` carrega só a página inicial. O resto do sistema é
  buscado 6 s depois ou quando a pessoa clica para outra rota (`#/entrar`, `#/teste`, `#/assinar`).
- Com sessão, link de cliente ou aviso de link de e-mail: `App.jsx` abre direto, como antes.
- O 3D espera a primeira pintura. Com economia de dados aparece a foto e o botão "Ver em 3D"; sem WebGL, a foto.

## Direção visual
Estúdio fotográfico escuro (#090D0B) alternado com seções claras (#E8EEEB); o uniforme é a parte
colorida; verde #00D879 só em ações e no fechamento. Montserrat nos títulos, Inter no texto.

## Seções e arquivos
| Seção | id | Arquivo |
| --- | --- | --- |
| Menu e abertura | `topo` | `LandingPage.jsx` |
| Problema, antes e com a Aval | `problema` | `LandingSections.jsx` |
| Aval Studio (3D que o visitante mexe) | `studio` | `LandingDemos.jsx` (`StudioDemo`) |
| Aval Showcase (telas reais) | `showcase` | `LandingSections.jsx` |
| Aval Flow (aprovação simulada) | `flow` | `LandingDemos.jsx` (`ApprovalDemo`) |
| Módulos e Intelligence | `plataforma` | `LandingSections.jsx`, `LayersDemo` |
| Para quem é | `para-quem` | `LandingSections.jsx` |
| Começar, planos, perguntas, fim, rodapé | `como-comecar`, `planos`, `perguntas` | `LandingSections.jsx` |

`Shirt3D.jsx` junta cena 3D, foto e carregamento; `kits.js` desenha os uniformes fictícios e `arts.js` entrega ao 3D; `Icon.jsx`
são os ícones em SVG; `src/Terms.jsx` são os termos usados no rodapé, no cadastro e no teste.

## Regras
- Só entra o que está no ar. Intelligence (AI Studio) está marcada "Em desenvolvimento": ao abrir para
  todos (`studio_config.open_to_all`), trocar a etiqueta e o texto em `LandingSections.jsx`.
- Planos, preços, limites, vagas e prazo vêm do banco (`list_plans`), nunca escritos na página.
- O suporte por WhatsApp é de assinantes. O contato público é o comercial.
- O texto de compartilhamento do `index.html` é neutro porque o link de aprovação do cliente usa o mesmo.
- Nada das demonstrações é salvo.
- Uniformes da abertura: lista `KITS` em `LandingPage.jsx`, artes em `src/showcase/kits.js` (cobrem frente,
  costas e mangas; as capturas do sistema usam as mesmas). Só times e patrocinadores fictícios, sem marcas de clubes ou fornecedoras.

## Refazer as imagens
1. `node scripts/telas-pagina-inicial.mjs` (telas do sistema com gráfica fictícia).
2. `node scripts/camisas-pagina-inicial.mjs <endereço> <pasta>` (camisas recortadas).
3. `python3 scripts/telas-pagina-inicial-webp.py <pasta>` para cada pasta.

## Testes
`npm run test:inicial` (preparo no topo de `scripts/pagina-inicial.mjs`).

## Falta
- Texto da política de privacidade e dados da empresa (razão social, CNPJ) para o rodapé.
- Medir o 3D em celulares reais.

---

# Histórico

# Tela de login: apresentação cinematográfica e vitrine 3D

Acompanhamento da nova tela de entrada da Aval (pedido do Cauã, 04/12/2026).
Conceito: **AVAL — Mostrou. Aprovou.**

## Objetivo

Transformar a tela de login numa apresentação comercial: a gráfica vê a qualidade do mockup 3D
antes de entrar, com uma abertura de ~7 s usando o modelo real, a camisa continuando em 3D depois
e uma vitrine com todos os modelos da plataforma. O login continua o mesmo e sempre acessível.

## Referências usadas

- Apresentações de produto da Apple (luz de estúdio passando pelo produto, câmera que recua).
- Catálogos premium do Awwwards/Behance (miniaturas escuras, seleção discreta).
- three.js / react-three-fiber (câmera, luzes, `frameloop="demand"`). GSAP estava instalado, mas
  a linha do tempo roda dentro do laço do 3D (um `useFrame`), sem biblioteca extra.

## O que já existia e foi reaproveitado

| Recurso | Onde | Uso na vitrine |
| --- | --- | --- |
| Carregador de modelos com cache (3), cópia por visualizador e liberação de memória | `src/TShirtModel.jsx` | usado **sem alteração** |
| Lista de modelos e estilos | `src/config.js` (`GENDERS`, `STYLES`) | a vitrine monta a lista a partir dela |
| Aplicação de arte nas peças | `src/shirtParts.js` | logo Aval de demonstração no peito |
| Logo e slogan | `src/Brand.jsx`, `public/brand/` | marca da abertura e do painel |
| Formulário de login (código por e-mail, senha, esqueci a senha, assinar) | `src/Login.jsx` | mesmo formulário, só o layout em volta mudou |

## Modelos 3D identificados (todos aparecem na vitrine)

| Vitrine | Arquivo | Tamanho |
| --- | --- | --- |
| Camiseta manga curta (Masculino) — modelo da abertura | `public/models/masc/manga.glb` | 0,5 MB |
| Camisa polo (Masculino) | `public/models/masc/polo.glb` | 0,9 MB |
| Camiseta manga longa (Masculino) | `public/models/masc/longa.glb` | 0,9 MB |
| Camiseta manga curta (Feminino) | `public/models/fem/manga.glb` | 0,8 MB |
| Camisa polo (Feminino) | `public/models/fem/polo.glb` | 0,8 MB |
| Camiseta manga longa (Feminino) | `public/models/fem/longa.glb` | 0,8 MB |
| Regata de basquete | `public/models/basquete.glb` | 4,2 MB |

Os GLBs têm só malha e materiais (sem texturas). O relevo de malha do tecido é gerado no navegador
(normal map de 128 px) e aplicado só na cópia da vitrine.

## Estrutura da tela

**Computador (≥1181 px):** coluna esquerda com logo, slogan, apresentação curta, frases de
benefício (troca suave a cada ~4 s) e o formulário; centro com a camisa 3D grande, nome do modelo
e barra de controles (Frente, Costas, Lateral, afastar, aproximar, girar/parar, ver a apresentação
de novo); coluna direita "Explore nossos modelos 3D" com as 7 miniaturas.

**Notebook / tablet deitado (821–1180 px):** o catálogo vira uma faixa horizontal embaixo da camisa.

**Celular e tablet em pé (≤820 px):** logo e slogan no topo, camisa em destaque, faixa horizontal de
miniaturas, depois o formulário. Um botão verde "Entrar na sua gráfica" fica fixo embaixo enquanto o
formulário está fora da tela e leva direto ao campo de e-mail. Arrastar na camisa gira só na
horizontal; a rolagem vertical da página continua livre. Sem rolagem horizontal (testado em 320 px).

## Sequência da abertura (só na primeira visita)

| Tempo | Cena |
| --- | --- |
| 0–1,5 s | Tela preta; câmera colada no tecido perto da gola (malha, costura, acabamento); luz lateral surge na borda direita |
| 1,5–3,5 s | Refletor com faixa vertical passa da direita para a esquerda; contraluz verde #028D3E discreto nas bordas |
| 3,5–5,5 s | Câmera recua, pequena rotação revela o volume; luz principal e preenchimento acendem |
| 5,5–7 s | Câmera assenta; logo Aval com reflexo sutil e "Mostrou. Aprovou." |
| depois | Painel e catálogo entram; camisa fica girando devagar (~40 s por volta), com respiração leve de câmera e acompanhando o mouse |

- A abertura só começa quando o modelo terminou de baixar (antes disso, tela preta). Se demorar mais
  de 6 s, a tela de login aparece direto.
- Pular: botão "Pular apresentação", tecla Esc/Enter/Tab/espaço, ou tocar/focar o formulário.
- Visitas seguintes: só um acender de luz de ~1,4 s. A flag `aval:apresentacao-vista` no
  `localStorage` não tem nada pessoal.
- Com `prefers-reduced-motion`: sem abertura, sem giro automático e sem acompanhar o mouse.

## Componentes criados

- `src/showcase/LandingPage.jsx`: layout da tela, catálogo, controles, camada da abertura,
  fallback sem WebGL, botão "Entrar" do celular. Não importa three.js (aparece na hora).
- `src/showcase/ShowcaseScene.jsx`: carregado sob demanda. Um único `<Canvas>`: luzes próprias,
  linha do tempo, giro, mouse/arraste/roda, troca de modelo (apaga a luz, troca, acende).
- `src/showcase/catalog.js`: lista de modelos a partir de `config.js`.
- `src/showcase/landing.css` (antes `showcase.css`): estilos com prefixo `.lx-`/`.sc-`.
- `public/showcase/*.webp`: miniaturas escuras tiradas do próprio 3D (7 arquivos, ~3 KB cada).
- `scripts/vitrine-miniaturas.cjs`: refaz as miniaturas se um modelo mudar.

## Arquivos modificados

- `src/Login.jsx`: desde 22/12/2026 o login é uma página própria (`#/entrar`), separada da página
  inicial (`#/`, `LandingPage`), que só tem informação e o menu do topo com "Entrar". Rotas do
  sistema sem sessão (ex.: `#/aprovacoes`) e avisos de sessão encerrada também abrem o login.
  Quem já está logado continua caindo direto no editor em `#/`. "Sair" leva para `#/entrar`.

Nenhum arquivo do editor, da página do cliente (`ClientView`, `ApprovalPage`, `MockupStage`,
`Viewer`), do banco (`supabase/`) ou das APIs (`api/`) foi alterado.

## Isolamento da página do cliente

- A seleção da vitrine é um `useState` dentro de `LandingPage`: não vai para URL, banco,
  `localStorage` nem para outro componente.
- `App.jsx` decide a página do cliente (`?p=`, `?m=`, `?view=client`) **antes** de chegar ao login,
  então a vitrine nem é montada nesses links.
- O carregador compartilhado (`TShirtModel`) não foi alterado. A vitrine mexe só nos materiais da
  cópia dela (o carregador já dá uma cópia por visualizador).

## Desempenho

- Formulário e catálogo carregam sem esperar o 3D. O código da cena é um pedaço separado
  (~12 KB, gzip 5 KB) e o three.js já é o mesmo pedaço usado pelo editor.
- Só o modelo da abertura (0,5 MB) é baixado no início; os outros quando escolhidos. Cache de 3
  modelos; os mais antigos são liberados da memória.
- `frameloop="demand"` com laço próprio: limite de 60 FPS (45 no celular, 30 em aparelhos
  modestos), pausa com a aba em segundo plano, quando a camisa sai da tela (rolou até o formulário)
  e quando nada está se mexendo.
- Resolução limitada (DPR até 1,75; 1,25 em aparelhos modestos), texturas de arte 1024 no celular.
- Sem sombras em tempo real: piso com sombra de contato é um plano com gradiente.
- Contexto WebGL perdido: a cena é recriada sozinha. Sem WebGL: imagem do modelo e login direto.
- Sem vídeo.

## Testes realizados (04/12/2026, Playwright + Chromium com renderização por software)

Apresentação
- [x] Abertura completa: close no tecido, faixa de luz da direita para a esquerda, recuo com rotação,
  marca com slogan, transição para o login (quadro a quadro).
- [x] Pular pelo botão e pelo Esc; segunda visita sem a abertura longa; menos movimento sem abertura.

Vitrine
- [x] Os 7 modelos aparecem, miniaturas tiradas dos modelos reais.
- [x] Seleção destaca a miniatura e mostra o nome; troca sem tela branca.
- [x] Só `masc/manga.glb` baixado no início; cada outro baixado uma vez, ao ser escolhido.
- [x] Frente/Costas/Lateral, aproximar/afastar, girar/parar.

Login
- [x] Focar o e-mail durante a abertura mostra o formulário na hora.
- [x] "Receber código no e-mail" chama o Supabase e abre o campo do código; "Usar outro e-mail".
- [x] Senha errada mostra o erro; "Esqueci minha senha" volta para o código com o aviso.
- [x] "Assine agora" continua.

Cliente
- [x] Dois links de aprovação reais (dados do banco, servidos por mock) e dois links antigos
  (`?view=client`, `shirt=classic`, `color=`): capturas antes e depois da mudança idênticas (nenhum
  pixel com diferença relevante), mesmos textos, e o código da vitrine não é baixado nessas páginas.
- [x] Nada foi escrito no banco; pedidos, versões e histórico não são tocados pela vitrine.

Responsividade
- [x] 1920×1080, 1366×768, 1024×768 (toque), iPad Mini, iPhone 13, iPhone SE (320 px): sem rolagem
  horizontal, botão de entrar com 48 px de altura.
- [x] Sem WebGL: imagem do modelo, catálogo troca a imagem.

## Problemas encontrados

- O app.css esconde o slogan abaixo de 520 px; a tela de login força ele a aparecer.
- O `body` do site tem `text-transform: lowercase`; a vitrine usa `none` para os nomes.
- O primeiro teste usava a luz de área (RectAreaLight), que acrescentava ~100 KB (gzip). Trocada
  por um refletor com faixa projetada: mesmo efeito, 5 KB.

## Pendências

- Medir FPS e memória num celular real (o teste daqui usa GPU por software, que não mede GPU).
- A regata de basquete tem 4,2 MB: vale gerar uma versão mais leve só para a vitrine.
- Se trocarem um modelo em `public/models/`, refazer a miniatura com `scripts/vitrine-miniaturas.cjs`.

---

# Atualização 2 (04/12/2026): demonstração antes do login, vidro e tela cheia

## Funcionalidades solicitadas
1. **Demonstração pública antes do login/cadastro**: camiseta 3D com troca de cor em tempo real, giro e ângulos; selo "Demonstração gratuita · sem login"; chamada "Experimente o AVAL antes de começar." com botão "Começar agora" (vai para `#/assinar`).
2. **Paleta de cores** centralizada logo abaixo da camiseta, acima dos controles: título "ESCOLHA A COR DA CAMISETA", 11 cores (Branco, Preto, Cinza, Vermelho, Azul, Azul-marinho, Verde, Amarelo, Laranja, Rosa, Roxo) + seletor de cor livre.
3. **Glassmorphism** em login, cadastro (`#/assinar`), recuperação de senha e modal da conta: vidro escuro translúcido, desfoque, bordas finas com reflexo, sombras suaves, animação de entrada, campos e botões de vidro, verde #028D3E discreto. Só visual.
4. **Abertura sempre em tela cheia**: o 3D ocupa 100% da largura e altura; a camisa nunca é cortada e é enquadrada no espaço livre de cada tela.

## O que já existia
- Vitrine 3D (round 1) com seleção de modelo, giro, ângulos, zoom e abertura de 7 s.
- `TShirtModel.jsx` já separa, em cada GLB, as malhas de tecido (frente, costas, mangas), gola/punhos (`trim`), costuras e a área de arte. A paleta usa essa separação: **não foi alterado**.

## O que mudou
| Arquivo | Mudança |
| --- | --- |
| `src/showcase/LandingPage.jsx` | Estado local `color` (não salvo), paleta abaixo da camisa, selo de demonstração, chamada "Experimente o AVAL", logo do peito clara/escura conforme a cor. |
| `src/showcase/ShowcaseScene.jsx` | Canvas em tela cheia; enquadramento por `setViewOffset` no espaço livre medido do CSS (`.lx-frame`, paleta e controles); cor aplicada só ao tecido, gola/acabamentos mantêm a cor própria; transição de cor de 320 ms sem tocar em câmera, giro ou abertura. |
| `src/showcase/showcase.css` | Layout reescrito em camadas: 3D fixo atrás, painéis de vidro na frente; regras para notebook baixo, tablet e celular. No celular a camisa fica no topo e rola com a página. |
| `src/CSS/auth-glass.css` (novo) | Visual de vidro das telas de autenticação. Importado em `Login.jsx` e `Signup.jsx` (1 linha cada). |

Regras de autenticação, cadastro, recuperação de senha, permissões, banco, APIs e a página de aprovação do cliente **não foram alterados**.

## Como a cor é aplicada
- Uma única instância do modelo por vez (a mesma do round 1); a troca de cor só muda `material.color` dos materiais de tecido já clonados da instância: nenhum material ou modelo novo é criado.
- A arte do peito (logo de demonstração) é a textura de arte do `TShirtModel`, refeita só quando a cor muda (a anterior é liberada da GPU).
- Gola, punhos e acabamentos (`trim`) ficam sempre na cor própria (#141414). Costuras seguem a peça a que pertencem.
- Funciona com os 7 modelos (cada GLB é classificado ao carregar; regata de basquete e polos incluídos).

## Testes (Playwright + Chromium, renderização por software) — 43/43 passaram
- Abertura em tela cheia: canvas = viewport (1440×900, posição 0,0).
- Selo de demonstração visível; chamada e botão "Começar agora" → `#/assinar`.
- As 11 cores trocam a camiseta sem login; seletor livre funciona; trocar cor não reinicia a abertura.
- Nada é gravado: nenhuma requisição POST/PATCH/PUT/DELETE; localStorage só com `aval:apresentacao-vista`.
- Login por código, senha errada, "Esqueci minha senha", link "Assine agora" continuam funcionando; cadastro com vidro e campos intactos.
- Modelos baixados sob demanda, cache sem novo download, sem erros no console.
- Sem rolagem horizontal em 1920, 1366, 1024, 768, 390 e 320 px; botão de entrar com 48 px.
- Pular/Esc, menos movimento e sem WebGL continuam funcionando.
- Página do cliente (`?p=` ×2, `?view=client` ×2): capturas iguais às de antes (0 pixels diferentes acima do limiar).
- Capturas revisadas: desktop (branco, preto, polo amarela, regata roxa, polo feminina laranja), notebook 1280×680, tablet 1024×768, iPhone 13.

## O que falta
- Medir FPS num celular real (o ambiente de teste não tem GPU).
- Arquivo `basquete.glb` mais leve (4,2 MB) para a vitrine.

---

# Atualização 3 (04/12/2026): iluminação de estúdio e fundo adaptativo

**Pedido:** camisetas escuras sumiam no fundo preto. Agora a vitrine tem um estúdio 3D que se adapta à cor escolhida, mantendo o visual escuro da Aval.

## Como funciona
- `studioTone(cor)` em `ShowcaseScene.jsx` calcula, a partir da luminosidade e da saturação da cor:
  - **fundo** (CSS, atrás do canvas transparente): grafite fosco com gradiente vertical, softbox descendo de cima, halo difuso atrás da peça e um toque bem dessaturado do matiz nos cantos. Peça preta → grafite mais claro + halo mais forte; peça branca → fundo mais escuro + halo cinza suave; coloridas → grafite neutro.
  - **luzes** (só brancas/neutras na peça, para não alterar a cor real): luz principal, preenchimento, recorte de cima, ambiente (PMREM já existente) e duas novas: softbox superior e contraluz traseiro. Em peça escura o contraluz verde vira quase branco para recortar a silhueta.
- O halo segue o centro da camisa na tela (mesmo cálculo do enquadramento), via variáveis CSS `--st-x/--st-y/--st-size`.
- Transição: a cor já muda em 320 ms; as luzes são amortecidas e as cores do fundo usam `@property` com transição de 0,7 s. Câmera, giro e abertura não são tocados.
- Movimento sutil: halo "respira" (9 s) e o softbox desliza devagar (22 s), só com `opacity`/`transform`; desligados com "reduzir movimento". O contraluz 3D deriva levemente só enquanto a cena já está animando.
- Interruptor discreto **"Iluminação inteligente"** no canto superior direito do palco (ligado por padrão; não é salvo). Desligado = fundo e luzes exatamente como antes.
- Custo: 2 luzes direcionais a mais, nenhuma sombra nova, nenhuma instância extra do GLB; o fundo é CSS (sem custo de GPU no WebGL).

## Testes
- Preta, branca, cinza, vermelha, azul e verde com o giro parado na frente: todas visíveis; preta com silhueta, gola e mangas legíveis (comparada com o modo desligado, onde quase some).
- Preta na polo, regata e manga longa feminina: visíveis.
- Celular (iPhone 13): preta e branca.
- Fluxos (43/43) e página do cliente (4 capturas, 0 pixels diferentes) repetidos sem falhas.
