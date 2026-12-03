# Assinatura, cadastro e acesso das gráficas

## Como a gráfica entra no LUCK

1. **Assina** em `SEU-SITE/#/assinar`: nome da gráfica, nome, e-mail, WhatsApp e CPF/CNPJ, e aceita os termos (uso exclusivo, proibida a revenda).
2. **Paga** na página segura do Asaas: cartão, Pix ou boleto. R$ 100/mês (o preço fica na tabela `plans`).
3. Quando o pagamento é confirmado, o Asaas avisa o site (`/api/asaas-webhook`). A gráfica é criada e a dona **recebe por e-mail um código de 6 dígitos** (e um link) para entrar. Não precisa criar senha.
4. **Depois**, entra sempre com código por e-mail ou, se criar uma senha em *Minha conta* (`#/conta`), com e-mail e senha.
5. **Esqueceu a senha?** Na tela de entrada: *Senha > Esqueci minha senha*. Ela entra com um código e cria a senha nova em *Minha conta*.
6. **Equipe**: a dona convida o e-mail da pessoa; a pessoa abre o site, pede o código com esse e-mail e já entra na gráfica.

## Cobrança e atraso

| Situação | O que acontece |
|---|---|
| Pagamento em dia | Acesso normal. Cada pagamento estende o acesso por 1 mês. |
| Atrasou | O Asaas manda os lembretes de cobrança. No LUCK aparece um aviso com o botão "Pagar agora". O acesso continua por **5 dias**. |
| Passou a carência | A gráfica fica bloqueada até pagar, com a tela "Assinatura bloqueada" e o botão de pagamento. Pedidos e arquivos ficam guardados, e os links que os clientes dela já receberam continuam abrindo. |
| Pagou | O acesso volta na hora. |
| Estorno ou contestação | Bloqueio imediato. |
| Cancelou | O acesso continua até o fim do período pago. |

Gráficas criadas por convite manual (como a do próprio LUCK) ficam no plano **cortesia**, sem cobrança.

## Contra repasse e revenda

- **Lugares por plano**: o plano mensal tem 3 lugares (dona + 2 da equipe). O 4º convite é recusado. Para mudar, edite `seat_limit` na tabela `plans` (vale para cadastros novos) ou em `shops` (para uma gráfica específica).
- **Aparelhos por pessoa**: até 2 conectados ao mesmo tempo (ex.: celular e computador). Ao entrar num 3º, o mais antigo é desconectado na hora. A dona vê e desconecta aparelhos da equipe em *Minha conta*.
- **Registro de acessos**: cada aparelho novo e cada uso (de hora em hora) ficam registrados com o IP.
- **Relatório para vocês**: no Supabase > SQL Editor, rode `select * from public.sharing_report order by kicked_7d desc, ips_7d desc;`. Muitos IPs ou aparelhos derrubados para poucas pessoas indicam conta repassada.
- **Termos de uso** aceitos no cadastro, com data guardada (`terms_accepted_at`).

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
| `RESEND_API_KEY`, `EMAIL_FROM` | opcionais: e-mails nossos de atraso/bloqueio/cancelamento |

## Testes

`npm run test:db` roda, sem tocar no Supabase nem no Asaas de verdade:
- `banco.test.mjs`: regras do banco e separação entre gráficas;
- `assinatura.test.mjs`: cadastro, pagamento, carência, bloqueio, estorno, cancelamento, lugares e aparelhos;
- `api.test.mjs`: rotas `/api/assinar` e `/api/asaas-webhook` com o Asaas simulado (inclui webhook com token errado).
