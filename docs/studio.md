# AI Design Studio

Transforma uma imagem (PNG, JPG ou WebP) em uma arte SVG com camadas editáveis
(textos de verdade, logos e gráficos separados, fundo), edita no navegador e aplica
no uniforme 3D. Endereço: `#/studio`.

## Como funciona

1. A tela envia a imagem para o bucket privado `studio` (`<gráfica>/<tarefa>/entrada.x`).
2. `POST /api/studio {action:"start"}` reserva 1 crédito (`studio_start_job`) e processa
   em segundo plano (`waitUntil`): Gemini `gemini-nano-banana-3` com `SVG_LAYERING`
   → limpeza de segurança do SVG (`api/_studio-svg.js`) → grava `camadas-N.svg` e
   `previa-N.png` → `studio_finish_job`.
3. Deu certo: o crédito é cobrado. Falhou: devolvido. Repetir nunca cobra de novo.
   Tarefa parada é retomada pela tela (`resume`) e o resumo diário (`/api/cobranca`)
   devolve o crédito das que travaram (`studio_sweep`).
4. O editor (`src/studio/LayerEditor.jsx`) transforma o SVG em camadas na primeira
   abertura e salva o documento no banco (`studio_save_document`). Abrir de novo não
   gasta crédito.
5. O assistente (`src/studio/assistant.js`) entende pedidos simples em português sem
   chamar IA ("troque 78 por 80", "deixe o azul verde", "suba o logo", "remova o fundo").
   Remoções pedem confirmação.

## Créditos (por gráfica)

- Teste: 5 créditos por 3 dias, uma vez por gráfica, começa quando a dona ativa.
- Plano pago: 15 por ciclo, vencem no fim do ciclo (não valem para `gratis` e `cortesia`).
- Recarga: R$30 = 5, R$60 = 10, valem 12 meses, saldo separado. Pix/cartão pelo Asaas
  (`externalReference = studio:<id>`); o crédito só entra pelo webhook (`studio_topup_paid`,
  confere valor e repetição).
- Usa primeiro o que vence antes. Saldo nunca fica negativo; extrato
  `studio_credit_moves` e auditoria `studio_audit` não podem ser alterados.
- Regras (preços, limites, orçamento diário) ficam em `studio_config` e são mudadas no
  painel dos sócios (`#/studio/admin`), sempre com justificativa.

## Quem vê

Escondido dos clientes enquanto `studio_config.open_to_all = false`. Veem: gráficas
liberadas no painel (`studio_beta`) e gráficas onde um sócio (`platform_admins`) é membro.
Para abrir a todos: painel dos sócios → Regras → "Liberar o Studio para todas as gráficas".

## Variáveis na Vercel

| Variável | Para quê |
| --- | --- |
| `GEMINI_API_KEY` | Obrigatória. Sem ela o Studio responde "IA ainda não configurada" e não cobra nada. |
| `GEMINI_MODEL` | Opcional (padrão `gemini-nano-banana-3`). |
| `GEMINI_THINKING` | Opcional (`LOW`, `MEDIUM`, `HIGH`; padrão `MEDIUM`). |
| `GEMINI_PRICE_INPUT`, `GEMINI_PRICE_TEXT`, `GEMINI_PRICE_IMAGE` | Opcional, dólar por milhão de tokens (padrão 1.5, 7.5, 30). |
| `STUDIO_AI_TIMEOUT_MS` | Opcional (padrão 270000). |
| `STUDIO_PROVIDER` | `gratis`: teste com o nível gratuito da chave (modelo de texto redesenha a arte em SVG, aproximado, `GEMINI_FREE_MODEL`, padrão gemini-3-flash-preview). `simulado`: sem IA (arte de exemplo fixa). Apagar quando o Gemini estiver pago. |
| `STUDIO_TEST_EMAILS` | Contas (vírgula) que podem usar o modo de teste; as outras recebem "IA não configurada". |

Custo estimado: cerca de US$0,07 a 0,40 por reconstrução (R$0,40 a 2,30). O painel
mostra o custo real de cada tarefa e marca as caras.

## Testes

- `npm run test:studio`: 74 verificações do banco + 33 da rota (Gemini e Asaas simulados).
- `node scripts/studio-fluxo.mjs [pasta]`: fluxo completo no navegador (cadastro, teste,
  envio, editor, 78→80, aplicar no 3D, créditos, celular) com a IA simulada.

## Banco ao vivo

A seção 14 do `supabase/setup.sql` é a do Studio. Arquivo pronto para o SQL Editor:
`banco/2026-12-16-studio.sql` nos arquivos do projeto.
