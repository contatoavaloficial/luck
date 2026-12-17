import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PageTopbar from "./PageTopbar.jsx";
import Modal from "./Modal.jsx";
import Toast from "./Toast.jsx";
import { useToast } from "./hooks.js";
import { PART_LABELS } from "./config.js";
import { timeAgo } from "./notifications/api.js";
import {
  LIBRARY_KINDS,
  LIBRARY_MAX_MB,
  acceptFor,
  addToLibrary,
  deleteLibraryItem,
  itemAsFile,
  listLibrary,
  loadLibraryFont,
  notInstalled,
  publicUrl,
  updateLibraryItem,
  useLibraryItem,
} from "./library.js";

const plain = (text) =>
  String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const kindOf = (id) => LIBRARY_KINDS.find((kind) => kind.id === id) || LIBRARY_KINDS[3];
const parseTags = (text) =>
  String(text || "")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);

function formatSize(bytes) {
  if (!bytes && bytes !== 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

/** Prévia de uma fonte da biblioteca, escrita com ela mesma. */
function FontPreview({ item }) {
  const [family, setFamily] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    loadLibraryFont(item)
      .then((name) => active && setFamily(name))
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, [item]);
  if (failed) return <span className="lib-font-preview muted">Prévia indisponível</span>;
  return (
    <span className="lib-font-preview" style={family ? { fontFamily: family } : { opacity: 0.3 }}>
      Aa 123
    </span>
  );
}

function UploadDialog({ shop, initialKind, files, onClose, onDone }) {
  const [kind, setKind] = useState(initialKind);
  const [tags, setTags] = useState("");
  const [name, setName] = useState(files.length === 1 ? files[0].name.replace(/\.[^.]+$/, "") : "");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");

  async function submit() {
    setBusy(true);
    setError("");
    const failed = [];
    for (let index = 0; index < files.length; index += 1) {
      setProgress(index);
      try {
        await addToLibrary({
          shopId: shop.id,
          file: files[index],
          kind,
          name: files.length === 1 ? name : "",
          tags: parseTags(tags),
        });
      } catch (problem) {
        if (notInstalled(problem)) {
          setBusy(false);
          setError("A biblioteca ainda não foi instalada no banco de dados.");
          return;
        }
        failed.push(`${files[index].name}: ${problem.message}`);
      }
    }
    setBusy(false);
    if (failed.length) {
      setError(failed.join(" · "));
      onDone(files.length - failed.length, false);
      return;
    }
    onDone(files.length, true);
  }

  return (
    <Modal
      title={files.length === 1 ? "Guardar na biblioteca" : `Guardar ${files.length} arquivos na biblioteca`}
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || (files.length === 1 && !name.trim())}>
            {busy ? (
              <>
                <span className="spinner" aria-hidden="true" /> Enviando {progress + 1} de {files.length}
              </>
            ) : (
              <>
                <i className="fa-solid fa-cloud-arrow-up" aria-hidden="true" /> Guardar
              </>
            )}
          </button>
        </>
      }
    >
      <div className="lib-form">
        <label htmlFor="lib-kind">Tipo</label>
        <div className="segmented lib-kinds" id="lib-kind" role="radiogroup" aria-label="Tipo">
          {LIBRARY_KINDS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={kind === item.id}
              className={kind === item.id ? "is-active" : ""}
              onClick={() => setKind(item.id)}
            >
              {item.one}
            </button>
          ))}
        </div>
        {files.length === 1 && (
          <>
            <label htmlFor="lib-name">Nome</label>
            <input id="lib-name" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} data-autofocus />
          </>
        )}
        <label htmlFor="lib-tags">Etiquetas (separe por vírgula)</label>
        <input id="lib-tags" value={tags} placeholder="Ex.: time azul, escudo, 2027" onChange={(event) => setTags(event.target.value)} />
        <p className="muted">
          {kind === "fonte"
            ? "Fontes em WOFF2, WOFF, TTF ou OTF. Elas aparecem na ferramenta de texto do editor."
            : `Imagens em PNG, JPG ou WEBP, até ${LIBRARY_MAX_MB} MB. Para SVG, exporte em PNG.`}
        </p>
        {error && (
          <p className="notice notice-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

function EditDialog({ item, onClose, onSaved }) {
  const [name, setName] = useState(item.name);
  const [kind, setKind] = useState(item.kind);
  const [tags, setTags] = useState((item.tags || []).join(", "));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const kinds = item.kind === "fonte" ? LIBRARY_KINDS.filter((k) => k.id === "fonte") : LIBRARY_KINDS.filter((k) => k.id !== "fonte");

  async function submit() {
    setBusy(true);
    setError("");
    try {
      await updateLibraryItem(item.id, { name: name.trim(), kind, tags: parseTags(tags) });
      onSaved();
    } catch (problem) {
      setError(problem.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Editar item"
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
            {busy ? <span className="spinner" aria-hidden="true" /> : <i className="fa-solid fa-check" aria-hidden="true" />} Salvar
          </button>
        </>
      }
    >
      <div className="lib-form">
        <label htmlFor="lib-edit-name">Nome</label>
        <input id="lib-edit-name" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} data-autofocus />
        {kinds.length > 1 && (
          <>
            <label htmlFor="lib-edit-kind">Tipo</label>
            <select id="lib-edit-kind" value={kind} onChange={(event) => setKind(event.target.value)}>
              {kinds.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.one}
                </option>
              ))}
            </select>
          </>
        )}
        <label htmlFor="lib-edit-tags">Etiquetas (separe por vírgula)</label>
        <input id="lib-edit-tags" value={tags} onChange={(event) => setTags(event.target.value)} />
        {error && <p className="notice notice-error">{error}</p>}
      </div>
    </Modal>
  );
}

/** Escolhe a parte da camisa e manda a imagem para o editor 3D. */
function UseDialog({ item, onClose, onUse }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  async function use(part) {
    setBusy(part);
    setError("");
    try {
      await onUse(item, part);
    } catch (problem) {
      setError(problem.message);
      setBusy("");
    }
  }
  return (
    <Modal title={`Usar “${item.name}” no editor`} onClose={onClose} busy={Boolean(busy)}>
      <p className="muted">Em qual parte da camisa? A arte atual dessa parte é substituída (dá para desfazer com Ctrl+Z).</p>
      <div className="lib-parts">
        {Object.entries(PART_LABELS).map(([part, label]) => (
          <button key={part} type="button" className="btn" disabled={Boolean(busy)} onClick={() => use(part)}>
            {busy === part ? <span className="spinner" aria-hidden="true" /> : <i className="fa-solid fa-shirt" aria-hidden="true" />} {label}
          </button>
        ))}
      </div>
      {error && <p className="notice notice-error">{error}</p>}
    </Modal>
  );
}

export default function Library({ shop, go, onLogout }) {
  const [state, setState] = useState({ status: "loading", items: [] });
  const [kind, setKind] = useState("all");
  const [search, setSearch] = useState("");
  const [upload, setUpload] = useState(null);
  const [editing, setEditing] = useState(null);
  const [using, setUsing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [toast, showToast] = useToast();
  const inputRef = useRef(null);
  const owner = shop?.role === "owner";

  const refresh = useCallback(async () => {
    try {
      const items = await listLibrary();
      setState({ status: "ready", items: items || [] });
    } catch (error) {
      setState((current) => ({
        status: notInstalled(error) ? "missing" : "error",
        message: error.message,
        items: current.items,
      }));
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const counts = useMemo(() => {
    const result = { all: state.items.length };
    LIBRARY_KINDS.forEach((k) => {
      result[k.id] = state.items.filter((item) => item.kind === k.id).length;
    });
    return result;
  }, [state.items]);

  const visible = useMemo(() => {
    const words = plain(search).split(/\s+/).filter(Boolean);
    return state.items.filter((item) => {
      if (kind !== "all" && item.kind !== kind) return false;
      const text = plain(`${item.name} ${(item.tags || []).join(" ")} ${kindOf(item.kind).one}`);
      return words.every((word) => text.includes(word));
    });
  }, [state.items, kind, search]);

  function pickFiles(list) {
    const files = [...(list || [])].slice(0, 20);
    if (files.length) setUpload({ files, kind: kind === "all" ? (files.every((f) => /\.(woff2?|ttf|otf)$/i.test(f.name)) ? "fonte" : "logo") : kind });
  }

  async function useInEditor(item, part) {
    const file = await itemAsFile(item);
    useLibraryItem(item.id);
    setUsing(null);
    window.dispatchEvent(new CustomEvent("aval:arte-externa", { detail: { file, part, source: "da biblioteca" } }));
    go("#/");
  }

  async function confirmDelete() {
    const item = removing;
    try {
      await deleteLibraryItem(item.id);
      setRemoving(null);
      showToast(`“${item.name}” saiu da biblioteca.`, "success");
      refresh();
    } catch (problem) {
      setRemoving(null);
      showToast(problem.message, "error");
    }
  }

  const installed = state.status !== "missing";

  return (
    <div className="app app-orders app-library">
      <PageTopbar current="library" go={go} shop={shop} onLogout={onLogout} />
      <main
        className="orders-main"
        onDragOver={(event) => {
          if (!installed) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(event) => event.currentTarget === event.target && setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (installed) pickFiles(event.dataTransfer.files);
        }}
      >
        <div className="orders-wrap lib-wrap">
          <div className="orders-title">
            <div>
              <h1>Biblioteca</h1>
              <p className="muted">Logos, patrocinadores, texturas, artes e fontes da gráfica, para usar de novo em qualquer projeto.</p>
            </div>
            {installed && (
              <>
                <input
                  ref={inputRef}
                  type="file"
                  multiple
                  className="visually-hidden"
                  accept={kind === "all" ? `${acceptFor("logo")},${acceptFor("fonte")}` : acceptFor(kind)}
                  onChange={(event) => {
                    pickFiles(event.target.files);
                    event.target.value = "";
                  }}
                  aria-label="Escolher arquivos para a biblioteca"
                />
                <button type="button" className="btn btn-primary" onClick={() => inputRef.current?.click()}>
                  <i className="fa-solid fa-cloud-arrow-up" aria-hidden="true" /> Enviar arquivos
                </button>
              </>
            )}
          </div>

          {state.status === "error" && (
            <div className="notice notice-error" role="alert">
              Não foi possível carregar a biblioteca: {state.message}
            </div>
          )}

          {!installed ? (
            <div className="empty-state">
              <i className="fa-solid fa-database" aria-hidden="true" />
              <strong>Falta atualizar o banco de dados</strong>
              <p className="muted">
                A biblioteca precisa da atualização do banco (seção 15 do supabase/setup.sql). Os seus projetos não são afetados.
              </p>
            </div>
          ) : (
            <>
              <div className="orders-toolbar lib-toolbar">
                <div className="segmented lib-filter" role="tablist" aria-label="Tipo">
                  {[{ id: "all", label: "Tudo" }, ...LIBRARY_KINDS].map((k) => (
                    <button
                      key={k.id}
                      type="button"
                      role="tab"
                      aria-selected={kind === k.id}
                      className={kind === k.id ? "is-active" : ""}
                      onClick={() => setKind(k.id)}
                    >
                      {k.label} <span className="lib-count">{counts[k.id] || 0}</span>
                    </button>
                  ))}
                </div>
                <div className="search-field">
                  <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
                  <input
                    type="search"
                    placeholder="Pesquisar por nome ou etiqueta"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    aria-label="Pesquisar na biblioteca"
                  />
                </div>
              </div>

              {state.status === "loading" ? (
                <div className="lib-grid" aria-busy="true">
                  {[0, 1, 2, 3].map((n) => (
                    <div key={n} className="lib-card skeleton" />
                  ))}
                </div>
              ) : visible.length === 0 ? (
                <button type="button" className={`lib-drop${dragging ? " is-dragging" : ""}`} onClick={() => inputRef.current?.click()}>
                  <i className="fa-solid fa-cloud-arrow-up" aria-hidden="true" />
                  <strong>{state.items.length ? "Nada encontrado com esse filtro." : "A biblioteca está vazia."}</strong>
                  <span className="muted">Arraste arquivos para cá ou clique para enviar.</span>
                </button>
              ) : (
                <ul className={`lib-grid${dragging ? " is-dragging" : ""}`}>
                  {visible.map((item) => {
                    const k = kindOf(item.kind);
                    const font = item.kind === "fonte";
                    return (
                      <li key={item.id} className="lib-card">
                        <div className={`lib-thumb${item.kind === "textura" ? " is-texture" : ""}`}>
                          {font ? <FontPreview item={item} /> : <img src={publicUrl(item.file)} alt="" loading="lazy" />}
                          <span className="lib-kind">
                            <i className={`fa-solid ${k.icon}`} aria-hidden="true" /> {k.one}
                          </span>
                        </div>
                        <div className="lib-body">
                          <strong title={item.name}>{item.name}</strong>
                          <small className="muted">
                            {[item.width && `${item.width} × ${item.height} px`, formatSize(item.size)].filter(Boolean).join(" · ")}
                          </small>
                          {item.tags?.length > 0 && (
                            <span className="lib-tags">
                              {item.tags.map((tag) => (
                                <button key={tag} type="button" className="lib-tag" onClick={() => setSearch(tag)}>
                                  #{tag}
                                </button>
                              ))}
                            </span>
                          )}
                          <small className="muted">
                            {item.used_count > 0 ? `Usado ${item.used_count}× · ` : ""}
                            {timeAgo(item.last_used_at || item.created_at)}
                            {item.created_by_email ? ` · ${item.created_by_email.split("@")[0]}` : ""}
                          </small>
                        </div>
                        <div className="lib-actions">
                          {font ? (
                            <span className="muted lib-hint">Aparece no texto do editor</span>
                          ) : (
                            <button type="button" className="btn btn-small btn-primary" onClick={() => setUsing(item)}>
                              <i className="fa-solid fa-shirt" aria-hidden="true" /> Usar no editor
                            </button>
                          )}
                          <button type="button" className="icon-btn" title="Editar" aria-label={`Editar ${item.name}`} onClick={() => setEditing(item)}>
                            <i className="fa-solid fa-pen" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn-danger"
                            title={owner || item.mine ? "Apagar" : "Só a dona ou quem enviou pode apagar"}
                            aria-label={`Apagar ${item.name}`}
                            disabled={!owner && !item.mine}
                            onClick={() => setRemoving(item)}
                          >
                            <i className="fa-solid fa-trash" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </div>
      </main>

      {upload && (
        <UploadDialog
          shop={shop}
          files={upload.files}
          initialKind={upload.kind}
          onClose={() => setUpload(null)}
          onDone={(count, closed) => {
            if (count) showToast(count === 1 ? "Arquivo guardado na biblioteca." : `${count} arquivos guardados na biblioteca.`, "success");
            if (closed) setUpload(null);
            refresh();
          }}
        />
      )}
      {editing && (
        <EditDialog
          item={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            showToast("Item atualizado.", "success");
            refresh();
          }}
        />
      )}
      {using && <UseDialog item={using} onClose={() => setUsing(null)} onUse={useInEditor} />}
      {removing && (
        <Modal
          title="Apagar da biblioteca?"
          onClose={() => setRemoving(null)}
          onSubmit={confirmDelete}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setRemoving(null)}>
                Voltar
              </button>
              <button type="submit" className="btn btn-danger">
                <i className="fa-solid fa-trash" aria-hidden="true" /> Apagar
              </button>
            </>
          }
        >
          <p>
            “{removing.name}” sai da biblioteca. Os projetos que já usam esta imagem não mudam: cada versão enviada guarda a sua
            própria cópia.
          </p>
        </Modal>
      )}
      <Toast toast={toast} />
    </div>
  );
}
