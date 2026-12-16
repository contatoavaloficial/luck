// Central de ajuda: primeiros passos (com o que já foi feito), o guia ao vivo de novo,
// o passo a passo de cada ferramenta e o contato da Aval.

import { useState } from "react";
import Modal from "../Modal.jsx";
import { COMPANY } from "../config.js";
import { FAQ, GUIDES } from "./guides.js";
import { MILESTONES, emit, hasSupport, openEditorTab, startTour, useGuide } from "./onboarding.js";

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
  const support = hasSupport(shop);
  const supportLink = whatsappLink(`Olá! Sou da gráfica ${shop?.name || ""} (cliente Aval) e preciso de ajuda.`);

  const leaveTo = (item) => {
    onClose();
    goTo(item, go);
  };

  return (
    <Modal title="Ajuda e suporte" wide onClose={onClose}>
      <div className="help">
        {support && (
          <section className="help-support" aria-labelledby="help-support-title">
            <span className="help-support-icon" aria-hidden="true">
              <i className="fa-solid fa-headset" />
            </span>
            <div>
              <h3 id="help-support-title">Suporte Aval</h3>
              <p>Fale direto com a nossa equipe no WhatsApp, {COMPANY.whatsappLabel}.</p>
            </div>
            <a
              className="btn btn-whatsapp"
              href={supportLink}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => emit("ajuda_whatsapp", { origem: "ajuda" })}
            >
              <i className="fa-brands fa-whatsapp" aria-hidden="true" /> Chamar no WhatsApp
            </a>
          </section>
        )}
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
            <i className="fa-solid fa-route" aria-hidden="true" /> Ver o guia ao vivo de novo
          </button>
        </section>

        <section aria-labelledby="help-faq-title">
          <h3 id="help-faq-title" className="help-title">
            Perguntas frequentes
          </h3>
          <div className="help-guides">
            {FAQ.map((item) => {
              const key = `faq-${item.id}`;
              const expanded = open === key;
              return (
                <article key={key} className={`help-guide help-faq${expanded ? " is-open" : ""}`}>
                  <button
                    type="button"
                    className="help-guide-head"
                    aria-expanded={expanded}
                    aria-controls={key}
                    onClick={() => {
                      setOpen(expanded ? null : key);
                      if (!expanded) emit("ajuda_pergunta_aberta", { pergunta: item.id });
                    }}
                  >
                    <span className="help-guide-icon" aria-hidden="true">
                      <i className="fa-solid fa-circle-question" />
                    </span>
                    <span className="help-guide-text">
                      <strong>{item.question}</strong>
                    </span>
                    {item.video && <i className="fa-solid fa-circle-play help-guide-video" title="Tem vídeo" aria-label="Tem vídeo" />}
                    <i className={`fa-solid fa-chevron-${expanded ? "up" : "down"}`} aria-hidden="true" />
                  </button>
                  {expanded && (
                    <div className="help-guide-body" id={key}>
                      {item.video && (
                        <video
                          className={`help-video${item.tall ? " is-tall" : ""}`}
                          src={item.video}
                          controls
                          playsInline
                          preload="metadata"
                          onPlay={() => emit("ajuda_video", { video: item.id })}
                        >
                          Seu navegador não abriu o vídeo.
                        </video>
                      )}
                      {item.answer.map((text) => (
                        <p key={text} className="help-faq-text">
                          {text}
                        </p>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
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
                        <video
                          className={`help-video${item.tall ? " is-tall" : ""}`}
                          src={item.video}
                          controls
                          playsInline
                          preload="metadata"
                          onPlay={() => emit("ajuda_video", { video: item.id })}
                        >
                          Seu navegador não abriu o vídeo.
                        </video>
                      )}
                      <ol>
                        {item.steps.map((text) => (
                          <li key={text}>{text}</li>
                        ))}
                      </ol>
                      <button type="button" className="btn btn-small" onClick={() => leaveTo(item)}>
                        Abrir agora <i className="fa-solid fa-arrow-right" aria-hidden="true" />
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
              configurações, e você ganha suporte direto da equipe Aval no WhatsApp. Pague no Pix e libera na hora.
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

        {!support && !trialOwner && (
          <p className="help-note muted">
            O suporte direto no WhatsApp da Aval é para gráficas assinantes. Durante o teste, este guia e os
            tutoriais acima cobrem tudo o que você precisa.
          </p>
        )}
      </div>
    </Modal>
  );
}
