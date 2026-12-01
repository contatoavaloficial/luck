# LUCK — Seu Estilo!

Visualizador 3D de camisas para personalização. O cliente escolhe o modelo, envia uma arte para cada parte da camisa e vê o resultado girando em 3D, direto no navegador.

## O que dá para fazer

- **Masculino e Feminino**, cada um com três modelos:
  - Com manga
  - Gola polo
  - Mangas compridas
- **Basquete** (regata), igual para os dois gêneros.
- **Arte por parte da camisa**: Frente, Verso, Manga esquerda e Manga direita (o Basquete tem só Frente e Verso). Cada parte tem seu próprio envio de imagem e ajustes de **Tamanho**, **Horizontal** e **Vertical**.
  - A arte é encaixada automaticamente em cada peça, sempre em pé e legível.
  - Dá para arrastar a imagem direto para o quadro de envio.
- **Gola e acabamentos** (gola, vivos das cavas do Basquete) com cor própria, separada do corpo da camisa.
- **Fundo**: cores prontas, seletor de cor livre e controle de **Desfoque**.
- **Ângulos da câmera**: Frente, Costas, Esquerda, Direita, Cima, Baixo e **Girar** (a camisa fica girando sozinha). Também dá para girar e dar zoom com o mouse ou o dedo.
- **Baixar imagem** da visualização atual (com a cor do fundo).
- **Enviar para o cliente**: gera um link que abre só a camisa em 3D, sem o painel. O link guarda gênero, modelo, ângulo, fundo, desfoque e o giro.
  - As artes enviadas **não** vão no link (imagens são grandes demais para caber num endereço).
- **Contato** pelo WhatsApp e e-mail no rodapé.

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
├── App.jsx           # Estado geral, cena 3D, fundo, link do cliente e download da imagem
├── Html.jsx          # Painel de controles (gênero, modelo, partes, fundo, câmera, envio)
├── TShirtModel.jsx   # Carrega o modelo escolhido e aplica artes, cores e giro
├── shirtParts.js     # Separa as partes da camisa e encaixa a arte em cada uma
├── Loader.jsx        # Tela de carregamento
├── main.jsx          # Ponto de entrada
└── CSS/              # Estilos (painel, página e tela de carregamento)
scripts/
└── strip-glb.cjs     # Remove animações de arquivos .glb pesados
```

## Tecnologias

- [React 18](https://react.dev/) + [Vite 5](https://vitejs.dev/)
- [Three.js](https://threejs.org/) com [React Three Fiber](https://docs.pmnd.rs/react-three-fiber) e [Drei](https://github.com/pmndrs/drei)
- Font Awesome (ícones)

## Contato

- WhatsApp: +55 93 98410-2544
- E-mail: luckfrost100@gmail.com
