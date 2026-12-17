import { useEffect, useMemo, useRef, useState } from "react";
import BrandMark from "./Brand.jsx";
import AdminNav from "./AdminNav.jsx";
import Toast from "./Toast.jsx";
import Modal from "./Modal.jsx";
import { useToast } from "./hooks.js";
import { COMPANY, GENDERS, STYLES } from "./config.js";
import { formatDate } from "./orders.js";
import { ROLES, roleLabel, setInviteRole, setMemberRole, usePermissions } from "./roles.js";
import { MeasureStatus } from "./production/Production.jsx";
import { MAIN_PIECES, MODEL_KEYS, SIZES } from "./production/measurements.js";
import {
  DEFAULT_CLIENT_MESSAGE,
  cancelInvite,
  clientMessage,
  inviteMember,
  loadSettings,
  logoUrl,
  preferencesOf,
  removeLogo,
  removeMember,
  savePreferences,
  updateShopInfo,
  uploadLogo,
  useShop,
} from "./shop.js";

import { BillingPanel } from "./Account.jsx";

const SECTIONS = [
  { id: "grafica", label: "Gráfica", icon: "fa-store", hint: "Nome, logo e WhatsApp" },
  { id: "equipe", label: "Equipe", icon: "fa-users", hint: "Quem acessa a conta" },
  { id: "medidas", label: "Medidas", icon: "fa-ruler-combined", hint: "Tabela por modelo e tamanho" },
  { id: "preferencias", label: "Preferências", icon: "fa-sliders", hint: "Padrões do editor e mensagens" },
  { id: "plano", label: "Plano e conta", icon: "fa-credit-card", hint: "Assinatura, senha e aparelhos" },
];

/** "5593984102544" → "+55 93 98410-2544" (só para mostrar). */
function formatPhone(digits) {
  const d = String(digits || "").replace(/\D/g, "");
  if (!d.startsWith("55") || d.length < 12) return d ? `+${d}` : "";
  const number = d.slice(4);
  return `+55 ${d.slice(2, 4)} ${number.slice(0, -4)}-${number.slice(-4)}`;
}

function ReadOnlyNote() {
  return (
    <p className="notice">
      <i className="fa-solid fa-lock" aria-hidden="true" />
      <span>Só a dona da conta pode alterar esta parte. Peça a ela se precisar mudar algo.</span>
    </p>
  );
}

/* ------------------------------- Gráfica ------------------------------- */

function ShopSection({ shop, owner, updateShop, showToast }) {
  const [name, setName] = useState(shop.name || "");
  const [whatsapp, setWhatsapp] = useState(shop.whatsapp ? formatPhone(shop.whatsapp) : "");
  const [saving, setSaving] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const fileRef = useRef(null);
  const dirty = name.trim() !== (shop.name || "") || whatsapp.replace(/\D/g, "") !== (shop.whatsapp || "");
  const logo = logoUrl(shop.logo);

  async function save(event) {
    event.preventDefault();
    if (saving || !dirty) return;
    setSaving(true);
    try {
      const result = await updateShopInfo(name.trim(), whatsapp);
      updateShop({ name: result.name, whatsapp: result.whatsapp });
      setWhatsapp(result.whatsapp ? formatPhone(result.whatsapp) : "");
      showToast("Dados da gráfica salvos.", "success");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setSaving(false);
    }
  }

  async function pickLogo(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setLogoBusy(true);
    try {
      const path = await uploadLogo(shop.id, file);
      updateShop({ logo: path });
      showToast("Logo atualizado. Ele aparece na página de aprovação do cliente.", "success");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setLogoBusy(false);
    }
  }

  async function dropLogo() {
    setLogoBusy(true);
    try {
      await removeLogo();
      updateShop({ logo: null });
      showToast("Logo removido.", "success");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setLogoBusy(false);
    }
  }

  return (
    <div className="set-stack">
      <section className="card">
        <div className="card-head">
          <h2>
            <i className="fa-solid fa-image" aria-hidden="true" /> Logo
          </h2>
        </div>
        <div className="logo-row">
          <div className={`logo-box${logo ? "" : " is-empty"}`}>
            {logo ? <img src={logo} alt={`Logo da ${shop.name}`} /> : <span>{(shop.name || "?").slice(0, 1).toUpperCase()}</span>}
          </div>
          <div className="logo-side">
            <p className="muted">
              Aparece no topo da página onde o cliente confere e aprova a arte. Use PNG com fundo transparente,
              de preferência quadrado.
            </p>
            {owner && (
              <div className="logo-actions">
                <button type="button" className="btn" disabled={logoBusy} onClick={() => fileRef.current?.click()}>
                  {logoBusy ? <span className="spinner" aria-hidden="true" /> : <i className="fa-solid fa-upload" aria-hidden="true" />}
                  {logo ? "Trocar logo" : "Enviar logo"}
                </button>
                {logo && (
                  <button type="button" className="btn btn-quiet-danger" disabled={logoBusy} onClick={dropLogo}>
                    <i className="fa-solid fa-trash" aria-hidden="true" /> Remover
                  </button>
                )}
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={pickLogo} />
              </div>
            )}
          </div>
        </div>
      </section>

      <form className="card" onSubmit={save}>
        <div className="card-head">
          <h2>
            <i className="fa-solid fa-store" aria-hidden="true" /> Dados da gráfica
          </h2>
        </div>
        {!owner && <ReadOnlyNote />}
        <div className="set-grid">
          <div className="field">
            <label htmlFor="set-name">Nome da gráfica</label>
            <input
              id="set-name"
              type="text"
              maxLength={80}
              required
              disabled={!owner}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <span className="field-hint">É o nome que o cliente vê na página de aprovação.</span>
          </div>
          <div className="field">
            <label htmlFor="set-whatsapp">WhatsApp da gráfica</label>
            <input
              id="set-whatsapp"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="+55 93 98410-2544"
              disabled={!owner}
              value={whatsapp}
              onChange={(event) => setWhatsapp(event.target.value.replace(/[^\d+()\s-]/g, ""))}
            />
            <span className="field-hint">Com DDI e DDD. Recebe os avisos quando o cliente aprova ou pede alteração.</span>
          </div>
        </div>
        {owner && (
          <div className="set-actions">
            <button type="submit" className="btn btn-primary" disabled={!dirty || saving}>
              {saving ? "Salvando…" : "Salvar alterações"}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}

/* -------------------------------- Equipe -------------------------------- */

function TeamSection({ shop, owner, updateShop, showToast }) {
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRoleChoice] = useState("staff");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [changing, setChanging] = useState("");
  const permissions = usePermissions(shop.role);
  const team = shop.team || [];
  const invites = shop.invites || [];
  const seatLimit = Number(shop.seat_limit ?? shop.billing?.seat_limit) || null;
  const used = team.length + invites.length;
  const full = seatLimit !== null && used >= seatLimit;

  async function refresh() {
    try {
      const fresh = await loadSettings();
      updateShop({ team: fresh.team, invites: fresh.invites, seat_limit: fresh.seat_limit });
    } catch {
      // fica a lista que já estava na tela
    }
  }

  async function invite(event) {
    event.preventDefault();
    const value = email.trim().toLowerCase();
    if (busy || !value) return;
    setBusy(true);
    try {
      await inviteMember(value);
      let roleNote = "";
      if (permissions.installed && inviteRole !== "staff") {
        try {
          await setInviteRole(value, inviteRole);
          roleNote = ` como ${roleLabel(inviteRole)}`;
        } catch {
          roleNote = ` como ${roleLabel("staff")} (não deu para gravar o papel; troque na lista)`;
        }
      }
      setEmail("");
      setInviteRoleChoice("staff");
      await refresh();
      showToast(`Convite liberado para ${value}${roleNote}. A pessoa cria a conta com este e-mail e já entra na gráfica.`, "success");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function changeInviteRole(item, role) {
    setChanging(item.email);
    try {
      await setInviteRole(item.email, role);
      await refresh();
      showToast(`${item.email} vai entrar como ${roleLabel(role)}.`, "success");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setChanging("");
    }
  }

  async function changeRole(member, role) {
    setChanging(member.user_id);
    try {
      await setMemberRole(member.user_id, role);
      await refresh();
      showToast(`${member.email} agora é ${roleLabel(role)}.`, "success");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setChanging("");
    }
  }

  async function runConfirm() {
    const action = confirm;
    setBusy(true);
    try {
      if (action.type === "member") await removeMember(action.member.user_id);
      else await cancelInvite(action.email);
      setConfirm(null);
      await refresh();
      showToast(action.type === "member" ? "Pessoa removida da equipe. O acesso dela terminou." : "Convite cancelado.", "success");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setBusy(false);
    }
  }

  if (!owner) {
    return (
      <section className="card">
        <div className="card-head">
          <h2>
            <i className="fa-solid fa-users" aria-hidden="true" /> Equipe
          </h2>
        </div>
        <ReadOnlyNote />
      </section>
    );
  }

  return (
    <div className="set-stack">
      <section className="card">
        <div className="card-head">
          <h2>
            <i className="fa-solid fa-users" aria-hidden="true" /> Equipe
          </h2>
          {seatLimit !== null && (
            <span className={`seat-count${full ? " is-full" : ""}`}>
              {used} de {seatLimit} {seatLimit === 1 ? "lugar" : "lugares"}
            </span>
          )}
        </div>
        <p className="muted">
          Cada pessoa entra com o próprio e-mail e senha. Não compartilhe a sua senha: convide a pessoa aqui e,
          se ela sair da gráfica, remova o acesso.
        </p>
        {permissions.installed && (
          <ul className="role-legend">
            {Object.entries(ROLES).map(([id, role]) => (
              <li key={id}>
                <strong>{role.label}</strong> <span className="muted">{role.hint}</span>
              </li>
            ))}
          </ul>
        )}
        <ul className="team-list">
          {team.map((member) => (
            <li key={member.user_id}>
              <span className="team-avatar" aria-hidden="true">
                {(member.email || "?").slice(0, 1).toUpperCase()}
              </span>
              <span className="team-info">
                <strong>{member.email || "Conta sem e-mail"}</strong>
                <span>
                  {permissions.installed ? roleLabel(member.role) : member.role === "owner" ? "Dona da conta" : "Equipe"}
                  {member.me ? " · você" : ""}
                  {member.since ? ` · desde ${formatDate(member.since)}` : ""}
                </span>
              </span>
              {permissions.installed && !member.me && member.role !== "owner" && (
                <label className="team-role">
                  <span className="visually-hidden">Papel de {member.email}</span>
                  <select
                    value={member.role}
                    disabled={changing === member.user_id}
                    onChange={(event) => changeRole(member, event.target.value)}
                  >
                    {["staff", "reviewer", "production"].map((role) => (
                      <option key={role} value={role}>
                        {ROLES[role].label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!member.me && member.role !== "owner" && (
                <button
                  type="button"
                  className="icon-btn icon-btn-danger"
                  aria-label={`Remover ${member.email}`}
                  title="Remover da equipe"
                  onClick={() => setConfirm({ type: "member", member })}
                >
                  <i className="fa-solid fa-user-minus" aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
          {invites.map((item) => (
            <li key={item.email} className="is-invite">
              <span className="team-avatar" aria-hidden="true">
                <i className="fa-solid fa-envelope" />
              </span>
              <span className="team-info">
                <strong>{item.email}</strong>
                <span>
                  Convite pendente{permissions.installed ? ` · entra como ${roleLabel(item.role || "staff")}` : ""}
                  {item.at ? ` · enviado em ${formatDate(item.at)}` : ""}
                </span>
              </span>
              {permissions.installed && (
                <label className="team-role">
                  <span className="visually-hidden">Papel do convite de {item.email}</span>
                  <select
                    value={item.role || "staff"}
                    disabled={changing === item.email}
                    onChange={(event) => changeInviteRole(item, event.target.value)}
                  >
                    {["staff", "reviewer", "production"].map((role) => (
                      <option key={role} value={role}>
                        {ROLES[role].label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button
                type="button"
                className="icon-btn icon-btn-danger"
                aria-label={`Cancelar convite de ${item.email}`}
                title="Cancelar convite"
                onClick={() => setConfirm({ type: "invite", email: item.email })}
              >
                <i className="fa-solid fa-xmark" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </section>

      <form className="card" onSubmit={invite}>
        <div className="card-head">
          <h2>
            <i className="fa-solid fa-user-plus" aria-hidden="true" /> Convidar alguém
          </h2>
        </div>
        {full ? (
          <p className="notice notice-warn">
            <i className="fa-solid fa-circle-info" aria-hidden="true" />
            <span>Todos os lugares do plano estão em uso. Remova alguém ou aumente o plano para convidar mais pessoas.</span>
          </p>
        ) : (
          <div className="invite-row">
            <input
              type="email"
              inputMode="email"
              autoComplete="off"
              placeholder="email@dapessoa.com"
              aria-label="E-mail da pessoa"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
            {permissions.installed && (
              <label className="team-role">
                <span className="visually-hidden">Papel da pessoa convidada</span>
                <select value={inviteRole} onChange={(event) => setInviteRoleChoice(event.target.value)}>
                  {["staff", "reviewer", "production"].map((role) => (
                    <option key={role} value={role}>
                      {ROLES[role].label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy || !email.trim()}>
              {busy ? "Liberando…" : "Convidar"}
            </button>
          </div>
        )}
        <p className="field-hint">
          Depois de convidar, envie o endereço do site para a pessoa. Ela cria a conta com este mesmo e-mail e entra
          direto na sua gráfica.
        </p>
      </form>

      {confirm && (
        <Modal
          title={confirm.type === "member" ? "Remover da equipe?" : "Cancelar convite?"}
          onClose={() => !busy && setConfirm(null)}
          busy={busy}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setConfirm(null)} disabled={busy}>
                Voltar
              </button>
              <button type="button" className="btn btn-danger" data-autofocus onClick={runConfirm} disabled={busy}>
                {confirm.type === "member" ? "Remover acesso" : "Cancelar convite"}
              </button>
            </>
          }
        >
          <p>
            {confirm.type === "member" ? (
              <>
                <strong>{confirm.member.email}</strong> perde o acesso à gráfica na hora. Os pedidos que essa pessoa
                enviou continuam no painel.
              </>
            ) : (
              <>
                O e-mail <strong>{confirm.email}</strong> deixa de poder entrar na gráfica.
              </>
            )}
          </p>
        </Modal>
      )}
    </div>
  );
}

/* -------------------------------- Medidas -------------------------------- */

/** Campo de centímetros (aceita vírgula). Vazio = sem medida. */
function CmCell({ value, onChange, label }) {
  const [text, setText] = useState(value ? String(value).replace(".", ",") : "");
  useEffect(() => {
    setText(value ? String(value).replace(".", ",") : "");
  }, [value]);
  return (
    <input
      type="text"
      inputMode="decimal"
      className="cm-cell"
      aria-label={label}
      placeholder="—"
      value={text}
      onChange={(event) => {
        const next = event.target.value.replace(/[^\d.,]/g, "").slice(0, 6);
        setText(next);
        const number = parseFloat(next.replace(",", "."));
        onChange(Number.isFinite(number) && number > 0 && number < 1000 ? number : null);
      }}
    />
  );
}

function MeasuresSection({ shop, setMeasures, measureStatus, retryMeasures }) {
  const [model, setModel] = useState(MODEL_KEYS[0].key);
  const info = MODEL_KEYS.find((item) => item.key === model);
  const pieces = MAIN_PIECES.filter((piece) => piece.id !== "manga" || info.sleeves);
  const table = shop.measures || {};

  const valueOf = (size, piece, index) => {
    const id = piece.ids ? piece.ids[0] : piece.id;
    const pair = table[model]?.[size]?.[id];
    const n = Array.isArray(pair) ? pair[index] : null;
    return Number.isFinite(n) ? n : null;
  };

  function setValue(size, piece, index, value) {
    setMeasures((current) => {
      const ids = piece.ids || [piece.id];
      const sizes = { ...(current[model] || {}) };
      const row = { ...(sizes[size] || {}) };
      ids.forEach((id) => {
        const pair = Array.isArray(row[id]) ? [...row[id]] : [null, null];
        pair[index] = value;
        if (pair[0] === null && pair[1] === null) delete row[id];
        else row[id] = pair;
      });
      if (Object.keys(row).length) sizes[size] = row;
      else delete sizes[size];
      const next = { ...current };
      if (Object.keys(sizes).length) next[model] = sizes;
      else delete next[model];
      return next;
    });
  }

  const filled = (key) => Object.keys(table[key] || {}).length;

  return (
    <div className="set-stack">
      <section className="card">
        <div className="card-head">
          <h2>
            <i className="fa-solid fa-ruler-combined" aria-hidden="true" /> Tabela de medidas
          </h2>
          <MeasureStatus status={measureStatus} onRetry={retryMeasures} />
        </div>
        <p className="muted">
          Largura × altura reais de cada peça do molde, em centímetros. Fica salva na conta da gráfica e vale para
          toda a equipe, em qualquer aparelho. A aba <strong>Produção</strong> do editor usa esta tabela para gerar
          os arquivos em tamanho real. Gola, vistas, barras e vieses são cadastrados lá, peça por peça.
        </p>
        <div className="field">
          <label htmlFor="set-model">Modelo</label>
          <select id="set-model" value={model} onChange={(event) => setModel(event.target.value)}>
            {MODEL_KEYS.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
                {filled(item.key) ? ` · ${filled(item.key)} ${filled(item.key) === 1 ? "tamanho" : "tamanhos"}` : ""}
              </option>
            ))}
          </select>
        </div>
        <div className="measure-table-wrap">
          <table className="measure-table">
            <thead>
              <tr>
                <th rowSpan={2} scope="col">
                  Tam.
                </th>
                {pieces.map((piece) => (
                  <th key={piece.id} colSpan={2} scope="colgroup">
                    {piece.label}
                  </th>
                ))}
              </tr>
              <tr>
                {pieces.map((piece) => (
                  <FragmentCols key={piece.id} />
                ))}
              </tr>
            </thead>
            <tbody>
              {SIZES.map((size) => (
                <tr key={size}>
                  <th scope="row">{size}</th>
                  {pieces.map((piece) =>
                    [0, 1].map((index) => (
                      <td key={`${piece.id}-${index}`}>
                        <CmCell
                          label={`${piece.label} ${index === 0 ? "largura" : "altura"}, tamanho ${size}`}
                          value={valueOf(size, piece, index)}
                          onChange={(value) => setValue(size, piece, index, value)}
                        />
                      </td>
                    )),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="field-hint">L = largura, A = altura. Use vírgula ou ponto para meio centímetro (ex.: 52,5).</p>
      </section>
    </div>
  );
}

function FragmentCols() {
  return (
    <>
      <th scope="col" className="sub">
        L
      </th>
      <th scope="col" className="sub">
        A
      </th>
    </>
  );
}

/* ------------------------------ Preferências ------------------------------ */

function PreferencesSection({ shop, owner, updateShop, showToast }) {
  const prefs = preferencesOf(shop);
  const [message, setMessage] = useState(prefs.client_message || "");
  const [busy, setBusy] = useState(false);

  async function save(patch, okText = "Preferência salva.") {
    setBusy(true);
    try {
      const result = await savePreferences(patch);
      updateShop({ preferences: result });
      showToast(okText, "success");
      return true;
    } catch (error) {
      showToast(error.message, "error");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const preview = clientMessage(message, {
    client: "Maria",
    project: "Camisetas do evento",
    link: `${window.location.origin}${window.location.pathname}?p=…`,
    shop: shop.name,
  });

  return (
    <div className="set-stack">
      {!owner && <ReadOnlyNote />}
      <section className="card">
        <div className="card-head">
          <h2>
            <i className="fa-solid fa-shirt" aria-hidden="true" /> Editor
          </h2>
        </div>
        <div className="set-grid">
          <div className="field">
            <label htmlFor="pref-gender">Modelo que abre no editor</label>
            <select
              id="pref-gender"
              disabled={!owner || busy}
              value={`${prefs.default_gender}|${prefs.default_style}`}
              onChange={(event) => {
                const [gender, style] = event.target.value.split("|");
                save({ default_gender: gender, default_style: style }, "Modelo padrão salvo. Vale na próxima vez que abrir o editor.");
              }}
            >
              {STYLES.flatMap((style) =>
                style.id === "lakers"
                  ? [{ value: `masc|lakers`, label: style.label }]
                  : GENDERS.map((gender) => ({ value: `${gender.id}|${style.id}`, label: `${style.label} · ${gender.label}` })),
              ).map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="pref-size">Tamanho padrão na Produção</label>
            <select
              id="pref-size"
              disabled={!owner || busy}
              value={prefs.default_size}
              onChange={(event) => save({ default_size: event.target.value })}
            >
              {SIZES.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="pref-dpi">Resolução dos arquivos</label>
            <select
              id="pref-dpi"
              disabled={!owner || busy}
              value={String(prefs.default_dpi)}
              onChange={(event) => save({ default_dpi: Number(event.target.value) })}
            >
              <option value="300">300 DPI · recomendado</option>
              <option value="200">200 DPI · arquivos menores</option>
              <option value="150">150 DPI · rascunho</option>
            </select>
          </div>
        </div>
        <label className="switch set-switch">
          <input
            type="checkbox"
            disabled={!owner || busy}
            checked={Boolean(prefs.sample_measures)}
            onChange={(event) =>
              save(
                { sample_measures: event.target.checked },
                event.target.checked ? "Medidas de exemplo ligadas." : "Medidas de exemplo desligadas.",
              )
            }
          />
          <span className="switch-track" aria-hidden="true" />
          <span>
            <strong>Medidas de exemplo</strong>
            <span className="field-hint">
              Preenche a Produção com medidas de peça pronta de lojas, só para testar ou demonstrar. Deixe desligado
              quando for produzir de verdade.
            </span>
          </span>
        </label>
      </section>

      <form
        className="card"
        onSubmit={(event) => {
          event.preventDefault();
          save({ client_message: message.trim() || null }, "Mensagem salva.");
        }}
      >
        <div className="card-head">
          <h2>
            <i className="fa-brands fa-whatsapp" aria-hidden="true" /> Mensagem para o cliente
          </h2>
        </div>
        <p className="muted">
          Texto que vai junto com o link de aprovação no WhatsApp. Use <code>{"{cliente}"}</code>,{" "}
          <code>{"{projeto}"}</code>, <code>{"{grafica}"}</code> e <code>{"{link}"}</code>.
        </p>
        <textarea
          rows={3}
          maxLength={600}
          disabled={!owner}
          placeholder={DEFAULT_CLIENT_MESSAGE}
          aria-label="Mensagem para o cliente"
          value={message}
          onChange={(event) => setMessage(event.target.value)}
        />
        <div className="message-preview">
          <span className="field-hint">Como o cliente recebe:</span>
          <p>{preview}</p>
        </div>
        {owner && (
          <div className="set-actions">
            {message && (
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setMessage("")}>
                Voltar ao padrão
              </button>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy || message.trim() === (prefs.client_message || "")}>
              Salvar mensagem
            </button>
          </div>
        )}
      </form>
    </div>
  );
}

/* --------------------------------- Tela --------------------------------- */

/** Configurações da gráfica: dados, logo, equipe, medidas, preferências e plano. */
export default function Settings({ section, go, onLogout }) {
  const ctx = useShop();
  const { shop, updateShop } = ctx;
  const [toast, showToast] = useToast();
  const owner = shop.role === "owner";
  const current = SECTIONS.find((item) => item.id === section) || null;
  const active = current || SECTIONS[0];

  useEffect(() => {
    document.title = `Configurações — ${COMPANY.name}`;
    return () => {
      document.title = `${COMPANY.name} — ${COMPANY.tagline}`;
    };
  }, []);

  // A equipe pode ter mudado em outro aparelho: atualiza ao abrir a tela.
  useEffect(() => {
    if (!owner) return;
    loadSettings()
      .then((fresh) => updateShop({ team: fresh.team, invites: fresh.invites, seat_limit: fresh.seat_limit }))
      .catch(() => {});
  }, [owner, updateShop]);

  const props = useMemo(() => ({ shop, owner, updateShop, showToast }), [shop, owner, updateShop, showToast]);

  return (
    <div className="app app-orders app-settings">
      <header className="topbar">
        <div className="brand" title={`${COMPANY.name} — ${COMPANY.tagline}`}>
          <BrandMark height={24} />
        </div>
        <AdminNav current="settings" go={go} />
        <span className="topbar-shop" title="Gráfica desta conta">
          {shop.name}
        </span>
        <div className="topbar-actions">
          <button type="button" className="btn btn-ghost" title="Sair" onClick={onLogout}>
            <i className="fa-solid fa-right-from-bracket" aria-hidden="true" />
            <span>Sair</span>
          </button>
        </div>
      </header>

      <main className="orders-main">
        <div className="orders-wrap settings-wrap">
          <div className="orders-title">
            <div>
              <h1>Configurações</h1>
              <p className="muted">
                {owner ? "Tudo da sua gráfica num lugar só. Só a sua conta e a sua equipe veem estes dados." : "Dados da gráfica em que você trabalha."}
              </p>
            </div>
          </div>

          <div className="settings-layout">
            <nav className="settings-nav" aria-label="Seções das configurações">
              {SECTIONS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`settings-nav-item${active.id === item.id ? " is-active" : ""}`}
                  aria-current={active.id === item.id ? "page" : undefined}
                  onClick={() => go(`#/configuracoes/${item.id}`)}
                >
                  <i className={`fa-solid ${item.icon}`} aria-hidden="true" />
                  <span>
                    <strong>{item.label}</strong>
                    <em>{item.hint}</em>
                  </span>
                </button>
              ))}
            </nav>

            <div className="settings-body" key={active.id}>
              {active.id === "grafica" && <ShopSection {...props} />}
              {active.id === "equipe" && <TeamSection {...props} />}
              {active.id === "medidas" && (
                <MeasuresSection
                  shop={shop}
                  setMeasures={ctx.setMeasures}
                  measureStatus={ctx.measureStatus}
                  retryMeasures={ctx.retryMeasures}
                />
              )}
              {active.id === "preferencias" && <PreferencesSection {...props} />}
              {active.id === "plano" && (
                <div className="set-stack">
                  <section className="card">
                    <BillingPanel shop={shop} />
                  </section>
                  <section className="card">
                    <div className="card-head">
                      <h2>
                        <i className="fa-solid fa-user-shield" aria-hidden="true" /> Minha conta
                      </h2>
                    </div>
                    <p className="muted">Trocar a senha e ver ou desconectar os aparelhos que estão usando esta conta.</p>
                    <div className="logo-actions">
                      <button type="button" className="btn" onClick={() => go("#/conta")}>
                        <i className="fa-solid fa-key" aria-hidden="true" /> Senha e aparelhos
                      </button>
                    </div>
                  </section>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
      <Toast toast={toast} />
    </div>
  );
}
