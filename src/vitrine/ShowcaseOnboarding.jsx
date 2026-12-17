import { useEffect, useState } from "react";
import { loadShowcase, notInstalled } from "./api.js";
import "./onboarding.css";

/*
 * Primeiros passos da vitrine no Início: a sequência que leva uma gráfica nova até
 * o link da vitrine na mão dos clientes. Cada passo é conferido com os dados reais
 * (projetos, vitrine, WhatsApp); só "link compartilhado" fica marcado neste navegador.
 * Dá para esconder e continuar depois em Minha vitrine.
 */

const key = (kind, shopId) => `aval:vitrine-${kind}:${shopId}`;

function readFlag(kind, shopId) {
  try {
    return Boolean(localStorage.getItem(key(kind, shopId)));
  } catch {
    return false;
  }
}

function writeFlag(kind, shopId, on) {
  try {
    if (on) localStorage.setItem(key(kind, shopId), String(Date.now()));
    else localStorage.removeItem(key(kind, shopId));
  } catch {
    // sem armazenamento: vale só nesta visita
  }
  window.dispatchEvent(new Event("aval:vitrine-passos"));
}

/** Chamado por Minha vitrine quando o link é copiado, compartilhado ou vira QR Code. */
export const markLinkShared = (shopId) => shopId && !readFlag("link", shopId) && writeFlag("link", shopId, true);
export const linkShared = (shopId) => readFlag("link", shopId);
/** "Mostrar no Início de novo" (em Minha vitrine). */
export const showOnboardingAgain = (shopId) => writeFlag("passos-oculto", shopId, false);
export const onboardingHidden = (shopId) => readFlag("passos-oculto", shopId);

/** Passos com o estado real. `data` = resposta de showcase_admin (ou null se ainda não há vitrine). */
export function showcaseSteps({ data, hasProjects, shopId }) {
  const settings = data?.settings || null;
  const items = data?.items || [];
  return [
    { id: "dados", label: "Configure os dados da gráfica (nome e logo)", done: Boolean(data?.shop?.logo), hash: "#/configuracoes", cta: "Configurar" },
    { id: "modelo", label: "Crie ou escolha seu primeiro modelo", done: hasProjects || items.length > 0, hash: "#/", cta: "Abrir o editor" },
    { id: "publicar-modelo", label: "Publique o primeiro modelo no Showcase", done: items.length > 0, hash: "#/vitrine/modelos", cta: "Adicionar" },
    { id: "whatsapp", label: "Configure o WhatsApp da vitrine", done: Boolean(settings?.whatsapp), hash: settings ? "#/vitrine/identidade" : "#/vitrine", cta: "Configurar" },
    { id: "publicar", label: "Publique a vitrine", done: Boolean(settings?.is_published), hash: "#/vitrine", cta: "Publicar" },
    { id: "link", label: "Copie o link e compartilhe", done: linkShared(shopId), hash: "#/vitrine", cta: "Ver o link" },
  ];
}

export default function ShowcaseOnboarding({ shop, hasProjects, go }) {
  const shopId = shop?.id;
  const [data, setData] = useState({ status: "loading" });
  const [, setTick] = useState(0);
  const [hidden, setHidden] = useState(() => onboardingHidden(shopId));

  useEffect(() => {
    let alive = true;
    loadShowcase()
      .then((result) => alive && setData({ status: "ready", value: result }))
      .catch((error) => alive && setData({ status: notInstalled(error) ? "missing" : "error" }));
    const onChange = () => {
      setHidden(onboardingHidden(shopId));
      setTick((value) => value + 1);
    };
    window.addEventListener("aval:vitrine-passos", onChange);
    return () => {
      alive = false;
      window.removeEventListener("aval:vitrine-passos", onChange);
    };
  }, [shopId]);

  // Sem o banco da vitrine, com erro, escondido ou para quem não edita: não mostra nada.
  if (!shopId || hidden || data.status !== "ready") return null;
  if (shop.role && !["owner", "staff"].includes(shop.role)) return null;

  const steps = showcaseSteps({ data: data.value, hasProjects, shopId });
  const done = steps.filter((step) => step.done).length;
  if (done === steps.length) return null;
  const next = steps.find((step) => !step.done);

  return (
    <section className="home-card vt-onboarding" aria-labelledby="vt-onb-title">
      <div className="vt-onb-head">
        <div>
          <h2 id="vt-onb-title">Primeiros passos da sua vitrine</h2>
          <p className="muted">Monte o seu Showcase e comece a receber clientes pelo WhatsApp.</p>
        </div>
        <span className="vt-onb-count" aria-label={`${done} de ${steps.length} passos feitos`}>
          {done}/{steps.length}
        </span>
      </div>
      <div className="vt-onb-bar" aria-hidden="true">
        <span style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ol className="vt-onb-steps">
        {steps.map((step) => (
          <li key={step.id} className={step.done ? "is-done" : step === next ? "is-next" : ""}>
            <i className={`fa-solid ${step.done ? "fa-circle-check" : "fa-circle"}`} aria-hidden="true" />
            <span>{step.label}</span>
            {step === next && (
              <button type="button" className="btn btn-small btn-primary" onClick={() => go(step.hash)}>
                {step.cta}
              </button>
            )}
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="link-button vt-onb-hide"
        onClick={() => {
          writeFlag("passos-oculto", shopId, true);
          setHidden(true);
        }}
      >
        Esconder por enquanto (continua em Minha vitrine)
      </button>
    </section>
  );
}
