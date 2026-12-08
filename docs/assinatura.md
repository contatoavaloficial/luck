# Assinatura, cadastro e acesso das gráficas

## Planos (aprovados em 03/12/2026)

| Plano | Mensal | Anual (10 meses) | Pessoas | Projetos ativos |
|---|---|---|---|---|
| Fundador | R$ 99 travado | R$ 990 | 5 | ilimitado |
| Essencial | R$ 149 | R$ 1.490 | 2 | 40 |
| Profissional | R$ 249 | R$ 2.490 | 5 | ilimitado |
| Equipe | R$ 449 | R$ 4.490 | 15 | ilimitado |

- **Fundador**: só 20 vagas e só até 31/01/2027. Some da página sozinho quando lota ou vence. O preço fica travado porque a assinatura no Asaas é criada com R$ 99 e nunca é reajustada.
- Projeto ativo = pedido aguardando o cliente ou em alteração. Aprovados e cancelados não contam.
- Preços e limites ficam na tabela `plans` (dá para editar no painel do Supabase). Mudanças valem para quem assinar depois.
- Link direto para um plano: `SEU-SITE/#/assinar?plano=essencial&ciclo=anual`.

## Como a gráfica entra na Aval

1. **Vê a demonstração** na página inicial (gira a camisa, troca modelo e cor) sem login.
2. **Teste grátis de 3 dias** em `SEU-SITE/#/teste`: nome da gráfica, nome, e-mail e WhatsApp. **Sem cartão e sem CPF.** Recebe um código de 6 dígitos no e-mail, digita na mesma tela e já está dentro.
   - Os 3 dias (72 horas) contam a partir da **primeira entrada**, não do cadastro.
   - Uma faixa mostra quanto falta ("faltam 2 dias e 5 h"), com o botão **Ver planos**. Depois de 10 s vira um atalho pequeno; no último dia fica amarela.
   - No teste: 2 pessoas e até 10 projetos ativos.
   - **Um teste por gráfica, para sempre**: o mesmo e-mail (no Gmail, também com pontos ou `+apelido`) ou o mesmo WhatsApp não ganha outro; no máximo 3 testes por dia na mesma conexão. Fica registrado em `trial_claims`, que nunca é apagada.
   - Quando acaba sem pagar: a tela "Seu teste grátis terminou" pede para escolher um plano. Nada é cobrado sozinho. Os dados ficam guardados 60 dias.
3. **Escolhe o plano** em `#/assinar` (mensal ou anual) e completa nome e CPF/CNPJ (e-mail e gráfica já vêm preenchidos para quem está no teste).
4. **Paga** em `#/pagar`, na página do próprio site:
   - **Pix (padrão)**: QR Code e botão "Copiar código Pix". A tela confere sozinha a cada 4 s e muda para "Pagamento confirmado!" quando o Pix cai.
   - **Cartão** ou **Boleto**: abre a fatura segura do Asaas (não passamos dados de cartão pelo site). Boleto leva até 2 dias úteis.
   - Se a conta do Asaas estiver sem chave Pix, a página abre em Cartão e avisa que o Pix está indisponível.
5. Quando o pagamento é confirmado, o Asaas avisa o site (`/api/asaas-webhook`): quem estava no teste **continua na mesma gráfica, com tudo o que fez**; quem assinou direto recebe por e-mail o código de acesso.
6. **O mês pago começa no dia do pagamento** (o vencimento da 1ª cobrança é o dia em que a pessoa escolheu o plano). Os 3 dias de teste são um bônus antes; se assinar no meio do teste, o teste termina ali e o mês começa naquele dia.
7. **Depois**, entra com código por e-mail ou, se criar senha em *Minha conta* (`#/conta`), com e-mail e senha.
8. **Equipe**: a dona convida o e-mail; a pessoa pede o código com esse e-mail e já entra.

### Mudar de plano e cancelar (a própria dona, pelo site)

Em *Configurações > Plano e conta* (ou *Minha conta*), a dona vê **Mudar de plano** e **Cancelar assinatura** (`/api/conta` → `billing_manage`).

- **Mudar de plano** (mensal ou anual): os limites do plano novo valem na hora; o valor novo entra na próxima cobrança, sem diferença proporcional. Recusa se a equipe ou os projetos ativos passam do limite do plano novo, e pede para pagar antes se houver cobrança em aberto. Sair do Fundador perde o preço travado (a tela avisa).
- **Cancelar**: apaga a assinatura no Asaas (nada mais é cobrado) e o acesso segue até o fim do período pago. Dados guardados.
- **Reativar**: botão na mesma tela. Se ainda houver dias pagos, a assinatura nova só vence quando eles acabam (`starts_on`).
- A forma de pagamento (Pix, cartão ou boleto) é escolhida a cada cobrança, então não precisa de opção para trocar.

Quem volta e escolhe outro plano sem ter pago o primeiro: a assinatura anterior é apagada no Asaas na hora. Cadastros que nunca pagaram são apagados no Asaas depois de 5 dias (rotina diária), para o Asaas não ficar cobrando quem desistiu.

### Teste dado à mão (ex.: depois de uma demonstração)

No Supabase > SQL Editor (padrão 3 dias; o último número muda os dias):

```sql
select public.grant_trial('dona@grafica.com', 'Nome da Gráfica', 'profissional', 3);
```

### Simular o fluxo inteiro no computador

`node scripts/fluxo-assinatura.mjs` percorre tudo num celular simulado (banco e Asaas imitados) e salva uma captura de cada etapa em `capturas-fluxo/`.

## Atraso (contado do vencimento)

| Dia | O que acontece |
|---|---|
| D0 | E-mail de cobrança em aberto + aviso na tela com "Pagar agora". Uso normal. |
| D3 | Segundo e-mail. Uso normal. |
| D7 | E-mail: conta **só para consulta** (vê pedidos e arquivos, não cria nem envia). |
| D15 | E-mail: **bloqueada** até pagar. Os links já enviados aos clientes continuam abrindo. |
| Pagou | Tudo volta na hora. |
| D15 + 60 dias | Dados podem ser apagados: `select * from public.shops_to_purge;` lista essas gráficas (exclusão manual). |

Estorno ou contestação bloqueia na hora. Cancelamento mantém o acesso até o fim do período pago. O Asaas também manda os lembretes de cobrança dele. Os e-mails D0/D3/D7/D15 da Aval saem pelo Resend (`RESEND_API_KEY` e `EMAIL_FROM`); a rotina roda todo dia às 9h (`/api/cobranca`, agendada no `vercel.json`).

Gráficas criadas por convite manual (como a do próprio time) ficam no plano **cortesia**, sem cobrança.

## Contra repasse e revenda

- **Pessoas por plano** (tabela acima): o convite além do limite é recusado.
- **Aparelhos por pessoa**: até 2 conectados ao mesmo tempo. Ao entrar num 3º, o mais antigo é desconectado. A dona vê e desconecta aparelhos da equipe em *Minha conta*.
- **Registro de acessos** com IP, e o relatório `select * from public.sharing_report order by kicked_7d desc, ips_7d desc;`.
- **Termos de uso** aceitos no cadastro, com data guardada.

## O que configurar (uma vez)

### 1. Supabase
- Rodar o `supabase/setup.sql` atualizado (SQL Editor > cole tudo > Run).
- **Authentication > Sign In / Providers > Email**: deixar ligado o login por e-mail e "Allow new users to sign up". O acesso continua protegido: só entra na plataforma quem tem gráfica paga ou convite.
- **Authentication > Emails > SMTP Settings**: configurar um SMTP próprio (ex.: Resend, gratuito até 3.000 e-mails/mês). Sem isso, o Supabase manda só uns poucos e-mails por hora, e os códigos deixam de chegar.
- **Authentication > Emails > Templates > Magic Link**: trocar o texto para incluir o código. Sugestão:

  ```html
  <h2>Seu código de acesso ao LUCK</h2>
  <p style="font-size:28px;letter-spacing:6px"><strong>{{ .Token }}</strong></p>
  <p>Digite este código na tela de entrada. Ele vale por 1 hora.</p>
  <p>Ou entre direto: <a href="{{ .ConfirmationURL }}">entrar no LUCK</a></p>
  <p>Se você não pediu este código, ignore este e-mail.</p>
  ```
- **Authentication > URL Configuration**: Site URL = endereço do site na Vercel (e o domínio definitivo, quando houver, em Redirect URLs).

### 2. Asaas
- Criar a conta (sandbox para testar: sandbox.asaas.com; depois a de produção).
- **Integrações > Chaves de API**: gerar a chave.
- **Pix > Minhas chaves > Cadastrar chave** (chave aleatória, CNPJ, e-mail ou celular). **Sem chave Pix cadastrada o Asaas não oferece Pix** em nenhuma cobrança, mesmo com o site pedindo "qualquer forma de pagamento". A conta precisa estar aprovada (documentos enviados) para cadastrar a chave.
- **Integrações > Webhooks**: URL `https://SEU-SITE/api/asaas-webhook`, com um token de autenticação escolhido por vocês, eventos de cobranças e de assinaturas ligados.
- Opcional: em Minha Conta, cadastrar o domínio do site, para o Asaas voltar para `#/bem-vindo` depois do pagamento.

### 3. Vercel (Settings > Environment Variables)

| Variável | Valor |
|---|---|
| `SUPABASE_URL` | o mesmo do `VITE_SUPABASE_URL` |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase > Project Settings > API > service_role (**secreta**, sem `VITE_`) |
| `ASAAS_API_KEY` | chave de API do Asaas |
| `ASAAS_ENV` | `sandbox` para testes, `production` para valer |
| `ASAAS_WEBHOOK_TOKEN` | o mesmo token do webhook no Asaas |
| `SITE_URL` | ex.: `https://luck.vercel.app` |
| `SMTP_USER`, `SMTP_PASS` | e-mails da Aval pelo Gmail (o mesmo e-mail e a mesma **senha de app** usados no SMTP do Supabase): boas-vindas e pagamento confirmado, régua de atraso (D0/D3/D7/D15), fim do teste e avisos de pedido. Opcional: `EMAIL_FROM` (`Aval <seu@gmail.com>`), `SMTP_HOST`/`SMTP_PORT` para outro provedor |
| `RESEND_API_KEY`, `EMAIL_FROM` | alternativa ao Gmail quando houver domínio próprio (se as duas existirem, o Resend é usado) |
| `META_PIXEL_ID` | ID do Pixel da Meta: liga o pixel no site (vale no próximo deploy) |
| `META_CAPI_TOKEN` | token da API de Conversões (Gerenciador de Eventos): manda Lead/StartTrial e Purchase também pelo servidor. Opcional: `META_TEST_EVENT_CODE` para conferir em "Testar eventos" |
| `CRON_SECRET` | opcional: qualquer texto longo; protege a rotina diária `/api/cobranca` |

## Testes

`npm run test:db` roda, sem tocar no Supabase nem no Asaas de verdade:
- `banco.test.mjs`: regras do banco e separação entre gráficas;
- `assinatura.test.mjs`: cadastro, pagamento, carência, bloqueio, estorno, cancelamento, lugares e aparelhos;
- `api.test.mjs`: rotas `/api/assinar` e `/api/asaas-webhook` com o Asaas simulado (inclui webhook com token errado).
