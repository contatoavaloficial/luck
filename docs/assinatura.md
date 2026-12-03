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

1. **Assina** em `SEU-SITE/#/assinar`: escolhe o plano e mensal/anual, preenche nome da gráfica, nome, e-mail, WhatsApp e CPF/CNPJ e aceita os termos.
2. **Paga** na página segura do Asaas: cartão, Pix ou boleto.
3. Quando o pagamento é confirmado, o Asaas avisa o site (`/api/asaas-webhook`). A gráfica é criada e a dona **recebe por e-mail um código de 6 dígitos** (e um link) para entrar. Não precisa criar senha.
4. **Depois**, entra com código por e-mail ou, se criar senha em *Minha conta* (`#/conta`), com e-mail e senha. Esqueceu a senha: *Senha > Esqueci minha senha*.
5. **Equipe**: a dona convida o e-mail; a pessoa pede o código com esse e-mail e já entra.

## Teste grátis de 7 dias (depois da demonstração)

No Supabase > SQL Editor:

```sql
select public.grant_trial('dona@grafica.com', 'Nome da Gráfica', 'profissional');
```

A pessoa entra no site com esse e-mail (código por e-mail). Dois dias antes do fim ela recebe um aviso. Quando acaba, a tela pede para assinar; ao pagar, **continua a mesma gráfica, com tudo o que foi feito no teste**. Também vale para quem cancelou e quer voltar.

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
| `RESEND_API_KEY`, `EMAIL_FROM` | e-mails da régua de atraso (D0/D3/D7/D15) e de fim de teste |
| `CRON_SECRET` | opcional: qualquer texto longo; protege a rotina diária `/api/cobranca` |

## Testes

`npm run test:db` roda, sem tocar no Supabase nem no Asaas de verdade:
- `banco.test.mjs`: regras do banco e separação entre gráficas;
- `assinatura.test.mjs`: cadastro, pagamento, carência, bloqueio, estorno, cancelamento, lugares e aparelhos;
- `api.test.mjs`: rotas `/api/assinar` e `/api/asaas-webhook` com o Asaas simulado (inclui webhook com token errado).
