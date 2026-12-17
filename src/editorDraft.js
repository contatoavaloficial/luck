// Salvamento automático do editor: o mockup em andamento fica guardado NESTE aparelho
// (IndexedDB do navegador), por gráfica e por pessoa. Se a página fechar, travar ou a internet
// cair, o editor oferece recuperar o trabalho na próxima vez. Nada disto vai para o servidor:
// o envio para aprovação continua sendo o "salvar" oficial (versões no banco).

import { loadImage } from "./artFiles.js";

const DB = "aval-editor";
const STORE = "rascunhos";
const VERSION = 1;

function open() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("sem IndexedDB"));
    const request = indexedDB.open(DB, VERSION);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    return undefined;
  });
}

async function run(mode, action) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

const ART_FIELDS = ["src", "file", "fileName", "width", "height", "vector", "lowRes", "zoom", "ox", "oy", "rot", "remote", "originalUrl", "locked"];

/** Grava o estado do editor (sem as imagens já decodificadas, que são refeitas ao recuperar). */
export function saveDraft(key, { name, design, arts, openSpinning, linked, clean }) {
  const storedArts = Object.fromEntries(
    Object.entries(arts).map(([part, art]) => [part, Object.fromEntries(ART_FIELDS.filter((field) => art[field] !== undefined).map((field) => [field, art[field]]))]),
  );
  const record = { name, design, openSpinning, linked: linked || null, clean: Boolean(clean), arts: storedArts, savedAt: new Date().toISOString() };
  return run("readwrite", (store) => store.put(record, key));
}

export const readDraft = (key) => run("readonly", (store) => store.get(key)).catch(() => null);
export const clearDraft = (key) => run("readwrite", (store) => store.delete(key)).catch(() => {});

/** Refaz as artes de um rascunho (imagens prontas para o 3D). As que não abrirem ficam de fora. */
export async function restoreArts(stored) {
  const entries = await Promise.all(
    Object.entries(stored || {}).map(async ([part, art]) => {
      try {
        const remoteUrl = !String(art.src || "").startsWith("data:");
        const img = await loadImage(art.src, remoteUrl);
        return [part, { ...art, id: `rascunho-${part}-${Date.now()}`, img }];
      } catch {
        return null;
      }
    }),
  );
  return Object.fromEntries(entries.filter(Boolean));
}

/** O rascunho tem algo que vale recuperar? */
export const hasContent = (draft) =>
  Boolean(draft) && (Object.keys(draft.arts || {}).length > 0 || Boolean(draft.name?.trim()) || Boolean(draft.linked));
