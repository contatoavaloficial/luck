// Central de notificações da gráfica: guarda a lista, avisa quando chega algo novo
// (som, vibração, cartão na tela, aviso do sistema, contador no título e no ícone)
// e oferece as ações (abrir, marcar como lida...) para o sino (NotificationBell).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { describe, listNotifications, markRead as apiMarkRead, markUnread as apiMarkUnread, setNotifyEmail } from "./api.js";
import { audioUnlocked, onAudioUnlock, playAlert, unlockAudio } from "./sound.js";
import { currentSubscription, disablePush, enablePush, pushInfo, registerWorker, showLocalNotification } from "./push.js";
import { listenNotifications } from "./realtime.js";
import "./notifications.css";

const Ctx = createContext(null);
export const useNotifications = () => useContext(Ctx);

const PREFS_KEY = "luck:avisos:v1";
const DEFAULT_PREFS = { sound: true, volume: 0.8, repeat: false, popups: true };
const POLL_VISIBLE = 20000;
const POLL_HIDDEN = 60000;
const REPEAT_MS = 2 * 60 * 1000;

function readPrefs() {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") };
  } catch {
    return DEFAULT_PREFS;
  }
}

const BASE_TITLE_RE = /^\(\d+\+?\)\s/;
const appLink = (orderId) => `${window.location.origin}${import.meta.env.BASE_URL || "/"}#/aprovacoes/${orderId}`;

export default function NotificationsProvider({ shop, go, children }) {
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [settings, setSettings] = useState({ email: true, whatsapp: false, devices: 0 });
  const [status, setStatus] = useState("loading"); // loading | ready | error
  const [hasMore, setHasMore] = useState(false);
  const [prefs, setPrefsState] = useState(readPrefs);
  const [popups, setPopups] = useState([]);
  const [audioReady, setAudioReady] = useState(audioUnlocked);
  const [push, setPush] = useState({ on: false, busy: false, error: "", info: pushInfo() });
  const [live, setLive] = useState(false);

  const lastId = useRef(null); // maior id já visto (null = primeira carga)
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const refreshing = useRef(null);

  const setPrefs = useCallback((patch) => {
    setPrefsState((current) => {
      const next = { ...current, ...patch };
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      } catch {
        // sem armazenamento: vale até fechar a página
      }
      return next;
    });
  }, []);

  /** Avisa que chegou algo novo: som, vibração, cartão e aviso do sistema. */
  const announce = useCallback((fresh) => {
    const p = prefsRef.current;
    const urgent = fresh.some((item) => item.kind === "changes_requested");
    window.dispatchEvent(new CustomEvent("luck:notification")); // painel e pedido aberto se atualizam
    if (p.sound) playAlert(urgent ? "changes_requested" : "approved", p.volume);
    try {
      navigator.vibrate?.(urgent ? [200, 90, 200, 90, 320] : [160, 80, 160]);
    } catch {
      // sem vibração
    }
    if (p.popups) {
      setPopups((current) => [...fresh.slice(0, 3).map((item) => ({ ...item, key: `${item.id}-${Date.now()}` })), ...current].slice(0, 4));
    }
    if (document.visibilityState !== "visible") {
      fresh.slice(0, 3).forEach((item) => {
        const text = describe(item);
        showLocalNotification({ id: item.id, kind: item.kind, title: text.title, body: text.body, url: appLink(item.order_id) });
      });
    }
  }, []);

  const refresh = useCallback(() => {
    if (refreshing.current) return refreshing.current;
    refreshing.current = listNotifications(null, 30)
      .then((data) => {
        const list = data?.items || [];
        const maxId = list.reduce((max, item) => Math.max(max, item.id), 0);
        if (lastId.current !== null) {
          const fresh = list.filter((item) => item.id > lastId.current && !item.read);
          if (fresh.length) announce(fresh);
        }
        lastId.current = Math.max(lastId.current || 0, maxId);
        setItems((current) => {
          // mantém as páginas antigas já carregadas
          const older = current.filter((item) => item.id < (list.at(-1)?.id ?? 0));
          return [...list, ...older];
        });
        setHasMore((current) => current || list.length === 30);
        setUnread(data?.unread || 0);
        if (data?.settings) setSettings(data.settings);
        setStatus("ready");
      })
      .catch((error) => {
        console.warn("Notificações:", error.message);
        setStatus((current) => (current === "ready" ? current : "error"));
      })
      .finally(() => {
        refreshing.current = null;
      });
    return refreshing.current;
  }, [announce]);

  const loadMore = useCallback(async () => {
    const last = items.at(-1);
    if (!last) return;
    const data = await listNotifications(last.id, 30);
    const list = data?.items || [];
    setItems((current) => [...current, ...list.filter((item) => !current.some((c) => c.id === item.id))]);
    setHasMore(list.length === 30);
  }, [items]);

  // Primeira carga, tempo real e conferência periódica (rede de segurança).
  useEffect(() => {
    refresh();
    const stop = listenNotifications(shop?.id, () => refresh(), (s) => setLive(s === "SUBSCRIBED"));
    let timer;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        refresh();
        schedule();
      }, document.visibilityState === "visible" ? POLL_VISIBLE : POLL_HIDDEN);
    };
    schedule();
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
      schedule();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", refresh);
    return () => {
      stop();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", refresh);
    };
  }, [shop?.id, refresh]);

  // Push recebido com o site aberto: o service worker avisa e a lista atualiza na hora.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return undefined;
    registerWorker();
    currentSubscription().then((sub) => setPush((p) => ({ ...p, on: Boolean(sub) && Notification.permission === "granted" })));
    const onMessage = (event) => {
      const data = event.data || {};
      if (data.type === "luck:notification") refresh();
      if (data.type === "luck:open" && data.order) go?.(`#/aprovacoes/${data.order}`);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [refresh, go]);

  // Áudio liberado no primeiro toque/clique/tecla.
  useEffect(() => {
    const off = onAudioUnlock(() => setAudioReady(true));
    const gesture = () => unlockAudio();
    ["pointerdown", "keydown", "touchend"].forEach((name) => window.addEventListener(name, gesture, { passive: true }));
    return () => {
      off();
      ["pointerdown", "keydown", "touchend"].forEach((name) => window.removeEventListener(name, gesture));
    };
  }, []);

  // Contador no título da aba e no ícone do app instalado.
  useEffect(() => {
    const base = document.title.replace(BASE_TITLE_RE, "");
    document.title = unread > 0 ? `(${unread > 99 ? "99+" : unread}) ${base}` : base;
    try {
      if (unread > 0) navigator.setAppBadge?.(unread);
      else navigator.clearAppBadge?.();
    } catch {
      // sem suporte
    }
  }, [unread]);
  // Outras telas trocam o título da aba: o contador volta logo em seguida.
  const unreadRef = useRef(unread);
  unreadRef.current = unread;
  useEffect(() => {
    const titleEl = document.querySelector("title");
    if (!titleEl || typeof MutationObserver === "undefined") return undefined;
    const observer = new MutationObserver(() => {
      const count = unreadRef.current;
      if (count > 0 && !BASE_TITLE_RE.test(document.title)) document.title = `(${count > 99 ? "99+" : count}) ${document.title}`;
    });
    observer.observe(titleEl, { childList: true, characterData: true, subtree: true });
    return () => {
      observer.disconnect();
      document.title = document.title.replace(BASE_TITLE_RE, "");
    };
  }, []);

  // Lembrete enquanto houver avisos não lidos (opcional).
  useEffect(() => {
    if (!prefs.repeat || !prefs.sound || unread === 0) return undefined;
    const timer = setInterval(() => playAlert("reminder", prefsRef.current.volume), REPEAT_MS);
    return () => clearInterval(timer);
  }, [prefs.repeat, prefs.sound, unread]);

  const markRead = useCallback(async (ids) => {
    const set = ids ? new Set(ids) : null;
    setItems((current) => current.map((item) => (!set || set.has(item.id) ? { ...item, read: true } : item)));
    setPopups((current) => current.filter((p) => set && !set.has(p.id)));
    try {
      setUnread(await apiMarkRead(ids));
    } catch {
      refresh();
    }
  }, [refresh]);

  const markUnread = useCallback(async (id) => {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, read: false } : item)));
    setUnread((n) => n + 1);
    try {
      await apiMarkUnread(id);
    } finally {
      refresh();
    }
  }, [refresh]);

  const open = useCallback(
    (item) => {
      if (!item.read) markRead([item.id]);
      setPopups((current) => current.filter((p) => p.id !== item.id));
      go?.(`#/aprovacoes/${item.order_id}`);
    },
    [go, markRead],
  );

  const togglePush = useCallback(async () => {
    setPush((p) => ({ ...p, busy: true, error: "" }));
    try {
      if (push.on) {
        await disablePush();
        setPush((p) => ({ ...p, on: false, busy: false, info: pushInfo() }));
      } else {
        await enablePush();
        setPush((p) => ({ ...p, on: true, busy: false, info: pushInfo() }));
      }
      refresh();
    } catch (error) {
      setPush((p) => ({ ...p, busy: false, error: error.message, info: pushInfo() }));
    }
  }, [push.on, refresh]);

  const toggleEmail = useCallback(async () => {
    const next = !settings.email;
    setSettings((s) => ({ ...s, email: next }));
    try {
      await setNotifyEmail(next);
    } catch {
      setSettings((s) => ({ ...s, email: !next }));
    }
  }, [settings.email]);

  const value = useMemo(
    () => ({
      items, unread, settings, status, hasMore, prefs, audioReady, push, live,
      refresh, loadMore, markRead, markUnread, open, setPrefs, togglePush, toggleEmail,
      clearPopups: () => setPopups([]),
      testSound: (kind) => {
        unlockAudio();
        setTimeout(() => playAlert(kind, prefsRef.current.volume), 30);
      },
    }),
    [items, unread, settings, status, hasMore, prefs, audioReady, push, live, refresh, loadMore, markRead, markUnread, open, setPrefs, togglePush, toggleEmail],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <NotificationPopups popups={popups} onOpen={open} onClose={(key) => setPopups((c) => c.filter((p) => p.key !== key))} />
    </Ctx.Provider>
  );
}

/** Cartões que aparecem no canto da tela quando chega um aviso novo. */
function NotificationPopups({ popups, onOpen, onClose }) {
  useEffect(() => {
    if (!popups.length) return undefined;
    const timers = popups.map((p) => setTimeout(() => onClose(p.key), p.kind === "changes_requested" ? 25000 : 15000));
    return () => timers.forEach(clearTimeout);
  }, [popups, onClose]);

  if (!popups.length) return null;
  return (
    <div className="notif-popups" role="status" aria-live="assertive">
      {popups.map((item) => {
        const text = describe(item);
        return (
          <div key={item.key} className={`notif-pop is-${item.kind}`}>
            <span className="notif-pop-icon" aria-hidden="true">
              <i className={`fa-solid ${item.kind === "approved" ? "fa-circle-check" : "fa-pen-to-square"}`} />
            </span>
            <div className="notif-pop-text">
              <strong>{text.title}</strong>
              <span>{text.body}</span>
            </div>
            <div className="notif-pop-actions">
              <button type="button" className="btn btn-primary btn-small" onClick={() => onOpen(item)}>
                Abrir
              </button>
              <button type="button" className="notif-icon-btn" aria-label="Fechar aviso" onClick={() => onClose(item.key)}>
                <i className="fa-solid fa-xmark" aria-hidden="true" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
