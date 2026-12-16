// Assistente de edição por comando escrito ("Troque o número 78 por 80").
//
// Entende pedidos simples em português e muda SÓ a camada mencionada (ou a selecionada).
// Roda no navegador, sem chamar a IA e sem gastar crédito: as camadas já estão separadas.
// Devolve uma proposta { message, apply(doc) -> doc novo, destructive, targets } ou { error }.
// Operações destrutivas (remover) pedem confirmação na tela antes de aplicar.

const COLOR_NAMES = {
  azul: "#1e4fd8", "azul claro": "#4fa3ff", "azul escuro": "#0b2a6b", "azul marinho": "#0b1f4d",
  verde: "#14a44d", "verde claro": "#59d98e", "verde escuro": "#0b5d2a", "verde limão": "#a6e22e",
  vermelho: "#d62828", vinho: "#7a1022", bordô: "#7a1022", rosa: "#e75480", pink: "#ff3e9a",
  amarelo: "#ffd200", dourado: "#d4a017", laranja: "#f77f00", roxo: "#6a2c91", lilás: "#b48ee0",
  preto: "#111111", branco: "#ffffff", cinza: "#8a8f98", prata: "#c0c0c0", marrom: "#7b4a2a", bege: "#e8d8b8",
};
// Faixa de matiz de cada nome (para achar "o azul" na arte, seja qual for o tom exato).
const HUES = {
  vermelho: [[345, 360], [0, 12]], vinho: [[330, 360], [0, 10]], bordô: [[330, 360], [0, 10]], laranja: [[13, 40]],
  amarelo: [[41, 64]], dourado: [[35, 55]], verde: [[65, 165]], "verde claro": [[65, 165]], "verde escuro": [[65, 165]], "verde limão": [[60, 100]],
  azul: [[166, 255]], "azul claro": [[166, 255]], "azul escuro": [[166, 255]], "azul marinho": [[200, 250]],
  roxo: [[256, 300]], lilás: [[256, 300]], rosa: [[301, 344]], pink: [[301, 344]], marrom: [[10, 40]],
};

const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

function hsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

/** A cor (hex) é do tipo do nome? ("azul", "preto"...) */
export function colorMatches(hex, name) {
  const { h, s, l } = hsl(hex);
  const key = norm(name);
  if (key === "preto") return l < 0.15;
  if (key === "branco") return l > 0.9;
  if (key === "cinza" || key === "prata") return s < 0.12 && l >= 0.15 && l <= 0.9;
  const ranges = Object.entries(HUES).find(([k]) => norm(k) === key)?.[1];
  if (!ranges || s < 0.18 || l < 0.08 || l > 0.95) return false;
  return ranges.some(([a, b]) => h >= a && h <= b);
}

function colorValue(text) {
  const t = norm(text).replace(/^(a cor |o |a |cor )/, "");
  const hex = t.match(/#[0-9a-f]{6}\b/);
  if (hex) return { name: hex[0], hex: hex[0] };
  const name = Object.keys(COLOR_NAMES).sort((a, b) => b.length - a.length).find((k) => t === norm(k) || t.startsWith(`${norm(k)} `) || t === `${norm(k)}s`);
  return name ? { name, hex: COLOR_NAMES[name] } : null;
}

const label = (layer) => (layer.type === "text" ? `“${layer.text.content}”` : layer.name);

/** Acha a(s) camada(s) que o pedido menciona. */
export function findTargets(doc, phrase, selectedId) {
  const p = norm(phrase).replace(/^(o|a|os|as|do|da|no|na)\s+/, "");
  const layers = doc.layers.filter((l) => l.visible !== false);
  const selected = doc.layers.find((l) => l.id === selectedId);
  if (!p || /^(isso|isto|selecionad[oa]|camada selecionada|elemento selecionado)$/.test(p)) return selected ? [selected] : [];
  const texts = layers.filter((l) => l.type === "text");
  // por posição: "texto inferior", "frase de baixo", "texto de cima"
  const byY = (list) => [...list].sort((a, b) => a.y - b.y);
  if (/(inferior|de baixo|embaixo|rodape|ultima linha)/.test(p)) {
    const pool = /(texto|frase|linha|escrita)/.test(p) || !/(logo|imagem|elemento)/.test(p) ? texts : layers;
    const last = byY(pool).pop();
    return last ? [last] : [];
  }
  if (/(superior|de cima|no topo|primeira linha)/.test(p)) {
    const pool = /(logo|imagem|elemento)/.test(p) ? layers.filter((l) => l.type !== "background") : texts;
    const first = byY(pool)[0];
    return first ? [first] : [];
  }
  const words = p.replace(/^(numero|texto|frase|nome|palavra|logo|logotipo|logomarca|patrocinador|patrocinio|imagem|elemento|assinatura)\s*/, "").trim();
  // texto exato ou que contém o trecho
  if (words) {
    const exact = texts.filter((l) => norm(l.text.content) === words);
    if (exact.length) return exact;
    const contains = texts.filter((l) => norm(l.text.content).includes(words));
    if (contains.length) return contains;
    const named = layers.filter((l) => norm(l.name).includes(words) || (l.texts || []).some((t) => norm(t).includes(words)));
    if (named.length) return named;
  }
  if (/^(logo|logotipo|logomarca|marca)/.test(p)) return layers.filter((l) => /logo|marca|escudo|emblema/.test(norm(l.name))).slice(0, 1);
  if (/^(patrocinador|patrocinio)/.test(p)) return layers.filter((l) => /patroc|sponsor/.test(norm(l.name)));
  if (/^(assinatura)/.test(p)) return layers.filter((l) => /assinatura|signature/.test(norm(l.name)) || (l.type === "text" && /brush|script/i.test(l.text.font)));
  if (/^(fundo)/.test(p)) return layers.filter((l) => l.type === "background");
  if (/^(numero)/.test(p)) return texts.filter((l) => /^\d+$/.test(l.text.content.trim()));
  if (/^(texto|frase)$/.test(p) && selected?.type === "text") return [selected];
  return [];
}

const update = (doc, ids, fn) => ({ ...doc, layers: doc.layers.map((l) => (ids.includes(l.id) ? fn(l) : l)) });

/** Interpreta o pedido. */
export function interpret(command, doc, selectedId) {
  const raw = String(command || "").trim();
  const c = norm(raw).replace(/[.!?]+$/, "");
  if (!c) return { error: "Escreva o que mudar." };
  const keepRest = " O resto da arte não muda.";

  // 1. Trocar texto/número: "troque o número 78 por 80", "mude 'Rádio' para 'Radio'"
  let m = raw.match(/^(?:troque|troca|trocar|mude|muda|mudar|altere|altera|alterar|substitua|substituir|substitui|coloque|escreva)\s+(?:o |a )?(?:numero |número |texto |nome |palavra |frase )?["“']?(.+?)["”']?\s+(?:por|para|pra)\s+["“']?(.+?)["”']?\s*[.!]?$/i);
  if (m && !colorValue(m[1]) && !/^(a )?cor\b/i.test(m[1])) {
    const from = m[1].trim();
    const to = m[2].trim();
    const nf = norm(from);
    const targets = doc.layers.filter((l) => l.type === "text" && norm(l.text.content).includes(nf));
    if (!targets.length) {
      const drawn = doc.layers.filter((l) => l.type !== "text" && ((l.texts || []).some((t) => norm(t).includes(nf)) || norm(l.name).includes(nf)));
      if (drawn.length) {
        return { error: `“${from}” veio como desenho (camada ${drawn[0].name}), não como texto editável. Oculte essa camada e use “Adicionar texto” para escrever “${to}” no lugar.` };
      }
      return { error: `Não achei “${from}” nos textos da arte.` };
    }
    return {
      message: `Trocar “${from}” por “${to}” em ${targets.length === 1 ? label(targets[0]) : `${targets.length} textos`}.${keepRest}`,
      targets: targets.map((t) => t.id),
      apply: (d) =>
        update(d, targets.map((t) => t.id), (l) => {
          const re = new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
          const content = re.test(l.text.content) ? l.text.content.replace(re, to) : l.text.content.replace(new RegExp(nf, "i"), to);
          return { ...l, text: { ...l.text, content } };
        }),
    };
  }

  // 2. Trocar cor: "altere o azul para verde", "mude a cor do número para branco"
  m = c.match(/^(?:troque|troca|mude|muda|altere|altera|substitua|deixe|pinte)\s+(?:a cor\s+)?(?:d[oa]s?\s+(.+?)\s+)?(?:o |a |de |do |da )?(?:cor\s+)?([a-z#0-9 ]+?)\s+(?:por|para|pra|de)\s+([a-z#0-9 ]+)$/);
  const colorTo = m && colorValue(m[3]);
  if (m && colorTo) {
    const fromColor = colorValue(m[2]);
    const scope = m[1] ? findTargets(doc, m[1], selectedId) : null;
    if (m[1] && !scope.length) return { error: `Não achei “${m[1]}” na arte.` };
    if (!fromColor && !scope) {
      // "mude o número para branco" (cai aqui quando m[2] é o alvo e não uma cor)
      const targets = findTargets(doc, m[2], selectedId);
      if (!targets.length) return { error: `Não entendi qual cor ou elemento mudar.` };
      return recolorWhole(targets, colorTo, keepRest);
    }
    if (!fromColor) return recolorWhole(scope, colorTo, keepRest);
    const pool = scope || doc.layers;
    const changes = [];
    for (const l of pool) {
      if (l.type === "text") {
        if (colorMatches(l.text.fill, fromColor.name) || l.text.fill === fromColor.hex) changes.push([l.id, "text"]);
      } else {
        const hits = (l.colors || []).filter((hex) => colorMatches(hex, fromColor.name) || hex === fromColor.hex);
        if (hits.length) changes.push([l.id, hits]);
      }
    }
    if (!changes.length) return { error: `Não achei ${fromColor.name} ${scope ? "nesse elemento" : "na arte"}.` };
    return {
      message: `Trocar ${fromColor.name} por ${colorTo.name} em ${changes.length} ${changes.length === 1 ? "camada" : "camadas"}.${keepRest}`,
      targets: changes.map(([id]) => id),
      apply: (d) =>
        update(d, changes.map(([id]) => id), (l) => {
          const hit = changes.find(([id]) => id === l.id)[1];
          if (hit === "text") return { ...l, text: { ...l.text, fill: colorTo.hex } };
          const recolor = { ...(l.recolor || {}) };
          hit.forEach((hex) => (recolor[hex] = colorTo.hex));
          return { ...l, recolor };
        }),
    };
  }

  // 3. Mover: "mova o patrocinador um pouco para cima"
  m = c.match(/^(?:mova|move|mover|suba|desca|desça|empurre|leve|coloque)\s+(.*?)\s*(um pouco|bem|muito|pouquinho|um pouquinho)?\s*(?:mais\s+)?(?:para|pra)\s+(?:a |o )?(cima|baixo|esquerda|direita)$/);
  if (m) {
    const targets = findTargets(doc, m[1] || "isso", selectedId);
    if (!targets.length) return { error: m[1] ? `Não achei “${m[1]}” na arte.` : "Selecione uma camada ou diga qual mover." };
    const factor = /pouquinho/.test(m[2] || "") ? 0.01 : /bem|muito/.test(m[2] || "") ? 0.08 : 0.025;
    const step = Math.max(doc.width, doc.height) * factor;
    const [dx, dy] = { cima: [0, -step], baixo: [0, step], esquerda: [-step, 0], direita: [step, 0] }[m[3]];
    return {
      message: `Mover ${targets.map(label).join(", ")} para ${m[3]}.${keepRest}`,
      targets: targets.map((t) => t.id),
      apply: (d) => update(d, targets.map((t) => t.id), (l) => ({ ...l, x: l.x + dx, y: l.y + dy })),
    };
  }

  // 4. Tamanho: "aumente o tamanho da frase", "diminua o logo"
  m = c.match(/^(aumente|aumenta|aumentar|amplie|diminua|diminui|diminuir|reduza|reduz)\s+(?:um pouco\s+)?(?:o tamanho\s+)?(?:d[oa]s?\s+)?(.*?)(\s+um pouco|\s+bem)?$/);
  if (m) {
    const targets = findTargets(doc, m[2] || "isso", selectedId);
    if (!targets.length) return { error: m[2] ? `Não achei “${m[2]}” na arte.` : "Selecione uma camada ou diga qual mudar." };
    const grow = /^(aument|ampli)/.test(m[1]);
    const k = grow ? (/bem/.test(m[3] || "") ? 1.3 : 1.15) : /bem/.test(m[3] || "") ? 0.75 : 0.87;
    return {
      message: `${grow ? "Aumentar" : "Diminuir"} ${targets.map(label).join(", ")}.${keepRest}`,
      targets: targets.map((t) => t.id),
      apply: (d) => update(d, targets.map((t) => t.id), (l) => scaleLayer(l, k)),
    };
  }

  // 5. Remover: "remova o texto inferior"
  m = c.match(/^(?:remova|remove|remover|apague|apaga|apagar|tire|tira|tirar|exclua|exclui|delete)\s+(.+)$/);
  if (m) {
    const targets = findTargets(doc, m[1], selectedId);
    if (!targets.length) return { error: `Não achei “${m[1]}” na arte.` };
    return {
      destructive: true,
      message: `Remover ${targets.map(label).join(", ")}. Confira na prévia: a camada some da arte (dá para desfazer).`,
      targets: targets.map((t) => t.id),
      apply: (d) => ({ ...d, layers: d.layers.filter((l) => !targets.some((t) => t.id === l.id)) }),
      preview: (d) => update(d, targets.map((t) => t.id), (l) => ({ ...l, visible: false })),
    };
  }

  // 6. Substituir logotipo/imagem: abre o seletor de arquivo na tela
  m = c.match(/^(?:substitua|substituir|troque|trocar|mude)\s+(?:o |a )?(logo|logotipo|logomarca|marca|imagem|patrocinador|escudo)(.*)$/);
  if (m) {
    const targets = findTargets(doc, `${m[1]}${m[2]}`, selectedId);
    const target = targets[0] || doc.layers.find((l) => l.id === selectedId && l.type !== "text");
    if (!target) return { error: "Selecione a camada do logotipo e tente de novo." };
    return { replaceImage: target.id, message: `Escolha a nova imagem para ${label(target)}. Ela ocupa o mesmo lugar e tamanho.` };
  }

  if (/mantenha|mantem|o resto|exatamente igual/.test(c)) return { error: "Tudo o que você não pedir fica igual. Diga o que mudar, por exemplo: Troque o número 78 por 80." };
  return { error: "Não entendi. Exemplos: “Troque o número 78 por 80”, “Altere o azul para verde”, “Mova o patrocinador um pouco para cima”, “Remova o texto inferior”." };
}

function recolorWhole(targets, colorTo, keepRest) {
  return {
    message: `Pintar ${targets.map(label).join(", ")} de ${colorTo.name}.${keepRest}`,
    targets: targets.map((t) => t.id),
    apply: (d) =>
      update(d, targets.map((t) => t.id), (l) => {
        if (l.type === "text") return { ...l, text: { ...l.text, fill: colorTo.hex } };
        const recolor = {};
        (l.colors || []).forEach((hex) => (recolor[hex] = colorTo.hex));
        return { ...l, recolor };
      }),
  };
}

/** Muda o tamanho mantendo o centro. */
export function scaleLayer(l, k) {
  if (l.type === "text") return { ...l, text: { ...l.text, size: +(l.text.size * k).toFixed(2), spacing: (l.text.spacing || 0) * k } };
  const w = l.w * k;
  const h = l.h * k;
  return { ...l, x: l.x - (w - l.w) / 2, y: l.y - (h - l.h) / 2, w, h };
}
