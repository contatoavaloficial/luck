import { GENDERS, STYLES, isMobileDevice } from "./config.js";
import BrandMark, { BrandTagline } from "./Brand.jsx";

/** Conversa no WhatsApp da gráfica que mandou o link (o cliente final nunca cai no WhatsApp da Aval). */
const whatsapp = (phone, text) => `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;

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
 * Página do link de apresentação: só mostra o mockup em 3D. Nada aqui edita a camisa,
 * e a aprovação não passa por aqui (ela acontece na página do pedido, ApprovalPage).
 * O visualizador (com miniaturas dos lados, 360°, zoom e tela cheia) vem em `children`.
 */
export default function ClientView({ name, design, contact = "", status = "ready", reason, children }) {
  const title = name || "Mockup 3D";
  const ready = status === "ready";
  const style = STYLES.find((item) => item.id === design?.style);
  const gender = GENDERS.find((item) => item.id === design?.gender);
  const model = style
    ? `${style.label}${design.style === "lakers" ? "" : ` · ${gender?.label || ""}`}`
    : "";
  const error = ERRORS[reason] || ERRORS.offline;

  return (
    <>
      <header className="client-head">
        <div className="brand">
          <span className="brand-text">
            <BrandMark height={30} />
            <BrandTagline />
          </span>
        </div>
        {contact && (
          <a
            className="btn btn-ghost client-contact"
            href={whatsapp(contact, `Olá! Tenho uma dúvida sobre o mockup "${title}".`)}
            target="_blank"
            rel="noreferrer"
          >
            <i className="fa-brands fa-whatsapp" aria-hidden="true" />
            <span>Falar com a malharia</span>
          </a>
        )}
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
              {contact && (
                <a
                  className="btn btn-primary"
                  href={whatsapp(contact, "Olá! O link do mockup que recebi não abriu.")}
                  target="_blank"
                  rel="noreferrer"
                >
                  <i className="fa-brands fa-whatsapp" aria-hidden="true" /> Falar com a malharia
                </a>
              )}
            </div>
          )}
        </section>

        {ready && (
          <aside className="client-info" aria-label="Sobre o mockup">
            <div className="client-heading">
              <span className="eyebrow">Apresentação do mockup 3D</span>
              <h1>{title}</h1>
              {model && <p className="client-model">{model}</p>}
            </div>

            <ul className="client-notes">
              <li>
                <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
                Gire a camisa e confira textos, nomes, números e a posição das artes em todos os
                lados.
              </li>
              <li>
                <i className="fa-solid fa-palette" aria-hidden="true" />
                Imagem ilustrativa: as cores podem variar um pouco na peça final.
              </li>
              <li>
                <i className="fa-solid fa-circle-info" aria-hidden="true" />
                Esta página é só uma apresentação. Para aprovar, a malharia envia o link do pedido.
              </li>
            </ul>
          </aside>
        )}
      </main>
    </>
  );
}
