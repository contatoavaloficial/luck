import { useEffect, useRef, useState } from "react";
import Icon from "./Icon.jsx";
import Shirt3D, { useNear } from "./Shirt3D.jsx";
import { kitTrim } from "./kits.js";
import { DEFAULT_SHOWCASE_ID, SHOWCASE_MODELS, findShowcaseModel } from "./catalog.js";

/*
 * Demonstrações interativas da página inicial. Tudo é local: nada é salvo nem enviado.
 *   StudioDemo    camisa 3D de verdade: modelo, cor, arte, nome e número
 *   ApprovalDemo  o link do cliente de um lado e o que a gráfica vê do outro
 *   LayersDemo    camadas de uma arte de exemplo (ilustra a IA em desenvolvimento; não chama a IA)
 */

const IMG = `${import.meta.env.BASE_URL || "/"}landing/`;

/* ---------- Aval Studio ---------- */

const FABRICS = [
  ["Azul-marinho", "#1b2a63"],
  ["Laranja", "#e8641b"],
  ["Vermelho", "#c8102e"],
  ["Verde", "#0b7a45"],
  ["Amarelo", "#f2c230"],
  ["Preto", "#161616"],
  ["Branco", "#f1f1ee"],
];
const PRESETS = [
  ["time", "Time"],
  ["corrida", "Evento"],
  ["escola", "Escola"],
  ["pedal", "Ciclismo"],
  ["empresa", "Empresa"],
  ["lisa", "Sem arte"],
];

/** Espera a pessoa parar de digitar: cada mudança redesenha a arte no tecido. */
function useSettled(value, ms = 260) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

export function StudioDemo({ device }) {
  const [modelId, setModelId] = useState(DEFAULT_SHOWCASE_ID);
  const [color, setColor] = useState(FABRICS[0][1]);
  const [preset, setPreset] = useState("time");
  const [player, setPlayer] = useState("RAFAEL");
  const [number, setNumber] = useState("10");
  const [view, setView] = useState("spin");
  const [asked, setAsked] = useState(false); // economia de dados: só baixa o 3D se a pessoa pedir
  const boxRef = useRef(null);
  const frameRef = useRef(null);
  const sceneRef = useRef(null);
  const near = useNear(boxRef, "250px");
  const seen = useRef(false);
  if (near) seen.current = true;
  const active = (device.saveData ? asked : true) && (device.coarse ? near : seen.current);
  const model = findShowcaseModel(modelId);
  const kit = preset === "time" && model.style === "lakers" ? "basquete" : preset;
  const named = preset === "time" || preset === "escola";
  const art = { preset: kit, player: useSettled(player), number: useSettled(number) };

  const show = (next) => {
    setView(next);
    if (next === "spin") sceneRef.current?.setAuto(true);
    else sceneRef.current?.view(next === "front" ? 0 : next === "back" ? Math.PI : -Math.PI / 2);
  };

  return (
    <section id="studio" ref={boxRef} className="ld-section ld-studio" aria-labelledby="studio-title">
      <div className="ld-wrap ld-head">
        <h2 id="studio-title" className="ld-title">
          Crie uniformes. Apresente cada detalhe.
        </h2>
        <p className="ld-lead">
          No Aval Studio você escolhe o modelo, pinta cada parte e aplica a arte. Esta camisa é 3D de verdade: mude o que quiser e gire.
        </p>
      </div>
      <div className="ld-studio-stage">
        <div className="ld-studio-canvas">
          <Shirt3D ref={sceneRef} device={device} active={active} model={model} color={color} trim={kitTrim(kit, color)} art={art} frameRef={frameRef} still={`${IMG}camisa-time.webp`} />
          {device.saveData && !asked && (
            <button type="button" className="ld-btn ld-studio-load" onClick={() => setAsked(true)}>
              Carregar a camisa em 3D
            </button>
          )}
        </div>
        <div className="ld-wrap ld-studio-grid">
          <fieldset className="ld-models">
            <legend>Modelo</legend>
            {SHOWCASE_MODELS.map((item) => (
              <button key={item.id} type="button" aria-pressed={item.id === modelId} onClick={() => setModelId(item.id)}>
                <img src={item.thumb} alt="" width="56" height="56" loading="lazy" decoding="async" />
                <span>
                  {item.name.replace("Camiseta ", "").replace("Camisa ", "")}
                  <small>{item.style === "lakers" ? "Esportiva" : item.gender === "fem" ? "Feminina" : "Masculina"}</small>
                </span>
              </button>
            ))}
          </fieldset>
          <div ref={frameRef} className="ld-studio-frame" aria-hidden="true" />
          <div className="ld-controls">
            <fieldset>
              <legend>Cor do tecido</legend>
              <div className="ld-swatches">
                {FABRICS.map(([label, hex]) => (
                  <button key={hex} type="button" aria-label={label} title={label} aria-pressed={color === hex} style={{ "--swatch": hex }} onClick={() => setColor(hex)} />
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend>Arte</legend>
              <div className="ld-seg is-wrap is-grid">
                {PRESETS.map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={preset === id} onClick={() => setPreset(id)}>
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
            {named && (
              <div className="ld-fields">
                <label>
                  Nome nas costas
                  <input
                    type="text"
                    maxLength={12}
                    value={player}
                    onFocus={() => show("back")}
                    onChange={(event) => setPlayer(event.target.value.toUpperCase())}
                  />
                </label>
                <label>
                  Número
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={2}
                    value={number}
                    onFocus={() => show("back")}
                    onChange={(event) => setNumber(event.target.value.replace(/\D/g, ""))}
                  />
                </label>
              </div>
            )}
            <fieldset>
              <legend>Vista</legend>
              <div className="ld-seg is-wrap">
                {[
                  ["front", "Frente"],
                  ["back", "Costas"],
                  ["side", "Lateral"],
                  ["spin", "Girar"],
                ].map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={view === id} onClick={() => show(id)}>
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>
        </div>
      </div>
      <div className="ld-wrap">
        <dl className="ld-facts">
          <div>
            <dt>Suas artes</dt>
            <dd>PNG, JPG, WEBP e SVG na frente, nas costas e nas mangas, com tamanho, posição e giro.</dd>
          </div>
          <div>
            <dt>Cenário e luz</dt>
            <dd>Ambientes prontos para apresentar a camisa, com imagem para baixar.</dd>
          </div>
          <div>
            <dt>Pronto para produzir</dt>
            <dd>Medidas da sua gráfica, folha de produção em PDF e peças para impressão.</dd>
          </div>
        </dl>
      </div>
    </section>
  );
}

/* ---------- Aval Intelligence ---------- */

const LAYERS = [
  ["numero", "Número"],
  ["nome", "Nome do time"],
  ["patrocinio", "Patrocínio"],
  ["escudo", "Escudo"],
  ["fundo", "Fundo"],
];
const ART_COLORS = [
  ["Laranja", "#e8641b"],
  ["Azul", "#1f56c8"],
  ["Verde", "#0f8a4f"],
  ["Vermelho", "#c8102e"],
];

// Garra que entra pela lateral da arte, repetida dos dois lados.
const STRIPE = "M0 0Q130 8 270 62 120 46 0 38z";
const STRIPES = [-20, 26, 74, 120, 168, 214, 262, 308, 356, 402, 450, 496, 544, 590, 638, 684, 732];

export function LayersDemo() {
  const [hidden, setHidden] = useState([]);
  const [number, setNumber] = useState("10");
  const [team, setTeam] = useState("TIGRES DA VILA");
  const [color, setColor] = useState(ART_COLORS[0][1]);
  const on = (id) => !hidden.includes(id);
  const toggle = (id) => setHidden((list) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]));
  return (
    <div className="ld-layersdemo">
        <ul className="ld-layers">
          {LAYERS.map(([id, label]) => (
            <li key={id}>
              <button type="button" aria-pressed={on(id)} aria-label={`${label}: ${on(id) ? "esconder" : "mostrar"}`} onClick={() => toggle(id)}>
                <span>{label}</span>
                <Icon name={on(id) ? "eye" : "eyeOff"} />
              </button>
            </li>
          ))}
        </ul>
      <svg className="ld-layers-art" viewBox="0 0 600 760" role="img" aria-label={`Arte de exemplo: ${team}, número ${number}`}>
        {on("fundo") && (
          <>
            <rect width="600" height="760" fill={color} />
            <g opacity=".17">
              {STRIPES.map((y, i) => (
                <path key={y} d={STRIPE} transform={i % 2 ? `translate(600 ${y}) scale(-1 1)` : `translate(0 ${y})`} />
              ))}
            </g>
            <g opacity=".85" fill="#151515">
              {STRIPES.map((y, i) => (
                <path key={y} d={STRIPE} transform={i % 2 ? `translate(600 ${y + 42}) scale(-.36 .62)` : `translate(0 ${y + 42}) scale(.36 .62)`} />
              ))}
            </g>
          </>
        )}
        {on("escudo") && (
          <g transform="translate(300 142) scale(.72)">
            <path d="M0-122 110-82v95c0 75-52 118-110 145-58-27-110-70-110-145v-95z" fill="#fff" />
            <path d="M0-96 87-64v77c0 58-39 92-87 116-48-24-87-58-87-116v-77z" fill="#151515" />
            <path
              d="M-50-50c14 50 14 90 2 130 24-38 28-84 14-130zM-7-58c14 58 14 104 0 152 28-46 32-100 18-152zM38-50c12 46 10 82-4 116 26-32 32-72 20-116z"
              fill="#fff"
            />
          </g>
        )}
        <g textAnchor="middle" fill="#fff">
          {on("nome") && team && (
            <text x="300" y="330" fontFamily="Anton, sans-serif" fontSize="62" letterSpacing="3" {...(team.length > 14 ? { textLength: 420, lengthAdjust: "spacingAndGlyphs" } : {})}>
              {team}
            </text>
          )}
          {on("numero") && (
            <text x="300" y="604" fontFamily="Anton, sans-serif" fontSize="270">
              {number}
            </text>
          )}
          {on("patrocinio") && (
            <text x="300" y="688" fontFamily="'Montserrat Variable', sans-serif" fontStyle="italic" fontWeight="900" fontSize="50">
              padaria central
            </text>
          )}
        </g>
      </svg>
      <div className="ld-layers-edit">
        <label>
          Nome do time
          <input type="text" maxLength={18} value={team} onChange={(event) => setTeam(event.target.value.toUpperCase())} />
        </label>
        <label>
          Número
          <input type="text" inputMode="numeric" maxLength={2} value={number} onChange={(event) => setNumber(event.target.value.replace(/\D/g, ""))} />
        </label>
        <div className="ld-swatches" role="group" aria-label="Cor do fundo">
          {ART_COLORS.map(([label, hex]) => (
            <button key={hex} type="button" aria-label={label} title={label} aria-pressed={color === hex} style={{ "--swatch": hex }} onClick={() => setColor(hex)} />
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------- Aprovação ---------- */

const FRAMES = 24; // giro.webp: 24 fotos do 3D numa grade de 6 x 4
const COLS = 6;
const ROWS = 4;

/** Camisa que gira ao arrastar (fotos do 3D real: não abre um segundo WebGL na página). */
function SpinShirt() {
  const [frame, setFrame] = useState(0);
  const [touched, setTouched] = useState(false);
  const [near, setNear] = useState(false); // as fotos só são baixadas perto da seção
  const drag = useRef(null);
  const boxRef = useRef(null);
  const turn = (value) => ((value % FRAMES) + FRAMES) % FRAMES;

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return undefined;
    }
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true), { rootMargin: "800px" });
    observer.observe(boxRef.current);
    return () => observer.disconnect();
  }, []);

  // Gira sozinha devagar até a primeira interação, só quando está na tela.
  useEffect(() => {
    if (touched || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || typeof IntersectionObserver === "undefined") return undefined;
    let timer = 0;
    const observer = new IntersectionObserver(([entry]) => {
      clearInterval(timer);
      if (entry.isIntersecting) timer = setInterval(() => setFrame((value) => turn(value + 1)), 170);
    });
    observer.observe(boxRef.current);
    return () => {
      clearInterval(timer);
      observer.disconnect();
    };
  }, [touched]);

  return (
    <div
      ref={boxRef}
      className="ld-spin"
      role="slider"
      tabIndex={0}
      aria-label="Girar a camisa"
      aria-valuemin={0}
      aria-valuemax={360}
      aria-valuenow={Math.round((frame * 360) / FRAMES)}
      onPointerDown={(event) => {
        setTouched(true);
        drag.current = { x: event.clientX, frame };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => drag.current && setFrame(turn(drag.current.frame - Math.round((event.clientX - drag.current.x) / 12)))}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onKeyDown={(event) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        setTouched(true);
        setFrame((value) => turn(value + step));
      }}
    >
      <span
        style={{
          backgroundImage: near ? `url(${IMG}giro.webp)` : "none",
          backgroundSize: `${COLS * 100}% ${ROWS * 100}%`,
          backgroundPosition: `${((frame % COLS) / (COLS - 1)) * 100}% ${(Math.floor(frame / COLS) / (ROWS - 1)) * 100}%`,
        }}
      />
      <small>
        <Icon name="drag" /> Arraste para girar
      </small>
    </div>
  );
}

const STATUS = {
  wait: { icon: "clock", title: "Aguardando resposta", text: "Toque em Aprovar ou Alterar no celular do cliente." },
  ok: { icon: "circleCheck", title: "Aprovado pelo cliente", text: "A resposta fica registrada na versão 01 e o pedido entra na fila de produção." },
  change: { icon: "pen", title: "Alteração solicitada", text: "Você corrige no editor e envia a versão 02 no mesmo link." },
};

export function ApprovalDemo() {
  const [answer, setAnswer] = useState("wait");
  const [writing, setWriting] = useState(false);
  const [message, setMessage] = useState("Trocar o número 10 pelo 7, por favor.");
  const status = STATUS[answer];
  return (
    <div className="ld-approval">
      <div className="ld-phone" role="group" aria-label="Simulação da tela do cliente">
        <div className="ld-phone-top">
          <span>Malharia Exemplo</span>
          <span className="ld-tag">Simulação</span>
        </div>
        <SpinShirt />
        <div>
          <strong>Uniforme Tigres 2027</strong>
          <small className="ld-phone-sub">Tigres da Vila · Versão 01</small>
        </div>
        {answer !== "wait" ? (
          <p className="ld-answer" role="status">
            {answer === "ok" ? "Projeto aprovado. Obrigado!" : "Pedido de alteração enviado."}
            <button
              type="button"
              className="ld-link"
              onClick={() => {
                setAnswer("wait");
                setWriting(false);
              }}
            >
              Refazer
            </button>
          </p>
        ) : writing ? (
          <form
            className="ld-change"
            onSubmit={(event) => {
              event.preventDefault();
              if (message.trim()) setAnswer("change");
            }}
          >
            <label htmlFor="ld-change-text">O que você quer mudar?</label>
            <textarea id="ld-change-text" rows={2} maxLength={120} value={message} onChange={(event) => setMessage(event.target.value)} />
            <div className="ld-phone-actions">
              <button type="submit" className="ld-btn ld-btn-main" disabled={!message.trim()}>
                Enviar
              </button>
              <button type="button" className="ld-btn" onClick={() => setWriting(false)}>
                Voltar
              </button>
            </div>
          </form>
        ) : (
          <div className="ld-phone-actions">
            <button type="button" className="ld-btn ld-btn-main" onClick={() => setAnswer("ok")}>
              <Icon name="check" /> Aprovar
            </button>
            <button type="button" className="ld-btn" onClick={() => setWriting(true)}>
              <Icon name="pen" /> Alterar
            </button>
          </div>
        )}
      </div>
      <div className="ld-approval-side">
        <div className={`ld-status is-${answer}`} aria-live="polite">
          <Icon name={status.icon} />
          <div>
            <small>Aviso no painel da gráfica</small>
            <strong>{status.title}</strong>
            {answer === "change" && <q>{message}</q>}
            <p>{status.text}</p>
          </div>
        </div>
        <img
          className="ld-shot"
          src={`${IMG}aprovacoes.webp`}
          alt="Painel de Aprovações da gráfica, com oito projetos e a situação de cada um"
          width="1280"
          height="800"
          loading="lazy"
          decoding="async"
        />
      </div>
      <ol className="ld-steps">
        <li>A gráfica prepara o modelo</li>
        <li>Compartilha o link</li>
        <li>O cliente vê em 3D</li>
        <li>Aprova ou pede ajuste</li>
        <li>O histórico fica no projeto</li>
      </ol>
    </div>
  );
}
