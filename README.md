# Aval — Mostrou. Aprovou.

Mockup 3D de camisas para malharias e gráficas. A gráfica aplica as artes prontas num modelo 3D, envia o projeto para o cliente aprovar e acompanha as respostas num painel.

## Como funciona

1. A gráfica entra com a conta dela, abre o editor e escolhe o modelo da camisa.
2. Envia as artes prontas, uma para cada parte, e ajusta cores e posição.
3. Clica em **Enviar para aprovação**, informa o cliente e o nome do projeto, e manda o link gerado.
4. O cliente abre o link (sem conta), vê o projeto em 3D e **aprova** ou **solicita alteração** no próprio site.
5. A gráfica acompanha tudo no **Painel de Aprovações**. Se algo mudar, envia uma nova versão pelo mesmo link.

A Aval (antes LUCK) não é um editor de desenho nem um sistema de produção: ela aplica artes prontas no mockup e controla a aprovação delas.

## Editor

O painel tem seis seções:

- **Modelo** — Feminino ou Masculino, e o tipo: Com manga, Gola polo, Mangas compridas ou Basquete.
- **Artes** — um cartão por parte (Frente, Costas e mangas). Cada cartão mostra a miniatura, o estado, e os botões de enviar/substituir e remover.
  - Dá para arrastar a imagem para o cartão.
  - Antes de aplicar aparece uma prévia, com aviso se a resolução for baixa.
  - Formatos: PNG, JPG, WEBP ou SVG, até 25 MB.
  - Com a arte aplicada: Tamanho, Horizontal e Vertical.
- **Cores** — combinações prontas (Azul esportivo, Preto e dourado, Vermelho esportivo, Branco e azul, Preto e branco) e a cor de cada parte, incluindo gola e acabamentos.
- **Visualização** — ângulos da câmera, Girar 360°, Centralizar, iluminação (Estúdio, Suave, Contraste), fundo com desfoque, tela cheia e baixar imagem.
- **Produção** — arquivos para a gráfica: cada peça em tamanho real, mapa técnico e ficha em PDF (veja abaixo).
- **Enviar** — nome do mockup, opção de abrir girando, o envio para aprovação e o link de apresentação.

No celular, o visualizador fica em destaque e as seções abrem numa gaveta na parte de baixo.

O editor não guarda rascunhos: ao recarregar a página, o mockup em edição é perdido. O que fica guardado é o que foi enviado. Um pedido já enviado pode ser aberto de novo no editor pelo painel (**Criar nova versão**).

## Aprovação de pedidos

### Enviar para aprovação

O botão **Enviar para aprovação** pede o nome do cliente, o nome do projeto ou encomenda, uma descrição (o cliente vê) e observações internas (só a gráfica vê). Ao confirmar, o site:

- envia as artes: a cópia leve usada no 3D e o arquivo original, para impressão;
- cria o pedido com a **versão 01** e a imagem do mockup;
- gera o link de aprovação, do tipo `…/?p=código`, com um código secreto difícil de adivinhar.

Com um pedido ligado ao editor, o botão passa a ser **Enviar nova versão**. Arte que não mudou não é enviada de novo.

### Página do cliente

O cliente abre o link sem criar conta e vê só o projeto dele:

- a camisa em 3D, com giro, miniaturas dos lados, zoom e tela cheia;
- nome do projeto, cliente, versão e descrição;
- **Aprovar projeto** (com confirmação e o nome de quem aprova) e **Solicitar alteração** (com o texto do que mudar).

A resposta é registrada no site. O WhatsApp não é usado para aprovar.

### Versões

- Uma versão nunca é alterada. Mudou algo, a gráfica envia a versão seguinte e o pedido volta para **pendente**.
- Cada versão aceita uma única resposta. Repetir o clique, ou abrir o link em vários aparelhos, devolve a resposta já registrada.
- A aprovação de uma versão antiga não vale para a nova. Se o cliente estiver com a página aberta numa versão antiga, o site mostra a nova antes de aceitar a resposta.

### Painel de Aprovações

Área separada do editor (botão **Aprovações** no topo):

- indicadores: total, aguardando aprovação, aprovados, alterações solicitadas e cancelados;
- lista com imagem, projeto, cliente, modelo, datas, versão e situação;
- pesquisa e filtros por situação, cliente, projeto e data de criação;
- atualização automática a cada 30 segundos.

Dentro de cada pedido: visualizar em 3D qualquer versão, copiar ou reenviar o link, revogar o link e gerar um novo, editar as informações, criar nova versão, cancelar e reabrir, excluir, ver a resposta do cliente, o histórico completo e baixar o mockup e as artes de cada versão.

As situações são só quatro: pendente, aprovado, alteração solicitada e cancelado.

### Excluir um pedido

**Excluir pedido** (nos detalhes do pedido) serve para limpar o painel de testes e envios errados. É diferente de cancelar:

| | Cancelar | Excluir |
| --- | --- | --- |
| Pedido no painel | Continua, como cancelado | Some |
| Link do cliente | Mostra "pedido cancelado" | Deixa de existir |
| Artes, versões, respostas e histórico | Continuam guardados | São apagados |
| Dá para voltar atrás | Sim (Reabrir pedido) | Não |

- A dona da gráfica exclui qualquer pedido; quem é da equipe, só os que enviou.
- Se o pedido tem uma versão aprovada, o site avisa antes que o registro da aprovação também será apagado.
- Os arquivos são apagados logo depois do pedido. Se a internet cair no meio, o painel termina a limpeza na próxima vez que abrir.
- Quem já tinha aberto o endereço direto de uma imagem pode continuar vendo a cópia guardada pelo navegador por até 1 hora.
- Fica um registro interno mínimo (nome do projeto e do cliente, quem excluiu e quando), sem as artes.

### Link de apresentação

O antigo "Gerar link" continua na aba Enviar como **link de apresentação** (`…/?m=abc123`): mostra só o 3D, sem aprovação. Serve para uma prévia ou um orçamento. Links antigos (com tudo no endereço, sem artes) continuam abrindo.

### O que ainda falta

- aviso automático no WhatsApp da gráfica (as respostas já entram numa fila no banco, uma por versão);
- pacote técnico (ficha, mapa e peças) guardado em cada versão;

## Configurações da gráfica

Em **Configurações** (`#/configuracoes`, engrenagem na barra do topo):

- **Gráfica**: nome, logo (aparece na página de aprovação do cliente) e WhatsApp.
- **Equipe**: quem tem acesso, convites pendentes, convidar e remover pessoas. Quem é removido perde o acesso na hora. Mostra os lugares usados do plano.
- **Medidas**: tabela de medidas por modelo e tamanho, salva na conta.
- **Preferências**: modelo que abre no editor, tamanho e resolução padrão da Produção, medidas de exemplo e a mensagem que vai com o link para o cliente (`{cliente}`, `{projeto}`, `{grafica}`, `{link}`).
- **Plano e conta**: assinatura e atalho para senha e aparelhos.

Só a dona muda nome, logo, equipe e preferências; a equipe vê e preenche medidas. Tudo é conferido no servidor (seção "10. CONFIGURAÇÕES DA GRÁFICA" do `setup.sql`).

## Arquivos para produção

A aba **Produção** gera o pacote técnico para a gráfica ou malharia. Nada é captura de tela: cada peça é redesenhada do zero, a partir do arquivo original da arte e das mesmas regras de posição do editor.

### Peças de cada modelo

As peças são lidas do próprio modelo 3D, então cada modelo tem o seu mapa:

| Modelo | Peças |
|---|---|
| Com manga / Mangas compridas | Frente, Costas, Manga esquerda, Manga direita, Gola |
| Gola polo | as mesmas, mais Vista dos botões (externa) e (interna) |
| Basquete | Frente, Costas, Gola, 2 Barras e 4 Vieses das cavas |

Esquerda e direita consideram a camisa vista de frente. Gola, barras, vieses e vistas não recebem arte: saem na cor escolhida.

### Medidas reais

O modelo 3D não está em escala real, então **as medidas em centímetros não são calculadas nem estimadas**: precisam ser cadastradas, por modelo e por tamanho (PP a XGG). A medida de cada peça é a largura e a altura do retângulo que envolve o molde.

- Com conta, as medidas ficam salvas **na conta da gráfica** (banco, `shops.measures`) e valem para toda a equipe, em qualquer aparelho. Dá para preencher peça por peça na aba Produção ou a tabela inteira em **Configurações > Medidas** (frente, costas e mangas de cada modelo e tamanho). Uma gráfica nunca vê as medidas de outra.
- Medidas que estavam só no navegador (versões antigas) vão sozinhas para a conta no primeiro acesso.
- Sem Supabase (modo demonstração), ficam no navegador.
- `OFFICIAL_MEASUREMENTS` em [`src/production/measurements.js`](src/production/measurements.js) vale para todas as gráficas, abaixo da tabela de cada uma.
- Peça sem medida não é exportada, e o botão de gerar fica bloqueado até cadastrar ou desmarcar a peça.

#### Medidas de teste

Para experimentar o sistema antes de ter a tabela da malharia, há um conjunto de **medidas de teste** em `TEST_MEASUREMENTS` (mesmo arquivo). São medidas de peça pronta publicadas por lojas na internet (largura × comprimento e, em alguns casos, comprimento da manga), não do molde. Quando elas estão em uso:

- a tela mostra um aviso vermelho e marca cada peça com "Teste";
- o mapa técnico e a ficha saem com a faixa "MEDIDAS DE TESTE — NÃO USAR EM PRODUÇÃO";
- a pasta do pacote se chama `PRODUCAO_TESTE_…`.

Gola, vistas, barras e vieses não têm medida publicada e ficam sem cadastro. Digitar uma medida por cima, ou preencher a tabela oficial, substitui a de teste. Com conta, quem liga ou desliga é a gráfica, em **Configurações > Preferências > Medidas de exemplo** (desligado por padrão). `USE_TEST_MEASUREMENTS` vale só para o modo demonstração, sem Supabase.

A tela também avisa quando a proporção digitada difere da peça do modelo 3D e quando a arte fica com poucos DPI no tamanho real.

### O que vem no pacote

**Gerar pacote para gráfica** baixa um ZIP com:

```
PRODUCAO_<NOME>_<TAMANHO>/
├── FRENTE.jpg, COSTAS.jpg, MANGA_ESQUERDA.jpg, ...   # uma peça por arquivo, escala 1:1
├── FRENTE.png, ...            # opcional: só a arte, com fundo transparente
├── MAPA_TECNICO.jpg           # todas as peças lado a lado, com cotas
├── MAPA_TECNICO.pdf
└── FICHA_TECNICA.pdf          # ficha (página 1) + mapa de peças (página 2)
```

- Resolução de 300, 200 ou 150 DPI. A resolução vai gravada dentro do JPG e do PNG, então o programa da gráfica abre o arquivo já no tamanho certo em centímetros.
- Cada arquivo de peça é o retângulo que envolve o molde, com a arte sobre a cor da peça. O contorno de corte aparece no mapa técnico.
- As imagens saem no sentido do lado direito do tecido, sem espelhar.
- Sangria e margem de costura não são acrescentadas.
- Se o aparelho não aguentar a imagem na resolução pedida (comum em celulares), o site gera numa resolução menor e informa isso na ficha.
- Cada arquivo também pode ser baixado sozinho.

## Configurar o Supabase

Precisa ser feito uma vez.

1. Crie um projeto em [supabase.com](https://supabase.com) (o plano gratuito serve).
2. No painel, abra **SQL Editor**, cole o conteúdo de [`supabase/setup.sql`](supabase/setup.sql) e clique em **Run**. Isso cria as tabelas (gráficas, pedidos, versões, histórico e notificações), as regras de acesso e as pastas de arquivos. Pode rodar de novo sempre que o arquivo mudar: não apaga dados.
3. Em **Project Settings > API**, copie a **Project URL** e a chave pública (**anon public** ou **Publishable key**).
4. Na pasta do projeto, copie `.env.example` para `.env.local` e preencha:

   ```
   VITE_SUPABASE_URL=https://seu-projeto.supabase.co
   VITE_SUPABASE_ANON_KEY=sua-chave-publica
   ```

5. Em **Authentication > Users > Add user**, crie a conta da gráfica com um e-mail que esteja na lista de convites (o primeiro fica no fim do `setup.sql`) e marque **Auto Confirm User**.
6. Em **Authentication > Sign In / Providers**, desligue **Allow new users to sign up**.
7. Reinicie o `npm run dev` (ou gere o build de novo).

Notas:

- Use só a chave **pública**. A chave `service_role` (secreta) nunca deve ir para o site.
- O `.env.local` não vai para o GitHub. No serviço onde o site for publicado, cadastre as mesmas duas variáveis.
- O editor pede e-mail e senha. A página do cliente continua aberta para quem tem o link. Quem garante a proteção são as regras do `setup.sql`, conferidas no servidor: cada gráfica só enxerga e altera os próprios dados.
- Só entra quem tem convite. Para liberar outra gráfica, acrescente o e-mail e o nome dela na tabela `shop_invites` (há um exemplo no fim do `setup.sql`).
- Para trocar a senha ou bloquear uma conta, use **Authentication > Users** no painel.
- Sem o Supabase configurado, o editor abre sem login e o link vai sem as artes.

## Banco de dados

Tudo o que precisa ser confiável é decidido no servidor, pelas funções do [`supabase/setup.sql`](supabase/setup.sql). O site não escreve nas tabelas: só chama essas funções.

| Tabela | Guarda |
| --- | --- |
| `shops`, `shop_members`, `shop_invites` | Gráficas, quem pode entrar em cada uma e os convites |
| `orders` | Pedidos de aprovação: projeto, cliente, situação e o código do link |
| `order_versions` | Cada versão enviada, com as artes, a resposta do cliente e os arquivos técnicos |
| `order_events` | Histórico de tudo o que aconteceu no pedido |
| `notifications` | Fila de avisos para o WhatsApp da gráfica (no máximo um por versão) |
| `order_deletions` | Registro dos pedidos excluídos e fila de limpeza dos arquivos deles |

Regras principais:

- Situações do pedido: pendente, aprovado, alteração solicitada e cancelado. Não há etapas de produção.
- Uma versão nunca é alterada. Mudou a arte, cria-se a versão seguinte, e o pedido volta para pendente.
- Cada versão aceita uma única resposta do cliente. Repetir o clique devolve a resposta já registrada, sem novo aviso.
- A aprovação de uma versão antiga não vale para a nova.
- O link do cliente pode ser revogado ou trocado pela gráfica.
- Nada é apagado sozinho. Arquivos só podem ser apagados depois que a gráfica exclui o pedido deles; os de pedidos ativos são intocáveis.

Para testar as regras num banco local, sem tocar no Supabase:

```
npm run test:db
```

### Ambiente de testes local

Para experimentar o site inteiro (login, envio, página do cliente e painel) sem mexer no Supabase de verdade:

```
npm run test:local
```

Abre em `http://localhost:5180`, ligado a uma imitação do Supabase que roda no próprio computador, com as mesmas regras do `setup.sql`. As contas de teste e a senha estão em [`supabase/tests/servidor-local.mjs`](supabase/tests/servidor-local.mjs). Tudo some ao desligar.

Para ver a página como um cliente sem login, abra o link de aprovação trocando `localhost` por `127.0.0.1`. No mesmo navegador em que a gráfica está logada, o link abre como **Prévia da gráfica** e a visita não entra no histórico.

## Como rodar no computador

Precisa do [Node.js](https://nodejs.org/) instalado.

```bash
npm install      # instala as dependências (só na primeira vez)
npm run dev      # abre em http://localhost:5173
```

Outros comandos:

| Comando | O que faz |
|---|---|
| `npm run build` | Gera a versão final do site na pasta `dist/` |
| `npm run preview` | Abre a versão final em `http://localhost:4173/LUCK/`, igual ficaria publicada |
| `npm run deploy` | Publica a pasta `dist/` no GitHub Pages (branch `gh-pages`) |
| `npm run lint` | Verifica o código |

> O repositório é privado. Publicar no GitHub Pages a partir de repositório privado exige um plano pago do GitHub.

## Modelos 3D

Os modelos ficam em `public/models/`:

```
public/models/
├── masc/
│   ├── manga.glb      # Com manga
│   ├── polo.glb       # Gola polo
│   └── longa.glb      # Mangas compridas
├── fem/
│   ├── manga.glb
│   ├── polo.glb
│   └── longa.glb
└── lakers-short-sleeve.fbx   # Basquete
```

### Trocar ou atualizar um modelo

Basta substituir o arquivo com o mesmo nome. As partes da camisa são reconhecidas sozinhas, sem mexer no código, desde que as malhas do `.glb` tenham estes nomes:

| Nome da malha | Vira |
|---|---|
| `front` | Frente |
| `back` | Verso |
| `left_sleeve` / `right_sleeve` | Mangas |
| `neck` | Gola (cor de acabamento) |
| nomes com `inside` ou `interior` | Forro interno (fica por dentro) |
| `button1`, `button2`… | Botões (mantêm a cor própria) |

Se o modelo vier de frente para o lado, ele é girado automaticamente para olhar para a câmera.

### Modelos pesados

Arquivos exportados com animação de tecido podem passar de 50 MB. Para deixar o arquivo leve (a forma da camisa continua a mesma):

```bash
node scripts/strip-glb.cjs "arquivo-original.glb" "public/models/masc/polo.glb"
```

## Estrutura do código

```
src/
├── App.jsx           # Estado do mockup, publicação e as duas telas (editor e cliente)
├── Editor.jsx        # Painel do editor com as seis seções
├── SendDialog.jsx    # Janela "Enviar para aprovação" e "Enviar nova versão"
├── ApprovalPage.jsx  # Página do cliente: vê o projeto e aprova ou solicita alteração
├── OrdersPanel.jsx   # Painel de Aprovações: indicadores, lista, pesquisa e filtros
├── OrderDetail.jsx   # Detalhes de um pedido: versões, histórico, link e ações
├── orders.js         # Pedidos: envio dos arquivos e chamadas às funções do banco
├── MockupStage.jsx   # Visualizador 3D de um mockup pronto (cliente e prévia no painel)
├── ClientView.jsx    # Página do link de apresentação (só mostra o 3D)
├── Modal.jsx, Toast.jsx, StatusBadge.jsx, AdminNav.jsx, hooks.js   # Peças de interface reaproveitadas
├── Viewer.jsx        # Cena 3D: enquadramento, câmera, luz de estúdio, fundo e miniaturas
├── ViewBar.jsx       # Barra de ângulos, giro, zoom, centralizar e tela cheia
├── TShirtModel.jsx   # Carrega o modelo e aplica artes e cores (com cache)
├── shirtParts.js     # Separa as partes da camisa, encaixa a arte e lista as peças de produção
├── artFiles.js       # Lê e valida os arquivos de arte
├── auth.js           # Login do editor (Supabase Auth)
├── Login.jsx         # Tela de entrada do editor
├── cloud.js          # Envia e lê mockups no Supabase Storage
├── link.js           # Monta e lê o link do cliente
├── config.js         # Modelos, cores prontas, luzes e contato
├── production/
│   ├── Production.jsx    # Aba Produção: conferência, medidas e exportação
│   ├── measurements.js   # Tamanhos e tabela de medidas reais
│   ├── render.js         # Peças em escala real, mapa técnico e ficha
│   └── files.js          # DPI nos arquivos, ZIP e PDF
└── CSS/app.css       # Visual do sistema
public/
├── models/           # Modelos 3D
└── previews/         # Miniaturas dos modelos (também usadas se o aparelho não abrir 3D)
supabase/
├── setup.sql         # Banco de dados, regras de acesso e armazenamento
└── tests/            # Testes do banco (npm run test:db) e ambiente local (npm run test:local)
scripts/
└── strip-glb.cjs     # Remove animações de arquivos .glb pesados
```

Contato e nome da empresa ficam em `src/config.js` (`COMPANY`).

## Tecnologias

- [React 18](https://react.dev/) + [Vite 5](https://vitejs.dev/)
- [Three.js](https://threejs.org/) com [React Three Fiber](https://docs.pmnd.rs/react-three-fiber) e [Drei](https://github.com/pmndrs/drei)
- [Supabase Storage](https://supabase.com/docs/guides/storage) para guardar os mockups publicados
- Inter (fonte) e Font Awesome (ícones)

## Contato

- WhatsApp: +55 93 98410-2544
- E-mail: luckfrost100@gmail.com
