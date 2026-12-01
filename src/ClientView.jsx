import { COMPANY, GENDERS, STYLES, isMobileDevice } from "./config.js";

const whatsapp = (text) => `https://wa.me/${COMPANY.whatsapp}?text=${encodeURIComponent(text)}`;

const ERRORS = {
  "not-found": {
    title: "Este mockup não está disponível",
    text: "O link pode estar incompleto ou o mockup foi removido. Peça um link novo à malharia.",
  },
  offline: {
    title: "Não foi possível carregar",
    text: "Confira sua conexão com a internet e abra o link de novo.",
  },
  "not-configured": {
    title: "Este mockup não está disponível",
    text: "O site ainda não está ligado ao armazenamento dos mockups.",
  },
};

/**
 * Página pública do cliente: só apresentação e aprovação. Nada aqui edita a camisa.
 * O visualizador (com miniaturas dos lados, 360°, zoom e tela cheia) vem em `children`.
 */
export default function ClientView({ name, design, status = "ready", reason, children }) {
  const title = name || "Mockup 3D";
  const ready = status === "ready";
  const style = STYLES.find((item) => item.id === design?.style);
  const gender = GENDERS.find((item) => item.id === design?.gender);
  const model = style
    ? `${style.label}${design.style === "lakers" ? "" : ` · ${gender?.label || ""}`}`
    : "";
  const url = window.location.href;
  const error = ERRORS[reason] || ERRORS.offline;

  return (
    <>
      <header className="client-head">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            L
          </span>
          <span className="brand-text">
            <span className="brand-name">{COMPANY.name}</span>
            <span className="brand-tagline">{COMPANY.tagline}</span>
          </span>
        </div>
        <a
          className="btn btn-ghost client-contact"
          href={whatsapp(`Olá! Tenho uma dúvida sobre o mockup "${title}".`)}
          target="_blank"
          rel="noreferrer"
        >
          <i className="fa-brands fa-whatsapp" aria-hidden="true" />
          <span>Falar com a malharia</span>
        </a>
      </header>

      <main className="client-main">
        <section className="client-stage">
          {ready && children}
          {ready && (
            <p className="client-hint">
              <i className="fa-regular fa-hand" aria-hidden="true" />{" "}
              {isMobileDevice()
                ? "Arraste para girar · dois dedos para zoom"
                : "Arraste para girar · roda do mouse para zoom"}
            </p>
          )}
          {status === "loading" && (
            <div className="client-state" role="status">
              <span className="spinner spinner-lg" aria-hidden="true" />
              <p>Carregando o mockup…</p>
            </div>
          )}
          {status === "error" && (
            <div className="client-state" role="alert">
              <i className="fa-regular fa-face-frown client-state-icon" aria-hidden="true" />
              <h1>{error.title}</h1>
              <p>{error.text}</p>
              <a
                className="btn btn-primary"
                href={whatsapp("Olá! O link do mockup que recebi não abriu.")}
                target="_blank"
                rel="noreferrer"
              >
                <i className="fa-brands fa-whatsapp" aria-hidden="true" /> Falar com a malharia
              </a>
            </div>
          )}
        </section>

        {ready && (
          <aside className="client-info" aria-label="Sobre o mockup">
            <div className="client-heading">
              <span className="eyebrow">Mockup 3D para aprovação</span>
              <h1>{title}</h1>
              {model && <p className="client-model">{model}</p>}
            </div>

            <div className="client-actions">
              <a
                className="btn btn-approve"
                href={whatsapp(`Olá! Aprovo o mockup "${title}". ✅\n${url}`)}
                target="_blank"
                rel="noreferrer"
              >
                <i className="fa-solid fa-check" aria-hidden="true" /> Aprovar mockup
              </a>
              <a
                className="btn"
                href={whatsapp(`Olá! Vi o mockup "${title}" e gostaria de pedir um ajuste:\n\n${url}`)}
                target="_blank"
                rel="noreferrer"
              >
                <i className="fa-solid fa-pen" aria-hidden="true" /> Pedir ajuste
              </a>
            </div>

            <ul className="client-notes">
              <li>
                <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
                Antes de aprovar, confira textos, nomes, números e a posição das artes em todos os
                lados.
              </li>
              <li>
                <i className="fa-solid fa-palette" aria-hidden="true" />
                Imagem ilustrativa: as cores podem variar um pouco na peça final.
              </li>
              <li>
                <i className="fa-brands fa-whatsapp" aria-hidden="true" />
                A aprovação e os pedidos de ajuste são enviados pelo WhatsApp da malharia.
              </li>
            </ul>
          </aside>
        )}
      </main>
    </>
  );
}
