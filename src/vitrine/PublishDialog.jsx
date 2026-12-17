import { useEffect, useMemo, useRef, useState } from "react";
import Modal from "../Modal.jsx";
import { fileUrl, modelLabel, versionLabel } from "../orders.js";
import {
  errorText,
  loadProjects,
  loadShowcase,
  notInstalled,
  saveCategory,
  saveItem,
  uploadCover,
  vitrineFileUrl,
} from "./api.js";

/**
 * Publicar (ou editar) um modelo na vitrine. O modelo é uma REFERÊNCIA a uma versão de um
 * projeto do editor 3D: nada é copiado. A capa padrão é o mockup que a versão já guarda.
 *
 * shop     gráfica logada
 * preset   { orderId, version } ao vir do editor (botão "Adicionar ao Showcase")
 * item     modelo existente (editar)
 * onSaved  ({ id, code }) depois de salvar
 */
export default function PublishDialog({ shop, preset, item, onClose, onSaved }) {
  const [state, setState] = useState({ status: "loading" });
  const [orderId, setOrderId] = useState(item?.order_id || preset?.orderId || "");
  const [version, setVersion] = useState(item?.version || preset?.version || null);
  const [title, setTitle] = useState(item?.title || "");
  const [description, setDescription] = useState(item?.description || "");
  const [category, setCategory] = useState(item?.category || "");
  const [cover, setCover] = useState(item?.cover ? item.cover.split("/").pop() : "");
  const [published, setPublished] = useState(item ? item.is_published : true);
  const [newCategory, setNewCategory] = useState("");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const titleTouched = useRef(Boolean(item));
  const fileRef = useRef(null);

  useEffect(() => {
    let active = true;
    Promise.all([loadProjects(), loadShowcase()])
      .then(([projects, admin]) => active && setState({ status: "ready", projects: projects || [], categories: admin.categories || [], hasShowcase: Boolean(admin.settings) }))
      .catch((problem) => active && setState({ status: notInstalled(problem) ? "missing" : "error", message: errorText(problem) }));
    return () => {
      active = false;
    };
  }, []);

  const projects = state.projects || [];
  const project = projects.find((p) => p.id === orderId);
  const versionInfo = project?.versions?.find((v) => v.number === Number(version));

  // Ao escolher o projeto: versão atual e nome comercial sugerido (o nome do projeto).
  useEffect(() => {
    if (!project) return;
    if (!project.versions?.some((v) => v.number === Number(version))) setVersion(project.current_version);
    if (!titleTouched.current) setTitle(project.project.slice(0, 80));
  }, [project, version]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return projects.filter((p) => !term || `${p.project} ${p.client}`.toLowerCase().includes(term));
  }, [projects, search]);

  const already = project && !item && (project.in_showcase || []).includes(Number(version));
  const preview = versionInfo ? fileUrl(project.base, versionInfo.folder, versionInfo.preview) : "";
  const coverPreview = cover ? vitrineFileUrl(`${shop.id}/${cover}`) : preview;

  async function addCategory() {
    const name = newCategory.trim();
    if (!name) return;
    setBusy("category");
    setError("");
    try {
      const created = await saveCategory(null, name);
      setState((current) => ({ ...current, categories: [...current.categories, created] }));
      setCategory(created.id);
      setNewCategory("");
    } catch (problem) {
      setError(errorText(problem));
    } finally {
      setBusy("");
    }
  }

  async function pickCover(file) {
    if (!file) return;
    setBusy("cover");
    setError("");
    try {
      setCover(await uploadCover(shop.id, file, 1200));
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy("");
    }
  }

  async function submit() {
    if (!project || !versionInfo || !title.trim()) return;
    setBusy("save");
    setError("");
    try {
      const result = await saveItem({
        id: item?.id,
        orderId: project.id,
        version: versionInfo.number,
        title: title.trim(),
        description: description.trim(),
        category: category || null,
        cover: cover || null,
        published,
      });
      onSaved?.(result, { published, hasShowcase: state.hasShowcase });
    } catch (problem) {
      setError(errorText(problem));
      setBusy("");
    }
  }

  const footer = (
    <>
      <button type="button" className="btn" onClick={onClose} disabled={busy === "save"}>
        Cancelar
      </button>
      {state.status === "ready" && (
        <button type="submit" className="btn btn-primary" disabled={Boolean(busy) || !versionInfo || !title.trim() || already}>
          {busy === "save" ? <span className="spinner" aria-hidden="true" /> : <i className="fa-solid fa-store" aria-hidden="true" />}{" "}
          {item ? "Salvar" : published ? "Publicar na vitrine" : "Salvar oculto"}
        </button>
      )}
    </>
  );

  return (
    <Modal title={item ? "Editar modelo da vitrine" : "Adicionar ao Showcase"} onClose={onClose} onSubmit={submit} busy={busy === "save"} wide footer={footer}>
      {state.status === "loading" && (
        <div className="vt-dialog-loading" role="status">
          <span className="spinner" aria-hidden="true" /> Carregando os projetos…
        </div>
      )}
      {state.status === "missing" && (
        <p className="notice notice-warn">A vitrine precisa da atualização do banco de dados. Os seus projetos não são afetados.</p>
      )}
      {state.status === "error" && <p className="notice notice-error">{state.message}</p>}
      {state.status === "ready" && (
        <div className="vt-publish">
          <div className="vt-publish-pick">
            <div className="field">
              <label htmlFor="vt-search">Projeto do editor 3D</label>
              {!preset && !item && (
                <input id="vt-search" type="search" placeholder="Pesquisar projeto ou cliente" value={search} onChange={(e) => setSearch(e.target.value)} />
              )}
            </div>
            {projects.length === 0 ? (
              <p className="muted">
                Ainda não há projetos salvos. Monte uma camisa no editor 3D e use “Adicionar ao Showcase” por lá.
              </p>
            ) : (
              <ul className="vt-project-list" role="listbox" aria-label="Projetos">
                {(preset || item ? projects.filter((p) => p.id === orderId) : filtered).map((p) => {
                  const current = p.versions?.find((v) => v.number === p.current_version) || p.versions?.[0];
                  const img = current ? fileUrl(p.base, current.folder, current.preview) : "";
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={p.id === orderId}
                        className={`vt-project${p.id === orderId ? " is-active" : ""}`}
                        onClick={() => setOrderId(p.id)}
                      >
                        <span className="vt-project-thumb">{img ? <img src={img} alt="" loading="lazy" /> : <i className="fa-solid fa-shirt" aria-hidden="true" />}</span>
                        <span className="vt-project-text">
                          <strong>{p.project}</strong>
                          <small className="muted">
                            {p.client} · {versionLabel(p.current_version)}
                            {p.in_showcase?.length ? " · já na vitrine" : ""}
                          </small>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="vt-publish-form">
            {project ? (
              <>
                <div className="vt-publish-cover">
                  {coverPreview ? <img src={coverPreview} alt="Capa do modelo" /> : <i className="fa-solid fa-shirt" aria-hidden="true" />}
                </div>
                {project.versions?.length > 1 && (
                  <div className="field">
                    <label htmlFor="vt-version">Versão</label>
                    <select id="vt-version" value={version || ""} onChange={(e) => setVersion(Number(e.target.value))}>
                      {project.versions.map((v) => (
                        <option key={v.number} value={v.number}>
                          {versionLabel(v.number)}
                          {v.number === project.current_version ? " (atual)" : ""}
                          {v.decision === "approved" ? " · aprovada" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {versionInfo && <p className="muted vt-small">{modelLabel(versionInfo.model)}</p>}
                {already && <p className="notice notice-warn">Esta versão já está na vitrine. Edite o modelo pela página Minha vitrine.</p>}
                <div className="field">
                  <label htmlFor="vt-title">Nome comercial</label>
                  <input
                    type="text"
                    id="vt-title"
                    value={title}
                    maxLength={80}
                    required
                    data-autofocus
                    onChange={(e) => {
                      titleTouched.current = true;
                      setTitle(e.target.value);
                    }}
                  />
                </div>
                <div className="field">
                  <label htmlFor="vt-desc">Descrição (opcional)</label>
                  <textarea id="vt-desc" rows={3} maxLength={600} value={description} placeholder="Ex.: Dry-fit, gola V, personalizada com nome e número." onChange={(e) => setDescription(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="vt-cat">Categoria</label>
                  <select id="vt-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
                    <option value="">Sem categoria</option>
                    {state.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <div className="vt-inline">
                    <input type="text" value={newCategory} maxLength={40} placeholder="Nova categoria (ex.: Futebol)" aria-label="Nova categoria" onChange={(e) => setNewCategory(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addCategory();
                        }
                      }}
                    />
                    <button type="button" className="btn btn-small" onClick={addCategory} disabled={!newCategory.trim() || busy === "category"}>
                      <i className="fa-solid fa-plus" aria-hidden="true" /> Criar
                    </button>
                  </div>
                </div>
                <div className="field">
                  <span className="field-label">Imagem de capa</span>
                  <div className="vt-inline">
                    <button type="button" className="btn btn-small" onClick={() => fileRef.current?.click()} disabled={busy === "cover"}>
                      {busy === "cover" ? <span className="spinner" aria-hidden="true" /> : <i className="fa-solid fa-image" aria-hidden="true" />} Enviar outra imagem
                    </button>
                    {cover && (
                      <button type="button" className="btn btn-small btn-ghost" onClick={() => setCover("")}>
                        Usar a imagem do mockup
                      </button>
                    )}
                    <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="visually-hidden" aria-label="Imagem de capa"
                      onChange={(e) => {
                        pickCover(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </div>
                  <span className="field-hint">Sem imagem própria, a vitrine usa a foto do mockup desta versão.</span>
                </div>
                <label className="switch">
                  <input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} />
                  <span className="switch-track" aria-hidden="true" />
                  <span>
                    <strong>{published ? "Visível na vitrine" : "Oculto por enquanto"}</strong>
                    <span className="field-hint">Dá para ocultar e mostrar de novo quando quiser.</span>
                  </span>
                </label>
              </>
            ) : (
              <p className="muted">Escolha um projeto ao lado.</p>
            )}
            {error && (
              <p className="notice notice-error" role="alert">
                {error}
              </p>
            )}
            <p className="muted vt-small">
              <i className="fa-solid fa-link" aria-hidden="true" /> O modelo fica ligado ao projeto original: nada é copiado e tirar da vitrine não apaga o projeto.
            </p>
          </div>
        </div>
      )}
    </Modal>
  );
}

