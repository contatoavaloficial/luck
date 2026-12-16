import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import BrandMark from "../Brand.jsx";
import AdminNav from "../AdminNav.jsx";
import { useIsAdmin } from "../crm/crmData.js";
import { COMPANY } from "../config.js";
import { api, fileObjectUrl, getJob, startTrial, studioOverview, uploadInput } from "./api.js";
import { CreditsView, TopupDialog } from "./Credits.jsx";
import "./studio.css";

const LayerEditor = lazy(() => import("./LayerEditor.jsx"));
const StudioAdmin = lazy(() => import("./StudioAdmin.jsx"));

const ACCEPT = ["image/png", "image/jpeg", "image/webp"];
const MAX_MB = 20;
const MAX_SIDE = 2048; // a IA trabalha em até 2K: maior que isso só pesa no envio
const MIN_SIDE = 256;

const formatWhen = (iso) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";

/** Lê, confere e reduz a imagem (até 2048 px no lado maior). */
async function prepareImage(file) {
  if (!file) throw new Error("Nenhum arquivo selecionado.");
  const type = file.type === "image/jpg" ? "image/jpeg" : file.type;
  if (!ACCEPT.includes(type)) throw new Error("Formato não aceito. Envie PNG, JPG, JPEG ou WebP.");
  if (file.size > MAX_MB * 1024 * 1024) throw new Error(`Arquivo muito grande (máximo ${MAX_MB} MB).`);
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("O arquivo não é uma imagem válida."));
      image.src = url;
    });
    const w0 = img.naturalWidth;
    const h0 = img.naturalHeight;
    if (Math.min(w0, h0) < 64) throw new Error("Imagem pequena demais.");
    if (Math.max(w0, h0) / Math.min(w0, h0) > 8) throw new Error("Imagem estreita demais (proporção máxima 8:1).");
    const scale = Math.min(1, MAX_SIDE / Math.max(w0, h0));
    const w = Math.round(w0 * scale);
    const h = Math.round(h0 * scale);
    let blob = file;
    if (scale < 1 || type !== file.type) {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, w, h);
      blob = await new Promise((resolve) => canvas.toBlob(resolve, type, 0.93));
    }
    return { blob, type, w, h, lowRes: Math.min(w0, h0) < MIN_SIDE * 2, preview: URL.createObjectURL(blob), name: file.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 80) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Saldo de créditos (chip do topo). */
function CreditChip({ overview, onBuy }) {
  const b = overview.balance || {};
  const parts = [
    b.trial ? `${b.trial} do teste` : null,
    b.monthly ? `${b.monthly} da franquia` : null,
    b.topup ? `${b.topup} de recarga` : null,
    b.promo ? `${b.promo} de cortesia` : null,
  ].filter(Boolean);
  const low = (b.total || 0) <= 1;
  return (
    <div className={`studio-credits${low ? " is-low" : ""}`} title={parts.join(" · ") || "Sem créditos"}>
      <i className="fa-solid fa-bolt" aria-hidden="true" />
      <strong>{b.total || 0}</strong>
      <span>{b.total === 1 ? "crédito" : "créditos"}</span>
      {overview.role === "owner" && (
        <button type="button" className="btn btn-small btn-primary" onClick={onBuy}>
          Recarregar
        </button>
      )}
    </div>
  );
}

function TrialCard({ overview, onStarted }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const t = overview.trial;
  if (!t?.available) return null;
  async function activate() {
    setBusy(true);
    setError("");
    try {
      onStarted(await startTrial());
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="studio-trial">
      <div>
        <h3>Teste grátis do AI Design Studio</h3>
        <p>
          {t.credits} reconstruções grátis durante {t.days} dias, para toda a equipe. O prazo começa quando você ativar. Nada é
          cobrado no fim do teste.
        </p>
        {error && <p className="studio-error">{error}</p>}
      </div>
      <button type="button" className="btn btn-primary" onClick={activate} disabled={busy}>
        {busy ? <span className="spinner" aria-hidden="true" /> : <i className="fa-solid fa-gift" aria-hidden="true" />}
        Ativar teste grátis
      </button>
    </section>
  );
}

function Uploader({ overview, onStarted, onBuy }) {
  const [picked, setPicked] = useState(null);
  const [mode, setMode] = useState("art");
  const [state, setState] = useState({ status: "idle" });
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef(null);
  const total = overview.balance?.total || 0;

  useEffect(() => () => picked?.preview && URL.revokeObjectURL(picked.preview), [picked]);

  async function pick(file) {
    setState({ status: "idle" });
    try {
      setPicked(await prepareImage(file));
    } catch (error) {
      setPicked(null);
      setState({ status: "error", message: error.message });
    }
  }

  async function submit() {
    if (!picked || state.status === "working") return;
    const jobId = crypto.randomUUID();
    const ext = picked.type === "image/png" ? "png" : picked.type === "image/webp" ? "webp" : "jpg";
    const shopId = overview.shopId;
    const path = `${shopId}/${jobId}/entrada.${ext}`;
    setState({ status: "working", message: "Enviando imagem…" });
    try {
      await uploadInput(path, picked.blob);
      setState({ status: "working", message: "Reservando 1 crédito…" });
      const { job } = await api({ action: "start", jobId, path, mime: picked.type, w: picked.w, h: picked.h, bytes: picked.blob.size, mode, name: picked.name });
      setPicked(null);
      setState({ status: "idle" });
      onStarted(job.id);
    } catch (error) {
      setState({ status: "error", message: error.message, noCredits: error.status === 402 });
    }
  }

  return (
    <section className="studio-upload">
      <div className="segmented studio-mode" role="radiogroup" aria-label="Tipo de imagem">
        {[
          ["art", "Arte digital", "fa-image"],
          ["photo", "Foto de camisa", "fa-camera"],
        ].map(([id, label, icon]) => (
          <button key={id} type="button" role="radio" aria-checked={mode === id} className={mode === id ? "is-active" : ""} onClick={() => setMode(id)}>
            <i className={`fa-solid ${icon}`} aria-hidden="true" /> {label}
          </button>
        ))}
      </div>
      {mode === "photo" && (
        <p className="studio-note">
          <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" /> Com foto de camisa, a IA corrige ângulo e dobras, mas partes que
          não aparecem na foto são aproximadas. Se tiver a arte plana, prefira ela.
        </p>
      )}
      <label
        className={`studio-drop${dragging ? " is-dragging" : ""}${picked ? " has-file" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          pick(event.dataTransfer.files[0]);
        }}
      >
        <input ref={inputRef} type="file" accept={ACCEPT.join(",")} hidden onChange={(event) => pick(event.target.files[0])} />
        {picked ? (
          <img src={picked.preview} alt="Imagem escolhida" />
        ) : (
          <span className="studio-drop-empty">
            <i className="fa-solid fa-cloud-arrow-up" aria-hidden="true" />
            <strong>Arraste a imagem aqui</strong>
            <span>ou clique para selecionar · PNG, JPG ou WebP até {MAX_MB} MB</span>
          </span>
        )}
      </label>
      {picked?.lowRes && <p className="studio-note">Resolução baixa: o resultado pode sair menos nítido.</p>}
      <div className="studio-upload-actions">
        <p className="studio-hint">
          <i className="fa-solid fa-circle-info" aria-hidden="true" /> 1 crédito = 1 reconstrução completa. Editar as camadas depois não gasta
          crédito. Se a IA falhar, o crédito volta sozinho.
        </p>
        <button type="button" className="btn btn-primary btn-lg" disabled={!picked || state.status === "working" || total < 1 || overview.suspended} onClick={submit}>
          {state.status === "working" ? <span className="spinner" aria-hidden="true" /> : <i className="fa-solid fa-wand-magic-sparkles" aria-hidden="true" />}
          {state.status === "working" ? state.message : "Reconstruir com IA"}
        </button>
      </div>
      {total < 1 && !overview.trial?.available && (
        <p className="studio-error">
          Sem créditos agora.{" "}
          {overview.role === "owner" ? (
            <button type="button" className="link-btn" onClick={onBuy}>
              Comprar recarga
            </button>
          ) : (
            "Peça para a dona da conta comprar uma recarga."
          )}
        </p>
      )}
      {overview.suspended && <p className="studio-error">O uso do Studio está suspenso nesta gráfica. Fale com a gente.</p>}
      {state.status === "error" && (
        <p className="studio-error" role="alert">
          {state.message}
          {state.noCredits && overview.role === "owner" && (
            <>
              {" "}
              <button type="button" className="link-btn" onClick={onBuy}>
                Comprar recarga
              </button>
            </>
          )}
        </p>
      )}
    </section>
  );
}

const STATUS = {
  queued: ["Na fila", "is-wait"],
  running: ["Processando", "is-wait"],
  done: ["Pronta", "is-ok"],
  failed: ["Falhou", "is-error"],
};

function JobThumb({ job }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let url;
    let active = true;
    fileObjectUrl(job.preview_path || job.input_path)
      .then((u) => {
        url = u;
        if (active) setSrc(u);
      })
      .catch(() => {});
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [job.preview_path, job.input_path]);
  return <span className="studio-thumb">{src ? <img src={src} alt="" /> : <i className="fa-regular fa-image" aria-hidden="true" />}</span>;
}

function History({ jobs, go }) {
  if (!jobs.length) {
    return (
      <div className="studio-empty">
        <i className="fa-solid fa-layer-group" aria-hidden="true" />
        <p>As artes que você reconstruir aparecem aqui, prontas para editar de novo.</p>
      </div>
    );
  }
  return (
    <ul className="studio-history">
      {jobs.map((job) => {
        const [label, cls] = STATUS[job.status] || STATUS.queued;
        return (
          <li key={job.id}>
            <button type="button" onClick={() => go(`#/studio/${job.id}`)}>
              <JobThumb job={job} />
              <span className="studio-history-text">
                <strong>{job.name}</strong>
                <small>
                  {formatWhen(job.created_at)}
                  {job.mode === "photo" ? " · foto" : ""}
                  {job.by ? ` · ${job.by}` : ""}
                </small>
              </span>
              <span className={`badge ${cls}`}>{label}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const STEPS = [
  ["recebendo", "Recebendo imagem"],
  ["reconstruindo", "Reconstruindo com IA", "Análise da composição, separação das camadas, textos e fundo acontecem juntos nesta etapa. Costuma levar de 30 segundos a 3 minutos."],
  ["validando", "Validando resultado", "Conferimos se o arquivo de camadas veio completo e seguro."],
  ["salvando", "Salvando camadas"],
  ["editor", "Preparando editor"],
];

function Elapsed({ since }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const s = Math.max(0, Math.round((now - new Date(since).getTime()) / 1000));
  return <span className="studio-elapsed">{s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`}</span>;
}

/** Acompanha uma reconstrução (status real do servidor) e abre o editor quando fica pronta. */
function JobView({ jobId, go, onApply, refreshOverview }) {
  const [job, setJob] = useState(null);
  const [error, setError] = useState("");
  const lastResume = useRef(0);

  const load = useCallback(async () => {
    try {
      const data = await getJob(jobId);
      setJob(data);
      setError("");
      // Execução que parou (prazo vencido) ou tarefa de volta na fila: retoma sem cobrar de novo.
      const stale = data.status === "running" && data.lease_until && new Date(data.lease_until).getTime() < Date.now() - 5000;
      const waiting = data.status === "queued" && !data.lease_until;
      if ((stale || waiting) && Date.now() - lastResume.current > 20000) {
        lastResume.current = Date.now();
        api({ action: "resume", jobId }).catch(() => {});
      }
      if (data.status === "done" || data.status === "failed") refreshOverview();
      return data;
    } catch (problem) {
      setError(problem.message);
      return null;
    }
  }, [jobId, refreshOverview]);

  useEffect(() => {
    let timer;
    let active = true;
    const tick = async () => {
      const data = await load();
      if (active && (!data || data.status === "queued" || data.status === "running")) timer = setTimeout(tick, 3000);
    };
    tick();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [load]);

  if (error && !job) return <p className="studio-error">{error}</p>;
  if (!job) return <div className="studio-loading"><span className="spinner spinner-lg" aria-hidden="true" /></div>;

  if (job.status === "done") {
    return (
      <Suspense fallback={<div className="studio-loading"><span className="spinner spinner-lg" aria-hidden="true" /> Preparando editor…</div>}>
        <LayerEditor job={job} go={go} onApply={onApply} />
      </Suspense>
    );
  }

  const current = job.status === "queued" ? -1 : STEPS.findIndex(([id]) => id === job.stage);
  return (
    <section className="studio-progress">
      <button type="button" className="btn btn-ghost btn-small" onClick={() => go("#/studio")}>
        <i className="fa-solid fa-arrow-left" aria-hidden="true" /> Voltar
      </button>
      <h2>{job.name}</h2>
      {job.status === "failed" ? (
        <div className="studio-failed" role="alert">
          <i className="fa-solid fa-circle-xmark" aria-hidden="true" />
          <div>
            <strong>Não deu para reconstruir esta imagem.</strong>
            <p>{job.error}</p>
            <p>{job.credit_state === "refunded" ? "O crédito foi devolvido ao saldo." : ""}</p>
          </div>
        </div>
      ) : (
        <>
          <p className="studio-hint">
            Pode sair desta página: a reconstrução continua e fica no histórico. Tempo até agora:{" "}
            <Elapsed since={job.started_at || job.created_at} />
          </p>
          {job.status === "queued" && (
            <p className="studio-note">
              <i className="fa-solid fa-rotate" aria-hidden="true" /> {job.error ? `${job.error} ` : ""}Tentando de novo (tentativa {job.attempts + 1}),
              sem cobrar outro crédito.
            </p>
          )}
          <ol className="studio-steps">
            {STEPS.map(([id, label, hint], index) => {
              const state = index < current ? "is-done" : index === current ? "is-active" : "";
              return (
                <li key={id} className={state}>
                  <span className="studio-step-dot">
                    {index < current ? <i className="fa-solid fa-check" aria-hidden="true" /> : index === current ? <span className="spinner" aria-hidden="true" /> : index + 1}
                  </span>
                  <span>
                    <strong>{label}</strong>
                    {hint && index === current && <small>{hint}</small>}
                  </span>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </section>
  );
}

/**
 * AI Design Studio (#/studio). sub: vazio = início, "creditos", "admin" ou o id de uma reconstrução.
 * onApply(file, part): leva a arte pronta para o editor 3D.
 */
export default function StudioPage({ shop, sub, go, onLogout, onApply }) {
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState("");
  const [buying, setBuying] = useState(false);
  const admin = useIsAdmin();

  const refresh = useCallback(async () => {
    try {
      const data = await studioOverview();
      setOverview({ ...data, shopId: shop.id });
      setError("");
    } catch (problem) {
      setError(problem.message);
    }
  }, [shop.id]);
  useEffect(() => {
    refresh();
  }, [refresh]);

  let body;
  if (error && !overview) body = <p className="studio-error">{error}</p>;
  else if (!overview) body = <div className="studio-loading"><span className="spinner spinner-lg" aria-hidden="true" /></div>;
  else if (sub === "admin") body = <Suspense fallback={null}><StudioAdmin go={go} /></Suspense>;
  else if (!overview.allowed) {
    body = (
      <div className="studio-empty">
        <i className="fa-solid fa-wand-magic-sparkles" aria-hidden="true" />
        <p>O AI Design Studio está chegando. Avisaremos quando estiver liberado para a sua gráfica.</p>
      </div>
    );
  } else if (sub === "creditos") body = <CreditsView overview={overview} go={go} onBuy={() => setBuying(true)} />;
  else if (sub) body = <JobView key={sub} jobId={sub} go={go} onApply={onApply} refreshOverview={refresh} />;
  else {
    body = (
      <div className="studio-home">
        <header className="studio-hero">
          <span className="studio-eyebrow">
            <i className="fa-solid fa-wand-magic-sparkles" aria-hidden="true" /> AI Design Studio
          </span>
          <h1>Transforme qualquer arte em um projeto editável.</h1>
          <p>Envie sua imagem e deixe nossa inteligência artificial reconstruir os elementos para você.</p>
        </header>
        <TrialCard overview={overview} onStarted={(data) => setOverview({ ...data, shopId: shop.id })} />
        <div className="studio-grid">
          <Uploader overview={overview} onStarted={(id) => { refresh(); go(`#/studio/${id}`); }} onBuy={() => setBuying(true)} />
          <section className="studio-side">
            <div className="studio-side-head">
              <h2>Reconstruções</h2>
              <span className="studio-actions">
                <button type="button" className="btn btn-ghost btn-small" onClick={() => go("#/studio/creditos")}>
                  <i className="fa-solid fa-receipt" aria-hidden="true" /> Créditos e histórico
                </button>
                {admin && (
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => go("#/studio/admin")}>
                    <i className="fa-solid fa-user-shield" aria-hidden="true" /> Painel dos sócios
                  </button>
                )}
              </span>
            </div>
            <History jobs={overview.jobs || []} go={go} />
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="app app-studio">
      <header className="topbar">
        <div className="brand" title={`${COMPANY.name} — ${COMPANY.tagline}`}>
          <BrandMark height={24} />
        </div>
        <AdminNav current="studio" go={go} />
        {overview?.allowed && <CreditChip overview={overview} onBuy={() => setBuying(true)} />}
        <div className="topbar-actions">
          <button type="button" className="btn btn-ghost" title="Sair" onClick={onLogout}>
            <i className="fa-solid fa-right-from-bracket" aria-hidden="true" />
            <span>Sair</span>
          </button>
        </div>
      </header>
      <main className="studio-main">{body}</main>
      {buying && overview && (
        <TopupDialog overview={overview} onClose={() => setBuying(false)} onPaid={() => { setBuying(false); refresh(); }} />
      )}
    </div>
  );
}

