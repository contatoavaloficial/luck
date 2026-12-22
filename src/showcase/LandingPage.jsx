import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import BrandMark, { BrandTagline } from "../Brand.jsx";
import { DEFAULT_SHOWCASE_ID, SHOWCASE_MODELS, findShowcaseModel } from "./catalog.js";
import LandingSections, { LANDING_LINKS, scrollToSection, usePublicPlans } from "./LandingSections.jsx";
import PageScroll from "../PageScroll.jsx";
import "../CSS/auth-glass.css";
import "./showcase.css";

/*
 * Página inicial da Aval (#/, para quem não está logado): apresentação + demonstração 3D + parte comercial.
 * O login NÃO fica aqui: é uma página própria (#/entrar, src/Login.jsx), aberta pelo menu do topo.
 *
 * ISOLAMENTO: a pasta src/showcase/ só é usada por esta página.
 * A seleção de modelo é estado local daqui (useState) e não vai para nenhum outro lugar:
 * não toca em pedidos, links, banco, nem no visualizador da página do cliente.
 * O 3D (three.js) é baixado depois, sob demanda: os textos e botões funcionam antes dele.
 */
const ShowcaseScene = lazy(() => import("./ShowcaseScene.jsx"));

const BASE = import.meta.env.BASE_URL || "/";
// Logo de demonstração no peito: letras pretas em camisa clara, brancas em camisa escura.
const LOGO_ON_LIGHT = `${BASE}brand/aval-logo-preto.png`;
const LOGO_ON_DARK = `${BASE}brand/aval-logo-branco.png`;

// Cores da demonstração (o visitante também pode escolher qualquer outra).
const DEMO_COLORS = [
  { id: "branco", label: "Branco", hex: "#f1f1ee" },
  { id: "preto", label: "Preto", hex: "#161616" },
  { id: "cinza", label: "Cinza", hex: "#8b8e93" },
  { id: "vermelho", label: "Vermelho", hex: "#c8102e" },
  { id: "azul", label: "Azul", hex: "#1f56c8" },
  { id: "marinho", label: "Azul-marinho", hex: "#15203b" },
  { id: "verde", label: "Verde", hex: "#028d3e" },
  { id: "amarelo", label: "Amarelo", hex: "#f2c230" },
  { id: "laranja", label: "Laranja", hex: "#ee6a1f" },
  { id: "rosa", label: "Rosa", hex: "#e86ba3" },
  { id: "roxo", label: "Roxo", hex: "#6b3fa8" },
];

function isDark(hex) {
  const value = parseInt(hex.slice(1), 16);
  const r = (value >> 16) & 255;
  const g = (value >> 8) & 255;
  const b = value & 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 110;
}
// Só guarda "já viu a apresentação" (nada pessoal) para não repetir os 7 s a cada visita.
const SEEN_KEY = "aval:apresentacao-vista";
const BRAND_AT = 5500;
const STAGE_CLASS = { intro: "lx-intro", brand: "lx-brand-phase", ready: "lx-ready" };
const INTRO_MS = 7000;
const START_TIMEOUT = 6000; // modelo demorou para chegar: mostra a página direto

const MESSAGES = [
  "Visualize em 3D.",
  "Apresente suas artes com qualidade.",
  "Organize suas aprovações.",
  "Mais clareza em cada apresentação.",
  "Do mockup à aprovação.",
];

const VIEWS = [
  { id: "front", label: "Frente", angle: 0, icon: "fa-shirt" },
  { id: "back", label: "Costas", angle: Math.PI, icon: "fa-repeat" },
  { id: "side", label: "Lateral", angle: -Math.PI / 2, icon: "fa-arrows-left-right" },
];

let webglSupport;
function hasWebGL() {
  if (webglSupport !== undefined) return webglSupport;
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    webglSupport = Boolean(gl);
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    webglSupport = false;
  }
  return webglSupport;
}

const media = (query) => typeof window !== "undefined" && window.matchMedia?.(query).matches;

function readSeen() {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    // sem armazenamento: a apresentação só aparece de novo na próxima visita
  }
}

/** Qualidade do 3D conforme o aparelho: resolução, FPS e tamanho das texturas. */
function detectQuality(coarse) {
  const cores = navigator.hardwareConcurrency || 4;
  const memory = navigator.deviceMemory || 4;
  const low = cores <= 4 || memory <= 3;
  return {
    low,
    dpr: [1, low ? 1.25 : coarse ? 1.6 : 1.75],
    fps: low ? 30 : coarse ? 45 : 60,
    textureSize: low || coarse ? 1024 : 2048,
  };
}

/** Se o 3D falhar ao carregar (rede, navegador), a tela continua com a imagem do modelo. */
class SceneBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error) {
    console.warn("Vitrine 3D indisponível:", error);
    this.props.onFail?.();
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function StillShirt({ model, note }) {
  return (
    <div className="sc-still">
      <img src={model.thumb} alt={`Mockup 3D: ${model.name}`} />
      {note && <p>{note}</p>}
    </div>
  );
}

function Benefits({ animate }) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (!animate) return undefined;
    const timer = setInterval(() => setIndex((value) => (value + 1) % MESSAGES.length), 4200);
    return () => clearInterval(timer);
  }, [animate]);
  return (
    <p className="lx-benefit" aria-live="off">
      <i className="fa-solid fa-check" aria-hidden="true" />
      <span key={index} className="lx-benefit-text">
        {MESSAGES[index]}
      </span>
    </p>
  );
}

/** Menu do topo: seções da página, "Entrar" (página de login) e teste grátis. */
function LandingNav() {
  const [open, setOpen] = useState(false);
  const navRef = useRef(null);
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
    <header ref={navRef} className="lx-nav">
      <button type="button" className="lx-logo" aria-label="Aval: voltar ao topo" onClick={() => goTo("topo")}>
        <BrandMark height={30} />
      </button>
      <nav id="lx-menu" className={`lx-nav-links ${open ? "is-open" : ""}`} aria-label="Seções da página">
        {LANDING_LINKS.map(([id, label]) => (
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
          <i className={`fa-solid ${open ? "fa-xmark" : "fa-bars"}`} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}

export default function LandingPage() {
  const coarse = useMemo(() => media("(pointer: coarse)"), []);
  const reduced = useMemo(() => media("(prefers-reduced-motion: reduce)"), []);
  const [webgl] = useState(hasWebGL);
  const quality = useMemo(() => detectQuality(coarse), [coarse]);
  const motion = useMemo(
    () => ({ ambient: !reduced, parallax: !reduced && !coarse && !quality.low }),
    [reduced, coarse, quality.low],
  );

  const [mode, setMode] = useState(() => (!webgl || reduced ? "static" : readSeen() ? "quick" : "intro"));
  const [introNonce, setIntroNonce] = useState(0);
  // intro: só a camisa | brand: marca no centro | ready: composição da página
  const [stage, setStage] = useState(() => (mode === "intro" ? "intro" : "ready"));
  const [selectedId, setSelectedId] = useState(DEFAULT_SHOWCASE_ID);
  const [loading, setLoading] = useState(webgl);
  const [loadError, setLoadError] = useState(false);
  const [sceneFailed, setSceneFailed] = useState(false);
  const [spinning, setSpinning] = useState(!reduced);
  const [activeView, setActiveView] = useState(null);
  const sceneRef = useRef(null);
  const frameRef = useRef(null);
  const heroRef = useRef(null);
  // Cor da demonstração: estado local desta tela (não é salva em lugar nenhum).
  const [color, setColor] = useState(DEMO_COLORS[0].hex);
  const colorName = DEMO_COLORS.find((item) => item.hex === color)?.label || "Cor personalizada";
  // Iluminação inteligente (fundo e luz se adaptam à cor). Só desta tela, não é salva.
  const [smartLight, setSmartLight] = useState(true);
  const startedRef = useRef(false);
  const selected = findShowcaseModel(selectedId);
  const plans = usePublicPlans();
  const minPrice = useMemo(() => {
    const prices = (plans || []).map((plan) => Number(plan.price)).filter((price) => price > 0);
    return prices.length
      ? Math.min(...prices).toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 0 })
      : null;
  }, [plans]);

  const finishIntro = useCallback(() => {
    setStage("ready");
    markSeen();
  }, []);

  /** Pular: a página aparece na hora (a cena só acende a luz). */
  const skip = useCallback(() => {
    setStage((current) => {
      if (current === "ready") return current;
      if (current === "intro") setMode("quick");
      markSeen();
      return "ready";
    });
  }, []);

  // A cena avisa as fases; os tempos aqui são a rede de segurança se o 3D atrasar.
  const handlePhase = useCallback(
    (phase) => {
      if (phase === "start") startedRef.current = true;
      if (phase === "brand") setStage((current) => (current === "intro" ? "brand" : current));
      if (phase === "done") finishIntro();
    },
    [finishIntro],
  );

  useEffect(() => {
    if (stage !== "intro") return undefined;
    startedRef.current = false;
    const timer = setTimeout(() => {
      if (!startedRef.current) skip();
    }, START_TIMEOUT);
    return () => clearTimeout(timer);
  }, [stage, introNonce, skip]);

  useEffect(() => {
    if (stage !== "brand") return undefined;
    const timer = setTimeout(finishIntro, INTRO_MS - BRAND_AT + 400);
    return () => clearTimeout(timer);
  }, [stage, finishIntro]);

  // Esc, Enter ou Tab durante a apresentação também pulam.
  useEffect(() => {
    if (stage === "ready") return undefined;
    const onKey = (event) => {
      if (["Escape", "Enter", "Tab", " "].includes(event.key)) skip();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stage, skip]);

  // Rolou para a parte comercial: a camisa fica coberta, então para de girar (economiza bateria).
  const spinningRef = useRef(spinning);
  spinningRef.current = spinning;
  useEffect(() => {
    const sections = document.getElementById("conheca");
    if (!sections || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        const covered = entry.intersectionRatio > 0 && entry.boundingClientRect.top < window.innerHeight * 0.35;
        sceneRef.current?.setAuto(covered ? false : spinningRef.current);
      },
      { threshold: [0, 0.2, 0.5, 1] },
    );
    observer.observe(sections);
    return () => observer.disconnect();
  }, []);

  const replay = () => {
    setMode("intro");
    setIntroNonce((value) => value + 1);
    setStage("intro");
    setActiveView(null);
    sceneRef.current?.resetZoom();
    if (!reduced) {
      setSpinning(true);
      sceneRef.current?.setAuto(true);
    }
  };

  const choose = (model) => {
    if (model.id === selectedId) return;
    setSelectedId(model.id);
    setLoadError(false);
    setActiveView(null);
  };

  const handleLoading = useCallback((isLoading, error) => {
    setLoading(isLoading);
    setLoadError(Boolean(error));
  }, []);

  const pickView = (view) => {
    setActiveView(view.id);
    setSpinning(false);
    sceneRef.current?.view(view.angle);
  };

  const toggleSpin = () => {
    const next = !spinning;
    setSpinning(next);
    if (next) setActiveView(null);
    sceneRef.current?.setAuto(next);
  };

  const show3D = webgl && !sceneFailed;
  const still = <StillShirt model={selected} note={show3D ? null : "Visualização 3D indisponível neste aparelho."} />;

  return (
    <main className="login login-showcase">
    <PageScroll />
    <div id="topo" className={`lx ${STAGE_CLASS[stage]}`} data-mode={mode}>
      <LandingNav />
      {/* Palco em tela cheia: a camisa ocupa a tela toda, os painéis de vidro flutuam por cima. */}
      <section className="lx-stage" aria-label="Demonstração 3D da Aval" aria-busy={loading}>
        <div className="lx-stage-glow" aria-hidden="true" />
        {show3D ? (
          <SceneBoundary
            fallback={still}
            onFail={() => {
              setSceneFailed(true);
              setLoading(false);
              skip();
            }}
          >
            <Suspense fallback={null}>
              <ShowcaseScene
                ref={sceneRef}
                model={selected}
                color={color}
                smart={smartLight}
                mode={mode}
                introNonce={introNonce}
                motion={motion}
                quality={quality}
                coarse={coarse}
                framed={stage === "ready"}
                frameRef={frameRef}
                heroRef={heroRef}
                logoSrc={isDark(color) ? LOGO_ON_DARK : LOGO_ON_LIGHT}
                onPhase={handlePhase}
                onLoading={handleLoading}
              />
            </Suspense>
          </SceneBoundary>
        ) : (
          still
        )}
      </section>

      {/* Área livre da camisa (definida no CSS de cada tela): nome do modelo e controles. */}
      <div ref={frameRef} className="lx-frame">
        {show3D && (
          <button
            type="button"
            className={`lx-smart ${smartLight ? "is-on" : ""}`}
            role="switch"
            aria-checked={smartLight}
            aria-label="Iluminação inteligente"
            title="Iluminação inteligente: o fundo e a luz se ajustam à cor da camiseta"
            onClick={() => setSmartLight((value) => !value)}
          >
            <span className="lx-smart-track" aria-hidden="true">
              <span className="lx-smart-knob" />
            </span>
            <span className="lx-smart-label">Iluminação inteligente</span>
          </button>
        )}
        <div className="lx-stage-info" aria-live="polite">
          <span className="lx-demo-badge">
            <span className="lx-demo-dot" aria-hidden="true" /> Demonstração gratuita · sem login
          </span>
          <strong key={selected.id} className="lx-stage-name">
            {selected.name}
          </strong>
          <span className="lx-stage-detail">
            {selected.detail} · {colorName}
          </span>
          {(loading || loadError) && (
            <span className={`lx-loading ${loadError ? "is-error" : ""}`} role="status">
              {loadError ? (
                "Não foi possível carregar este modelo."
              ) : (
                <>
                  <span className="lx-loading-dot" aria-hidden="true" /> Carregando modelo
                </>
              )}
            </span>
          )}
        </div>

        {show3D && (
          <div className="lx-palette" role="radiogroup" aria-labelledby="lx-palette-title">
            <p id="lx-palette-title" className="lx-palette-title">
              Escolha a cor da camiseta
            </p>
            <div className="lx-colors">
              {DEMO_COLORS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={color === item.hex}
                  aria-label={item.label}
                  title={item.label}
                  className={`lx-swatch ${color === item.hex ? "is-active" : ""}`}
                  style={{ "--swatch": item.hex }}
                  onClick={() => setColor(item.hex)}
                />
              ))}
              <label
                className={`lx-swatch lx-swatch-custom ${DEMO_COLORS.some((item) => item.hex === color) ? "" : "is-active"}`}
                title="Escolher outra cor"
                style={{ "--swatch": color }}
              >
                <i className="fa-solid fa-eye-dropper" aria-hidden="true" />
                <input type="color" aria-label="Escolher outra cor" value={color} onChange={(event) => setColor(event.target.value)} />
              </label>
            </div>
          </div>
        )}

        {show3D && (
          <div className="lx-tools lx-glass" role="toolbar" aria-label="Controles da demonstração">
            {VIEWS.map((view) => (
              <button
                key={view.id}
                type="button"
                className={`lx-tool ${activeView === view.id ? "is-active" : ""}`}
                aria-pressed={activeView === view.id}
                onClick={() => pickView(view)}
              >
                <i className={`fa-solid ${view.icon}`} aria-hidden="true" />
                <span>{view.label}</span>
              </button>
            ))}
            <span className="lx-tools-sep" aria-hidden="true" />
            <button type="button" className="lx-tool lx-tool-icon" aria-label="Afastar" onClick={() => sceneRef.current?.zoom(1.15)}>
              <i className="fa-solid fa-minus" aria-hidden="true" />
            </button>
            <button type="button" className="lx-tool lx-tool-icon" aria-label="Aproximar" onClick={() => sceneRef.current?.zoom(0.87)}>
              <i className="fa-solid fa-plus" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`lx-tool lx-tool-icon ${spinning ? "is-active" : ""}`}
              aria-pressed={spinning}
              aria-label={spinning ? "Parar o giro" : "Girar"}
              onClick={toggleSpin}
            >
              <i className={`fa-solid ${spinning ? "fa-pause" : "fa-rotate"}`} aria-hidden="true" />
            </button>
            {!reduced && (
              <button type="button" className="lx-tool lx-tool-icon" aria-label="Ver a apresentação de novo" title="Ver a apresentação de novo" onClick={replay}>
                <i className="fa-solid fa-clapperboard" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        {show3D && <p className="lx-hint">{coarse ? "Arraste para os lados para girar" : "Arraste para girar · role para aproximar"}</p>}
      </div>

      <div className="lx-layer">
        {/* Celular: espaço da camisa (ela fica fixa atrás; o conteúdo rola por cima). */}
        <div ref={heroRef} className="lx-hero" aria-hidden="true" />

        {/* Tocar no texto durante a apresentação já mostra a página. */}
        <section className="lx-panel" onFocusCapture={skip} onPointerDownCapture={skip}>
          <div className="lx-intro-copy">
            <h1 className="lx-headline">Seu cliente aprova a arte no celular. Sem confusão no WhatsApp.</h1>
            <p className="lx-lead">
              Crie uniformes em 3D, apresente modelos profissionais, compartilhe sua vitrine e organize as aprovações dos seus
              clientes em um só lugar.
            </p>
            <Benefits animate={stage === "ready" && !reduced} />
            <div className="lx-cta-row">
              <a className="lx-cta" href="#/teste">
                Testar grátis por 3 dias <i className="fa-solid fa-arrow-right" aria-hidden="true" />
              </a>
              <button type="button" className="lx-cta-secondary" onClick={() => scrollToSection("planos")}>
                Conhecer os planos
              </button>
            </div>
            <p className="lx-cta-note">
              Sem cartão.{minPrice ? ` Depois, planos a partir de ${minPrice}/mês no Pix.` : " Depois, pague no Pix."}
            </p>
            <button type="button" className="lx-more" onClick={() => scrollToSection("como-funciona")}>
              Veja como funciona <i className="fa-solid fa-arrow-down" aria-hidden="true" />
            </button>
          </div>
        </section>

        <aside className="lx-catalog lx-glass" aria-labelledby="lx-catalog-title">
          <h2 id="lx-catalog-title">Explore nossos modelos 3D</h2>
          <ul className="lx-models" aria-labelledby="lx-catalog-title">
            {SHOWCASE_MODELS.map((model) => {
              const active = model.id === selectedId;
              return (
                <li key={model.id}>
                  <button
                    type="button"
                    className={`lx-model ${active ? "is-active" : ""}`}
                    aria-pressed={active}
                    onClick={() => choose(model)}
                  >
                    <span className="lx-model-thumb">
                      <img src={model.thumb} alt="" loading="lazy" decoding="async" width="240" height="240" />
                      {active && loading && <span className="lx-model-spinner" aria-hidden="true" />}
                    </span>
                    <span className="lx-model-text">
                      <span className="lx-model-name">{model.name}</span>
                      <span className="lx-model-detail">{model.detail}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

        </aside>
      </div>

      {/* Parte comercial: o que é, como funciona, Showcase, planos e perguntas (fundo sólido por cima da camisa). */}
      <LandingSections plans={plans} />

      {/* Camada da apresentação: marca no fim e botão de pular. */}
      {stage !== "ready" && (
        <div className="lx-overlay">
          <div className="lx-overlay-brand" aria-hidden={stage !== "brand"}>
            <span className="lx-shine">
              <BrandMark height={coarse ? 46 : 72} />
            </span>
            <BrandTagline className="lx-overlay-tagline" />
          </div>
          <button type="button" className="lx-skip" onClick={skip}>
            Pular apresentação <i className="fa-solid fa-forward" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
    </main>
  );
}
