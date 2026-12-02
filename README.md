# LUCK — Seu Estilo!

Mockup 3D de camisas para malharias e gráficas. A malharia aplica as artes prontas num modelo 3D e manda um link para o cliente ver e aprovar.

## Como funciona

1. A malharia abre o editor e escolhe o modelo da camisa.
2. Envia as artes prontas, uma para cada parte.
3. Ajusta cores e posição quando precisar.
4. Gera um link e manda para o cliente (WhatsApp, por exemplo).
5. O cliente abre o link, vê o mockup em 3D e aprova ou pede ajuste.

O LUCK não é um editor de desenho: ele só aplica artes prontas no mockup.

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
- **Enviar** — nome do mockup, opção de abrir girando, e o botão que gera o link do cliente (com atalho para mandar pelo WhatsApp).

No celular, o visualizador fica em destaque e as seções abrem numa gaveta na parte de baixo.

O editor não salva projetos: ao recarregar a página, o mockup em edição é perdido. O que fica guardado é o que foi publicado ao gerar o link.

## Link do cliente

Ao clicar em **Gerar link**, as artes e a configuração são enviadas para o Supabase e o site devolve um link curto, do tipo `…/?m=abc123`.

- Cada link é uma "foto" do mockup naquele momento. Se algo mudar, é preciso gerar um link novo (o editor avisa).
- O site só consegue **enviar** arquivos novos; não altera nem apaga. Para apagar mockups antigos, use o painel do Supabase (Storage > `mockups`).

A página do cliente é só de apresentação e aprovação:

- a camisa em 3D, abrindo com um giro que para ao tocar;
- miniaturas reais de Frente, Costas e laterais;
- zoom, centralizar e tela cheia;
- **Aprovar mockup** e **Pedir ajuste**, que abrem o WhatsApp da malharia com a mensagem pronta;
- lembrete para conferir textos, nomes e números antes de aprovar.

Links antigos (com tudo no endereço, sem artes) continuam abrindo.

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

- Na tela, as medidas digitadas ficam salvas no navegador daquele aparelho.
- Para valer em todos os aparelhos, preencha a tabela `OFFICIAL_MEASUREMENTS` em [`src/production/measurements.js`](src/production/measurements.js).
- Peça sem medida não é exportada, e o botão de gerar fica bloqueado até cadastrar ou desmarcar a peça.

#### Medidas de teste

Para experimentar o sistema antes de ter a tabela da malharia, há um conjunto de **medidas de teste** em `TEST_MEASUREMENTS` (mesmo arquivo). São medidas de peça pronta publicadas por lojas na internet (largura × comprimento e, em alguns casos, comprimento da manga), não do molde. Quando elas estão em uso:

- a tela mostra um aviso vermelho e marca cada peça com "Teste";
- o mapa técnico e a ficha saem com a faixa "MEDIDAS DE TESTE — NÃO USAR EM PRODUÇÃO";
- a pasta do pacote se chama `PRODUCAO_TESTE_…`.

Gola, vistas, barras e vieses não têm medida publicada e ficam sem cadastro. Digitar uma medida por cima, ou preencher a tabela oficial, substitui a de teste. Para desligar tudo, troque `USE_TEST_MEASUREMENTS` para `false`.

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
2. No painel, abra **SQL Editor**, cole o conteúdo de [`supabase/setup.sql`](supabase/setup.sql) e clique em **Run**. Isso cria o bucket público `mockups` e a regra que permite o envio.
3. Em **Project Settings > API**, copie a **Project URL** e a chave pública (**anon public** ou **Publishable key**).
4. Na pasta do projeto, copie `.env.example` para `.env.local` e preencha:

   ```
   VITE_SUPABASE_URL=https://seu-projeto.supabase.co
   VITE_SUPABASE_ANON_KEY=sua-chave-publica
   ```

5. Reinicie o `npm run dev` (ou gere o build de novo).

Notas:

- Use só a chave **pública**. A chave `service_role` (secreta) nunca deve ir para o site.
- O `.env.local` não vai para o GitHub. No serviço onde o site for publicado, cadastre as mesmas duas variáveis.
- Como o envio não exige login, qualquer pessoa com a chave pública consegue enviar arquivos para o bucket. O `setup.sql` limita a 10 MB por arquivo e só imagens/JSON. Para restringir a quem tem conta, o próximo passo é adicionar login ao editor.
- Sem o Supabase configurado, o site continua funcionando, mas o link vai sem as artes.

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
├── ClientView.jsx    # Página pública do cliente (apresentação e aprovação)
├── Viewer.jsx        # Cena 3D: enquadramento, câmera, luz de estúdio, fundo e miniaturas
├── ViewBar.jsx       # Barra de ângulos, giro, zoom, centralizar e tela cheia
├── TShirtModel.jsx   # Carrega o modelo e aplica artes e cores (com cache)
├── shirtParts.js     # Separa as partes da camisa, encaixa a arte e lista as peças de produção
├── artFiles.js       # Lê e valida os arquivos de arte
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
└── setup.sql         # Cria o bucket e a regra de envio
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
