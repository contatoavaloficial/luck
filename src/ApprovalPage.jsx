import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { logoUrl } from "./shop.js";
import BrandMark, { BrandTagline } from "./Brand.jsx";
import MockupStage from "./MockupStage.jsx";
import { usePresenting } from "./hooks.js";
import Modal from "./Modal.jsx";
import { isMobileDevice } from "./config.js";
import { kickDispatch } from "./notifications/api.js";
import { clientDecide, clientView, formatDateTime, modelLabel, versionLabel, versionToMockup } from "./orders.js";

// Situações em que o projeto não pode ser mostrado. O texto não revela dados do pedido.
const PROBLEMS = {
  not_found: {
    icon: "fa-link-slash",
    title: "Este link não está disponível",
    text: "Confira se o endereço está completo ou peça um link novo à gráfica.",
  },
  revoked: {
    icon: "fa-link-slash",
    title: "Este link foi desativado",
    text: "A gráfica desativou este link. Peça um link novo para ver o projeto.",
  },
  not_ready: {
    icon: "fa-hourglass-half",
    title: "Este projeto ainda está sendo preparado",
    text: "A gráfica ainda está revisando o projeto. Tente de novo mais tarde ou fale com ela.",
    retry: true,
  },
  cancelled: {
    icon: "fa-ban",
    title: "Este pedido foi cancelado",
    text: "A gráfica cancelou este pedido. Fale com ela se precisar de mais informações.",
  },
  rate_limited: {
    icon: "fa-hourglass-half",
    title: "Muitos acessos em pouco tempo",
    text: "Aguarde um minuto e tente de novo.",
    retry: true,
  },
  offline: {
    icon: "fa-wifi",
    title: "Não foi possível carregar",
    text: "Confira sua conexão com a internet e tente de novo.",
    retry: true,
  },
  "not-configured": {
    icon: "fa-link-slash",
    title: "Este link não está disponível",
    text: "O site ainda não está ligado ao servidor dos pedidos.",
  },
};

function Header({ shop, logo, preview }) {
  const logoSrc = logoUrl(logo);
  return (
    <header className="client-head">
      {shop || logoSrc ? (
        <div className="brand">
          {logoSrc ? (
            <img className="brand-logo" src={logoSrc} alt="" />
          ) : (
            <span className="brand-mark" aria-hidden="true">
              {(shop || "").trim().slice(0, 1).toUpperCase()}
            </span>
          )}
          <span className="brand-text">
            <span className="brand-shop">{shop}</span>
            <span className="brand-tagline">Aprovação de arte</span>
          </span>
        </div>
      ) : (
        <div className="brand">
          <span className="brand-text">
            <BrandMark height={30} />
            <BrandTagline />
          </span>
        </div>
      )}
      {preview && (
        <span className="preview-flag" title="Você está logado como gráfica: esta visita não entra no histórico do pedido.">
          <i className="fa-solid fa-eye" aria-hidden="true" /> Prévia da gráfica
        </span>
      )}
    </header>
  );
}

/** Confirmação da resposta do cliente: aprovar ou pedir alteração. */
function AnswerDialog({ kind, data, identity, answer, onIdentity, onSubmit, onClose }) {
  const [message, setMessage] = useState("");
  const working = answer.status === "working";
  const approving = kind === "approve";

  return (
    <Modal
      title={approving ? "Aprovar projeto" : "Solicitar alteração"}
      busy={working}
      onClose={onClose}
      onSubmit={() => onSubmit(approving ? "approve" : "request_changes", identity.trim(), message.trim())}
      footer={
        <>
          <button type="button" className="btn" disabled={working} onClick={onClose}>
            Voltar
          </button>
          <button type="submit" className={`btn ${approving ? "btn-approve" : "btn-primary"}`} disabled={working}>
            {working ? (
              <span className="spinner" aria-hidden="true" />
            ) : (
              <i className={`fa-solid ${approving ? "fa-check" : "fa-paper-plane"}`} aria-hidden="true" />
            )}
            {approving ? "Confirmar aprovação" : "Enviar solicitação"}
          </button>
        </>
      }
    >
      {approving ? (
        <p className="dialog-lead">Você confirma que revisou o projeto e aprova a arte apresentada?</p>
      ) : (
        <div className="field">
          <label htmlFor="answer-message">O que você gostaria de mudar?</label>
          <textarea
            id="answer-message"
            rows={4}
            required
            minLength={3}
            maxLength={2000}
            placeholder="Ex.: Gostaria de aumentar a estampa das costas."
            value={message}
            data-autofocus
            onChange={(event) => setMessage(event.target.value)}
          />
        </div>
      )}
      <div className="field">
        <label htmlFor="answer-name">Seu nome</label>
        <input
          id="answer-name"
          type="text"
          required
          minLength={2}
          maxLength={80}
          autoComplete="name"
          value={identity}
          data-autofocus={approving ? true : undefined}
          onChange={(event) => onIdentity(event.target.value)}
        />
      </div>
      <p className="muted">
        {data.project} · {versionLabel(data.version)}
        {approving ? ". A aprovação vale só para esta versão." : ". A gráfica recebe o seu pedido e prepara uma nova versão."}
      </p>
      {answer.status === "error" && (
        <p className="notice notice-error" role="alert">
          <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
          <span>{answer.message}</span>
        </p>
      )}
    </Modal>
  );
}

/**
 * Página do cliente: abre pelo link do pedido (?p=<código>), sem conta.
 * Mostra a versão atual em 3D e registra a resposta no próprio site.
 * Todas as regras (versão certa, resposta única, link revogado) são do servidor.
 */
export default function ApprovalPage({ token }) {
  const [state, setState] = useState({ status: "loading" });
  const [presenting, togglePresenting] = usePresenting();
  const [dialog, setDialog] = useState(null); // "approve" | "changes"
  const [answer, setAnswer] = useState({ status: "idle" }); // idle | working | error
  const [identity, setIdentity] = useState("");
  const [notice, setNotice] = useState(null); // { text, ok }
  const sendingRef = useRef(false); // trava imediata contra clique duplo (o estado só muda no próximo desenho)

  const load = useCallback(
    async (quiet = false) => {
      try {
        const data = await clientView(token);
        if (data.error) setState({ status: "error", reason: data.error });
        else setState({ status: "ready", data });
      } catch (error) {
        // numa atualização silenciosa, a falta de internet não derruba o que já está na tela
        if (!quiet) setState({ status: "error", reason: error.message === "not-configured" ? "not-configured" : "offline" });
      }
    },
    [token],
  );

  useEffect(() => {
    load();
  }, [load]);

  // Ao voltar para a aba, confere se a gráfica enviou versão nova ou se já houve resposta.
  const ready = state.status === "ready";
  useEffect(() => {
    if (!ready) return undefined;
    const onVisible = () => {
      if (document.visibilityState === "visible") load(true);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [ready, load]);

  const data = state.data;
  useEffect(() => {
    if (data) document.title = `${data.project} — ${data.shop}`;
  }, [data]);

  // O 3D só é refeito quando a versão muda (não a cada atualização da página).
  const stageKey = data ? JSON.stringify([data.base, data.folder, data.design, data.arts]) : "";
  const stage = useMemo(
    () =>
      stageKey
        ? versionToMockup({ name: data.project, base: data.base, folder: data.folder, design: data.design, arts: data.arts })
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stageKey],
  );

  function open(kind) {
    setAnswer({ status: "idle" });
    setNotice(null);
    setDialog(kind);
  }

  async function submit(action, name, message) {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setAnswer({ status: "working" });
    try {
      const reply = await clientDecide({ token, version: data.version, action, identity: name, message });
      if (reply.result === "invalid") {
        setAnswer({
          status: "error",
          message: reply.field === "message" ? "Explique o que você gostaria de mudar." : "Informe o seu nome.",
        });
        return;
      }
      if (reply.result === "rate_limited") {
        setAnswer({ status: "error", message: "Muitas tentativas. Aguarde alguns minutos e tente de novo." });
        return;
      }
      setDialog(null);
      setAnswer({ status: "idle" });
      if (reply.result === "ok") {
        kickDispatch(); // avisa a gráfica agora (push, e-mail, WhatsApp)
        setNotice({
          ok: true,
          text:
            action === "approve"
              ? "Projeto aprovado com sucesso! A gráfica já foi notificada."
              : "Solicitação enviada! A gráfica já foi notificada e vai preparar uma nova versão.",
        });
      } else if (reply.result === "already") {
        setNotice({ text: "Este projeto já tinha uma resposta registrada. Nada foi alterado." });
      } else if (reply.result === "outdated") {
        setNotice({ text: "A gráfica enviou uma versão nova. Confira o projeto antes de responder." });
      }
      // em qualquer caso, a tela passa a mostrar o que está registrado no servidor
      await load(reply.result === "ok" || reply.result === "already" || reply.result === "outdated");
    } catch {
      setAnswer({ status: "error", message: "Sem conexão. Sua resposta não foi enviada: tente de novo." });
    } finally {
      sendingRef.current = false;
    }
  }

  if (!ready) {
    const problem = PROBLEMS[state.reason] || PROBLEMS.offline;
    return (
      <div className="app app-client">
        <Header />
        <main className="client-main client-main-solo">
          <section className="client-stage">
            {state.status === "loading" ? (
              <div className="client-state" role="status">
                <span className="spinner spinner-lg" aria-hidden="true" />
                <p>Carregando o projeto…</p>
              </div>
            ) : (
              <div className="client-state" role="alert">
                <i className={`fa-solid ${problem.icon} client-state-icon`} aria-hidden="true" />
                <h1>{problem.title}</h1>
                <p>{problem.text}</p>
                {problem.retry && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      setState({ status: "loading" });
                      load();
                    }}
                  >
                    <i className="fa-solid fa-rotate-right" aria-hidden="true" /> Tentar de novo
                  </button>
                )}
              </div>
            )}
          </section>
        </main>
      </div>
    );
  }

  const model = modelLabel(data.design);
  return (
    <div className={`app app-client${presenting ? " is-presenting" : ""}`}>
      <Header shop={data.shop} logo={data.shop_logo} preview={data.staff_preview} />
      <main className="client-main">
        <section className="client-stage">
          <MockupStage mockup={stage.mockup} remoteArts={stage.arts} presenting={presenting} onPresent={togglePresenting} />
          <p className="client-hint">
            <i className="fa-regular fa-hand" aria-hidden="true" />{" "}
            {isMobileDevice() ? "Arraste para girar · dois dedos para zoom" : "Arraste para girar · roda do mouse para zoom"}
          </p>
        </section>

        <aside className="client-info" aria-label="Sobre o projeto">
          <div className="client-heading">
            <span className="eyebrow">Projeto para aprovação</span>
            <h1>{data.project}</h1>
            <p className="client-model">
              {data.client} · {versionLabel(data.version)}
              {model && ` · ${model}`}
            </p>
            {data.description && <p className="client-desc">{data.description}</p>}
          </div>

          {notice && (
            <p className={`notice${notice.ok ? " notice-ok" : ""}`} role="status">
              <i className={`fa-solid ${notice.ok ? "fa-circle-check" : "fa-circle-info"}`} aria-hidden="true" />
              <span>{notice.text}</span>
            </p>
          )}

          {!data.decision && (
            <div className="client-actions">
              <button type="button" className="btn btn-approve" onClick={() => open("approve")}>
                <i className="fa-solid fa-check" aria-hidden="true" /> Aprovar projeto
              </button>
              <button type="button" className="btn" onClick={() => open("changes")}>
                <i className="fa-solid fa-pen" aria-hidden="true" /> Solicitar alteração
              </button>
            </div>
          )}
          {data.decision === "approved" && (
            <div className="decision decision-approved" role="status">
              <i className="fa-solid fa-circle-check" aria-hidden="true" />
              <div>
                <strong>Projeto aprovado</strong>
                <span>
                  Por {data.decided_by} em {formatDateTime(data.decided_at)}
                </span>
              </div>
            </div>
          )}
          {data.decision === "changes_requested" && (
            <div className="decision decision-changes" role="status">
              <i className="fa-solid fa-pen-to-square" aria-hidden="true" />
              <div>
                <strong>Alteração solicitada</strong>
                <span>
                  Por {data.decided_by} em {formatDateTime(data.decided_at)}
                </span>
                <blockquote>{data.change_request}</blockquote>
                <span>A gráfica vai preparar uma nova versão. Este mesmo link vai mostrar o projeto atualizado.</span>
              </div>
            </div>
          )}

          <ul className="client-notes">
            <li>
              <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
              Antes de aprovar, confira textos, nomes, números e a posição das artes em todos os lados.
            </li>
            <li>
              <i className="fa-solid fa-palette" aria-hidden="true" />
              Imagem ilustrativa: as cores podem variar um pouco na peça final.
            </li>
          </ul>
        </aside>
      </main>

      {dialog && (
        <AnswerDialog
          kind={dialog}
          data={data}
          identity={identity}
          answer={answer}
          onIdentity={setIdentity}
          onSubmit={submit}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
