import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PageTopbar from "../PageTopbar.jsx";
import Modal from "../Modal.jsx";
import Toast from "../Toast.jsx";
import { useToast } from "../hooks.js";
import { logoUrl } from "../shop.js";
import PublishDialog from "./PublishDialog.jsx";
import { linkShared, markLinkShared, onboardingHidden, showOnboardingAgain } from "./ShowcaseOnboarding.jsx";
import {
  cardImage,
  contrast,
  deleteCategory,
  errorText,
  formatPhone,
  loadShowcase,
  loadStats,
  modelUrl,
  normalizePhone,
  normalizeSite,
  normalizeHandle,
  notInstalled,
  qrDataUrl,
  readableOn,
  removeItem,
  reorder,
  saveCategory,
  saveShowcase,
  setPublished,
  showcaseUrl,
  slugFree,
  slugify,
  uploadCover,
  validPhone,
  vitrineFileUrl,
} from "./api.js";
import "./vitrine.css";

const TABS = [
  { id: "geral", label: "Visão geral", icon: "fa-chart-simple" },
  { id: "modelos", label: "Modelos", icon: "fa-shirt" },
  { id: "categorias", label: "Categorias", icon: "fa-tags" },
  { id: "identidade", label: "Identidade e contato", icon: "fa-palette" },
];

/** Enquanto digita: minúsculas sem acento, espaço vira hífen (o servidor confere de novo). */
const slugInput = (text) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-{2,}/g, "-")
    .slice(0, 40);

const SUGGESTED_CATEGORIES = ["Futebol", "Vôlei", "Basquete", "Corrida", "Ciclismo", "Eventos", "Empresas"];

/** Página "Minha vitrine" (#/vitrine): configurar, publicar e acompanhar o Showcase. */
export default function ShowcaseAdmin({ shop, sub, go, onLogout, canEdit = true, onNewModel, onOpenProject }) {
  const tab = TABS.some((t) => t.id === sub) ? sub : "geral";
  const [state, setState] = useState({ status: "loading" });
  const [toast, showToast] = useToast();
  const [publishing, setPublishing] = useState(null); // { item? }
  const [removing, setRemoving] = useState(null);

  const refresh = useCallback(() => {
    return loadShowcase()
      .then((data) => setState({ status: "ready", ...data }))
      .catch((problem) => setState({ status: notInstalled(problem) ? "missing" : "error", message: errorText(problem) }));
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);

  const settings = state.settings || null;
  const items = state.items || [];
  const categories = state.categories || [];
  const url = settings ? showcaseUrl(settings.slug) : "";

  async function togglePublished(item) {
    try {
      await setPublished(item.id, !item.is_published);
      showToast(item.is_published ? "Modelo oculto da vitrine." : "Modelo visível na vitrine.", "success");
      refresh();
    } catch (problem) {
      showToast(errorText(problem), "error");
    }
  }

  async function move(item, delta) {
    const ids = items.map((i) => i.id);
    const from = ids.indexOf(item.id);
    const to = from + delta;
    if (to < 0 || to >= ids.length) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    setState((current) => ({ ...current, items: ids.map((id) => current.items.find((i) => i.id === id)) }));
    try {
      await reorder("items", ids);
    } catch (problem) {
      showToast(errorText(problem), "error");
      refresh();
    }
  }

  async function confirmRemove() {
    const item = removing;
    setRemoving(null);
    try {
      await removeItem(item.id);
      showToast(`“${item.title}” saiu da vitrine. O projeto continua salvo.`, "success");
      refresh();
    } catch (problem) {
      showToast(errorText(problem), "error");
    }
  }

  return (
    <div className="app app-orders app-vitrine">
      <PageTopbar current="vitrine" go={go} shop={shop} onLogout={onLogout} />
      <main className="orders-main">
        <div className="orders-wrap vt-wrap">
          <div className="orders-title">
            <div>
              <h1>Minha vitrine</h1>
              <p className="muted">Showcase: o catálogo público da gráfica, com os modelos do editor 3D e contato direto pelo WhatsApp.</p>
            </div>
            {state.status === "ready" && settings && (
              <div className="btn-row">
                <a className="btn" href={url} target="_blank" rel="noreferrer">
                  <i className="fa-solid fa-arrow-up-right-from-square" aria-hidden="true" /> Ver como o cliente
                </a>
                {canEdit && (
                  <button type="button" className="btn btn-primary" onClick={() => setPublishing({})}>
                    <i className="fa-solid fa-plus" aria-hidden="true" /> Adicionar modelo
                  </button>
                )}
              </div>
            )}
          </div>

          {state.status === "loading" && (
            <div className="vt-skeleton" aria-busy="true">
              <div className="skeleton" />
              <div className="skeleton" />
            </div>
          )}
          {state.status === "error" && (
            <div className="notice notice-error" role="alert">
              Não foi possível carregar a vitrine: {state.message}{" "}
              <button type="button" className="btn btn-small" onClick={refresh}>
                Tentar de novo
              </button>
            </div>
          )}
          {state.status === "missing" && (
            <div className="empty-state">
              <i className="fa-solid fa-database" aria-hidden="true" />
              <strong>Falta atualizar o banco de dados</strong>
              <p className="muted">A vitrine precisa da atualização do banco (seção 17 do supabase/setup.sql). Os seus projetos não são afetados.</p>
            </div>
          )}

          {state.status === "ready" && !settings && (
            <SetupCard shop={shop} data={state} canEdit={canEdit} onDone={(msg) => { showToast(msg, "success"); refresh(); }} />
          )}

          {state.status === "ready" && settings && (
            <>
              <div className="segmented vt-tabs" role="tablist" aria-label="Seções da vitrine">
                {TABS.map((t) => (
                  <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "is-active" : ""} onClick={() => go(`#/vitrine/${t.id}`)}>
                    <i className={`fa-solid ${t.icon}`} aria-hidden="true" /> <span>{t.label}</span>
                  </button>
                ))}
              </div>

              {tab === "geral" && (
                <Overview shop={shop} settings={settings} items={items} url={url} canEdit={canEdit} go={go} showToast={showToast} refresh={refresh} onAdd={() => setPublishing({})} />
              )}

              {tab === "modelos" && (
                <ItemsList
                  items={items}
                  categories={categories}
                  settings={settings}
                  canEdit={canEdit}
                  onAdd={() => setPublishing({})}
                  onNewModel={onNewModel}
                  onOpenProject={onOpenProject}
                  onEdit={(item) => setPublishing({ item })}
                  onToggle={togglePublished}
                  onMove={move}
                  onRemove={setRemoving}
                />
              )}

              {tab === "categorias" && <Categories categories={categories} canEdit={canEdit} showToast={showToast} refresh={refresh} />}

              {tab === "identidade" && (
                <Identity shop={shop} data={state} canEdit={canEdit} onSaved={() => { showToast("Vitrine atualizada.", "success"); refresh(); }} />
              )}
            </>
          )}
        </div>
      </main>

      {publishing && (
        <PublishDialog
          shop={shop}
          item={publishing.item}
          onClose={() => setPublishing(null)}
          onSaved={(_, info) => {
            setPublishing(null);
            showToast(publishing.item ? "Modelo atualizado." : info.published ? "Modelo publicado na vitrine." : "Modelo salvo oculto.", "success");
            refresh();
          }}
        />
      )}
      {removing && (
        <Modal
          title="Tirar da vitrine?"
          onClose={() => setRemoving(null)}
          onSubmit={confirmRemove}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setRemoving(null)}>
                Voltar
              </button>
              <button type="submit" className="btn btn-danger">
                <i className="fa-solid fa-store-slash" aria-hidden="true" /> Tirar da vitrine
              </button>
            </>
          }
        >
          <p>
            “{removing.title}” sai da vitrine e o link dele deixa de funcionar. O projeto <strong>{removing.project}</strong> continua salvo no
            editor e nas Aprovações. Para só esconder por um tempo, use “Ocultar”.
          </p>
        </Modal>
      )}
      <Toast toast={toast} />
    </div>
  );
}

/* ------------------------------ primeira configuração ------------------------------ */

function SetupCard({ shop, data, canEdit, onDone }) {
  const [slug, setSlug] = useState(data.suggested_slug?.slice(0, 40) || slugify(shop.name));
  const [phone, setPhone] = useState(formatPhone(data.shop?.whatsapp) || "");
  const [status, setStatus] = useState({ state: "idle" });
  const digits = normalizePhone(phone);
  const okSlug = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(slug) && !slug.includes("--");

  async function submit(event) {
    event.preventDefault();
    if (!okSlug) return setStatus({ state: "error", message: "Endereço inválido. Use de 3 a 40 letras minúsculas, números e hífen." });
    if (phone && !validPhone(digits)) return setStatus({ state: "error", message: "WhatsApp inválido. Use DDD + número." });
    setStatus({ state: "saving" });
    try {
      if (!(await slugFree(slug))) return setStatus({ state: "error", message: "Este endereço já é de outra gráfica. Escolha outro." });
      await saveShowcase({ slug, display_name: shop.name, whatsapp: digits || "", is_published: false });
      onDone("Vitrine criada. Agora adicione os primeiros modelos.");
    } catch (problem) {
      setStatus({ state: "error", message: errorText(problem) });
    }
    return undefined;
  }

  return (
    <section className="vt-setup card">
      <div className="vt-setup-intro">
        <i className="fa-solid fa-store" aria-hidden="true" />
        <div>
          <h2>Crie a vitrine da sua gráfica</h2>
          <p className="muted">
            Um link só seu, com os modelos que você escolher do editor 3D. O cliente abre no celular, gira a camisa e chama no seu WhatsApp
            já dizendo qual modelo quer. Nada fica público até você publicar.
          </p>
          <ol className="vt-steps">
            <li>Escolha o endereço</li>
            <li>Adicione modelos do editor 3D</li>
            <li>Publique e compartilhe o link</li>
          </ol>
        </div>
      </div>
      {canEdit ? (
        <form className="vt-setup-form" onSubmit={submit}>
          <div className="field">
            <label htmlFor="vt-slug">Endereço da vitrine</label>
            <div className="vt-url-input">
              <span>{window.location.host}/vitrine/</span>
              <input type="text" id="vt-slug" value={slug} maxLength={40} onChange={(e) => setSlug(slugInput(e.target.value))} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="vt-phone">WhatsApp comercial (para onde os clientes vão escrever)</label>
            <input type="text" id="vt-phone" inputMode="tel" placeholder="(85) 98158-4808" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <span className="field-hint">Pode preencher depois. É obrigatório só para publicar.</span>
          </div>
          {status.state === "error" && <p className="notice notice-error" role="alert">{status.message}</p>}
          <button type="submit" className="btn btn-primary btn-lg" disabled={status.state === "saving"}>
            {status.state === "saving" ? <span className="spinner" aria-hidden="true" /> : <i className="fa-solid fa-store" aria-hidden="true" />} Criar minha vitrine
          </button>
        </form>
      ) : (
        <p className="notice notice-warn">Peça a quem administra a conta para criar a vitrine.</p>
      )}
    </section>
  );
}

/* ------------------------------ visão geral ------------------------------ */

function Overview({ shop, settings, items, url, canEdit, go, showToast, refresh, onAdd }) {
  // Passos guardados neste navegador (link compartilhado, card do Início escondido): redesenha quando mudam.
  const [, setTick] = useState(0);
  useEffect(() => {
    const onChange = () => setTick((value) => value + 1);
    window.addEventListener("aval:vitrine-passos", onChange);
    return () => window.removeEventListener("aval:vitrine-passos", onChange);
  }, []);
  const [qr, setQr] = useState("");
  const [busy, setBusy] = useState(false);
  const [stats, setStats] = useState({ status: "loading" });
  const visible = items.filter((i) => i.is_published && i.available);

  useEffect(() => {
    let active = true;
    loadStats(30)
      .then((data) => active && setStats({ status: "ready", ...data }))
      .catch(() => active && setStats({ status: "error" }));
    return () => {
      active = false;
    };
  }, []);

  const steps = [
    { done: true, label: "Vitrine criada" },
    { done: items.length > 0, label: "Primeiro modelo adicionado", action: onAdd, cta: "Adicionar" },
    { done: Boolean(settings.whatsapp), label: "WhatsApp comercial configurado", action: () => go("#/vitrine/identidade"), cta: "Configurar" },
    { done: settings.is_published, label: "Vitrine publicada" },
    { done: linkShared(shop?.id), label: "Link copiado ou compartilhado com os clientes" },
  ];

  async function publishToggle() {
    if (!settings.is_published && !settings.whatsapp) {
      showToast("Configure o WhatsApp comercial antes de publicar.", "error");
      go("#/vitrine/identidade");
      return;
    }
    setBusy(true);
    try {
      await saveShowcase({ is_published: !settings.is_published });
      showToast(settings.is_published ? "Vitrine tirada do ar. O link mostra que ela está indisponível." : "Vitrine publicada! Copie o link e compartilhe.", "success");
      refresh();
    } catch (problem) {
      showToast(errorText(problem), "error");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      markLinkShared(shop?.id);
      showToast("Link copiado.", "success");
    } catch {
      showToast("Não foi possível copiar. Selecione o link e copie.", "error");
    }
  }

  async function showQr() {
    try {
      setQr(await qrDataUrl(url));
      markLinkShared(shop?.id);
    } catch {
      showToast("Não foi possível gerar o QR Code.", "error");
    }
  }

  const shareText = `Conheça os modelos da ${settings.display_name}: ${url}`;

  return (
    <div className="vt-overview">
      <section className="card vt-status">
        <div className="vt-status-head">
          <span className={`vt-dot${settings.is_published ? " is-on" : ""}`} aria-hidden="true" />
          <div>
            <strong>{settings.is_published ? "Vitrine no ar" : "Vitrine em rascunho"}</strong>
            <p className="muted">
              {settings.is_published
                ? `${visible.length} ${visible.length === 1 ? "modelo visível" : "modelos visíveis"} para quem abrir o link.`
                : "Só a sua equipe vê. Publique quando estiver pronta."}
            </p>
          </div>
          {canEdit && (
            <button type="button" className={`btn${settings.is_published ? "" : " btn-primary"}`} onClick={publishToggle} disabled={busy}>
              {busy ? <span className="spinner" aria-hidden="true" /> : <i className={`fa-solid ${settings.is_published ? "fa-eye-slash" : "fa-rocket"}`} aria-hidden="true" />}{" "}
              {settings.is_published ? "Tirar do ar" : "Publicar vitrine"}
            </button>
          )}
        </div>
        <div className="vt-link">
          <input type="text" readOnly value={url} aria-label="Link da vitrine" onFocus={(e) => e.target.select()} />
          <button type="button" className="btn" onClick={copy}>
            <i className="fa-solid fa-copy" aria-hidden="true" /> Copiar link
          </button>
          <a className="btn btn-whatsapp" href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer" onClick={() => markLinkShared(shop?.id)}>
            <i className="fa-brands fa-whatsapp" aria-hidden="true" /> Compartilhar
          </a>
          <button type="button" className="btn" onClick={showQr}>
            <i className="fa-solid fa-qrcode" aria-hidden="true" /> QR Code
          </button>
        </div>
        <p className="field-hint">Coloque o link na bio do Instagram, envie nos grupos e imprima o QR Code no balcão ou nos materiais.</p>
      </section>

      <section className="card vt-checklist">
        <h2>Primeiros passos da vitrine</h2>
        <ul>
          {steps.map((step) => (
            <li key={step.label} className={step.done ? "is-done" : ""}>
              <i className={`fa-solid ${step.done ? "fa-circle-check" : "fa-circle"}`} aria-hidden="true" />
              <span>{step.label}</span>
              {!step.done && step.action && canEdit && (
                <button type="button" className="btn btn-small" onClick={step.action}>
                  {step.cta}
                </button>
              )}
            </li>
          ))}
        </ul>
        {onboardingHidden(shop?.id) && (
          <button type="button" className="link-button" onClick={() => showOnboardingAgain(shop?.id)}>
            Mostrar os primeiros passos no Início de novo
          </button>
        )}
      </section>

      <section className="card vt-stats">
        <h2>Últimos 30 dias</h2>
        {stats.status === "loading" && <div className="skeleton vt-stats-skel" />}
        {stats.status === "error" && <p className="muted">As estatísticas não carregaram agora.</p>}
        {stats.status === "ready" &&
          (stats.page_views + stats.product_views + stats.whatsapp_interest + stats.whatsapp_order === 0 ? (
            <p className="muted">
              As estatísticas aparecem depois das primeiras visitas. Visitas da sua própria equipe não contam.
            </p>
          ) : (
            <>
              <dl className="vt-numbers">
                <div><dt>Visitas à vitrine</dt><dd>{stats.page_views}</dd></div>
                <div><dt>Modelos abertos</dt><dd>{stats.product_views}</dd></div>
                <div><dt>“Quero uma dessa”</dt><dd>{stats.whatsapp_interest}</dd></div>
                <div><dt>“Fazer uma encomenda”</dt><dd>{stats.whatsapp_order}</dd></div>
              </dl>
              {stats.top?.length > 0 && (
                <>
                  <h3>Modelos mais vistos</h3>
                  <ol className="vt-top">
                    {stats.top.map((t) => (
                      <li key={t.code}>
                        <span>{t.title}</span>
                        <small className="muted">{t.views} {t.views === 1 ? "visualização" : "visualizações"} · {t.clicks} {t.clicks === 1 ? "clique" : "cliques"} no WhatsApp</small>
                      </li>
                    ))}
                  </ol>
                </>
              )}
              <p className="field-hint">Contamos aberturas, não pessoas: a mesma pessoa abrindo duas vezes conta duas.</p>
            </>
          ))}
      </section>

      {qr && (
        <Modal title="QR Code da vitrine" onClose={() => setQr("")}>
          <div className="vt-qr">
            <img src={qr} alt={`QR Code para ${url}`} />
            <p className="muted">{url}</p>
            <a className="btn btn-primary" href={qr} download={`vitrine-${settings.slug}-qrcode.png`}>
              <i className="fa-solid fa-download" aria-hidden="true" /> Baixar imagem
            </a>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ------------------------------ modelos ------------------------------ */

function ItemsList({ items, categories, settings, canEdit, onAdd, onNewModel, onOpenProject, onEdit, onToggle, onMove, onRemove }) {
  const catName = (id) => categories.find((c) => c.id === id)?.name || "Sem categoria";
  if (!items.length) {
    return (
      <div className="empty-state vt-empty">
        <i className="fa-solid fa-store" aria-hidden="true" />
        <strong>Seu Showcase ainda está vazio.</strong>
        <p className="muted">
          Crie um modelo do zero para a vitrine ou use um projeto que você já tem. Não precisa de aprovação de cliente.
        </p>
        {canEdit && (
          <div className="vt-empty-actions">
            {onNewModel && (
              <button type="button" className="btn btn-primary btn-lg" onClick={onNewModel}>
                <i className="fa-solid fa-wand-magic-sparkles" aria-hidden="true" /> Criar modelo novo
              </button>
            )}
            <button type="button" className={`btn btn-lg${onNewModel ? "" : " btn-primary"}`} onClick={onAdd}>
              <i className="fa-solid fa-plus" aria-hidden="true" /> Adicionar meu primeiro modelo
            </button>
          </div>
        )}
      </div>
    );
  }
  return (
    <>
    {canEdit && (
      <div className="vt-items-head">
        <p className="muted">
          Modelos criados para a vitrine não precisam de aprovação e não contam no limite de projetos ativos do plano.
        </p>
        <div className="vt-empty-actions">
          {onNewModel && (
            <button type="button" className="btn btn-primary" onClick={onNewModel}>
              <i className="fa-solid fa-wand-magic-sparkles" aria-hidden="true" /> Criar modelo novo
            </button>
          )}
          <button type="button" className="btn" onClick={onAdd}>
            <i className="fa-solid fa-plus" aria-hidden="true" /> Usar um projeto existente
          </button>
        </div>
      </div>
    )}
    <ul className="vt-items">
      {items.map((item, index) => {
        const img = cardImage(item);
        return (
          <li key={item.id} className={`vt-item${item.is_published && item.available ? "" : " is-muted"}`}>
            <span className="vt-item-thumb">{img ? <img src={img} alt="" loading="lazy" /> : <i className="fa-solid fa-shirt" aria-hidden="true" />}</span>
            <div className="vt-item-body">
              <strong>{item.title}</strong>
              <small className="muted">
                {catName(item.category)} · projeto “{item.project}” · versão {String(item.version).padStart(2, "0")}
                {item.current_version > item.version ? " (há versão mais nova)" : ""}
              </small>
              <span className="vt-badges">
                {!item.available ? (
                  <span className="chip vt-chip-warn">Indisponível: projeto cancelado</span>
                ) : item.is_published ? (
                  <span className="chip vt-chip-on">Visível</span>
                ) : (
                  <span className="chip">Oculto</span>
                )}
              </span>
            </div>
            <div className="vt-item-actions">
              <a className="icon-btn" href={modelUrl(settings.slug, item.code)} target="_blank" rel="noreferrer" title="Ver como o cliente" aria-label={`Ver ${item.title} como o cliente`}>
                <i className="fa-solid fa-eye" aria-hidden="true" />
              </a>
              {canEdit && (
                <>
                  <button type="button" className="icon-btn" title="Subir" aria-label="Subir" disabled={index === 0} onClick={() => onMove(item, -1)}>
                    <i className="fa-solid fa-arrow-up" aria-hidden="true" />
                  </button>
                  <button type="button" className="icon-btn" title="Descer" aria-label="Descer" disabled={index === items.length - 1} onClick={() => onMove(item, 1)}>
                    <i className="fa-solid fa-arrow-down" aria-hidden="true" />
                  </button>
                  {onOpenProject && item.available && (
                    <button type="button" className="icon-btn" title="Abrir no editor 3D" aria-label={`Abrir ${item.title} no editor 3D`} onClick={() => onOpenProject(item.order_id)}>
                      <i className="fa-solid fa-shirt" aria-hidden="true" />
                    </button>
                  )}
                  <button type="button" className="icon-btn" title="Editar" aria-label={`Editar ${item.title}`} onClick={() => onEdit(item)}>
                    <i className="fa-solid fa-pen" aria-hidden="true" />
                  </button>
                  <button type="button" className="btn btn-small" onClick={() => onToggle(item)} disabled={!item.available}>
                    {item.is_published ? "Ocultar" : "Mostrar"}
                  </button>
                  <button type="button" className="icon-btn icon-btn-danger" title="Tirar da vitrine" aria-label={`Tirar ${item.title} da vitrine`} onClick={() => onRemove(item)}>
                    <i className="fa-solid fa-trash" aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          </li>
        );
      })}
    </ul>
    </>
  );
}

/* ------------------------------ categorias ------------------------------ */

function Categories({ categories, canEdit, showToast, refresh }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null);
  const existing = new Set(categories.map((c) => slugify(c.name)));
  const suggestions = SUGGESTED_CATEGORIES.filter((s) => !existing.has(slugify(s)));

  async function add(value) {
    const text = (value ?? name).trim();
    if (!text) return;
    setBusy(true);
    try {
      await saveCategory(null, text);
      setName("");
      refresh();
    } catch (problem) {
      showToast(errorText(problem), "error");
    } finally {
      setBusy(false);
    }
  }

  async function run(fn, msg) {
    try {
      await fn();
      if (msg) showToast(msg, "success");
      refresh();
    } catch (problem) {
      showToast(errorText(problem), "error");
    }
  }

  async function moveCat(index, delta) {
    const ids = categories.map((c) => c.id);
    const to = index + delta;
    if (to < 0 || to >= ids.length) return;
    ids.splice(to, 0, ids.splice(index, 1)[0]);
    run(() => reorder("categories", ids));
  }

  return (
    <div className="vt-categories">
      <p className="muted">As categorias viram as abas da vitrine. Só aparecem para o cliente as que têm modelo visível.</p>
      {canEdit && (
        <form
          className="vt-inline"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <input type="text" value={name} maxLength={40} placeholder="Nova categoria" aria-label="Nova categoria" onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
            <i className="fa-solid fa-plus" aria-hidden="true" /> Criar
          </button>
        </form>
      )}
      {canEdit && suggestions.length > 0 && (
        <div className="vt-suggest">
          <span className="muted">Sugestões:</span>
          {suggestions.map((s) => (
            <button key={s} type="button" className="chip" onClick={() => add(s)} disabled={busy}>
              + {s}
            </button>
          ))}
        </div>
      )}
      {categories.length === 0 ? (
        <p className="muted">Nenhuma categoria ainda. Sem categorias, a vitrine mostra todos os modelos juntos.</p>
      ) : (
        <ul className="vt-cat-list">
          {categories.map((c, index) => (
            <li key={c.id} className={c.is_active ? "" : "is-muted"}>
              {editing?.id === c.id ? (
                <form
                  className="vt-inline"
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(() => saveCategory(c.id, editing.name, c.is_active), "Categoria renomeada.");
                    setEditing(null);
                  }}
                >
                  <input type="text" value={editing.name} maxLength={40} aria-label="Nome da categoria" autoFocus onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
                  <button type="submit" className="btn btn-small btn-primary">Salvar</button>
                  <button type="button" className="btn btn-small" onClick={() => setEditing(null)}>Cancelar</button>
                </form>
              ) : (
                <>
                  <span>
                    <strong>{c.name}</strong> <small className="muted">{c.items} {c.items === 1 ? "modelo" : "modelos"}{c.is_active ? "" : " · escondida"}</small>
                  </span>
                  {canEdit && (
                    <span className="vt-item-actions">
                      <button type="button" className="icon-btn" aria-label="Subir" disabled={index === 0} onClick={() => moveCat(index, -1)}><i className="fa-solid fa-arrow-up" aria-hidden="true" /></button>
                      <button type="button" className="icon-btn" aria-label="Descer" disabled={index === categories.length - 1} onClick={() => moveCat(index, 1)}><i className="fa-solid fa-arrow-down" aria-hidden="true" /></button>
                      <button type="button" className="icon-btn" aria-label={`Renomear ${c.name}`} onClick={() => setEditing({ id: c.id, name: c.name })}><i className="fa-solid fa-pen" aria-hidden="true" /></button>
                      <button type="button" className="btn btn-small" onClick={() => run(() => saveCategory(c.id, c.name, !c.is_active))}>{c.is_active ? "Esconder" : "Mostrar"}</button>
                      <button type="button" className="icon-btn icon-btn-danger" aria-label={`Apagar ${c.name}`} onClick={() => run(() => deleteCategory(c.id), "Categoria apagada. Os modelos dela continuam na vitrine.")}><i className="fa-solid fa-trash" aria-hidden="true" /></button>
                    </span>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ------------------------------ identidade e contato ------------------------------ */

function Identity({ shop, data, canEdit, onSaved }) {
  const s = data.settings;
  const [form, setForm] = useState(() => ({
    slug: s.slug,
    display_name: s.display_name,
    description: s.description,
    primary_color: s.primary_color,
    secondary_color: s.secondary_color,
    theme: s.theme,
    whatsapp: formatPhone(s.whatsapp),
    instagram: s.instagram,
    facebook: s.facebook,
    site: s.site,
    city: s.city,
    hours: s.hours,
    cover: s.cover || "",
    cover_y: s.cover_y ?? 50,
  }));
  const [status, setStatus] = useState({ state: "idle" });
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const digits = normalizePhone(form.whatsapp);
  const phoneOk = !form.whatsapp || validPhone(digits);
  const bg = form.theme === "claro" ? "#f6f7f6" : "#0b0f0d";
  const lowContrast = contrast(form.primary_color, bg) < 2.2;
  const logo = logoUrl(data.shop?.logo);
  const coverSrc = form.cover ? vitrineFileUrl(`${shop.id}/${form.cover}`) : "";
  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify({ ...form, ...s, whatsapp: formatPhone(s.whatsapp), cover: s.cover || "", cover_y: s.cover_y ?? 50 }), [form, s]);

  async function pickCover(file) {
    if (!file) return;
    setUploading(true);
    try {
      const name = await uploadCover(shop.id, file, 1800);
      setForm((f) => ({ ...f, cover: name, cover_y: 50 }));
    } catch (problem) {
      setStatus({ state: "error", message: problem.message });
    } finally {
      setUploading(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (!phoneOk) return setStatus({ state: "error", message: "WhatsApp inválido. Use DDD + número, por exemplo (85) 98158-4808." });
    const site = normalizeSite(form.site);
    if (site && !/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]{2,5})?([/?#][^\s<>"']*)?$/i.test(site)) return setStatus({ state: "error", message: "Confira o endereço do site (ex.: www.suagrafica.com.br)." });
    setStatus({ state: "saving" });
    try {
      if (form.slug !== s.slug && !(await slugFree(form.slug))) {
        return setStatus({ state: "error", message: "Este endereço já é de outra gráfica. Escolha outro." });
      }
      const instagram = normalizeHandle(form.instagram, "instagram");
      const facebook = normalizeHandle(form.facebook, "facebook");
      await saveShowcase({ ...form, site, instagram, facebook, whatsapp: digits });
      setForm((f) => ({ ...f, instagram, facebook }));
      setForm((f) => ({ ...f, site }));
      setStatus({ state: "idle" });
      onSaved();
    } catch (problem) {
      setStatus({ state: "error", message: errorText(problem) });
    }
    return undefined;
  }

  return (
    <form className="vt-identity" onSubmit={submit}>
      <div className="vt-identity-form">
        <fieldset disabled={!canEdit}>
          <h2>Identidade</h2>
          <div className="field">
            <label htmlFor="vt-name">Nome na vitrine</label>
            <input type="text" id="vt-name" value={form.display_name} maxLength={80} onChange={set("display_name")} required />
          </div>
          <div className="field">
            <label htmlFor="vt-description">Descrição</label>
            <textarea id="vt-description" rows={3} maxLength={600} value={form.description} placeholder="Ex.: Uniformes esportivos personalizados em Fortaleza. Entrega para todo o Ceará." onChange={set("description")} />
          </div>
          <div className="field">
            <span className="field-label">Logotipo</span>
            <p className="field-hint">
              {logo ? "A vitrine usa o logo da gráfica." : "Sem logo: a vitrine mostra o nome."} Para trocar, vá em Configurações › Gráfica.
            </p>
          </div>
          <div className="field">
            <span className="field-label">Imagem de capa (opcional)</span>
            <div className="vt-inline">
              <button type="button" className="btn btn-small" onClick={() => fileRef.current?.click()} disabled={uploading}>
                {uploading ? <span className="spinner" aria-hidden="true" /> : <i className="fa-solid fa-image" aria-hidden="true" />} {form.cover ? "Trocar capa" : "Enviar capa"}
              </button>
              {form.cover && (
                <button type="button" className="btn btn-small btn-ghost" onClick={() => setForm((f) => ({ ...f, cover: "" }))}>
                  Tirar capa
                </button>
              )}
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="visually-hidden" aria-label="Imagem de capa"
                onChange={(e) => {
                  pickCover(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>
            {coverSrc && (
              <CoverPositioner src={coverSrc} value={form.cover_y} disabled={!canEdit} onChange={(y) => setForm((f) => ({ ...f, cover_y: y }))} />
            )}
            <span className="field-hint">Foto horizontal da loja, do time ou da produção. É a imagem que aparece quando o link é compartilhado.</span>
          </div>
          <div className="vt-colors">
            <div className="field">
              <label htmlFor="vt-c1">Cor principal</label>
              <input id="vt-c1" type="color" value={form.primary_color} onChange={set("primary_color")} />
            </div>
            <div className="field">
              <label htmlFor="vt-c2">Cor de apoio</label>
              <input id="vt-c2" type="color" value={form.secondary_color} onChange={set("secondary_color")} />
            </div>
            <div className="field">
              <span className="field-label">Fundo</span>
              <div className="segmented" role="radiogroup" aria-label="Fundo da vitrine">
                {[["escuro", "Escuro"], ["claro", "Claro"]].map(([id, label]) => (
                  <button key={id} type="button" role="radio" aria-checked={form.theme === id} className={form.theme === id ? "is-active" : ""} onClick={() => setForm((f) => ({ ...f, theme: id }))}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {lowContrast && (
            <p className="notice notice-warn">Essa cor quase some no fundo {form.theme}. Na vitrine ela vai aparecer só nos botões, com o texto ajustado para ficar legível.</p>
          )}

          <h2>Contato</h2>
          <div className="field">
            <label htmlFor="vt-wa">WhatsApp comercial</label>
            <input type="text" id="vt-wa" inputMode="tel" value={form.whatsapp} placeholder="(85) 98158-4808" onChange={set("whatsapp")} aria-invalid={!phoneOk} />
            <span className="field-hint">{phoneOk ? "Os botões “Quero uma dessa” e “Fazer uma encomenda” abrem este número." : "Confira o número: DDD + celular."}</span>
          </div>
          <div className="vt-colors">
            <div className="field">
              <label htmlFor="vt-ig">Instagram</label>
              <div className="vt-handle">
                <span aria-hidden="true">@</span>
                <input type="text" id="vt-ig" value={form.instagram} maxLength={80} placeholder="suagrafica" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                  onChange={set("instagram")} onBlur={() => setForm((f) => ({ ...f, instagram: normalizeHandle(f.instagram, "instagram") }))} />
              </div>
            </div>
            <div className="field">
              <label htmlFor="vt-fb">Facebook</label>
              <input type="text" id="vt-fb" value={form.facebook} maxLength={80} placeholder="suagrafica" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                onChange={set("facebook")} onBlur={() => setForm((f) => ({ ...f, facebook: normalizeHandle(f.facebook, "facebook") }))} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="vt-site">Site</label>
            <input type="text" id="vt-site" value={form.site} maxLength={200} placeholder="www.suagrafica.com.br" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              onChange={set("site")} onBlur={() => setForm((f) => ({ ...f, site: normalizeSite(f.site) }))} />
          </div>
          <div className="vt-colors">
            <div className="field">
              <label htmlFor="vt-city">Cidade</label>
              <input type="text" id="vt-city" value={form.city} maxLength={80} placeholder="Fortaleza - CE" onChange={set("city")} />
            </div>
            <div className="field">
              <label htmlFor="vt-hours">Horário de atendimento</label>
              <input type="text" id="vt-hours" value={form.hours} maxLength={120} placeholder="Seg a sex, 8h às 18h" onChange={set("hours")} />
            </div>
          </div>

          <h2>Endereço</h2>
          <div className="field">
            <label htmlFor="vt-slug2">Link da vitrine</label>
            <div className="vt-url-input">
              <span>{window.location.host}/vitrine/</span>
              <input type="text" id="vt-slug2" value={form.slug} maxLength={40} onChange={(e) => setForm((f) => ({ ...f, slug: slugInput(e.target.value) }))} />
            </div>
            {form.slug !== s.slug && <span className="field-hint">Atenção: o link antigo deixa de funcionar (QR Codes impressos também).</span>}
          </div>
        </fieldset>
        {status.state === "error" && <p className="notice notice-error" role="alert">{status.message}</p>}
        {canEdit && (
          <div className="vt-save-bar">
            <button type="submit" className="btn btn-primary" disabled={status.state === "saving" || !dirty}>
              {status.state === "saving" ? <span className="spinner" aria-hidden="true" /> : <i className="fa-solid fa-check" aria-hidden="true" />} Salvar alterações
            </button>
          </div>
        )}
      </div>

      <aside className="vt-identity-preview" aria-label="Prévia">
        <span className="field-label">Prévia do topo da vitrine</span>
        <div className={`vt-mini sv-theme-${form.theme}`} style={{ "--sv-accent": form.primary_color, "--sv-accent-2": form.secondary_color, "--sv-on-accent": readableOn(form.primary_color) }}>
          <div className="vt-mini-cover" style={coverSrc ? { backgroundImage: `url(${coverSrc})`, backgroundPosition: `center ${form.cover_y}%` } : undefined} />
          <div className="vt-mini-head">
            {logo ? <img src={logo} alt="" /> : <span className="vt-mini-initial">{(form.display_name || "?").slice(0, 1)}</span>}
            <strong>{form.display_name}</strong>
          </div>
          <p>{form.description || "A descrição aparece aqui."}</p>
          <span className="vt-mini-btn">Quero uma dessa</span>
        </div>
      </aside>
    </form>
  );
}

/** Capa: arraste a foto para cima ou para baixo (ou use a barra) para escolher o que aparece. */
function CoverPositioner({ src, value, disabled, onChange }) {
  const boxRef = useRef(null);
  const drag = useRef(null);
  function onPointerDown(event) {
    if (disabled) return;
    drag.current = { y: event.clientY, start: value };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function onPointerMove(event) {
    if (!drag.current) return;
    const height = boxRef.current?.clientHeight || 100;
    // arrastar a foto para baixo mostra a parte de cima dela (posição menor)
    const next = drag.current.start - ((event.clientY - drag.current.y) / height) * 100;
    onChange(Math.round(Math.min(100, Math.max(0, next))));
  }
  const stop = () => {
    drag.current = null;
  };
  return (
    <div className="vt-cover-pos">
      <div
        ref={boxRef}
        className={`vt-cover-frame${disabled ? "" : " is-draggable"}`}
        style={{ backgroundImage: `url(${src})`, backgroundPosition: `center ${value}%` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={stop}
        onPointerCancel={stop}
        role="img"
        aria-label="Prévia da capa"
      >
        {!disabled && (
          <span className="vt-cover-tip">
            <i className="fa-solid fa-up-down" aria-hidden="true" /> Arraste para posicionar
          </span>
        )}
      </div>
      <label className="vt-cover-range">
        <span>Mostrar mais de cima</span>
        <input type="range" min="0" max="100" value={value} disabled={disabled} aria-label="Posição da capa (de cima para baixo)"
          onChange={(event) => onChange(Number(event.target.value))} />
        <span>de baixo</span>
      </label>
    </div>
  );
}
