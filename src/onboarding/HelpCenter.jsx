// Central de ajuda: primeiros passos (com o que já foi feito), o guia ao vivo de novo,
// o passo a passo de cada ferramenta e o contato da Aval.

import { useState } from "react";
import Modal from "../Modal.jsx";
import { COMPANY } from "../config.js";
import { GUIDES } from "./guides.js";
import { MILESTONES, emit, openEditorTab, startTour, useGuide } from "./onboarding.js";

const whatsappLink = (text) => `https://wa.me/${COMPANY.whatsapp}?text=${encodeURIComponent(text)}`;

/** Leva para o lugar de um passo ou guia: uma aba do editor ou outra área. */
function goTo(item, go) {
  if (item.hash) {
    go(item.hash);
    return;
  }
  go("#/");
  // o editor pode estar escondido atrás de outra área: a aba abre depois que ele voltar
  setTimeout(() => openEditorTab(item.tab), 60);
}

export default function HelpCenter({ shop, go, onClose }) {
  const guide = useGuide();
  const [open, setOpen] = useState(null);
  const percent = Math.round((guide.done / guide.total) * 100);
  const complete = guide.done === guide.total;
  const billing = shop?.billing || {};
  const trialOwner = billing.status === "trialing" && shop?.role === "owner";

  const leaveTo = (item) => {
    onClose();
    goTo(item, go);
  };

  return (
    <Modal title="Central de ajuda" wide onClose={onClose}>
      <div className="help">
        <section className={`help-start${complete ? " is-complete" : ""}`} aria-labelledby="help-start-title">
          <div className="help-start-head">
            <div>
              <h3 id="help-start-title">{complete ? "Primeiros passos concluídos!" : "Primeiros passos"}</h3>
              <p className="muted">
                {complete
                  ? "Você já fez o caminho completo: do mockup até a resposta do cliente."
                  : "Do zero até o cliente aprovar. Cada passo marca sozinho quando você faz."}
              </p>
            </div>
            <span className="help-start-count">
              {guide.done}/{guide.total}
            </span>
          </div>
          <div
            className="help-progress"
            role="progressbar"
            aria-label="Primeiros passos feitos"
            aria-valuemin={0}
            aria-valuemax={guide.total}
            aria-valuenow={guide.done}
          >
            <span style={{ width: `${percent}%` }} />
          </div>
          <ol className="help-steps">
            {MILESTONES.map((item) => {
              const done = Boolean(guide.steps[item.id]);
              return (
                <li key={item.id} className={done ? "is-done" : ""}>
                  <i className={`fa-solid ${done ? "fa-circle-check" : "fa-circle"}`} aria-hidden="true" />
                  <span>
                    {item.label}
                    {done && <span className="visually-hidden"> (feito)</span>}
                  </span>
                  {!done && (
                    <button
                      type="button"
                      className="btn btn-small"
                      onClick={() => {
                        emit("ajuda_ir_para", { passo: item.id });
                        leaveTo(item);
                      }}
                    >
                      Fazer agora
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
          <button
            type="button"
            className="btn btn-primary btn-block"
            data-autofocus
            onClick={() => {
              onClose();
              go("#/");
              setTimeout(startTour, 60);
            }}
          >
            <i className="fa-solid fa-route" aria-hidden="true" /> Ver o guia ao vivo de novo (1 min)
          </button>
        </section>

        <section aria-labelledby="help-guides-title">
          <h3 id="help-guides-title" className="help-title">
            Como usar cada ferramenta
          </h3>
          <div className="help-guides">
            {GUIDES.map((item) => {
              const expanded = open === item.id;
              return (
                <article key={item.id} className={`help-guide${expanded ? " is-open" : ""}`}>
                  <button
                    type="button"
                    className="help-guide-head"
                    aria-expanded={expanded}
                    aria-controls={`guia-${item.id}`}
                    onClick={() => {
                      setOpen(expanded ? null : item.id);
                      if (!expanded) emit("ajuda_tutorial_aberto", { tutorial: item.id });
                    }}
                  >
                    <span className="help-guide-icon" aria-hidden="true">
                      <i className={`fa-solid ${item.icon}`} />
                    </span>
                    <span className="help-guide-text">
                      <strong>{item.title}</strong>
                      <span>{item.summary}</span>
                    </span>
                    {item.video && <i className="fa-solid fa-circle-play help-guide-video" title="Tem vídeo" aria-label="Tem vídeo" />}
                    <i className={`fa-solid fa-chevron-${expanded ? "up" : "down"}`} aria-hidden="true" />
                  </button>
                  {expanded && (
                    <div className="help-guide-body" id={`guia-${item.id}`}>
                      {item.video && (
                        <video className="help-video" src={item.video} controls playsInline preload="metadata">
                          Seu navegador não abriu o vídeo.
                        </video>
                      )}
                      <ol>
                        {item.steps.map((text) => (
                          <li key={text}>{text}</li>
                        ))}
                      </ol>
                      <button type="button" className="btn btn-small" onClick={() => leaveTo(item)}>
                        Abrir {item.title.toLowerCase()} <i className="fa-solid fa-arrow-right" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>

        {trialOwner && (
          <section className="help-plan">
            <i className="fa-solid fa-gift" aria-hidden="true" />
            <p>
              <strong>Está no teste grátis.</strong> Assinando, tudo o que você fez aqui continua: pedidos, artes e
              configurações. Pague no Pix e libera na hora.
            </p>
            <a
              className="btn btn-primary btn-small"
              href="#/assinar"
              onClick={() => {
                emit("ajuda_ver_planos");
                try {
                  sessionStorage.setItem("aval:loja", shop?.name || "");
                } catch {
                  // sem armazenamento
                }
              }}
            >
              Ver planos
            </a>
          </section>
        )}

        <section className="help-contact">
          <p>Não achou o que procurava? A gente responde no WhatsApp.</p>
          <a
            className="btn btn-whatsapp btn-block"
            href={whatsappLink(`Olá! Sou da gráfica ${shop?.name || ""} e tenho uma dúvida sobre como usar a Aval.`)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => emit("ajuda_whatsapp")}
          >
            <i className="fa-brands fa-whatsapp" aria-hidden="true" /> Falar com a Aval no WhatsApp
          </a>
        </section>
      </div>
    </Modal>
  );
}
