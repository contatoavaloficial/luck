// CRM dos sócios da Aval (#/crm). Só abre para os e-mails de public.platform_admins:
// o servidor confere em cada chamada, esta tela só mostra o que ele devolve.

import { useCallback, useEffect, useMemo, useState } from "react";
import BrandMark from "../Brand.jsx";
import PageScroll from "../PageScroll.jsx";
import { callRpc, hasSession } from "../auth.js";
import {
  STAGE,
  STAGES,
  ago,
  describe,
  eventName,
  fmtDate,
  fmtDateTime,
  insights,
  pathLabel,
  pct,
  plain,
  scoreLevel,
  whatsappLink,
} from "./crmData.js";
import "./crm.css";

const TABS = [
  { id: "visao", label: "Visão geral", icon: "fa-chart-line" },
  { id: "pipeline", label: "Pipeline", icon: "fa-table-columns" },
  { id: "contatos", label: "Contatos", icon: "fa-address-book" },
];
const PERIODS = [7, 14, 30, 90];

function StageBadge({ id, manual }) {
  const stage = STAGE[id] || { label: id, color: "#555" };
  return (
    <span className="crm-stage" style={{ "--stage": stage.color }} title={stage.hint}>
      {stage.short || stage.label}
      {manual && <i className="fa-solid fa-hand" aria-label="etapa escolhida à mão" />}
    </span>
  );
}

function Score({ value }) {
  const level = scoreLevel(value || 0);
  return (
    <span className={`crm-score crm-score-${level.id}`} title={`Pontuação ${value} (${level.label})`}>
      {value ?? 0}
    </span>
  );
}

function WhatsButton({ contact, small }) {
  const link = whatsappLink(contact);
  if (!link) return null;
  return (
    <a className={`btn btn-whatsapp${small ? " btn-small" : ""}`} href={link} target="_blank" rel="noreferrer" data-track="CRM WhatsApp" onClick={(e) => e.stopPropagation()}>
      <i className="fa-brands fa-whatsapp" aria-hidden="true" />
      {!small && " WhatsApp"}
    </a>
  );
}

/* ------------------------------- Visão geral ------------------------------- */

function Funnel({ f }) {
  const steps = [
    { label: "Visitantes no site", value: f.visitors },
    { label: "Viram a página do teste", value: f.saw_trial },
    { label: "Deixaram contato (leads)", value: f.leads },
    { label: "Pediram o teste", value: f.trials },
    { label: "Entraram com o código", value: f.entered },
    { label: "Usaram o editor", value: f.used },
    { label: "Viram planos/pagamento", value: f.checkout },
    { label: "Tentaram pagar", value: f.tried_pay },
    { label: "Pagaram", value: f.paid },
  ];
  const max = Math.max(1, ...steps.map((s) => s.value));
  return (
    <ol className="crm-funnel">
      {steps.map((step, i) => (
        <li key={step.label}>
          <span className="crm-funnel-label">{step.label}</span>
          <span className="crm-funnel-bar">
            <span style={{ width: `${Math.max(2, (step.value / max) * 100)}%` }} />
          </span>
          <strong>{step.value}</strong>
          <span className="crm-funnel-rate">{i === 0 ? "" : pct(step.value, steps[i - 1].value)}</span>
        </li>
      ))}
    </ol>
  );
}

function Daily({ days }) {
  const max = Math.max(1, ...days.map((d) => Math.max(d.visitors, d.leads)));
  return (
    <div className="crm-daily" role="img" aria-label="Visitantes e leads por dia">
      {days.map((d) => (
        <div key={d.day} className="crm-daily-col" title={`${fmtDate(d.day + "T12:00:00")}: ${d.visitors} visitantes, ${d.leads} leads`}>
          <span className="crm-daily-v" style={{ height: `${(d.visitors / max) * 100}%` }} />
          <span className="crm-daily-l" style={{ height: `${(d.leads / max) * 100}%` }} />
        </div>
      ))}
    </div>
  );
}

function Table({ head, rows, empty = "Nada no período." }) {
  if (!rows.length) return <p className="muted">{empty}</p>;
  return (
    <div className="crm-table-wrap">
      <table className="crm-table">
        <thead>
          <tr>{head.map((h) => <th key={h}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Overview({ overview, contacts, open }) {
  const f = overview.funnel;
  const notes = insights(overview, contacts);
  const hot = contacts
    .filter((c) => !c.internal && !["cliente", "perdido", "cancelou"].includes(c.stage))
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);
  return (
    <div className="crm-grid">
      <section className="crm-card crm-span-2">
        <div className="crm-kpis">
          <div><span>Visitantes</span><strong>{f.visitors}</strong></div>
          <div><span>Leads</span><strong>{f.leads}</strong></div>
          <div><span>Entraram</span><strong>{f.entered}</strong><em>{pct(f.entered, f.leads)} dos leads</em></div>
          <div><span>Usaram</span><strong>{f.used}</strong><em>{pct(f.used, f.entered)} de quem entrou</em></div>
          <div><span>Tentaram pagar</span><strong>{f.tried_pay}</strong></div>
          <div className="is-money"><span>Pagaram</span><strong>{f.paid}</strong><em>{pct(f.paid, f.leads)} dos leads</em></div>
        </div>
      </section>

      <section className="crm-card">
        <h2><i className="fa-solid fa-filter" aria-hidden="true" /> Funil</h2>
        <Funnel f={f} />
        <p className="muted">A % ao lado é quanto passou da etapa anterior. Visitas contam a partir da instalação do rastreamento.</p>
      </section>

      <section className="crm-card">
        <h2><i className="fa-solid fa-lightbulb" aria-hidden="true" /> O que o funil está dizendo</h2>
        <ul className="crm-insights">
          {notes.map((n, i) => (
            <li key={i} className={`is-${n.level}`}>{n.text}</li>
          ))}
        </ul>
        {hot.length > 0 && (
          <>
            <h3>Chamar primeiro</h3>
            <ul className="crm-hot">
              {hot.map((c) => (
                <li key={c.key}>
                  <button type="button" className="crm-link" onClick={() => open(c.key)} data-track="CRM abrir contato">
                    <Score value={c.score} /> <span>{c.name || c.email}</span> <StageBadge id={c.stage} />
                  </button>
                  <WhatsButton contact={c} small />
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="crm-card crm-span-2">
        <h2><i className="fa-solid fa-chart-column" aria-hidden="true" /> Dia a dia <span className="crm-legend"><i className="v" /> visitantes <i className="l" /> leads</span></h2>
        <Daily days={overview.daily || []} />
      </section>

      <section className="crm-card">
        <h2><i className="fa-solid fa-bullhorn" aria-hidden="true" /> Origem das visitas</h2>
        <Table
          head={["Origem", "Visitantes", "Viraram lead", "Clique de anúncio Meta"]}
          rows={(overview.sources || []).map((s) => [s.source, s.visitors, `${s.leads} (${pct(s.leads, s.visitors)})`, s.from_meta_click])}
        />
        <h3>Leads por origem</h3>
        <Table
          head={["Origem", "Leads", "Entraram", "Pagaram", "Pontuação média"]}
          rows={(overview.lead_sources || []).map((s) => [s.source, s.leads, s.entered, s.paid, s.avg_score])}
        />
      </section>

      <section className="crm-card">
        <h2><i className="fa-solid fa-rectangle-ad" aria-hidden="true" /> Campanhas e anúncios</h2>
        <Table
          head={["Campanha", "Anúncio", "Visitantes", "Leads"]}
          rows={(overview.campaigns || []).map((c) => [c.campaign, c.ad || "—", c.visitors, c.leads])}
          empty="Nenhuma visita com UTM no período. Coloque utm_source, utm_campaign e utm_content nos links dos anúncios."
        />
        <h3>Aparelhos</h3>
        <p className="crm-devices">
          {Object.entries(overview.devices || {}).map(([d, n]) => (
            <span key={d}><i className={`fa-solid ${d === "mobile" ? "fa-mobile-screen" : d === "tablet" ? "fa-tablet-screen-button" : "fa-desktop"}`} aria-hidden="true" /> {d === "mobile" ? "celular" : d === "desktop" ? "computador" : d} {n}</span>
          ))}
        </p>
      </section>

      <section className="crm-card">
        <h2><i className="fa-solid fa-window-maximize" aria-hidden="true" /> Telas mais vistas</h2>
        <Table head={["Tela", "Visitantes", "Vezes"]} rows={(overview.pages || []).map((p) => [pathLabel(p.path), p.visitors, p.views])} />
      </section>

      <section className="crm-card">
        <h2><i className="fa-solid fa-arrow-pointer" aria-hidden="true" /> Onde clicam</h2>
        <Table head={["Botão", "Tela", "Cliques", "Pessoas"]} rows={(overview.clicks || []).map((c) => [c.label, pathLabel(c.path), c.clicks, c.visitors])} />
      </section>

      <section className="crm-card">
        <h2><i className="fa-solid fa-bolt" aria-hidden="true" /> Ações na plataforma</h2>
        <Table head={["Ação", "Vezes", "Pessoas"]} rows={(overview.actions || []).map((a) => [eventName(a.name), a.times, a.visitors])} />
      </section>

      <section className="crm-card">
        <h2><i className="fa-solid fa-triangle-exclamation" aria-hidden="true" /> Erros que os usuários viram</h2>
        <Table
          head={["Onde", "Detalhe", "Vezes", "Pessoas", "Último"]}
          rows={(overview.errors || []).map((e) => [eventName(e.name), e.detail || "—", e.times, e.visitors, fmtDateTime(e.last_at)])}
          empty="Nenhum erro no período."
        />
      </section>
    </div>
  );
}

/* --------------------------------- Pipeline -------------------------------- */

function ContactCard({ contact, open }) {
  return (
    <article className="crm-kcard" onClick={() => open(contact.key)} role="button" tabIndex={0} data-track="CRM abrir contato"
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && open(contact.key)}>
      <header>
        <strong>{contact.name || contact.email}</strong>
        <Score value={contact.score} />
      </header>
      {contact.shop_name && <span className="muted">{contact.shop_name}</span>}
      <span className="muted">{contact.source || "origem desconhecida"} · {ago(contact.last_seen || contact.signed_up)}</span>
      <footer>
        {contact.stage !== contact.stage_auto && <StageBadge id={contact.stage_auto} />}
        {(contact.tags || []).map((t) => <span key={t} className="crm-tag">{t}</span>)}
        <WhatsButton contact={contact} small />
      </footer>
    </article>
  );
}

function Pipeline({ contacts, open }) {
  const columns = STAGES.filter((s) => s.id !== "interno");
  return (
    <div className="crm-board">
      {columns.map((stage) => {
        const list = contacts.filter((c) => c.stage === stage.id && !c.internal);
        return (
          <section key={stage.id} className="crm-column" style={{ "--stage": stage.color }}>
            <h2 title={stage.hint}>{stage.label} <span>{list.length}</span></h2>
            {list.map((c) => <ContactCard key={c.key} contact={c} open={open} />)}
            {!list.length && <p className="muted crm-empty">—</p>}
          </section>
        );
      })}
    </div>
  );
}

/* --------------------------------- Contatos -------------------------------- */

function Contacts({ contacts, open }) {
  const [search, setSearch] = useState("");
  const [stage, setStage] = useState("all");
  const [internal, setInternal] = useState(false);
  const visible = useMemo(() => {
    const q = plain(search);
    return contacts.filter((c) =>
      (internal || !c.internal)
      && (stage === "all" || c.stage === stage)
      && (!q || plain([c.name, c.email, c.shop_name, c.whatsapp, c.source, c.campaign, ...(c.tags || [])].join(" ")).includes(q)));
  }, [contacts, search, stage, internal]);
  return (
    <section className="crm-card">
      <div className="crm-filters" data-track-ignore>
        <input type="search" placeholder="Buscar nome, e-mail, gráfica, WhatsApp, origem, etiqueta" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Buscar contato" />
        <select value={stage} onChange={(e) => setStage(e.target.value)} aria-label="Etapa">
          <option value="all">Todas as etapas</option>
          {STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        <label className="crm-check"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Mostrar internos</label>
        <span className="muted">{visible.length} contatos</span>
      </div>
      <div className="crm-table-wrap">
        <table className="crm-table crm-contacts">
          <thead>
            <tr>
              <th>Contato</th><th>Etapa</th><th>Pontos</th><th>Origem</th><th>Cadastro</th><th>Último acesso</th><th>Uso</th><th>Pagamento</th><th />
            </tr>
          </thead>
          <tbody>
            {visible.map((c) => (
              <tr key={c.key} onClick={() => open(c.key)} className="is-clickable">
                <td>
                  <strong>{c.name || "—"}</strong>
                  <span className="muted">{c.email}</span>
                  {c.shop_name && <span className="muted">{c.shop_name}</span>}
                </td>
                <td><StageBadge id={c.stage} manual={c.stage !== c.stage_auto} /></td>
                <td><Score value={c.score} /></td>
                <td>{c.source || "—"}{c.campaign && <span className="muted">{c.campaign}{c.ad ? ` · ${c.ad}` : ""}</span>}</td>
                <td>{fmtDate(c.signed_up)}</td>
                <td>{ago(c.last_seen)}</td>
                <td>{c.editor_actions} ações · {c.orders} pedidos · {c.sessions} visitas</td>
                <td>{c.paid ? "pagou" : c.pay_attempts ? `${c.pay_attempts} tentativa(s)` : c.checkout_events ? "viu planos" : "—"}{c.pay_failures ? ` · ${c.pay_failures} recusa(s)` : ""}</td>
                <td><WhatsButton contact={c} small /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ------------------------------ Ficha do contato ----------------------------- */

function ContactDrawer({ contactKey, onClose, onSaved }) {
  const [state, setState] = useState({ status: "loading" });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(null);
  const [showClicks, setShowClicks] = useState(true);

  const load = useCallback(() => {
    callRpc("crm_contact", { p_key: contactKey })
      .then((data) => {
        setState({ status: "ready", data });
        setForm({ stage: data.contact.stage === data.contact.stage_auto ? "" : data.contact.stage, name: data.contact.name || "", tags: (data.contact.tags || []).join(", ") });
      })
      .catch((error) => setState({ status: "error", message: error.message }));
  }, [contactKey]);
  useEffect(load, [load]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function save() {
    setBusy(true);
    try {
      await callRpc("crm_save_contact", {
        p_key: contactKey,
        p_stage: form.stage || null,
        p_name: form.name || null,
        p_tags: form.tags.split(",").map((t) => t.trim()).filter(Boolean),
      });
      load();
      onSaved();
    } catch (error) {
      setState((s) => ({ ...s, saveError: error.message }));
    } finally {
      setBusy(false);
    }
  }
  async function addNote(event) {
    event.preventDefault();
    if (!note.trim()) return;
    setBusy(true);
    try {
      await callRpc("crm_add_note", { p_key: contactKey, p_body: note });
      setNote("");
      load();
    } finally {
      setBusy(false);
    }
  }
  async function removeNote(id) {
    setBusy(true);
    try {
      await callRpc("crm_delete_note", { p_id: id });
      load();
    } finally {
      setBusy(false);
    }
  }

  const data = state.data;
  const c = data?.contact;
  const timeline = (data?.timeline || []).filter((t) => showClicks || (t.what !== "ui.click" && t.what !== "page.view"));
  return (
    <div className="crm-drawer-back" onClick={onClose}>
      <aside className="crm-drawer" onClick={(e) => e.stopPropagation()} aria-label="Ficha do contato" data-track-ignore>
        <button type="button" className="btn btn-ghost crm-close" onClick={onClose} aria-label="Fechar">
          <i className="fa-solid fa-xmark" aria-hidden="true" />
        </button>
        {state.status === "loading" && <span className="spinner" aria-label="Carregando" />}
        {state.status === "error" && <p className="notice notice-error">{state.message}</p>}
        {c && form && (
          <>
            <header className="crm-drawer-head">
              <h2>{c.name || c.email}</h2>
              <p className="muted">{c.email}{c.whatsapp ? ` · +${c.whatsapp}` : ""}</p>
              <div className="crm-drawer-badges">
                <StageBadge id={c.stage} manual={c.stage !== c.stage_auto} /> <Score value={c.score} /> <span className="muted">{scoreLevel(c.score).label}</span>
              </div>
              <div className="btn-row">
                <WhatsButton contact={c} />
                <a className="btn" href={`mailto:${c.email}`}><i className="fa-solid fa-envelope" aria-hidden="true" /> E-mail</a>
              </div>
            </header>

            <dl className="crm-facts">
              <div><dt>Gráfica</dt><dd>{c.shop_name || "—"}</dd></div>
              <div><dt>Plano / situação</dt><dd>{c.plan ? `${c.plan} · ${c.status}` : "—"}</dd></div>
              <div><dt>Teste/período até</dt><dd>{fmtDateTime(c.period_end)}</dd></div>
              <div><dt>Primeiro contato</dt><dd>{fmtDateTime(c.signed_up)}</dd></div>
              <div><dt>Último acesso</dt><dd>{fmtDateTime(c.last_seen)} ({ago(c.last_seen)})</dd></div>
              <div><dt>Digitou o código</dt><dd>{c.confirmed ? "sim" : "não"}</dd></div>
              <div><dt>Uso</dt><dd>{c.editor_actions} ações no editor · {c.orders} pedidos · {c.sessions} visitas · {c.events} eventos</dd></div>
              <div><dt>Pagamento</dt><dd>{c.paid ? "pagou" : `${c.pay_attempts} cobrança(s) gerada(s) · ${c.invoice_views} fatura(s) aberta(s) · ${c.pay_failures} recusa(s)`}</dd></div>
              <div><dt>Origem</dt><dd>{c.source || "desconhecida"}{c.campaign ? ` · ${c.campaign}` : ""}{c.ad ? ` · ${c.ad}` : ""}{c.device ? ` · ${c.device}` : ""}</dd></div>
              <div><dt>Etapa automática</dt><dd>{STAGE[c.stage_auto]?.label} <span className="muted">({STAGE[c.stage_auto]?.hint})</span></dd></div>
            </dl>

            <section className="crm-edit">
              <h3>Controle</h3>
              <div className="crm-edit-row">
                <label>Etapa
                  <select value={form.stage} onChange={(e) => setForm({ ...form, stage: e.target.value })}>
                    <option value="">Automática ({STAGE[c.stage_auto]?.short})</option>
                    {STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select>
                </label>
                <label>Nome
                  <input value={form.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </label>
              </div>
              <label>Etiquetas (separe por vírgula)
                <input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="quente, pediu desconto, ligar sexta" />
              </label>
              {state.saveError && <p className="notice notice-error">{state.saveError}</p>}
              <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>Salvar</button>
            </section>

            <section>
              <h3>Notas</h3>
              <form className="crm-note-form" onSubmit={addNote}>
                <textarea value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: liguei, achou caro, pediu para voltar dia 20" rows={2} />
                <button type="submit" className="btn" disabled={busy || !note.trim()}>Anotar</button>
              </form>
              <ul className="crm-notes">
                {data.notes.map((n) => (
                  <li key={n.id}>
                    <p>{n.body}</p>
                    <span className="muted">{n.author} · {fmtDateTime(n.at)}</span>
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => removeNote(n.id)} aria-label="Apagar nota">
                      <i className="fa-solid fa-trash" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            {data.visitors.length > 0 && (
              <section>
                <h3>Aparelhos e origem</h3>
                <ul className="crm-visitors">
                  {data.visitors.map((v, i) => (
                    <li key={i}>
                      <strong>{v.device === "mobile" ? "Celular" : v.device === "tablet" ? "Tablet" : v.device === "desktop" ? "Computador" : "Aparelho"}</strong>
                      {" "}desde {fmtDateTime(v.first_seen)} · {v.utm_source || (v.fbclid ? "anúncio Meta (sem UTM)" : v.referrer ? `site ${v.referrer}` : "direto")}
                      {v.utm_campaign ? ` · ${v.utm_campaign}` : ""}{v.utm_content ? ` · ${v.utm_content}` : ""}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section>
              <h3>
                Linha do tempo
                <label className="crm-check"><input type="checkbox" checked={showClicks} onChange={(e) => setShowClicks(e.target.checked)} /> telas e cliques</label>
              </h3>
              <ol className="crm-timeline">
                {timeline.map((t, i) => (
                  <li key={i} className={`is-${t.kind}${/error|fail|REFUSED|blocked/i.test(t.what) ? " is-bad" : ""}`}>
                    <time>{fmtDateTime(t.at)}</time>
                    <span>{describe(t)}</span>
                  </li>
                ))}
                {!timeline.length && <li className="muted">Sem registros ainda.</li>}
              </ol>
            </section>
          </>
        )}
      </aside>
    </div>
  );
}

/* ---------------------------------- Página --------------------------------- */

function Gate({ icon, title, text, children }) {
  return (
    <main className="crm-gate">
      <PageScroll />
      <i className={`fa-solid ${icon}`} aria-hidden="true" />
      <h1>{title}</h1>
      <p>{text}</p>
      {children}
    </main>
  );
}

export default function CrmPage() {
  const [tab, setTab] = useState("visao");
  const [days, setDays] = useState(30);
  const [state, setState] = useState({ status: hasSession() ? "loading" : "out" });
  const [openKey, setOpenKey] = useState(null);
  const [updatedAt, setUpdatedAt] = useState(null);

  const load = useCallback(async () => {
    if (!hasSession()) return setState({ status: "out" });
    try {
      const [overview, contacts] = await Promise.all([callRpc("crm_overview", { p_days: days }), callRpc("crm_contacts")]);
      setState({ status: "ready", overview, contacts: contacts || [] });
      setUpdatedAt(new Date());
    } catch (error) {
      if (/forbidden/.test(error.message)) setState({ status: "forbidden" });
      else setState((s) => (s.status === "ready" ? { ...s, warning: error.message } : { status: "error", message: error.message }));
    }
    return undefined;
  }, [days]);

  useEffect(() => {
    load();
    const timer = setInterval(() => document.visibilityState === "visible" && load(), 60000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    document.title = "CRM — Aval";
  }, []);

  if (state.status === "out") {
    return (
      <Gate icon="fa-lock" title="CRM da Aval" text="Entre com a conta de sócio e depois abra este endereço de novo (ou use o botão CRM no menu).">
        <a className="btn btn-primary" href="#/">Entrar</a>
      </Gate>
    );
  }
  if (state.status === "forbidden") {
    return <Gate icon="fa-user-lock" title="Acesso restrito" text="Esta área é só dos administradores da Aval."><a className="btn" href="#/">Voltar</a></Gate>;
  }
  if (state.status === "error") {
    return (
      <Gate icon="fa-triangle-exclamation" title="Não foi possível abrir o CRM" text={state.message}>
        <button type="button" className="btn btn-primary" onClick={load}>Tentar de novo</button>
      </Gate>
    );
  }
  if (state.status === "loading") {
    return <Gate icon="fa-chart-line" title="CRM da Aval" text="Carregando..." />;
  }

  return (
    <div className="crm">
      <PageScroll />
      <header className="crm-top">
        <a href="#/" className="crm-brand" aria-label="Voltar para a plataforma"><BrandMark /></a>
        <strong className="crm-title">CRM</strong>
        <nav className="crm-tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "is-active" : ""} onClick={() => setTab(t.id)}>
              <i className={`fa-solid ${t.icon}`} aria-hidden="true" /> {t.label}
            </button>
          ))}
        </nav>
        <div className="crm-tools">
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Período">
            {PERIODS.map((p) => <option key={p} value={p}>Últimos {p} dias</option>)}
          </select>
          <button type="button" className="btn btn-small" onClick={load} title="Atualizar" aria-label="Atualizar">
            <i className="fa-solid fa-rotate" aria-hidden="true" />
          </button>
          {updatedAt && <span className="muted">{updatedAt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>}
        </div>
      </header>
      {state.warning && <p className="notice notice-error crm-warning">{state.warning}</p>}
      <main className="crm-main">
        {tab === "visao" && <Overview overview={state.overview} contacts={state.contacts} open={setOpenKey} />}
        {tab === "pipeline" && <Pipeline contacts={state.contacts} open={setOpenKey} />}
        {tab === "contatos" && <Contacts contacts={state.contacts} open={setOpenKey} />}
      </main>
      {openKey && <ContactDrawer contactKey={openKey} onClose={() => setOpenKey(null)} onSaved={load} />}
    </div>
  );
}
