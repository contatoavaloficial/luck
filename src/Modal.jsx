import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled])';

/**
 * Janela sobre a tela (no celular, sobe de baixo). Fecha com Esc, no X ou clicando fora,
 * menos enquanto `busy` (um envio em andamento não pode ser abandonado sem querer).
 * Com `onSubmit`, o conteúdo vira um formulário e o Enter envia.
 */
export default function Modal({ title, onClose, onSubmit, busy = false, wide = false, footer, children }) {
  const ref = useRef(null);
  const latest = useRef({ onClose, busy });
  latest.current = { onClose, busy };

  useEffect(() => {
    const previous = document.activeElement;
    const node = ref.current;
    (node.querySelector("[data-autofocus]") || node).focus();

    const onKey = (event) => {
      if (event.key === "Escape" && !latest.current.busy) {
        event.stopPropagation();
        latest.current.onClose();
        return;
      }
      if (event.key !== "Tab") return;
      // o foco não sai da janela
      const items = [...node.querySelectorAll(FOCUSABLE)];
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === node)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      previous?.focus?.();
    };
  }, []);

  const Content = onSubmit ? "form" : "div";
  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        className={`modal${wide ? " modal-wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        ref={ref}
      >
        <header className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Fechar" disabled={busy} onClick={onClose}>
            <i className="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        </header>
        <Content
          className="modal-content"
          onSubmit={
            onSubmit
              ? (event) => {
                  event.preventDefault();
                  if (!busy) onSubmit(event);
                }
              : undefined
          }
        >
          <div className="modal-body">{children}</div>
          {footer && <footer className="modal-foot">{footer}</footer>}
        </Content>
      </div>
    </div>,
    document.body,
  );
}
