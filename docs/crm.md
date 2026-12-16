# CRM dos sócios (#/crm)

Área só dos administradores da Aval. Quem pode ver fica na tabela `public.platform_admins`
(conferida no servidor, em cada função, pelo e-mail confirmado da conta logada). Para incluir alguém:

```sql
insert into public.platform_admins (email, name) values ('email@gmail.com', 'Nome');
```

O botão **CRM** aparece no menu da plataforma só para essas contas. Endereço direto: `/#/crm`.

## O que mostra

- **Hoje** (abre por padrão): tarefas do dia, quem chamar em ordem de prioridade (1 tentou pagar, 2 teste acaba em
  menos de 24 h, 3 teste acabou há até 7 dias, 4 viu planos, 5 pediu teste e não entrou há 30+ min, 6 conta sem teste,
  7 entrou e quase não usou, 8 está usando e nunca foi contatado). Botões de WhatsApp e e-mail com texto pronto da etapa:
  ao abrir, o contato fica **registrado sozinho** na ficha e a pessoa sai da lista por 24 h. "Feito" registra contato
  feito por outro meio. Também lista quem chegou nas últimas 24 h.
- **Visão geral**: visitantes, leads, funil (visita → teste → código → uso → planos → tentativa de pagamento → pago),
  leituras automáticas do funil, quem chamar primeiro, dia a dia, origem das visitas (UTM, clique de anúncio da Meta,
  site de origem), campanhas/anúncios, aparelhos, telas mais vistas, onde clicam, ações e erros vistos pelos usuários.
- **Pipeline**: contatos por etapa (automática ou escolhida à mão), com pontuação e botão de WhatsApp com mensagem pronta.
- **Contatos**: tabela com busca, filtro, último contato e **Exportar planilha** (CSV com `;`, abre no Excel/Google
  Planilhas). A ficha tem dados, origem, aparelhos, notas e contatos (nota, ligação, WhatsApp, e-mail, feito),
  etiquetas e a linha do tempo completa (cadastro, código, entrada, uso, cobranças e avisos do Asaas, acessos).
  Link direto para uma ficha: `/#/crm?c=email`.

## Automático

- **Aviso por e-mail aos sócios** (todos de `platform_admins`), com origem, WhatsApp com mensagem pronta e link da ficha:
  lead novo (`/api/teste`), cobrança gerada (`/api/assinar`) e pagamento confirmado (`/api/asaas-webhook`).
  Contas internas não avisam. Falha no e-mail nunca atrapalha cadastro nem pagamento (espera máxima de 4 s).
- **Resumo diário às 9h** (rotina `/api/cobranca`): números das últimas 24 h e as 15 primeiras tarefas do dia, com
  WhatsApp pronto. Sai uma vez por dia (`crm_digest_claim`) e só quando há algo a contar.
- Desligar tudo isso: variável `CRM_ALERTS=off` na Vercel. Precisa do e-mail configurado (`SMTP_USER`/`SMTP_PASS`
  do Gmail ou `RESEND_API_KEY`/`EMAIL_FROM`).
- **Outras automações registram contato** pelo servidor (aparece na ficha e tira das tarefas por 24 h):
  `select public.crm_log_contact('email', 'whatsapp' | 'email' | 'call' | 'note', 'texto', 'autor opcional');`
  (só com a chave service_role).

Etapas automáticas: `sem_teste` (criou conta pelo "Entrar" sem pedir teste), `cadastrou` (pediu o teste e não digitou
o código), `entrou`, `usando` (3+ ações no editor ou pedido enviado), `teste_vencido`, `checkout` (viu planos/pagamento),
`tentou_pagar` (gerou cobrança ou abriu fatura), `cliente`, `cancelou`, `perdido` (só à mão), `interno`.

## Rastreamento (src/track.js)

- Grava por `public.log_events` (aberta ao visitante sem login, só escreve, limite de 2.000 envios/hora por conexão).
- Registra: telas (`#/rota` sem parâmetros), cliques (rótulo curto do botão), ações (`trial.*`, `login.*`, `editor.*`,
  `order.*`, `share.*`, `conv.*` = as mesmas conversões do Pixel, `guia.*` = guia de primeiros passos, `app.error`).
- A primeira origem (UTM/fbclid/site de origem) fica guardada no aparelho e no banco (`app_visitors`).
- `/api/teste` e `/api/assinar` ligam o navegador ao e-mail do lead (`crm_link_visitor`), então a origem aparece mesmo
  para quem nunca entrou; nome e WhatsApp ficam no CRM mesmo quando o teste sem uso é apagado em 24 h.
- Nunca registra: o link do cliente final (`?p=`, `?m=`, `?view=client`), o que é digitado, artes, nomes de pedidos e
  clientes. Na área de pedidos só vale o rótulo fixo do botão. E-mails e números longos em rótulos são mascarados.
- Eventos com mais de 1 ano são apagados pela rotina diária (`/api/cobranca` → `crm_purge_events`).

## Para os anúncios

Use UTM em todos os links dos anúncios, por exemplo:
`https://avalgroup.vercel.app/?utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.name}}&utm_content={{ad.name}}`

## Testes

`npm run test:crm`: banco (122 verificações: acesso só de sócios, isolamento, gravação de eventos, jornada completa,
funil, tarefas, registro de contato, avisos e resumo) e rotas `/api` com e-mail simulado (25 verificações: avisos de
lead, cobrança e pagamento, resumo uma vez por dia, contas internas e e-mail fora do ar).
