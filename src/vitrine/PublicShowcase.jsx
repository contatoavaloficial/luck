import { Component, useCallback, useEffect, useMemo, useState } from "react";
import "@fontsource-variable/inter";
import "@fortawesome/fontawesome-free/css/all.min.css";
import "../CSS/app.css";
import "./vitrine.css";
import MockupStage from "../MockupStage.jsx";
import { modelLabel, versionToMockup } from "../orders.js";
import { logoUrl } from "../shop.js";
import {
  cardImage,
  fetchModel,
  fetchPage,
  modelUrl,
  parseShowcasePath,
  readableOn,
  showcaseUrl,
  track,
  vitrineFileUrl,
  whatsappLink,
  whatsappMessage,
} from "./api.js";

/* ------------------------------ navegação sem recarregar ------------------------------ */

/** Texto sem acento e em minúsculas, para a busca ("vôlei" acha "volei"). */
const plain = (text) => String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function usePath() {
  const [path, setPath] = useState(() => parseShowcasePath());
  useEffect(() => {
    const onPop = () => setPath(parseShowcasePath());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const navigate = useCallback((url) => {
    window.history.pushState(null, "", url);
    setPath(parseShowcasePath());
    window.scrollTo(0, 0);
  }, []);
  return [path, navigate];
}

/** Link interno (abre sem recarregar; com Ctrl/meio do mouse abre em outra aba normalmente). */
function InternalLink({ href, navigate, className, children, ...rest }) {
  return (
    <a
      href={href}
      className={className}
      onClick={(event) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        navigate(new URL(href, window.location.origin).pathname);
      }}
      {...rest}
    >
      {children}
    </a>
  );
}

function setMeta(title, description) {
  document.title = title;
  const tag = document.querySelector('meta[name="description"]');
  if (tag && description) tag.setAttribute("content", description);
}

/* ------------------------------ página ------------------------------ */

/** Vitrine pública da gráfica: /vitrine/<endereço> e /vitrine/<endereço>/<modelo>. Sem login. */
export default function PublicShowcase() {
  const [path, navigate] = usePath();
  const [page, setPage] = useState({ status: "loading" });
  // a página rola normalmente (o resto do site trava a rolagem do corpo para o 3D)
  useEffect(() => {
    document.documentElement.classList.add("doc-scroll");
  }, []);
  const [attempt, setAttempt] = useState(0);
  const slug = path?.slug;

  useEffect(() => {
    if (!path?.valid) {
      setPage({ status: "not_found" });
      return undefined;
    }
    let active = true;
    setPage((current) => (current.slug === slug && current.status === "ready" ? current : { status: "loading" }));
    fetchPage(slug)
      .then((data) => {
        if (!active) return;
        if (data?.error) setPage({ status: data.error, name: data.name, slug });
        else setPage({ status: "ready", slug, ...data });
      })
      .catch(() => active && setPage({ status: "offline", slug }));
    return () => {
      active = false;
    };
  }, [slug, path?.valid, attempt]);

  // Uma visita por abertura da vitrine (não conta a cada troca de categoria).
  useEffect(() => {
    if (page.status === "ready" && !page.staff_preview) track(page.slug, null, "page_view");
  }, [page.status, page.slug, page.staff_preview]);

  const shop = page.shop;
  const theme = shop
    ? {
        "--sv-accent": shop.primary_color,
        "--sv-accent-2": shop.secondary_color,
        "--sv-on-accent": readableOn(shop.primary_color),
      }
    : undefined;

  let body;
  if (page.status === "loading") body = <GridSkeleton />;
  else if (page.status === "offline") body = <Problem icon="fa-wifi" title="Não foi possível abrir a vitrine" text="Confira a internet e tente de novo." action={<button type="button" className="sv-btn sv-btn-primary" onClick={() => setAttempt((n) => n + 1)}>Tentar de novo</button>} />;
  else if (page.status === "not_published") body = <Problem icon="fa-store-slash" title={page.name ? `A vitrine da ${page.name} está fechada no momento` : "Vitrine indisponível"} text="Ela pode estar em preparação. Tente de novo mais tarde ou fale direto com a gráfica." />;
  else if (page.status !== "ready") body = <Problem icon="fa-magnifying-glass" title="Vitrine não encontrada" text="Confira o endereço. Ele pode ter mudado ou estar escrito diferente." />;
  else if (path.code) body = <ModelPage key={path.code} page={page} code={path.code} navigate={navigate} />;
  else body = <Catalog page={page} navigate={navigate} />;

  return (
    <div className={`sv sv-theme-${shop?.theme || "escuro"}`} style={theme}>
      {page.staff_preview && (
        <div className="sv-staff" role="status">
          <i className="fa-solid fa-eye" aria-hidden="true" /> Pré-visualização da sua equipe
          {page.published ? " (visitas da equipe não contam nas estatísticas)" : ": a vitrine ainda não está publicada"}.{" "}
          <a href="/#/vitrine">Voltar ao painel</a>
        </div>
      )}
      {body}
      <footer className="sv-footer">
        <a href="/" target="_blank" rel="noreferrer">
          Vitrine criada com <strong>Aval</strong> · Mostrou. Aprovou.
        </a>
      </footer>
    </div>
  );
}

/* ------------------------------ catálogo ------------------------------ */

function ShopHeader({ shop, compact = false, navigate }) {
  const logo = logoUrl(shop.logo);
  const cover = vitrineFileUrl(shop.cover);
  const wa = whatsappLink(shop.whatsapp, `Olá! Vim pela vitrine da ${shop.name}.`);
  const home = showcaseUrl(shop.slug);
  return (
    <header className={`sv-header${compact ? " is-compact" : ""}${cover && !compact ? " has-cover" : ""}`}>
      {cover && !compact && <div className="sv-cover" style={{ backgroundImage: `url(${cover})`, backgroundPosition: `center ${shop.cover_y ?? 50}%` }} aria-hidden="true" />}
      <div className="sv-header-inner">
        <InternalLink href={home} navigate={navigate} className="sv-brand">
          {logo ? <img src={logo} alt={`Logo ${shop.name}`} /> : <span className="sv-initial" aria-hidden="true">{shop.name.slice(0, 1)}</span>}
          <span className="sv-brand-name">{shop.name}</span>
        </InternalLink>
        {wa && (
          <a className="sv-btn sv-btn-ghost sv-header-wa" href={wa} target="_blank" rel="noreferrer" aria-label={`Falar com a ${shop.name} pelo WhatsApp`}>
            <i className="fa-brands fa-whatsapp" aria-hidden="true" /> <span>Falar com a gráfica</span>
          </a>
        )}
      </div>
      {!compact && (shop.description || shop.city || shop.hours || shop.instagram) && (
        <div className="sv-intro">
          {shop.description && <p className="sv-description">{shop.description}</p>}
          <ul className="sv-info">
            {shop.city && <li><i className="fa-solid fa-location-dot" aria-hidden="true" /> {shop.city}</li>}
            {shop.hours && <li><i className="fa-regular fa-clock" aria-hidden="true" /> {shop.hours}</li>}
            {shop.instagram && (
              <li>
                <a href={`https://instagram.com/${shop.instagram}`} target="_blank" rel="noreferrer"><i className="fa-brands fa-instagram" aria-hidden="true" /> @{shop.instagram}</a>
              </li>
            )}
            {shop.facebook && (
              <li>
                <a href={`https://facebook.com/${shop.facebook}`} target="_blank" rel="noreferrer"><i className="fa-brands fa-facebook" aria-hidden="true" /> {shop.facebook}</a>
              </li>
            )}
            {shop.site && (
              <li>
                <a href={shop.site} target="_blank" rel="noreferrer noopener"><i className="fa-solid fa-globe" aria-hidden="true" /> Site</a>
              </li>
            )}
          </ul>
        </div>
      )}
    </header>
  );
}

function Catalog({ page, navigate }) {
  const { shop, categories, items } = page;
  const [filter, setFilter] = useState(() => new URLSearchParams(window.location.search).get("categoria") || "");
  const [query, setQuery] = useState("");
  const active = categories.find((c) => c.slug === filter);
  const visible = useMemo(() => {
    const words = plain(query).split(/\s+/).filter(Boolean);
    return items.filter((i) => {
      if (active && i.category !== active.id) return false;
      if (!words.length) return true;
      const text = plain(`${i.title} ${i.description || ""} ${categories.find((c) => c.id === i.category)?.name || ""}`);
      return words.every((word) => text.includes(word));
    });
  }, [items, active, query, categories]);

  useEffect(() => {
    setMeta(`${shop.name} — Vitrine de uniformes`, shop.description || `Modelos de uniformes da ${shop.name}. Veja em 3D e peça pelo WhatsApp.`);
  }, [shop]);

  function choose(slug) {
    setFilter(slug);
    const url = new URL(window.location.href);
    if (slug) url.searchParams.set("categoria", slug);
    else url.searchParams.delete("categoria");
    window.history.replaceState(null, "", url);
  }

  return (
    <>
      <ShopHeader shop={shop} navigate={navigate} />
      <main className="sv-main">
        {items.length === 0 ? (
          <Problem icon="fa-shirt" title="Novos modelos em breve" text={`A ${shop.name} está preparando a vitrine. Enquanto isso, fale direto pelo WhatsApp.`} inline />
        ) : (
          <>
            <div className="sv-toolbar">
              <p className="sv-count" aria-live="polite">
                {visible.length === 1 ? "1 modelo" : `${visible.length} modelos`}
                {active ? ` em ${active.name}` : ""}
                <span className="sv-count-tip"><i className="fa-solid fa-cube" aria-hidden="true" /> Toque em um modelo para ver em 3D</span>
              </p>
              {items.length > 3 && (
                <label className="sv-search">
                  <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Buscar modelo"
                    aria-label="Buscar modelo pelo nome"
                    enterKeyHint="search"
                  />
                </label>
              )}
            {categories.length > 0 && (
              <nav className="sv-tabs" aria-label="Categorias">
                <button type="button" className={!active ? "is-active" : ""} aria-pressed={!active} onClick={() => choose("")}>
                  Todos os modelos
                </button>
                {categories.map((c) => (
                  <button key={c.id} type="button" className={active?.id === c.id ? "is-active" : ""} aria-pressed={active?.id === c.id} onClick={() => choose(c.slug)}>
                    {c.name}
                  </button>
                ))}
              </nav>
            )}
            </div>
            {visible.length === 0 && (
              <div className="sv-empty-search" role="status">
                <p>Nenhum modelo encontrado{query ? ` para "${query}"` : ""}.</p>
                <button type="button" className="sv-btn sv-btn-ghost" onClick={() => { setQuery(""); choose(""); }}>
                  Ver todos os modelos
                </button>
              </div>
            )}
            <ul className="sv-grid">
              {visible.map((item) => (
                <li key={item.code}>
                  <ModelCard item={item} shop={shop} categories={categories} navigate={navigate} />
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
    </>
  );
}

function ModelCard({ item, shop, categories, navigate }) {
  const [failed, setFailed] = useState(false);
  const img = cardImage(item);
  const category = categories.find((c) => c.id === item.category);
  return (
    <InternalLink href={modelUrl(shop.slug, item.code)} navigate={navigate} className="sv-card" aria-label={`${item.title}: ver em 3D`}>
      <span className="sv-card-img">
        {img && !failed ? <img src={img} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} /> : <i className="fa-solid fa-shirt" aria-hidden="true" />}
        <span className="sv-badge-3d"><i className="fa-solid fa-cube" aria-hidden="true" /> Ver em 3D</span>
      </span>
      <span className="sv-card-body">
        <strong>{item.title}</strong>
        {category && <small className="sv-card-cat">{category.name}</small>}
      </span>
    </InternalLink>
  );
}

/* ------------------------------ página do modelo ------------------------------ */

/** Se o 3D falhar (aparelho sem WebGL, por exemplo), a foto do mockup fica no lugar. */
class ViewerBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.warn("O 3D da vitrine não abriu:", error);
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function ModelPage({ page, code, navigate }) {
  const [state, setState] = useState({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState(false);
  const [viewerTry, setViewerTry] = useState(0);
  const [viewerReady, setViewerReady] = useState(false);
  const shop = page.shop;
  const markReady = useCallback(() => setViewerReady(true), []);

  // A foto do modelo fica na frente até o 3D aparecer (no máximo 15 s, para não esconder um 3D lento).
  useEffect(() => {
    setViewerReady(false);
    const timer = setTimeout(() => setViewerReady(true), 15000);
    return () => clearTimeout(timer);
  }, [code, viewerTry]);

  useEffect(() => {
    let active = true;
    setState({ status: "loading" });
    fetchModel(page.slug, code)
      .then((data) => {
        if (!active) return;
        if (data?.error) setState({ status: data.error });
        else setState({ status: "ready", ...data });
      })
      .catch(() => active && setState({ status: "offline" }));
    return () => {
      active = false;
    };
  }, [page.slug, code, attempt]);

  const item = state.item;
  useEffect(() => {
    if (state.status !== "ready") return;
    setMeta(`${item.title} — ${shop.name}`, item.description || `Veja o modelo ${item.title} em 3D e peça pelo WhatsApp da ${shop.name}.`);
    if (!state.staff_preview) track(page.slug, code, "product_view");
  }, [state.status, item, shop, page.slug, code, state.staff_preview]);

  const stage = useMemo(() => {
    if (state.status !== "ready") return null;
    return versionToMockup({ name: item.title, base: item.base, folder: item.folder, design: item.design, arts: item.arts });
  }, [state.status, item]);

  // Modelo anterior/seguinte e os outros modelos, na ordem da vitrine (só imagens estáticas).
  const index = page.items.findIndex((i) => i.code === code);
  const prev = index > 0 ? page.items[index - 1] : null;
  const next = index >= 0 && index < page.items.length - 1 ? page.items[index + 1] : null;
  const others = page.items.filter((i) => i.code !== code).slice(0, 12);

  const back = (
    <div className="sv-product-nav">
      <InternalLink href={showcaseUrl(shop.slug)} navigate={navigate} className="sv-back">
        <i className="fa-solid fa-arrow-left" aria-hidden="true" /> Todos os modelos
      </InternalLink>
      {(prev || next) && (
        <span className="sv-steps">
          {prev ? (
            <InternalLink href={modelUrl(shop.slug, prev.code)} navigate={navigate} className="sv-step" aria-label={`Modelo anterior: ${prev.title}`}>
              <i className="fa-solid fa-chevron-left" aria-hidden="true" /> <span>Anterior</span>
            </InternalLink>
          ) : <span className="sv-step is-off" aria-hidden="true"><i className="fa-solid fa-chevron-left" /> <span>Anterior</span></span>}
          {next ? (
            <InternalLink href={modelUrl(shop.slug, next.code)} navigate={navigate} className="sv-step" aria-label={`Próximo modelo: ${next.title}`}>
              <span>Próximo</span> <i className="fa-solid fa-chevron-right" aria-hidden="true" />
            </InternalLink>
          ) : <span className="sv-step is-off" aria-hidden="true"><span>Próximo</span> <i className="fa-solid fa-chevron-right" /></span>}
        </span>
      )}
    </div>
  );

  if (state.status === "loading") {
    return (
      <>
        <ShopHeader shop={shop} compact navigate={navigate} />
        <main className="sv-main sv-product">
          {back}
          <div className="sv-product-layout">
            <div className="sv-stage skeleton" />
            <div className="sv-product-info">
              <div className="skeleton sv-skel-line" />
              <div className="skeleton sv-skel-line short" />
            </div>
          </div>
        </main>
      </>
    );
  }
  if (state.status !== "ready") {
    return (
      <>
        <ShopHeader shop={shop} compact navigate={navigate} />
        <main className="sv-main">
          {state.status === "offline" ? (
            <Problem icon="fa-wifi" title="Não foi possível abrir o modelo" text="Confira a internet e tente de novo." inline
              action={<button type="button" className="sv-btn sv-btn-primary" onClick={() => setAttempt((n) => n + 1)}>Tentar de novo</button>} />
          ) : (
            <Problem icon="fa-shirt" title="Este modelo não está mais disponível" text="Ele pode ter saído da vitrine. Veja os outros modelos." inline
              action={<InternalLink href={showcaseUrl(shop.slug)} navigate={navigate} className="sv-btn sv-btn-primary">Ver todos os modelos</InternalLink>} />
          )}
        </main>
      </>
    );
  }

  const url = modelUrl(shop.slug, item.code);
  const details = { shopName: shop.name, title: item.title, code: item.code, url };
  const waInterest = whatsappLink(shop.whatsapp, whatsappMessage("interest", details));
  const waOrder = whatsappLink(shop.whatsapp, whatsappMessage("order", details));
  const category = (state.categories || page.categories).find((c) => c.id === item.category);
  const poster = cardImage(item);
  const fallback = (
    <div className="sv-stage-fallback">
      {poster ? <img src={poster} alt={item.title} /> : <i className="fa-solid fa-shirt" aria-hidden="true" />}
      <p>Não foi possível abrir o 3D agora. Esta é a foto do modelo.</p>
      <button type="button" className="sv-btn sv-btn-ghost" onClick={() => setViewerTry((n) => n + 1)}>
        <i className="fa-solid fa-rotate-right" aria-hidden="true" /> Tentar abrir o 3D de novo
      </button>
    </div>
  );

  async function share() {
    track(page.slug, item.code, "share");
    try {
      if (navigator.share) {
        await navigator.share({ title: `${item.title} — ${shop.name}`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // a pessoa desistiu de compartilhar
    }
  }

  return (
    <>
      <ShopHeader shop={shop} compact navigate={navigate} />
      <main className="sv-main sv-product">
        {back}
        <div className="sv-product-layout">
          <div className="sv-stage" style={poster ? { "--sv-poster": `url("${poster}")` } : undefined}>
            <ViewerBoundary key={viewerTry} fallback={fallback}>
              <MockupStage mockup={stage.mockup} remoteArts={stage.arts} onReady={markReady} />
            </ViewerBoundary>
            {poster && (
              <div className={`sv-stage-poster${viewerReady ? " is-hidden" : ""}`} aria-hidden="true">
                <img src={poster} alt="" />
                <span><i className="fa-solid fa-cube" aria-hidden="true" /> Abrindo em 3D…</span>
              </div>
            )}
          </div>
          <div className="sv-product-info">
            {category && <small className="sv-card-cat">{category.name}</small>}
            <h1>{item.title}</h1>
            {item.description && <p className="sv-product-desc">{item.description}</p>}
            <p className="sv-muted sv-small">
              {modelLabel(stage.mockup.design)} · código {item.code} · {shop.name}
            </p>
            <p className="sv-hint">
              <i className="fa-solid fa-hand-pointer" aria-hidden="true" /> Arraste para girar, use os botões para ver frente, costas e lados.
            </p>
            {waInterest ? (
              <div className="sv-ctas">
                <a className="sv-btn sv-btn-primary sv-btn-lg" href={waInterest} target="_blank" rel="noreferrer" onClick={() => track(page.slug, item.code, "whatsapp_interest")}>
                  <i className="fa-brands fa-whatsapp" aria-hidden="true" /> Quero uma dessa
                </a>
                <a className="sv-btn sv-btn-outline sv-btn-lg" href={waOrder} target="_blank" rel="noreferrer" onClick={() => track(page.slug, item.code, "whatsapp_order")}>
                  <i className="fa-solid fa-clipboard-list" aria-hidden="true" /> Fazer uma encomenda
                </a>
              </div>
            ) : (
              <p className="sv-notice">A gráfica ainda não cadastrou o WhatsApp da vitrine.</p>
            )}
            <p className="sv-muted sv-small">Você conversa direto com a {shop.name}. A mensagem já vai com o nome e o código do modelo.</p>
            <button type="button" className="sv-btn sv-btn-ghost" onClick={share}>
              <i className="fa-solid fa-share-nodes" aria-hidden="true" /> {copied ? "Link copiado" : "Compartilhar este modelo"}
            </button>
          </div>
        </div>
        {others.length > 0 && (
          <section className="sv-others" aria-label="Outros modelos">
            <h2>Outros modelos da {shop.name}</h2>
            <ul>
              {others.map((other) => (
                <li key={other.code}>
                  <OtherModel item={other} shop={shop} navigate={navigate} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </>
  );
}

/** Miniatura estática de outro modelo (sem 3D), embaixo da página do modelo. */
function OtherModel({ item, shop, navigate }) {
  const [failed, setFailed] = useState(false);
  const img = cardImage(item);
  return (
    <InternalLink href={modelUrl(shop.slug, item.code)} navigate={navigate} className="sv-other" aria-label={`${item.title}: ver em 3D`}>
      <span className="sv-card-img">
        {img && !failed ? <img src={img} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} /> : <i className="fa-solid fa-shirt" aria-hidden="true" />}
      </span>
      <span className="sv-other-name">{item.title}</span>
    </InternalLink>
  );
}

/* ------------------------------ estados ------------------------------ */

function GridSkeleton() {
  return (
    <main className="sv-main" aria-busy="true" aria-label="Carregando a vitrine">
      <div className="skeleton sv-skel-head" />
      <ul className="sv-grid">
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <li key={n}>
            <div className="sv-card">
              <span className="sv-card-img skeleton" />
              <span className="sv-card-body">
                <span className="skeleton sv-skel-line" />
              </span>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}

function Problem({ icon, title, text, action, inline = false }) {
  const Tag = inline ? "div" : "main";
  return (
    <Tag className={inline ? "sv-problem is-inline" : "sv-main sv-problem"}>
      <i className={`fa-solid ${icon}`} aria-hidden="true" />
      <h1>{title}</h1>
      <p>{text}</p>
      {action}
    </Tag>
  );
}
