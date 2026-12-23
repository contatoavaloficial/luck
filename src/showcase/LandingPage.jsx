import { useEffect, useRef, useState } from "react";
import "@fontsource-variable/inter";
import "@fontsource-variable/montserrat";
import "../CSS/app.css";
import "./landing.css";
import BrandMark from "../Brand.jsx";
import PageScroll from "../PageScroll.jsx";
import Icon from "./Icon.jsx";
import LandingSections, { scrollToSection } from "./LandingSections.jsx";
import Shirt3D, { detectDevice, useNear } from "./Shirt3D.jsx";
import { DEFAULT_SHOWCASE_ID, findShowcaseModel } from "./catalog.js";

/*
 * Página inicial da Aval (#/, para quem não está logado). O login é outra página (#/entrar).
 *
 * ISOLAMENTO: a pasta src/showcase/ só é usada por esta página. Cores, artes e respostas das
 * demonstrações são estado local daqui: nada é salvo nem enviado.
 * CARREGAMENTO: este arquivo não importa three.js nem o resto do sistema (ver src/main.jsx).
 * Os textos e botões aparecem primeiro; a camisa 3D é baixada em seguida.
 */

const BASE = import.meta.env.BASE_URL || "/";

/** Menu do topo: [seção, nome]. */
const NAV = [
  ["plataforma", "Plataforma"],
  ["como-comecar", "Como funciona"],
  ["showcase", "Showcase"],
  ["studio", "Recursos"],
  ["planos", "Planos"],
  ["perguntas", "FAQ"],
];

/** Uniformes da abertura (times fictícios; as artes estão em arts.js). */
const KITS = [
  {
    id: "goleiro",
    label: "Goleiro",
    color: "#cdde52",
    trim: "#1f5a3c",
    art: { preset: "goleiro", player: "RAFAEL", number: "1" },
    name: "Uniforme de goleiro 2027",
    team: "Tigres da Vila · Versão 02",
    swatch: "linear-gradient(135deg, #cdde52 50%, #1f5a3c 50%)",
  },
  {
    id: "listrada",
    label: "Rubro-negra",
    color: "#c3142d",
    trim: "#151515",
    art: { preset: "listrada", player: "BRUNO", number: "9" },
    name: "Uniforme rubro-negro 2027",
    team: "Trovão FC · Versão 01",
    swatch: "repeating-linear-gradient(#c3142d 0 6px, #151515 6px 12px)",
  },
  {
    id: "time",
    label: "Laranja",
    color: "#e8641b",
    trim: "#ffffff",
    art: { preset: "time" },
    name: "Uniforme Tigres 2027",
    team: "Tigres da Vila · Versão 02",
    swatch: "linear-gradient(135deg, #e8641b 60%, #151515 60%)",
  },
];

function LandingNav() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const navRef = useRef(null);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => event.key === "Escape" && setOpen(false);
    const onDown = (event) => !navRef.current?.contains(event.target) && setOpen(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open]);
  const goTo = (id) => {
    setOpen(false);
    scrollToSection(id);
  };
  return (
    <header ref={navRef} className={`lx-nav ${scrolled || open ? "is-solid" : ""}`}>
      <div className="lx-nav-in">
        <button type="button" className="lx-logo" aria-label="Aval: voltar ao topo" onClick={() => goTo("topo")}>
          <BrandMark height={28} />
        </button>
        <nav id="lx-menu" className={`lx-nav-links ${open ? "is-open" : ""}`} aria-label="Seções da página">
          {NAV.map(([id, label]) => (
            <button key={id} type="button" onClick={() => goTo(id)}>
              {label}
            </button>
          ))}
        </nav>
        <div className="lx-nav-actions">
          <a className="lx-nav-login" href="#/entrar">
            Entrar
          </a>
          <a className="lx-nav-trial" href="#/teste">
            Testar grátis
          </a>
          <button
            type="button"
            className="lx-nav-toggle"
            aria-expanded={open}
            aria-controls="lx-menu"
            aria-label={open ? "Fechar o menu" : "Abrir o menu"}
            onClick={() => setOpen((value) => !value)}
          >
            <Icon name={open ? "xmark" : "bars"} />
          </button>
        </div>
      </div>
    </header>
  );
}

/** O link de aprovação em miniatura: responder aqui mostra o que a gráfica recebe. */
function HeroApproval({ kit }) {
  const [answer, setAnswer] = useState(null);
  return (
    <div className="lx-approval" role="group" aria-label="Exemplo de aprovação">
      <p className="lx-approval-head">
        <strong>{kit.name}</strong>
        <span>{kit.team}</span>
      </p>
      {answer ? (
        <p className={`lx-approval-answer is-${answer}`} role="status">
          <Icon name={answer === "ok" ? "circleCheck" : "pen"} />
          <span>
            <strong>{answer === "ok" ? "Aprovado pelo cliente" : "Alteração solicitada"}</strong>
            {answer === "ok" ? "A gráfica recebe o aviso na hora." : "A gráfica ajusta e envia no mesmo link."}
          </span>
          <button type="button" onClick={() => setAnswer(null)}>
            Desfazer
          </button>
        </p>
      ) : (
        <div className="lx-approval-actions">
          <button type="button" className="ld-btn ld-btn-main" onClick={() => setAnswer("ok")}>
            <Icon name="check" /> Aprovar
          </button>
          <button type="button" className="ld-btn" onClick={() => setAnswer("change")}>
            Pedir ajuste
          </button>
        </div>
      )}
    </div>
  );
}

function Hero({ device }) {
  const [kit, setKit] = useState(KITS[0]);
  const [view, setView] = useState("spin"); // spin | front | back
  const [started, setStarted] = useState(false);
  const sceneRef = useRef(null);
  const frameRef = useRef(null);
  const heroRef = useRef(null);
  const near = useNear(heroRef, "200px");
  const [duo, setDuo] = useState(() => window.innerWidth >= 1000 && !device.coarse);

  // O 3D espera a primeira pintura e um momento livre: não disputa com o texto e os botões.
  useEffect(() => {
    if (device.saveData) return undefined;
    const start = () => setStarted(true);
    if (window.requestIdleCallback) {
      const id = window.requestIdleCallback(start, { timeout: 1500 });
      return () => window.cancelIdleCallback(id);
    }
    const timer = setTimeout(start, 400);
    return () => clearTimeout(timer);
  }, [device.saveData]);

  useEffect(() => {
    const onResize = () => setDuo(window.innerWidth >= 1000 && !device.coarse);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [device.coarse]);

  const show = (next) => {
    setView(next);
    if (next === "spin") sceneRef.current?.setAuto(true);
    else sceneRef.current?.view(next === "front" ? 0 : Math.PI);
  };
  // No celular fica um 3D por vez na memória: longe daqui, este sai.
  const active = started && (near || !device.coarse);

  return (
    <section id="topo" ref={heroRef} className="lx-hero" aria-labelledby="lx-title">
      <div className="lx-stage" role="group" aria-label="Uniforme de exemplo em 3D, de frente e de costas">
        <Shirt3D
          ref={sceneRef}
          device={device}
          active={active}
          model={findShowcaseModel(DEFAULT_SHOWCASE_ID)}
          color={kit.color}
          trim={kit.trim}
          art={kit.art}
          duo={duo}
          frameRef={frameRef}
          still={`${BASE}landing/camisa-${kit.id}.webp`}
        />
        {!started && device.saveData && (
          <div className="sc-still">
            <img src={`${BASE}landing/camisa-${kit.id}.webp`} alt="" width="760" height="760" />
            <button type="button" className="ld-btn" onClick={() => setStarted(true)}>
              Ver em 3D
            </button>
          </div>
        )}
      </div>
      <div className="lx-hero-in">
        <h1 id="lx-title" className="lx-headline">
          <span>Seu cliente não precisa imaginar.</span> Ele pode visualizar, escolher e aprovar.
        </h1>
        <div className="lx-copy">
          <p className="lx-lead">
            Crie uniformes em 3D, apresente seus modelos em uma vitrine digital e profissionalize a aprovação dos seus clientes.
            Tudo em uma plataforma feita para gráficas.
          </p>
          <div className="lx-cta-row">
            <a className="ld-btn ld-btn-main ld-btn-lg lx-cta" href="#/teste">
              Testar grátis por 3 dias
            </a>
            <button type="button" className="ld-btn ld-btn-lg" onClick={() => scrollToSection("problema")}>
              Conhecer a plataforma
            </button>
          </div>
          <p className="lx-cta-note">Sem cartão e sem cobrança automática.</p>
        </div>
        <div ref={frameRef} className="lx-frame" aria-hidden="true" />
        <div className="lx-tools" role="toolbar" aria-label="Controles da camisa">
          <span className="ld-seg">
            {[
              ["front", "Frente"],
              ["back", "Costas"],
              ["spin", "Girar"],
            ].map(([id, label]) => (
              <button key={id} type="button" aria-pressed={view === id} onClick={() => show(id)}>
                {label}
              </button>
            ))}
          </span>
          <span className="ld-seg lx-kits" role="group" aria-label="Uniforme">
            {KITS.map((item) => (
              <button key={item.id} type="button" aria-pressed={kit.id === item.id} style={{ "--swatch": item.swatch }} onClick={() => setKit(item)}>
                {item.label}
              </button>
            ))}
          </span>
        </div>
        <HeroApproval key={kit.id} kit={kit} />
      </div>
    </section>
  );
}

export default function LandingPage() {
  const [device] = useState(detectDevice);
  useEffect(() => {
    document.title = "Aval: uniformes em 3D, vitrine digital e aprovação para gráficas";
    return () => {
      document.title = "Aval — Mostrou. Aprovou.";
    };
  }, []);
  return (
    <div className="lx">
      <PageScroll />
      <a className="lx-skip" href="#problema" onClick={(event) => {
        event.preventDefault();
        scrollToSection("problema");
      }}>
        Pular para o conteúdo
      </a>
      <LandingNav />
      <main>
        <Hero device={device} />
        <LandingSections device={device} />
      </main>
    </div>
  );
}
