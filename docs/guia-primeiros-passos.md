# Guia de primeiros passos

Quem entra na Aval pela primeira vez (teste grátis, assinante ou alguém da equipe) não fica perdido:

1. **Guia ao vivo** (`src/onboarding/Tour.jsx`): abre sozinho no primeiro acesso, com a camisa já carregada.
   Um balão por ferramenta (camisa 3D, Modelo, Artes, Cores, Visual, Produção, Enviar, Painel, Ajuda),
   com a parte da tela em destaque e a aba certa aberta. A tela continua clicável por baixo.
   Pode ser pulado (botão "Agora não", "Pular o guia", X ou Esc) e não volta sozinho depois de visto ou pulado.
   Termina com "Criar meu primeiro mockup", que abre a aba Artes.
2. **Central de ajuda** (botão `?` na barra de cima, em todas as áreas; `src/onboarding/HelpCenter.jsx`):
   - Primeiros passos (5): escolher o modelo, colocar a arte, acertar as cores, enviar o link, abrir o painel.
     Cada um marca sozinho quando a pessoa faz; "Fazer agora" leva direto para o lugar.
     Enquanto faltar algum, o `?` mostra um ponto verde.
   - "Ver o guia ao vivo de novo".
   - Passo a passo de cada ferramenta (`src/onboarding/guides.js`).
   - No teste grátis, para a dona da conta: convite para ver os planos (com o suporte no WhatsApp como vantagem).
   - **Suporte Aval no WhatsApp (85 98158-4808): só para quem paga** (qualquer situação que não seja teste
     grátis; `hasSupport` em `src/onboarding/onboarding.js`). Também na aba Enviar do editor ("WhatsApp da Aval").
     No teste, a aba Enviar mostra "Abrir a central de ajuda" no lugar.

O guia não aparece no link do cliente (`?p=`, `?m=`): só dentro da área da gráfica.

## Vídeos

Cada ferramenta em `src/onboarding/guides.js` tem um campo `video`. Para colocar um vídeo:
grave 30–60 s, salve em `public/tutoriais/<nome>.mp4` e escreva `video: "/tutoriais/<nome>.mp4"`.
Tem que ser arquivo do próprio site: o CSP (`media-src 'self'` no `vercel.json`) bloqueia YouTube e Drive.
Sem vídeo, o tutorial mostra só os passos. Vídeo em pé (celular): marque `tall: true`.

## Vídeos e perguntas frequentes (16/12/2026)

A Central de ajuda tem **Perguntas frequentes** (`FAQ` em `src/onboarding/guides.js`), com dúvidas reais de
quem testou a Aval (a primeira leva veio da Samara, designer: "o cliente consegue alterar?" e "como mudo 78 para
80 na arte?"). Cada pergunta tem resposta curta e, quando ajuda, vídeo. Não prometer o que o app não faz: o
cliente **não** edita a arte (só pede alteração com comentário) e a Aval **não** edita texto da arte.

Os vídeos de `public/tutoriais/` são gravados no app de verdade, sem tocar no Supabase de verdade:
`npm run tutoriais` (script `scripts/gravar-tutoriais.mjs`, artes em `scripts/tutoriais/`) faz conta de teste,
mockup, envio, cliente pedindo alteração no celular, nova versão e aprovação, com legenda e um cursor amarelo
mostrando cada toque. Sai um `.webm` por trecho em `capturas-tutoriais/`. Para virar `.mp4` (cortando o
carregamento do início):

```
ffmpeg -ss 2.5 -i 1-montar-e-enviar.webm -r 25 -c:v libx264 -crf 27 -preset slow -pix_fmt yuv420p -movflags +faststart -an enviar-para-aprovacao.mp4
ffmpeg -ss 2.8 -i 2-cliente-pede-alteracao.webm -r 25 -c:v libx264 -crf 25 -preset slow -pix_fmt yuv420p -movflags +faststart -an cliente-pede-alteracao.mp4
ffmpeg -ss 2.5 -i 3-voce-ajusta.webm -ss 1.6 -i 4-cliente-aprova.webm -ss 3.6 -i 5-painel-aprovado.webm -filter_complex "[0]fps=25,setsar=1[a];[1]fps=25,scale=-2:720,pad=1280:720:(ow-iw)/2:0:color=0x0b0d14,setsar=1[b];[2]fps=25,setsar=1[c];[a][b][c]concat=n=3:v=1:a=0" -c:v libx264 -crf 27 -preset slow -pix_fmt yuv420p -movflags +faststart -an nova-versao.mp4
```

`public/tutoriais/exemplo-radio/` tem a mesma gravação feita com o caso da Samara (camisa "Rádio Tubá 78 anos"
que o cliente pediu para virar 80 e "FM" maiúsculo), para mandar a ela pelo WhatsApp. Não aparece no app.

## Onde fica guardado

No navegador (`localStorage`, chave `aval:guia:v1:<gráfica>:<e-mail>`). Trocar de aparelho mostra o guia
de novo (pode ser pulado). Para mostrar o guia de novo para todo mundo após uma mudança grande, suba `VERSION`
em `src/onboarding/onboarding.js`.

## Eventos para rastreamento

Tudo sai como evento de janela `aval:guia` (`event.detail.acao`), para o CRM interno ou o Pixel registrarem:
`guia_iniciado` (origem: primeiro_acesso | ajuda), `guia_concluido`, `guia_pulado` (passo onde parou),
`passo_concluido` (passo, feitos, total), `primeiros_passos_completos`, `ajuda_ir_para`, `ajuda_tutorial_aberto`,
`ajuda_ver_planos`, `ajuda_whatsapp`, `ajuda_pergunta_aberta` (pergunta), `ajuda_video` (video).

## Outras regras de tela (16/12/2026)

- O cliente final nunca cai no WhatsApp da Aval: o link de apresentação (`?m=`) leva o WhatsApp da gráfica
  (`contact`); links antigos, sem ele, não mostram o botão.
- Celular: a barra de cima tem Baixar, Enviar, ajuda e avisos; o nome do mockup fica na aba Enviar.
- O atalho do teste grátis fica no alto, à esquerda da camisa, no editor (embaixo ficam os botões de vista).
- Produção sem nenhuma medida: "Testar com medidas de exemplo" (dona da conta) ou "Cadastrar minhas medidas".

## Teste

`npm run test:guia [pasta]`: cadastra um teste grátis num banco local, percorre o guia no celular e no
computador, confere que cada balão cabe na tela sem cobrir o destaque, que pular e concluir funcionam, que a
lista de primeiros passos marca sozinha e que o link do cliente não mostra o guia. Tira capturas.

`npm run test:telas [pasta]`: todas as telas em 10 larguras (320 px a 1920 px, celular deitado e tablet),
procurando rolagem lateral, botão fora da tela, texto cortado, barra de cima encavalada e aviso cobrindo
botão; e usa cada ferramenta (Baixar, modelo, arte, cores, visual, ZIP da produção, envio, aprovação do cliente,
link de apresentação, painel, nova versão, suporte só para assinante).
