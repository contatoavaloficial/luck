# Ambientes 3D no editor (aba Visual → AMBIENTES)

Desde 04/12/2026 a gráfica pode trocar o fundo liso por um **cenário 3D** atrás da camisa,
com luz, profundidade e movimento. O cliente vê exatamente o mesmo cenário na página de
aprovação (`?p=`), no link de apresentação (`?m=` / `?view=client`) e na prévia do painel.

## Ambientes

| id                | Nome                    | O que tem |
|-------------------|-------------------------|-----------|
| `liso`            | Fundo liso              | O fundo de cor de sempre (padrão). Versões antigas caem aqui. |
| `estudio-premium` | Estúdio Premium         | Fundo escuro, softboxes laterais, recorte de luz atrás, luz que percorre o fundo. |
| `cinema`          | Luzes Cinematográficas  | Feixes verdes/brancos balançando, partículas subindo, recorte forte nas bordas. |
| `janela`          | Janela com Luz Natural  | Parede, janela com céu, raios de sol, poeira no ar, luz que varia (nuvens). |
| `quarto`          | Quarto Moderno          | Cabeceira, cama, abajur, quadro, prateleira, planta; luz quente. |
| `foto`            | Estúdio de Fotografia   | Fundo infinito, tripés e softboxes, luz de três pontos. |
| `tech`            | Ambiente Tecnológico    | Grade em perspectiva, anéis de luz girando, linha de varredura, partículas. |

## Controles (aparecem quando um ambiente está escolhido)

Luz principal e secundária (cor; "Padrão" volta à cor do ambiente), brilho do ambiente,
desfoque do fundo, profundidade (paralaxe ao girar), velocidade das animações e
"Luzes em movimento" (liga/desliga). A intensidade geral continua no controle
**Iluminação → Intensidade**. Trocar de ambiente volta às cores de luz padrão dele.
Com ambiente ativo, a seção "Fundo" (cor/desfoque do fundo liso) fica escondida.

## Como funciona

- `src/scene/backdrop.js` pinta o fundo de cada ambiente num canvas 2D (sem baixar
  imagens) e desfoca reduzindo/ampliando (funciona no Safari, que não tem `ctx.filter`).
  A pintura acompanha a proporção da tela (em pé, pinta quadrado e corta as laterais).
- `src/scene/SceneEnvironment.jsx` coloca, dentro do Canvas do `Viewer`, um grupo que segue
  a câmera: o plano do fundo, uma camada de luzes animadas (halo, feixes, anéis,
  partículas) e as luzes de recorte. Tudo fica sempre atrás da camisa (distância mínima
  calculada pelo tamanho do modelo) e se desloca um pouco ao girar (profundidade).
- **A estampa não muda de cor:** a camisa continua iluminada pelas luzes neutras de
  `StudioLights` e pelo ambiente neutro (RoomEnvironment). Cada ambiente só ajusta essas
  luzes por multiplicadores (`ENV_TUNING[...].look`), e as cores de destaque chegam
  apenas por trás (contorno). O fundo usa `toneMapped=false`.
- Animação: só pede quadros contínuos quando "Luzes em movimento" está ligado, o editor
  está visível e o aparelho não pede movimento reduzido (`prefers-reduced-motion`);
  com animação desligada a cena fica parada num instante fixo e volta ao modo sob demanda.
- As miniaturas (frente/costas/lados) e a imagem do pedido saem com o cenário
  (`Capture` chama `sceneRef.sync(probe)` antes de cada foto).

## Onde fica guardado

No `design` de cada versão (`order_versions.design`, jsonb), junto de modelo, cores,
fundo, luz, ângulo e giro — **sem mudança no banco**:

```json
"scene": { "env": "cinema", "primary": "#028d3e", "secondary": null,
           "brightness": 1, "speed": 1, "blur": 0.35, "depth": 0.5, "animate": true }
```

`primary/secondary = null` significa "cor padrão do ambiente". Tudo que vem do servidor
ou do link passa por `normalizeScene` (`src/link.js`): valores fora da faixa são
limitados, ids desconhecidos viram `liso`. O link sem servidor (`?view=client`) leva os
parâmetros `amb, ac1, ac2, abr, avel, ades, aprof, aanim`.

O cliente não tem nenhum controle de cenário: só gira, dá zoom e troca o ângulo, como antes.

Teste rápido: `npm run test:ambientes`.
