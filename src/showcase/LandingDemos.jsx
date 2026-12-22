import { useEffect, useRef, useState } from "react";
import "@fontsource/anton/400.css";

/*
 * Demonstrações interativas da página inicial. Tudo é local: nada é salvo nem enviado.
 *   StudioDemo    camadas de uma arte de exemplo (ilustra o AI Studio; não chama a IA)
 *   ApprovalDemo  o link do cliente de um lado e o aviso que chega na gráfica do outro
 *   ScreensTabs   telas reais do painel
 */

const IMG = `${import.meta.env.BASE_URL || "/"}landing/`;

/* ---------- AI Studio ---------- */

const LAYERS = [
  ["numero", "Número", "fa-font"],
  ["nome", "Nome do time", "fa-font"],
  ["patrocinio", "Patrocínio", "fa-font"],
  ["escudo", "Escudo", "fa-shield-halved"],
  ["fundo", "Fundo", "fa-image"],
];
const ART_COLORS = [
  ["Laranja", "#e8641b"],
  ["Azul", "#1f56c8"],
  ["Verde", "#0f8a4f"],
  ["Vermelho", "#c8102e"],
];

export function StudioDemo() {
  const [hidden, setHidden] = useState([]);
  const [number, setNumber] = useState("10");
  const [team, setTeam] = useState("TIGRES DA VILA");
  const [color, setColor] = useState(ART_COLORS[0][1]);
  const on = (id) => !hidden.includes(id);
  const toggle = (id) => setHidden((list) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]));
  return (
    <div className="ld-studio">
      <div className="ld-studio-panel">
        <h3>Camadas</h3>
        <ul className="ld-layers">
          {LAYERS.map(([id, label, icon]) => (
            <li key={id}>
              <button type="button" aria-pressed={on(id)} aria-label={`${label}: ${on(id) ? "esconder" : "mostrar"}`} onClick={() => toggle(id)}>
                <i className={`fa-solid ${icon}`} aria-hidden="true" />
                <span>{label}</span>
                <i className={`fa-solid ${on(id) ? "fa-eye" : "fa-eye-slash"}`} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </div>
      <svg className="ld-studio-art" viewBox="0 0 600 760" role="img" aria-label={`Arte de exemplo: ${team}, número ${number}`}>
        {on("fundo") && (
          <>
            <rect width="600" height="760" fill={color} />
            <path d="M0 560 600 330v90L0 650zM0 700 600 470v36L0 736z" fill="#000" opacity=".13" />
          </>
        )}
        {on("escudo") && (
          <>
            <path d="M300 40 410 80v95c0 75-52 118-110 145-58-27-110-70-110-145V80z" fill="#141414" />
            <path d="M300 66 387 98v77c0 58-39 92-87 116-48-24-87-58-87-116V98z" fill="#fff" />
            <path
              d="M250 112c14 50 14 90 2 130 24-38 28-84 14-130zM293 104c14 58 14 104 0 152 28-46 32-100 18-152zM338 112c12 46 10 82-4 116 26-32 32-72 20-116z"
              fill="#141414"
            />
          </>
        )}
        <g fontFamily="Anton, sans-serif" textAnchor="middle">
          {on("nome") && team && (
            <text x="300" y="412" fontSize="84" fill="#141414" {...(team.length > 13 ? { textLength: 500, lengthAdjust: "spacingAndGlyphs" } : {})}>
              {team}
            </text>
          )}
          {on("numero") && (
            <text x="300" y="652" fontSize="250" fill="#fff">
              {number}
            </text>
          )}
          {on("patrocinio") && (
            <text x="300" y="722" fontSize="42" fill="#141414" letterSpacing="4">
              PADARIA CENTRAL
            </text>
          )}
        </g>
      </svg>
      <div className="ld-studio-panel">
        <h3>Editar</h3>
        <label className="ld-input">
          Número
          <input type="text" inputMode="numeric" maxLength={2} value={number} onChange={(event) => setNumber(event.target.value.replace(/\D/g, ""))} />
        </label>
        <label className="ld-input">
          Nome do time
          <input type="text" maxLength={18} value={team} onChange={(event) => setTeam(event.target.value.toUpperCase())} />
        </label>
        <div className="ld-input" role="group" aria-label="Cor do fundo">
          Cor do fundo
          <span className="ld-swatches">
            {ART_COLORS.map(([label, hex]) => (
              <button key={hex} type="button" aria-label={label} title={label} aria-pressed={color === hex} style={{ background: hex }} onClick={() => setColor(hex)} />
            ))}
          </span>
        </div>
        <p className="ld-note">Demonstração com uma arte de exemplo. O AI Studio está em fase de testes.</p>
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
        <i className="fa-solid fa-arrows-left-right" aria-hidden="true" /> Arraste para girar
      </small>
    </div>
  );
}

const STATUS = {
  wait: { icon: "fa-clock", title: "Aguardando resposta", text: "O link foi enviado. Responda como cliente para ver o que muda aqui." },
  ok: { icon: "fa-circle-check", title: "Aprovado pelo cliente", text: "A resposta fica registrada na versão 01 e o pedido entra na fila de produção." },
  change: { icon: "fa-pen", title: "Alteração solicitada", text: "Você corrige no editor e envia a versão 02 no mesmo link." },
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
              <i className="fa-solid fa-check" aria-hidden="true" /> Aprovar
            </button>
            <button type="button" className="ld-btn" onClick={() => setWriting(true)}>
              <i className="fa-solid fa-pen" aria-hidden="true" /> Alterar
            </button>
          </div>
        )}
      </div>
      <div className="ld-approval-side">
        <h3>O que aparece na sua gráfica</h3>
        <div className={`ld-status is-${answer}`} aria-live="polite">
          <i className={`fa-solid ${status.icon}`} aria-hidden="true" />
          <div>
            <strong>{status.title}</strong>
            {answer === "change" && <q>{message}</q>}
            <p>{status.text}</p>
          </div>
        </div>
        <ul className="ld-checks">
          <li>
            <i className="fa-solid fa-bell" aria-hidden="true" /> Aviso com som no painel quando o cliente responde
          </li>
          <li>
            <i className="fa-solid fa-clock-rotate-left" aria-hidden="true" /> Histórico com data, versão e quem respondeu
          </li>
          <li>
            <i className="fa-solid fa-link" aria-hidden="true" /> O mesmo link vale para todas as versões
          </li>
          <li>
            <i className="fa-solid fa-lock" aria-hidden="true" /> O cliente não mexe na sua arte: ele só aprova ou pede
          </li>
        </ul>
      </div>
    </div>
  );
}

/* ---------- Telas do painel ---------- */

const SCREENS = [
  ["aprovacoes", "Aprovações", "Veja quem aprovou, quem pediu alteração e quem ainda não respondeu."],
  ["producao", "Produção", "Leve o pedido aprovado da fila até a entrega, com responsável e prazo."],
  ["inicio", "Visão geral", "Os números da gráfica e os últimos projetos em uma tela."],
];

export function ScreensTabs() {
  const [current, setCurrent] = useState(0);
  const [id, label, text] = SCREENS[current];
  return (
    <div>
      <div className="ld-cycle" role="group" aria-label="Telas do painel">
        {SCREENS.map(([key, name], index) => (
          <button key={key} type="button" aria-pressed={index === current} className={index === current ? "is-on" : ""} onClick={() => setCurrent(index)}>
            {name}
          </button>
        ))}
      </div>
      <p className="ld-screen-text">{text}</p>
      <img key={id} className="ld-screen is-panel" src={`${IMG}${id}.webp`} alt={`Tela ${label} da Aval, com pedidos de exemplo`} width="1280" height="800" loading="lazy" decoding="async" />
      <p className="ld-note">Tela real do sistema, com uma gráfica e pedidos de exemplo.</p>
    </div>
  );
}
