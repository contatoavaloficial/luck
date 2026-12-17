import { useCallback, useEffect, useRef, useState } from "react";
import MockupStage from "./MockupStage.jsx";
import Modal from "./Modal.jsx";
import StatusBadge from "./StatusBadge.jsx";
import { PART_LABELS } from "./config.js";
import { buildApprovalLink } from "./link.js";
import { clientMessage, preferencesOf, useShop } from "./shop.js";
import {
  cancelOrder,
  deleteOrder,
  fileUrl,
  formatDateTime,
  getOrder,
  logLink,
  modelLabel,
  renewLink,
  reopenOrder,
  revokeLink,
  updateOrder,
  versionLabel,
  versionToMockup,
  PRODUCTION_STAGES,
  STATUS,
} from "./orders.js";
import { addOrderComment, roleLabel, setInternalStage, usePermissions } from "./roles.js";

const REFRESH_MS = 30000;

// Texto e ícone de cada registro do histórico.
const EVENTS = {
  version_created: { icon: "fa-code-branch", text: (e) => `${versionLabel(e.version)} criada e enviada para aprovação` },
  link_sent: { icon: "fa-paper-plane", text: () => "Link enviado ao cliente" },
  link_copied: { icon: "fa-copy", text: () => "Link copiado" },
  link_opened: { icon: "fa-eye", text: (e) => `Cliente abriu o link (${versionLabel(e.version).toLowerCase()})` },
  link_revoked: { icon: "fa-link-slash", text: () => "Link revogado" },
  link_renewed: { icon: "fa-link", text: () => "Novo link gerado" },
  approved: { icon: "fa-circle-check", text: (e) => `Cliente aprovou a ${versionLabel(e.version).toLowerCase()}` },
  changes_requested: { icon: "fa-pen-to-square", text: (e) => `Cliente solicitou alteração na ${versionLabel(e.version).toLowerCase()}` },
  info_edited: { icon: "fa-pen", text: () => "Informações do pedido editadas" },
  cancelled: { icon: "fa-ban", text: () => "Pedido cancelado" },
  reopened: { icon: "fa-rotate-left", text: () => "Pedido reaberto" },
  files_added: { icon: "fa-file-arrow-up", text: () => "Arquivo técnico anexado" },
  notification_sent: { icon: "fa-bell", text: () => "Aviso enviado ao WhatsApp da gráfica" },
  notification_failed: { icon: "fa-bell-slash", text: () => "Falha ao enviar o aviso pelo WhatsApp" },
  review: {
    icon: "fa-user-check",
    text: (e) => {
      const from = e.meta?.from;
      const to = e.meta?.to;
      if (!to) return from === "review" ? "Revisão aprovada: liberado para o cliente" : "Liberado para o cliente";
      if (to === "review") return "Enviado para revisão interna";
      return from === "review" ? "Revisão devolveu para ajustes" : "Voltou para rascunho";
    },
  },
  comment: { icon: "fa-comment", text: (e) => `Comentário${e.meta?.by ? ` de ${e.meta.by.split("@")[0]}` : ""}` },
  production: {
    icon: "fa-industry",
    text: (e) => {
      const name = (id) => PRODUCTION_STAGES.find((stage) => stage.id === id)?.label || id;
      const meta = e.meta || {};
      const parts = [meta.from && meta.from !== meta.stage ? `Produção: ${name(meta.from)} → ${name(meta.stage)}` : `Produção: ${name(meta.stage || "fila")}`];
      if (meta.owner) parts.push(`responsável ${meta.owner}`);
      if (meta.due) parts.push(`prazo ${new Date(`${meta.due}T00:00:00`).toLocaleDateString("pt-BR")}`);
      return parts.join(" · ");
    },
  },
};

const fileSlug = (text) =>
  String(text || "arquivo")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase() || "arquivo";

/** Endereço que baixa o arquivo com um nome legível, em vez de abrir no navegador. */
function downloadUrl(url, name) {
  return url ? `${url}?download=${encodeURIComponent(name)}` : "";
}

/** Resposta do cliente a uma versão (ou a falta dela). */
function Response({ version, isCurrent, cancelled, opened }) {
  if (version.decision === "approved") {
    return (
      <div className="response response-approved">
        <i className="fa-solid fa-circle-check" aria-hidden="true" />
        <div>
          <strong>Aprovada pelo cliente</strong>
          <span>
            Por {version.client_identity} em {formatDateTime(version.decided_at)}
          </span>
        </div>
      </div>
    );
  }
  if (version.decision === "changes_requested") {
    return (
      <div className="response response-changes">
        <i className="fa-solid fa-pen-to-square" aria-hidden="true" />
        <div>
          <strong>Alteração solicitada</strong>
          <span>
            Por {version.client_identity} em {formatDateTime(version.decided_at)}
          </span>
          <blockquote>{version.change_request}</blockquote>
        </div>
      </div>
    );
  }
  if (!isCurrent) {
    return (
      <div className="response">
        <i className="fa-solid fa-minus" aria-hidden="true" />
        <div>
          <strong>Sem resposta do cliente</strong>
          <span>Foi substituída pela versão seguinte antes de o cliente responder.</span>
        </div>
      </div>
    );
  }
  if (cancelled) {
    return (
      <div className="response">
        <i className="fa-solid fa-ban" aria-hidden="true" />
        <div>
          <strong>Pedido cancelado</strong>
          <span>O cliente não consegue ver nem responder enquanto o pedido estiver cancelado.</span>
        </div>
      </div>
    );
  }
  return (
    <div className="response response-pending">
      <i className="fa-solid fa-clock" aria-hidden="true" />
      <div>
        <strong>Aguardando resposta do cliente</strong>
        <span>{opened ? `O cliente abriu o link em ${formatDateTime(opened.at)}.` : "O cliente ainda não abriu o link."}</span>
      </div>
    </div>
  );
}

function Thumb({ order, version }) {
  const url = version.preview ? fileUrl(order.base, version.folder, version.preview) : "";
  return url ? <img src={url} alt="" loading="lazy" /> : <i className="fa-solid fa-shirt" aria-hidden="true" />;
}

/** Arquivos de uma versão: a imagem do mockup, as artes e os arquivos técnicos anexados. */
function VersionFiles({ order, version, onPreview }) {
  const prefix = `${fileSlug(order.project_name)}-v${String(version.number).padStart(2, "0")}`;
  const mockup = version.preview ? fileUrl(order.base, version.folder, version.preview) : "";
  return (
    <div className="file-links">
      <button type="button" onClick={onPreview}>
        <i className="fa-solid fa-cube" aria-hidden="true" /> Ver em 3D
      </button>
      {mockup && (
        <a href={downloadUrl(mockup, `${prefix}-mockup.${version.preview.split(".").pop()}`)} target="_blank" rel="noreferrer">
          <i className="fa-solid fa-image" aria-hidden="true" /> Mockup
        </a>
      )}
      {Object.entries(version.arts || {}).map(([part, art]) => {
        // o arquivo de impressão quando existe; senão, a cópia usada no 3D
        const file = art.original || art.file;
        const url = fileUrl(order.base, art.folder || version.folder, file);
        if (!url) return null;
        return (
          <a key={part} href={downloadUrl(url, `${prefix}-${fileSlug(PART_LABELS[part] || part)}.${file.split(".").pop()}`)} target="_blank" rel="noreferrer">
            <i className="fa-solid fa-file-image" aria-hidden="true" /> Arte: {PART_LABELS[part] || part}
          </a>
        );
      })}
      {(version.files || []).map((item) => (
        <a key={item.file} href={downloadUrl(fileUrl(order.base, version.folder, item.file), `${prefix}-${item.file}`)} target="_blank" rel="noreferrer">
          <i className={`fa-solid ${item.kind === "zip" ? "fa-file-zipper" : "fa-file-lines"}`} aria-hidden="true" /> {item.label}
        </a>
      ))}
    </div>
  );
}

function EditDialog({ order, busy, error, onSave, onClose }) {
  const [project, setProject] = useState(order.project_name);
  const [client, setClient] = useState(order.client_name);
  const [description, setDescription] = useState(order.description);
  const [notes, setNotes] = useState(order.internal_notes);
  return (
    <Modal
      title="Editar informações"
      busy={busy}
      onClose={onClose}
      onSubmit={() => onSave({ project: project.trim(), client: client.trim(), description: description.trim(), notes: notes.trim() })}
      footer={
        <>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Salvar
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="edit-client">Nome do cliente</label>
        <input id="edit-client" type="text" required maxLength={120} value={client} data-autofocus onChange={(event) => setClient(event.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="edit-project">Nome do projeto ou encomenda</label>
        <input id="edit-project" type="text" required maxLength={120} value={project} onChange={(event) => setProject(event.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="edit-description">Descrição (o cliente vê)</label>
        <textarea id="edit-description" rows={2} maxLength={2000} value={description} onChange={(event) => setDescription(event.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="edit-notes">Observações internas (só a gráfica vê)</label>
        <textarea id="edit-notes" rows={3} maxLength={4000} value={notes} onChange={(event) => setNotes(event.target.value)} />
      </div>
      <p className="muted">Editar as informações não muda a versão nem a resposta do cliente.</p>
      {error && (
        <p className="notice notice-error" role="alert">
          <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </Modal>
  );
}

/** Confirmação de uma ação que afeta o cliente (revogar o link, cancelar ou excluir o pedido). */
function ConfirmDialog({ title, text, warning, confirmLabel, withReason, reasonLabel, reasonRequired, confirmClass = "btn-danger", busy, error, onConfirm, onClose }) {
  const [reason, setReason] = useState("");
  return (
    <Modal
      title={title}
      busy={busy}
      onClose={onClose}
      onSubmit={() => onConfirm(reason.trim())}
      footer={
        <>
          <button type="button" className="btn" disabled={busy} data-autofocus={withReason ? undefined : true} onClick={onClose}>
            Voltar
          </button>
          <button type="submit" className={`btn ${confirmClass}`} disabled={busy || (reasonRequired && !reason.trim())}>
            {confirmLabel}
          </button>
        </>
      }
    >
      <p>{text}</p>
      {warning && (
        <p className="notice notice-warn">
          <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
          <span>{warning}</span>
        </p>
      )}
      {withReason && (
        <div className="field">
          <label htmlFor="confirm-reason">{reasonLabel || "Motivo (opcional, só a gráfica vê)"}</label>
          <textarea id="confirm-reason" rows={2} maxLength={2000} value={reason} data-autofocus onChange={(event) => setReason(event.target.value)} />
        </div>
      )}
      {error && (
        <p className="notice notice-error" role="alert">
          <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </Modal>
  );
}

/** Detalhes de um pedido: versão atual, link, informações, todas as versões e o histórico. */
export default function OrderDetail({ orderId, go, onNewVersion, onChanged, showToast }) {
  const shopCtx = useShop();
  const [state, setState] = useState({ status: "loading" });
  const [dialog, setDialog] = useState(null); // "edit" | "revoke" | "cancel"
  const [action, setAction] = useState({ busy: false, error: "" });
  const [preview, setPreview] = useState(null); // { title, stage }
  const [comment, setComment] = useState("");
  const [sendingComment, setSendingComment] = useState(false);
  const permissions = usePermissions(shopCtx?.shop?.role);
  const busyRef = useRef(false); // trava imediata contra clique duplo

  const load = useCallback(
    async (quiet = true) => {
      try {
        const order = await getOrder(orderId);
        setState({ status: "ready", order });
      } catch (error) {
        setState((current) => (quiet && current.status === "ready" ? current : { status: "error", message: error.message }));
      }
    },
    [orderId],
  );

  useEffect(() => {
    load(false);
    const tick = () => {
      if (document.visibilityState === "visible") load(true);
    };
    const timer = setInterval(tick, REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("luck:notification", tick); // cliente respondeu: atualiza na hora
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("luck:notification", tick);
    };
  }, [load]);

  /** Executa uma ação da gráfica e atualiza a tela e a lista do painel. */
  async function run(task, message) {
    if (busyRef.current) return;
    busyRef.current = true;
    setAction({ busy: true, error: "" });
    try {
      await task();
      setDialog(null);
      setAction({ busy: false, error: "" });
      if (message) showToast(message, "success");
      await load(true);
      onChanged?.();
    } catch (error) {
      setAction({ busy: false, error: error.message });
      if (!dialog) showToast(error.message, "error");
    } finally {
      busyRef.current = false;
    }
  }

  function openDialog(name) {
    setAction({ busy: false, error: "" });
    setDialog(name);
  }

  /** Exclui o pedido de vez e volta para a lista. */
  async function remove() {
    if (busyRef.current) return;
    busyRef.current = true;
    setAction({ busy: true, error: "" });
    try {
      const result = await deleteOrder(orderId);
      showToast(
        result.filesRemoved
          ? "Pedido excluído."
          : "Pedido excluído. Os arquivos dele serão apagados na próxima vez que o painel abrir.",
        "success",
      );
      onChanged?.();
      go("#/aprovacoes");
    } catch (error) {
      setAction({
        busy: false,
        error:
          error.code === "forbidden"
            ? "Só a dona da gráfica ou quem enviou este pedido pode excluí-lo."
            : error.message,
      });
    } finally {
      busyRef.current = false;
    }
  }

  if (state.status !== "ready") {
    return (
      <div className="orders-wrap">
        <button type="button" className="btn btn-ghost back-link" onClick={() => go("#/aprovacoes")}>
          <i className="fa-solid fa-arrow-left" aria-hidden="true" /> Todos os pedidos
        </button>
        {state.status === "loading" ? (
          <div className="empty-state" role="status">
            <span className="spinner spinner-lg" aria-hidden="true" />
            <p>Carregando o pedido…</p>
          </div>
        ) : (
          <div className="empty-state" role="alert">
            <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
            <h2>Não foi possível abrir o pedido</h2>
            <p>{state.message}</p>
            <button type="button" className="btn btn-primary" onClick={() => load(false)}>
              Tentar de novo
            </button>
          </div>
        )}
      </div>
    );
  }

  const { order } = state;
  const current = order.versions.find((version) => version.number === order.current_version);
  const cancelled = order.status === "cancelled";
  const revoked = Boolean(order.token_revoked_at);
  const link = buildApprovalLink(order.token);
  const opened = order.events.find((event) => event.type === "link_opened" && event.version === order.current_version);
  const whatsappText = encodeURIComponent(
    clientMessage(preferencesOf(shopCtx?.shop).client_message, {
      client: order.client_name,
      project: order.project_name,
      link,
      shop: shopCtx?.shop?.name,
    }),
  );

  const internal = order.internal_stage || null;
  const reviewInstalled = permissions.installed && "internal_stage" in order;
  const comments = order.events.filter((event) => event.type === "comment");

  async function sendComment(event) {
    event.preventDefault();
    const text = comment.trim();
    if (!text || sendingComment) return;
    setSendingComment(true);
    try {
      await addOrderComment(order.id, text);
      setComment("");
      await load(true);
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setSendingComment(false);
    }
  }

  const showPreview = (version) =>
    setPreview({
      title: `${order.project_name} · ${versionLabel(version.number)}`,
      stage: versionToMockup({ name: order.project_name, base: order.base, folder: version.folder, design: version.design, arts: version.arts }),
    });

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      showToast("Link copiado.", "success");
      await logLink(order.id, "link_copied");
      load(true);
    } catch {
      showToast("Não foi possível copiar. Selecione o link e copie.", "error");
    }
  }

  return (
    <div className="orders-wrap">
      <button type="button" className="btn btn-ghost back-link" onClick={() => go("#/aprovacoes")}>
        <i className="fa-solid fa-arrow-left" aria-hidden="true" /> Todos os pedidos
      </button>

      <header className="detail-head">
        <div>
          <h1>{order.project_name}</h1>
          <p className="muted">
            {order.client_name} · {modelLabel(current.design)} · enviado em {formatDateTime(order.created_at)}
          </p>
        </div>
        <StatusBadge status={order.internal_stage || order.status} />
      </header>

      <div className="detail-grid">
        <div className="detail-col">
          <section className="card">
            <div className="card-head">
              <h2>
                {versionLabel(current.number)} <span className="tag">atual</span>
              </h2>
              <span className="muted">enviada em {formatDateTime(current.created_at)}</span>
            </div>
            <div className="current-body">
              <button type="button" className="current-preview" title="Visualizar em 3D" onClick={() => showPreview(current)}>
                <Thumb order={order} version={current} />
                <span>
                  <i className="fa-solid fa-cube" aria-hidden="true" /> Ver em 3D
                </span>
              </button>
              <div className="current-info">
                <Response version={current} isCurrent cancelled={cancelled} opened={opened} />
                {current.note && <p className="muted">O que mudou nesta versão: {current.note}</p>}
                <div className="btn-row">
                  <button type="button" className="btn btn-primary" disabled={cancelled} onClick={() => onNewVersion(order)}>
                    <i className="fa-solid fa-code-branch" aria-hidden="true" /> Criar nova versão
                  </button>
                  <button type="button" className="btn" onClick={() => showPreview(current)}>
                    <i className="fa-solid fa-cube" aria-hidden="true" /> Visualizar projeto
                  </button>
                </div>
                {cancelled && <p className="muted">Reabra o pedido para criar uma nova versão.</p>}
              </div>
            </div>
          </section>

          <section className="card">
            <h2>Versões e arquivos</h2>
            <ul className="version-list">
              {order.versions.map((version) => (
                <li key={version.number} className="version-item">
                  <button type="button" className="version-thumb" title="Visualizar em 3D" onClick={() => showPreview(version)}>
                    <Thumb order={order} version={version} />
                  </button>
                  <div className="version-main">
                    <div className="version-title">
                      <strong>{versionLabel(version.number)}</strong>
                      {version.number === order.current_version && <span className="tag">atual</span>}
                      <span className="muted">{formatDateTime(version.created_at)}</span>
                    </div>
                    {version.note && <p className="muted">O que mudou: {version.note}</p>}
                    <Response
                      version={version}
                      isCurrent={version.number === order.current_version}
                      cancelled={cancelled}
                      opened={order.events.find((event) => event.type === "link_opened" && event.version === version.number)}
                    />
                    <VersionFiles order={order} version={version} onPreview={() => showPreview(version)} />
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section className="card">
            <h2>Histórico</h2>
            <ol className="timeline">
              {order.events.map((event) => {
                const info = EVENTS[event.type] || { icon: "fa-circle", text: () => event.type };
                return (
                  <li key={event.id} className={`timeline-item${event.actor === "client" ? " is-client" : ""}`}>
                    <span className="timeline-icon">
                      <i className={`fa-solid ${info.icon}`} aria-hidden="true" />
                    </span>
                    <div className="timeline-text">
                      <span>
                        {info.text(event)}
                        {event.who && ` — ${event.who}`}
                      </span>
                      {event.note && <blockquote>{event.note}</blockquote>}
                      <time dateTime={event.at}>{formatDateTime(event.at)}</time>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        </div>

        <div className="detail-col">
          {reviewInstalled && order.status === "pending" && (
            <section className={`card review-card${internal ? ` is-${internal}` : ""}`}>
              <h2>
                <i className="fa-solid fa-user-check" aria-hidden="true" /> Revisão interna
              </h2>
              {internal === "review" && (
                <>
                  <p className="notice notice-warn">
                    <i className={`fa-solid ${STATUS.review.icon}`} aria-hidden="true" />
                    <span>Em revisão: o cliente ainda não consegue abrir o link.</span>
                  </p>
                  {permissions.review ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-primary btn-block"
                        disabled={action.busy}
                        onClick={() => run(() => setInternalStage(order.id, ""), "Revisão aprovada. O link já abre para o cliente.")}
                      >
                        <i className="fa-solid fa-check" aria-hidden="true" /> Aprovar e liberar ao cliente
                      </button>
                      <button type="button" className="btn btn-block" onClick={() => openDialog("return")}>
                        <i className="fa-solid fa-rotate-left" aria-hidden="true" /> Devolver para ajustes
                      </button>
                    </>
                  ) : (
                    <p className="muted">Quem libera é um Revisor ou o Administrador da conta.</p>
                  )}
                </>
              )}
              {internal === "draft" && (
                <>
                  <p className="notice notice-warn">
                    <i className={`fa-solid ${STATUS.draft.icon}`} aria-hidden="true" />
                    <span>Rascunho: o cliente ainda não consegue abrir o link.</span>
                  </p>
                  {order.review_note && (
                    <blockquote className="review-note">
                      <strong>Ajuste pedido na revisão:</strong> {order.review_note}
                    </blockquote>
                  )}
                  {permissions.edit && (
                    <>
                      <button
                        type="button"
                        className="btn btn-primary btn-block"
                        disabled={action.busy}
                        onClick={() => run(() => setInternalStage(order.id, "review"), "Enviado para revisão interna.")}
                      >
                        <i className="fa-solid fa-user-check" aria-hidden="true" /> Mandar para revisão
                      </button>
                      <button
                        type="button"
                        className="btn btn-block"
                        disabled={action.busy}
                        onClick={() => run(() => setInternalStage(order.id, ""), "Liberado. O link já abre para o cliente.")}
                      >
                        <i className="fa-solid fa-paper-plane" aria-hidden="true" /> Liberar ao cliente sem revisão
                      </button>
                    </>
                  )}
                </>
              )}
              {!internal && (
                <>
                  <p className="muted">Liberado: o cliente vê o projeto pelo link.</p>
                  {permissions.edit && (
                    <div className="btn-row">
                      <button
                        type="button"
                        className="btn"
                        disabled={action.busy}
                        onClick={() => run(() => setInternalStage(order.id, "review"), "Enviado para revisão interna. O link fica bloqueado até liberar.")}
                      >
                        <i className="fa-solid fa-user-check" aria-hidden="true" /> Mandar para revisão
                      </button>
                      <button
                        type="button"
                        className="btn"
                        disabled={action.busy}
                        onClick={() => run(() => setInternalStage(order.id, "draft"), "Voltou para rascunho. O link fica bloqueado até liberar.")}
                      >
                        <i className="fa-solid fa-file-pen" aria-hidden="true" /> Voltar para rascunho
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          <section className="card">
            <h2>Link de aprovação</h2>
            {revoked ? (
              <>
                <p className="notice notice-warn">
                  <i className="fa-solid fa-link-slash" aria-hidden="true" />
                  <span>Link revogado em {formatDateTime(order.token_revoked_at)}. O cliente não consegue abrir o projeto.</span>
                </p>
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  disabled={action.busy}
                  onClick={() => run(() => renewLink(order.id), "Novo link gerado. Envie-o ao cliente.")}
                >
                  <i className="fa-solid fa-link" aria-hidden="true" /> Gerar novo link
                </button>
              </>
            ) : (
              <>
                <input type="text" readOnly value={link} aria-label="Link de aprovação" onFocus={(event) => event.target.select()} />
                {internal && (
                  <p className="muted">O link só abre para o cliente depois de liberado na revisão interna.</p>
                )}
                <a
                  className={`btn btn-whatsapp btn-block${internal ? " is-disabled" : ""}`}
                  aria-disabled={internal ? "true" : undefined}
                  tabIndex={internal ? -1 : undefined}
                  href={`https://wa.me/?text=${whatsappText}`}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => logLink(order.id, "link_sent").then(() => load(true))}
                >
                  <i className="fa-brands fa-whatsapp" aria-hidden="true" /> Reenviar ao cliente pelo WhatsApp
                </a>
                <div className="btn-row">
                  <button type="button" className="btn" onClick={copyLink}>
                    <i className="fa-solid fa-copy" aria-hidden="true" /> Copiar link
                  </button>
                  <a className="btn" href={link} target="_blank" rel="noreferrer" title="Abre a página como o cliente vê">
                    <i className="fa-solid fa-arrow-up-right-from-square" aria-hidden="true" /> Abrir
                  </a>
                </div>
                <button type="button" className="btn btn-quiet-danger btn-block" onClick={() => openDialog("revoke")}>
                  <i className="fa-solid fa-link-slash" aria-hidden="true" /> Revogar link
                </button>
                {cancelled && <p className="muted">Com o pedido cancelado, o link mostra ao cliente que o pedido foi cancelado.</p>}
              </>
            )}
          </section>

          {order.status === "approved" && "production_stage" in order && (
            <section className="card">
              <h2>Produção</h2>
              <dl className="kv">
                <div>
                  <dt>Etapa</dt>
                  <dd>{PRODUCTION_STAGES.find((stage) => stage.id === (order.production_stage || "fila"))?.label}</dd>
                </div>
                {order.production_owner && (
                  <div>
                    <dt>Responsável</dt>
                    <dd>{order.production_owner}</dd>
                  </div>
                )}
                {order.production_due && (
                  <div>
                    <dt>Prazo de entrega</dt>
                    <dd>{new Date(`${order.production_due}T00:00:00`).toLocaleDateString("pt-BR")}</dd>
                  </div>
                )}
              </dl>
              <button type="button" className="btn btn-block" onClick={() => go("#/producao")}>
                <i className="fa-solid fa-industry" aria-hidden="true" /> Abrir na produção
              </button>
            </section>
          )}

          {reviewInstalled && (
            <section className="card">
              <h2>
                <i className="fa-solid fa-comments" aria-hidden="true" /> Comentários da equipe
              </h2>
              {comments.length === 0 ? (
                <p className="muted">Só a equipe vê. Use para combinar ajustes, revisão e produção.</p>
              ) : (
                <ul className="comment-list">
                  {comments.slice(0, 20).map((item) => (
                    <li key={item.id}>
                      <strong>{item.meta?.by ? item.meta.by.split("@")[0] : "Equipe"}</strong>
                      <time dateTime={item.at}>{formatDateTime(item.at)}</time>
                      <p>{item.note}</p>
                    </li>
                  ))}
                </ul>
              )}
              <form className="comment-form" onSubmit={sendComment}>
                <label htmlFor="order-comment" className="visually-hidden">
                  Comentário
                </label>
                <textarea
                  id="order-comment"
                  rows={2}
                  maxLength={2000}
                  placeholder="Escreva um comentário para a equipe"
                  value={comment}
                  onChange={(event) => setComment(event.target.value)}
                />
                <button type="submit" className="btn btn-small" disabled={sendingComment || !comment.trim()}>
                  {sendingComment ? <span className="spinner" aria-hidden="true" /> : <i className="fa-solid fa-paper-plane" aria-hidden="true" />} Comentar
                </button>
              </form>
              <p className="muted">Seu papel: {roleLabel(permissions.role)}</p>
            </section>
          )}

          <section className="card">
            <h2>Informações</h2>
            <dl className="kv">
              <div>
                <dt>Cliente</dt>
                <dd>{order.client_name}</dd>
              </div>
              <div>
                <dt>Projeto ou encomenda</dt>
                <dd>{order.project_name}</dd>
              </div>
              <div>
                <dt>Descrição (o cliente vê)</dt>
                <dd>{order.description || "—"}</dd>
              </div>
              <div>
                <dt>Observações internas</dt>
                <dd>{order.internal_notes || "—"}</dd>
              </div>
              <div>
                <dt>Última atualização</dt>
                <dd>{formatDateTime(order.updated_at)}</dd>
              </div>
            </dl>
            <button type="button" className="btn btn-block" onClick={() => openDialog("edit")}>
              <i className="fa-solid fa-pen" aria-hidden="true" /> Editar informações
            </button>
          </section>

          <section className="card">
            <h2>Pedido</h2>
            {cancelled ? (
              <>
                <p className="muted">Este pedido está cancelado. Reabrir devolve a situação da versão atual.</p>
                <button
                  type="button"
                  className="btn btn-block"
                  disabled={action.busy}
                  onClick={() => run(() => reopenOrder(order.id), "Pedido reaberto.")}
                >
                  <i className="fa-solid fa-rotate-left" aria-hidden="true" /> Reabrir pedido
                </button>
              </>
            ) : (
              <>
                <p className="muted">Cancelar tira o projeto do ar para o cliente. O histórico e os arquivos continuam guardados.</p>
                <button type="button" className="btn btn-quiet-danger btn-block" onClick={() => openDialog("cancel")}>
                  <i className="fa-solid fa-ban" aria-hidden="true" /> Cancelar pedido
                </button>
              </>
            )}
            <p className="muted card-divider">
              Excluir apaga o pedido de vez, com as artes enviadas. Serve para limpar testes e envios errados.
            </p>
            <button type="button" className="btn btn-quiet-danger btn-block" onClick={() => openDialog("delete")}>
              <i className="fa-solid fa-trash" aria-hidden="true" /> Excluir pedido
            </button>
          </section>
        </div>
      </div>

      {dialog === "edit" && (
        <EditDialog
          order={order}
          busy={action.busy}
          error={action.error}
          onClose={() => setDialog(null)}
          onSave={(info) => run(() => updateOrder(order.id, info), "Informações salvas.")}
        />
      )}
      {dialog === "return" && (
        <ConfirmDialog
          title="Devolver para ajustes?"
          text="O projeto volta para rascunho e quem enviou vê o que precisa mudar. O link continua bloqueado para o cliente."
          confirmLabel="Devolver"
          confirmClass="btn-primary"
          withReason
          reasonRequired
          reasonLabel="O que precisa ser ajustado?"
          busy={action.busy}
          error={action.error}
          onClose={() => setDialog(null)}
          onConfirm={(reason) => run(() => setInternalStage(order.id, "draft", reason), "Devolvido para ajustes.")}
        />
      )}
      {dialog === "revoke" && (
        <ConfirmDialog
          title="Revogar o link?"
          text="O cliente deixa de conseguir abrir o projeto por este link. Depois você pode gerar um link novo; o antigo não volta a funcionar."
          confirmLabel="Revogar link"
          busy={action.busy}
          error={action.error}
          onClose={() => setDialog(null)}
          onConfirm={() => run(() => revokeLink(order.id), "Link revogado.")}
        />
      )}
      {dialog === "cancel" && (
        <ConfirmDialog
          title="Cancelar o pedido?"
          text="O cliente passa a ver que o pedido foi cancelado e não consegue mais responder. Você pode reabrir o pedido depois."
          confirmLabel="Cancelar pedido"
          withReason
          busy={action.busy}
          error={action.error}
          onClose={() => setDialog(null)}
          onConfirm={(reason) => run(() => cancelOrder(order.id, reason), "Pedido cancelado.")}
        />
      )}
      {dialog === "delete" && (
        <ConfirmDialog
          title="Excluir o pedido?"
          text="O pedido sai do painel e o link do cliente deixa de funcionar. As artes enviadas, as versões, as respostas do cliente e o histórico são apagados. Não dá para desfazer."
          warning={
            order.versions.some((version) => version.decision === "approved")
              ? "Este pedido tem uma versão aprovada pelo cliente. O registro dessa aprovação também será apagado."
              : ""
          }
          confirmLabel="Excluir definitivamente"
          busy={action.busy}
          error={action.error}
          onClose={() => setDialog(null)}
          onConfirm={remove}
        />
      )}
      {preview && (
        <Modal title={preview.title} wide onClose={() => setPreview(null)}>
          <div className="preview-stage">
            <MockupStage mockup={preview.stage.mockup} remoteArts={preview.stage.arts} />
          </div>
        </Modal>
      )}
    </div>
  );
}
