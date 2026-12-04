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

- `src/showcase/LoginExperience.jsx`: layout da tela, catálogo, controles, camada da abertura,
  fallback sem WebGL, botão "Entrar" do celular. Não importa three.js (aparece na hora).
- `src/showcase/ShowcaseScene.jsx`: carregado sob demanda. Um único `<Canvas>`: luzes próprias,
  linha do tempo, giro, mouse/arraste/roda, troca de modelo (apaga a luz, troca, acende).
- `src/showcase/catalog.js`: lista de modelos a partir de `config.js`.
- `src/showcase/showcase.css`: estilos com prefixo `.lx-`/`.sc-`.
- `public/showcase/*.webp`: miniaturas escuras tiradas do próprio 3D (7 arquivos, ~3 KB cada).
- `scripts/vitrine-miniaturas.cjs`: refaz as miniaturas se um modelo mudar.

## Arquivos modificados

- `src/Login.jsx`: o formulário passou a ficar dentro de `<LoginExperience>`; o logo pequeno que
  ficava dentro do cartão foi para o topo do painel. Nada da lógica de entrar mudou.

Nenhum arquivo do editor, da página do cliente (`ClientView`, `ApprovalPage`, `MockupStage`,
`Viewer`), do banco (`supabase/`) ou das APIs (`api/`) foi alterado.

## Isolamento da página do cliente

- A seleção da vitrine é um `useState` dentro de `LoginExperience`: não vai para URL, banco,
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
