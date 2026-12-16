// Guia ao vivo do editor: um balão por ferramenta, com a parte da tela em destaque.
// A tela continua funcionando por baixo (a pessoa pode clicar e testar enquanto lê).
// Pode ser pulado a qualquer momento (botão, X ou Esc) e revisto pela Central de ajuda.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const GAP = 12; // distância entre o destaque e o balão
const EDGE = 10; // margem mínima até a borda da tela
const PAD = 6; // folga do destaque em volta do alvo

/**
 * Passos do guia. `target`: seletores tentados em ordem (o primeiro que estiver visível vale);
 * sem alvo, o balão fica no centro. `tab`: aba do editor aberta no passo. `sheet`: no celular,
 * se o painel de baixo fica aberto (true) ou fechado (false) para mostrar a camisa.
 */
export function tourSteps({ trial, canApprove }) {
  return [
    {
      id: "boas-vindas",
      icon: "fa-hand-sparkles",
      title: "Bem-vindo à Aval!",
      text: trial
        ? "Em 1 minuto você conhece tudo o que vai usar nos seus 3 dias grátis: montar a camisa em 3D, mandar o link e receber a aprovação do cliente pelo celular."
        : "Em 1 minuto você conhece tudo o que vai usar: montar a camisa em 3D, mandar o link e receber a aprovação do cliente pelo celular.",
    },
    {
      id: "camisa",
      icon: "fa-cube",
      title: "Sua camisa em 3D",
      text: "É exatamente isso que o seu cliente vai ver. Arraste para girar, use dois dedos (ou a rodinha) para aproximar. Os botões de baixo mostram frente, costas e lados.",
      target: [".stage .viewer", ".stage"],
      sheet: false,
    },
    {
      id: "modelo",
      icon: "fa-shirt",
      title: "1. Escolha o modelo",
      text: "Feminino ou masculino e o tipo de camisa: manga curta, gola polo, manga comprida ou regata de basquete. Toque em um e a camisa muda na hora.",
      target: [".panel", ".panel-body"],
      tab: "modelo",
      sheet: true,
    },
    {
      id: "artes",
      icon: "fa-image",
      title: "2. Coloque a arte",
      text: "Envie a arte de cada parte (frente, costas, mangas) em PNG, JPG, WEBP ou SVG. Depois ajuste tamanho e posição, e a Aval avisa se a imagem estiver com resolução baixa para imprimir.",
      target: [".panel", ".panel-body"],
      tab: "artes",
      sheet: true,
    },
    {
      id: "cores",
      icon: "fa-palette",
      title: "3. Acerte as cores",
      text: "Mude a cor do corpo, das mangas, da gola e dos detalhes, ou use uma paleta pronta. O cliente vê a cor certa antes de você imprimir.",
      target: [".panel", ".panel-body"],
      tab: "cores",
      sheet: true,
    },
    {
      id: "visual",
      icon: "fa-eye",
      title: "4. Deixe com cara de vitrine",
      text: "Ambientes 3D, luz de estúdio, cor de fundo e giro de 360°. Use \"Tela cheia\" para mostrar no balcão, ou baixe a imagem para postar.",
      target: [".panel", ".panel-body"],
      tab: "visual",
      sheet: true,
    },
    {
      id: "producao",
      icon: "fa-ruler-combined",
      title: "5. Mande para a produção",
      text: "Arquivo de cada peça no tamanho real (1:1), mapa técnico e ficha técnica em PDF, num ZIP só, com as medidas da sua gráfica. Sai pronto para imprimir, sem redesenhar nada.",
      target: [".panel", ".panel-body"],
      tab: "producao",
      sheet: true,
    },
    {
      id: "enviar",
      icon: "fa-paper-plane",
      title: canApprove ? "6. Envie para o cliente aprovar" : "6. Gere o link do cliente",
      text: canApprove
        ? "Aqui nasce o pedido: a Aval cria um link para você mandar no WhatsApp. O cliente abre no celular, gira a camisa e toca em Aprovar ou pede alteração. Sem baixar nada e sem cadastro."
        : "Gere o link e mande no WhatsApp: o cliente abre no celular e gira a camisa em 3D, sem baixar nada.",
      target: ["[data-tour='enviar']"],
      sheet: false,
    },
    ...(canApprove
      ? [
          {
            id: "painel",
            icon: "fa-clipboard-check",
            title: "7. Acompanhe as aprovações",
            text: "No painel você vê quem aprovou, quem pediu alteração e o histórico de cada versão. O sino avisa na hora em que o cliente responde.",
            target: ["[data-tour='aprovacoes']", ".admin-nav"],
            sheet: false,
          },
        ]
      : []),
    {
      id: "ajuda",
      icon: "fa-circle-question",
      title: "Ficou com dúvida? É aqui",
      text: "A Central de ajuda tem o passo a passo de cada ferramenta, a sua lista de primeiros passos e este guia de novo. E se precisar, fale com a gente no WhatsApp.",
      target: ["[data-tour='ajuda']"],
      sheet: false,
      last: true,
    },
  ];
}

function visibleRect(selectors) {
  for (const selector of selectors || []) {
    for (const node of document.querySelectorAll(selector)) {
      const rect = node.getBoundingClientRect();
      if (rect.width > 4 && rect.height > 4) return rect;
    }
  }
  return null;
}

const sameRect = (a, b) =>
  a === b || (a && b && Math.abs(a.top - b.top) < 1 && Math.abs(a.left - b.left) < 1 && Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1);

/** Onde o balão cabe: abaixo, acima, à direita ou à esquerda do destaque; se nada couber, dentro dele, embaixo. */
function placeCard(rect, card, view) {
  const w = Math.min(card.width, view.width - EDGE * 2);
  const h = card.height;
  const clampX = (x) => Math.max(EDGE, Math.min(x, view.width - w - EDGE));
  const clampY = (y) => Math.max(EDGE, Math.min(y, view.height - h - EDGE));
  if (!rect) return { left: clampX((view.width - w) / 2), top: clampY((view.height - h) / 2), side: "center" };

  const top = rect.top - PAD;
  const bottom = rect.bottom + PAD;
  const left = rect.left - PAD;
  const right = rect.right + PAD;
  const centerX = clampX(rect.left + rect.width / 2 - w / 2);
  const centerY = clampY(rect.top + rect.height / 2 - h / 2);

  if (view.height - bottom >= h + GAP + EDGE) return { left: centerX, top: bottom + GAP, side: "bottom" };
  if (top >= h + GAP + EDGE) return { left: centerX, top: top - GAP - h, side: "top" };
  if (left >= w + GAP + EDGE) return { left: left - GAP - w, top: centerY, side: "left" };
  if (view.width - right >= w + GAP + EDGE) return { left: right + GAP, top: centerY, side: "right" };
  // Alvo grande (a camisa ocupando a tela do celular): o balão fica sobre a parte de baixo dele.
  if (rect.width * rect.height > view.width * view.height * 0.45) {
    return { left: centerX, top: clampY(Math.min(rect.bottom, view.height) - h - GAP * 2), side: "inside" };
  }
  // Tela baixa demais: vai para o lado com mais espaço, cobrindo o mínimo do destaque.
  return view.height - bottom > top
    ? { left: centerX, top: clampY(bottom + GAP), side: "bottom" }
    : { left: centerX, top: clampY(top - GAP - h), side: "top" };
}

/**
 * steps     lista de tourSteps()
 * onStep    chamado a cada passo (o editor abre a aba e o painel do passo)
 * onFinish  ("done" | "skipped", índice do passo) ao terminar ou pular
 * onStart   botão final "Criar meu primeiro mockup"
 */
export default function Tour({ steps, onStep, onFinish, onStart }) {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState(null);
  const [card, setCard] = useState({ width: 360, height: 220 });
  const [view, setView] = useState({ width: window.innerWidth, height: window.innerHeight });
  const cardRef = useRef(null);
  const step = steps[index];
  const total = steps.length;
  const first = index === 0;
  const last = index === total - 1;

  useEffect(() => {
    onStep?.(step);
  }, [step, onStep]);

  // Acompanha o alvo: ele pode mudar de lugar (aba abrindo, painel subindo, tela girando).
  useLayoutEffect(() => {
    const update = () => {
      setRect((current) => {
        const next = step.target ? visibleRect(step.target) : null;
        return sameRect(current, next) ? current : next;
      });
      setView((current) =>
        current.width === window.innerWidth && current.height === window.innerHeight
          ? current
          : { width: window.innerWidth, height: window.innerHeight },
      );
      const node = cardRef.current;
      if (node) {
        const size = { width: node.offsetWidth, height: node.offsetHeight };
        setCard((current) => (current.width === size.width && current.height === size.height ? current : size));
      }
    };
    update();
    const timer = setInterval(update, 200);
    window.addEventListener("resize", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("resize", update);
    };
  }, [step]);

  // O foco vai para o balão a cada passo (teclado e leitor de tela acompanham).
  useEffect(() => {
    cardRef.current?.focus({ preventScroll: true });
  }, [index]);

  const next = useCallback(() => {
    if (last) onFinish("done", index);
    else setIndex((value) => Math.min(value + 1, total - 1));
  }, [last, index, total, onFinish]);
  const back = useCallback(() => setIndex((value) => Math.max(value - 1, 0)), []);
  const skip = useCallback(() => onFinish("skipped", index), [onFinish, index]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.defaultPrevented) return;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName || "") || event.target?.isContentEditable;
      if (event.key === "Escape") {
        skip();
      } else if (!typing && event.key === "ArrowRight") {
        next();
      } else if (!typing && event.key === "ArrowLeft") {
        back();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [next, back, skip]);

  const place = placeCard(rect, card, view);

  return createPortal(
    <div className="tour" data-side={place.side}>
      {rect ? (
        <div
          className="tour-spot"
          aria-hidden="true"
          style={{ top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }}
        />
      ) : (
        <div className="tour-dim" aria-hidden="true" />
      )}
      <div
        ref={cardRef}
        className={`tour-card${first ? " is-welcome" : ""}`}
        role="dialog"
        aria-modal="false"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        tabIndex={-1}
        style={{ top: place.top, left: place.left }}
      >
        <button type="button" className="tour-close" aria-label="Fechar o guia" onClick={skip}>
          <i className="fa-solid fa-xmark" aria-hidden="true" />
        </button>
        <div className="tour-icon" aria-hidden="true">
          <i className={`fa-solid ${step.icon}`} />
        </div>
        <h2 id="tour-title">{step.title}</h2>
        <p id="tour-text">{step.text}</p>

        {first ? (
          <div className="tour-actions is-stacked">
            <button type="button" className="btn btn-primary btn-block" onClick={next}>
              Me mostre como funciona <i className="fa-solid fa-arrow-right" aria-hidden="true" />
            </button>
            <button type="button" className="btn btn-ghost btn-block" onClick={skip}>
              Agora não, vou explorar sozinho
            </button>
          </div>
        ) : last ? (
          <div className="tour-actions is-stacked">
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={() => {
                onFinish("done", index);
                onStart?.();
              }}
            >
              <i className="fa-solid fa-wand-magic-sparkles" aria-hidden="true" /> Criar meu primeiro mockup
            </button>
            <button type="button" className="btn btn-ghost btn-block" onClick={back}>
              Voltar
            </button>
          </div>
        ) : (
          <div className="tour-foot">
            <span className="tour-count" aria-label={`Passo ${index} de ${total - 1}`}>
              {index} / {total - 1}
            </span>
            <div className="tour-dots" aria-hidden="true">
              {steps.slice(1).map((item, position) => (
                <span key={item.id} className={position + 1 === index ? "is-on" : position + 1 < index ? "is-past" : ""} />
              ))}
            </div>
            <div className="tour-actions">
              <button type="button" className="btn btn-small" onClick={back}>
                Voltar
              </button>
              <button type="button" className="btn btn-small btn-primary" onClick={next}>
                Próximo
              </button>
            </div>
          </div>
        )}
        {!first && !last && (
          <button type="button" className="tour-skip" onClick={skip}>
            Pular o guia
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}
