import { useState } from "react";
import Modal from "./Modal.jsx";
import { versionLabel } from "./orders.js";

/**
 * Janela "Enviar para aprovação".
 * - Pedido novo: pede cliente, projeto, descrição e observações internas.
 * - Pedido já enviado (`linked`): cria a versão seguinte e pergunta o que mudou.
 *
 * sending  { status: "idle" | "working" | "error", done, total, message }
 */
const STAGES = [
  { id: "", label: "Liberar ao cliente", hint: "O link abre na hora." },
  { id: "review", label: "Revisão interna", hint: "Um revisor libera antes do cliente ver." },
  { id: "draft", label: "Rascunho", hint: "Fica guardado; o link só abre quando você liberar." },
];

export default function SendDialog({ linked, defaultProject, summary, sending, stageOptions = false, onSubmit, onClose }) {
  const [stage, setStage] = useState("");
  const [client, setClient] = useState("");
  const [project, setProject] = useState(defaultProject || "");
  const [description, setDescription] = useState("");
  const [notes, setNotes] = useState("");
  const [note, setNote] = useState("");
  const working = sending.status === "working";
  const nextVersion = linked ? linked.version + 1 : 1;

  const footer = (
    <>
      <button type="button" className="btn" disabled={working} onClick={onClose}>
        Cancelar
      </button>
      <button type="submit" className="btn btn-primary" disabled={working}>
        <i className="fa-solid fa-paper-plane" aria-hidden="true" />
        {linked ? `Enviar ${versionLabel(nextVersion).toLowerCase()}` : "Enviar para aprovação"}
      </button>
    </>
  );

  return (
    <Modal
      title={linked ? "Enviar nova versão" : "Enviar para aprovação"}
      busy={working}
      footer={footer}
      onClose={onClose}
      onSubmit={() =>
        onSubmit(linked ? { note: note.trim() } : { client: client.trim(), project: project.trim(), description: description.trim(), notes: notes.trim(), stage })
      }
    >
      {linked ? (
        <>
          <p className="dialog-lead">
            <strong>{linked.project}</strong> · {linked.client}
          </p>
          <p className="muted">
            O cliente continua com o mesmo link. Ele passa a ver a {versionLabel(nextVersion).toLowerCase()} e
            precisa responder de novo: a resposta dada à versão anterior fica guardada no histórico.
          </p>
          <div className="field">
            <label htmlFor="send-note">O que mudou nesta versão? (opcional, só a gráfica vê)</label>
            <textarea
              id="send-note"
              rows={3}
              maxLength={2000}
              placeholder="Ex.: estampa das costas maior"
              value={note}
              data-autofocus
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
        </>
      ) : (
        <>
          <div className="field">
            <label htmlFor="send-client">Nome do cliente</label>
            <input
              id="send-client"
              type="text"
              required
              maxLength={120}
              placeholder="Ex.: João Silva"
              value={client}
              data-autofocus
              onChange={(event) => setClient(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="send-project">Nome do projeto ou encomenda</label>
            <input
              id="send-project"
              type="text"
              required
              maxLength={120}
              placeholder="Ex.: Camiseta Evento 2027"
              value={project}
              onChange={(event) => setProject(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="send-description">Descrição (opcional, o cliente vê)</label>
            <textarea
              id="send-description"
              rows={2}
              maxLength={2000}
              placeholder="Ex.: 24 camisetas, tamanhos P ao GG"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="send-notes">Observações internas (opcional, só a gráfica vê)</label>
            <textarea
              id="send-notes"
              rows={2}
              maxLength={4000}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </div>
        </>
      )}

      {!linked && stageOptions && (
        <div className="field">
          <span className="field-label" id="send-stage-label">Depois de enviar</span>
          <div className="segmented send-stage" role="radiogroup" aria-labelledby="send-stage-label">
            {STAGES.map((item) => (
              <button
                key={item.id || "cliente"}
                type="button"
                role="radio"
                aria-checked={stage === item.id}
                className={stage === item.id ? "is-active" : ""}
                onClick={() => setStage(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <p className="muted">{STAGES.find((item) => item.id === stage).hint}</p>
        </div>
      )}

      <p className="notice">
        <i className="fa-solid fa-shirt" aria-hidden="true" />
        <span>Será enviado: {summary}</span>
      </p>

      {working && (
        <div className="progress" role="status">
          <div className="progress-label">
            <span className="spinner" aria-hidden="true" />
            Enviando {sending.done} de {sending.total}…
          </div>
          <div className="progress-track">
            <span style={{ width: `${Math.round((sending.done / Math.max(1, sending.total)) * 100)}%` }} />
          </div>
        </div>
      )}
      {sending.status === "error" && (
        <p className="notice notice-error" role="alert">
          <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
          <span>{sending.message}</span>
        </p>
      )}
    </Modal>
  );
}
