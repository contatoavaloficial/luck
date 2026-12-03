// Som dos avisos, gerado no próprio navegador (Web Audio): sem arquivo para baixar,
// toca na hora e soa igual em celular, tablet e computador.
//
//   approved  -> carrilhão ascendente, brilhante (boa notícia)
//   changes   -> dois toques agudos e firmes + nota grave (pede atenção)
//   reminder  -> toque curto e discreto (ainda há avisos não lidos)
//
// Navegadores só liberam áudio depois de um toque/clique na página: unlockAudio()
// é chamado no primeiro gesto e a partir daí o som toca mesmo com a aba em segundo plano.

let ctx = null;
let unlocked = false;
const listeners = new Set();

function context() {
  if (!ctx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    ctx = new AudioCtx();
  }
  return ctx;
}

export const audioUnlocked = () => unlocked;
export function onAudioUnlock(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function unlockAudio() {
  const ac = context();
  if (!ac) return;
  const done = () => {
    if (unlocked || ac.state !== "running") return;
    unlocked = true;
    listeners.forEach((fn) => fn());
  };
  if (ac.state === "suspended") ac.resume().then(done).catch(() => {});
  else done();
  // iOS: tocar um som vazio dentro do gesto destrava o áudio de vez
  try {
    const buffer = ac.createBuffer(1, 1, 22050);
    const src = ac.createBufferSource();
    src.buffer = buffer;
    src.connect(ac.destination);
    src.start(0);
  } catch {
    // ignorado
  }
}

/** Um toque de sino: fundamental + parciais inarmônicos que somem rápido. */
function bell(ac, out, freq, at, { gain = 0.5, decay = 1.4, bright = 1 } = {}) {
  const partials = [
    [1, 1, decay],
    [2.0, 0.28 * bright, decay * 0.6],
    [2.76, 0.18 * bright, decay * 0.45],
    [5.4, 0.07 * bright, decay * 0.25],
  ];
  partials.forEach(([ratio, level, time]) => {
    const osc = ac.createOscillator();
    const env = ac.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq * ratio, at);
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(gain * level, at + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, at + time);
    osc.connect(env).connect(out);
    osc.start(at);
    osc.stop(at + time + 0.05);
  });
}

/** Ataque percussivo curto ("tic") que dá firmeza ao início do toque. */
function click(ac, out, at, gain = 0.25) {
  const osc = ac.createOscillator();
  const env = ac.createGain();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(2400, at);
  osc.frequency.exponentialRampToValueAtTime(900, at + 0.04);
  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(gain, at + 0.003);
  env.gain.exponentialRampToValueAtTime(0.0001, at + 0.06);
  osc.connect(env).connect(out);
  osc.start(at);
  osc.stop(at + 0.08);
}

const PATTERNS = {
  approved: [
    [659.25, 0, { gain: 0.42 }], // E5
    [987.77, 0.12, { gain: 0.42 }], // B5
    [1318.51, 0.24, { gain: 0.5, decay: 1.8 }], // E6
  ],
  changes_requested: [
    [1174.66, 0, { gain: 0.5, decay: 0.5, bright: 1.4 }], // D6
    [1174.66, 0.16, { gain: 0.5, decay: 0.5, bright: 1.4 }], // D6
    [783.99, 0.34, { gain: 0.55, decay: 1.5 }], // G5
    [1174.66, 0.9, { gain: 0.42, decay: 0.45, bright: 1.4 }],
    [1174.66, 1.06, { gain: 0.42, decay: 0.45, bright: 1.4 }],
  ],
  reminder: [[1046.5, 0, { gain: 0.32, decay: 0.9 }]],
};

/** Toca o som de um tipo de aviso. volume de 0 a 1. Devolve false se o áudio ainda está travado. */
export function playAlert(kind = "approved", volume = 0.8) {
  const ac = context();
  if (!ac || ac.state !== "running") return false;
  const out = ac.createGain();
  const comp = ac.createDynamicsCompressor();
  out.gain.value = Math.max(0, Math.min(1, volume));
  out.connect(comp).connect(ac.destination);
  const start = ac.currentTime + 0.02;
  const pattern = PATTERNS[kind] || PATTERNS.approved;
  pattern.forEach(([freq, offset, opts], index) => {
    if (index === 0 || kind === "changes_requested") click(ac, out, start + offset, kind === "reminder" ? 0.1 : 0.2);
    bell(ac, out, freq, start + offset, opts);
  });
  return true;
}
