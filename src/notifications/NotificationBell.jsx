// Sino da barra superior + painel com a lista de avisos e as preferências do aparelho.
import { useEffect, useRef, useState } from "react";
import { describe, timeAgo } from "./api.js";
import { useNotifications } from "./NotificationsProvider.jsx";

export default function NotificationBell() {
  const n = useNotifications();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState("unread"); // unread | all | settings
  const [, setTick] = useState(0);
  const panelRef = useRef(null);
  const buttonRef = useRef(null);

  // Fecha com Esc ou clicando fora; atualiza os "há 5 min".
  useEffect(() => {
    if (!open) return undefined;
    n.refresh();
    const onKey = (event) => event.key === "Escape" && setOpen(false);
    const onClick = (event) => {
      if (!panelRef.current?.contains(event.target) && !buttonRef.current?.contains(event.target)) setOpen(false);
    };
    const timer = setInterval(() => setTick((t) => t + 1), 30000);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onClick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onClick);
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!n) return null;
  const list = tab === "unread" ? n.items.filter((item) => !item.read) : n.items;
  const label = n.unread ? `Notificações: ${n.unread} não ${n.unread === 1 ? "lida" : "lidas"}` : "Notificações";

  return (
    <div className="notif">
      <button
        ref={buttonRef}
        type="button"
        className={`notif-bell${n.unread ? " has-unread" : ""}`}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={label}
        onClick={() => {
          if (!open) n.clearPopups();
          setOpen((v) => !v);
        }}
      >
        <i className="fa-solid fa-bell" aria-hidden="true" />
        {n.unread > 0 && <span className="notif-count">{n.unread > 99 ? "99+" : n.unread}</span>}
        {n.prefs.sound && !n.audioReady && <span className="notif-muted-dot" title="Toque na tela para liberar o som" />}
      </button>

      {open && (
        <div ref={panelRef} className="notif-panel" role="dialog" aria-label="Notificações">
          <header className="notif-head">
            <strong>Notificações</strong>
            <span className={`notif-live${n.live ? " is-on" : ""}`} title={n.live ? "Recebendo em tempo real" : "Conferindo a cada 20 segundos"}>
              <i className="fa-solid fa-circle" aria-hidden="true" /> {n.live ? "ao vivo" : "automático"}
            </span>
            <button type="button" className="notif-icon-btn" aria-label="Fechar" onClick={() => setOpen(false)}>
              <i className="fa-solid fa-xmark" aria-hidden="true" />
            </button>
          </header>

          <div className="notif-tabs" role="tablist">
            {[
              ["unread", `Não lidas${n.unread ? ` (${n.unread})` : ""}`],
              ["all", "Todas"],
              ["settings", "Som e alertas"],
            ].map(([id, text]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={`notif-tab${tab === id ? " is-active" : ""}`} onClick={() => setTab(id)}>
                {id === "settings" && <i className="fa-solid fa-sliders" aria-hidden="true" />} {text}
              </button>
            ))}
          </div>

          {n.prefs.sound && !n.audioReady && tab !== "settings" && (
            <button type="button" className="notif-hint" onClick={() => n.testSound("approved")}>
              <i className="fa-solid fa-volume-high" aria-hidden="true" /> Toque aqui para liberar o som dos avisos neste aparelho.
            </button>
          )}

          {tab === "settings" ? (
            <Settings n={n} />
          ) : (
            <>
              {tab === "unread" && n.unread > 0 && (
                <div className="notif-bar">
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => n.markRead(null)}>
                    <i className="fa-solid fa-check-double" aria-hidden="true" /> Marcar todas como lidas
                  </button>
                </div>
              )}
              <ul className="notif-list">
                {n.status === "loading" && <li className="notif-empty">Carregando…</li>}
                {n.status === "error" && !n.items.length && <li className="notif-empty">Não foi possível carregar agora. Tentando de novo…</li>}
                {n.status === "ready" && !list.length && (
                  <li className="notif-empty">
                    <i className="fa-regular fa-bell" aria-hidden="true" />
                    {tab === "unread" ? "Tudo em dia. Nenhum aviso novo." : "Quando um cliente aprovar ou pedir alteração, o aviso aparece aqui."}
                  </li>
                )}
                {list.map((item) => {
                  const text = describe(item);
                  return (
                    <li key={item.id} className={`notif-item is-${item.kind}${item.read ? "" : " is-unread"}`}>
                      <button type="button" className="notif-item-main" onClick={() => { n.open(item); setOpen(false); }}>
                        <span className="notif-item-icon" aria-hidden="true">
                          <i className={`fa-solid ${item.kind === "approved" ? "fa-circle-check" : "fa-pen-to-square"}`} />
                        </span>
                        <span className="notif-item-text">
                          <strong>{text.title}</strong>
                          <span>{text.body}</span>
                          <time dateTime={item.created_at}>{timeAgo(item.created_at)} · {item.client}</time>
                        </span>
                      </button>
                      <button
                        type="button"
                        className="notif-icon-btn notif-toggle-read"
                        title={item.read ? "Marcar como não lida" : "Marcar como lida"}
                        aria-label={item.read ? "Marcar como não lida" : "Marcar como lida"}
                        onClick={() => (item.read ? n.markUnread(item.id) : n.markRead([item.id]))}
                      >
                        <i className={item.read ? "fa-regular fa-envelope" : "fa-solid fa-check"} aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
                {tab === "all" && n.hasMore && n.items.length > 0 && (
                  <li className="notif-more">
                    <button type="button" className="btn btn-ghost btn-small" onClick={n.loadMore}>
                      Ver mais antigas
                    </button>
                  </li>
                )}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Switch({ checked, onChange, label, hint, disabled }) {
  return (
    <label className={`notif-switch${disabled ? " is-disabled" : ""}`}>
      <span>
        <strong>{label}</strong>
        {hint && <small>{hint}</small>}
      </span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <i aria-hidden="true" />
    </label>
  );
}

function Settings({ n }) {
  const { prefs, push, settings } = n;
  const info = push.info;
  let pushHint = "Avisa no celular ou no computador mesmo com o site fechado.";
  if (info.needsInstall) pushHint = "No iPhone/iPad: toque em Compartilhar › Adicionar à Tela de Início e abra o LUCK pelo ícone.";
  else if (!info.supported) pushHint = "Este navegador não recebe push. Use Chrome, Edge, Firefox ou Safari atualizado.";
  else if (info.permission === "denied") pushHint = "Bloqueado neste navegador. Libere em Configurações do site (cadeado ao lado do endereço).";

  return (
    <div className="notif-settings">
      <section>
        <h4>Neste aparelho</h4>
        <Switch label="Som dos avisos" hint="Toca quando um cliente aprova ou pede alteração." checked={prefs.sound} onChange={(v) => n.setPrefs({ sound: v })} />
        <div className={`notif-volume${prefs.sound ? "" : " is-disabled"}`}>
          <i className="fa-solid fa-volume-low" aria-hidden="true" />
          <input
            type="range"
            min="0.1"
            max="1"
            step="0.05"
            value={prefs.volume}
            disabled={!prefs.sound}
            aria-label="Volume dos avisos"
            onChange={(e) => n.setPrefs({ volume: Number(e.target.value) })}
            onPointerUp={() => n.testSound("approved")}
          />
          <i className="fa-solid fa-volume-high" aria-hidden="true" />
        </div>
        <div className="notif-test">
          <button type="button" className="btn btn-small" onClick={() => n.testSound("approved")}>
            <i className="fa-solid fa-play" aria-hidden="true" /> Som de aprovação
          </button>
          <button type="button" className="btn btn-small" onClick={() => n.testSound("changes_requested")}>
            <i className="fa-solid fa-play" aria-hidden="true" /> Som de alteração
          </button>
        </div>
        <Switch
          label="Repetir enquanto houver não lidas"
          hint="Um toque curto a cada 2 minutos, para nada passar."
          checked={prefs.repeat}
          disabled={!prefs.sound}
          onChange={(v) => n.setPrefs({ repeat: v })}
        />
        <Switch label="Cartão na tela" hint="Mostra o aviso no canto da tela com botão para abrir o pedido." checked={prefs.popups} onChange={(v) => n.setPrefs({ popups: v })} />
        <Switch
          label="Notificações push"
          hint={push.error || pushHint}
          checked={push.on}
          disabled={push.busy || (!push.on && (info.needsInstall || !info.supported))}
          onChange={n.togglePush}
        />
      </section>
      <section>
        <h4>Minha conta</h4>
        <Switch label="Avisos por e-mail" hint="Recebe um e-mail a cada aprovação ou pedido de alteração." checked={settings.email} onChange={n.toggleEmail} />
        <p className="notif-note">
          <i className="fa-brands fa-whatsapp" aria-hidden="true" />{" "}
          {settings.whatsapp ? "WhatsApp da gráfica cadastrado." : "WhatsApp da gráfica ainda não cadastrado (Configurações)."}
          {settings.devices > 0 && ` · ${settings.devices} ${settings.devices === 1 ? "aparelho recebe" : "aparelhos recebem"} push nesta conta.`}
        </p>
      </section>
    </div>
  );
}
