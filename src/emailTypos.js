// Sugere a correção de e-mails digitados errado (ex.: "fulano@gmial.com" → "fulano@gmail.com").
// O código de entrada vai para o e-mail: um erro aqui deixa a pessoa sem acesso.

const DOMAINS = [
  "gmail.com", "hotmail.com", "outlook.com", "yahoo.com.br", "yahoo.com", "icloud.com", "live.com",
  "hotmail.com.br", "outlook.com.br", "bol.com.br", "uol.com.br", "terra.com.br", "msn.com", "me.com",
];

// Erros comuns que a distância de letras não pega bem.
const FIXES = {
  "gmail.com.br": "gmail.com", "gmail.co": "gmail.com", "gmail.con": "gmail.com", "gmail.cm": "gmail.com",
  "gmail.om": "gmail.com", "gmai.com": "gmail.com", "gmal.com": "gmail.com", "gamil.com": "gmail.com",
  "gnail.com": "gmail.com", "gam.com": "gmail.com", "gmil.com": "gmail.com", "gemail.com": "gmail.com", "gmial.com": "gmail.com", "gmaill.com": "gmail.com", "g.mail.com": "gmail.com",
  "hotmail.co": "hotmail.com", "hotmal.com": "hotmail.com", "hotmial.com": "hotmail.com", "hotamil.com": "hotmail.com",
  "hotmail.con": "hotmail.com", "homail.com": "hotmail.com", "otmail.com": "hotmail.com",
  "outlok.com": "outlook.com", "outloo.com": "outlook.com", "outlook.con": "outlook.com",
  "yahoo.com.b": "yahoo.com.br", "yaho.com.br": "yahoo.com.br", "yahoo.combr": "yahoo.com.br",
  "icloud.co": "icloud.com", "iclod.com": "icloud.com",
};

function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}

/** Devolve o e-mail corrigido, ou "" se o e-mail parece certo. */
export function suggestEmail(raw) {
  const email = String(raw || "").trim().toLowerCase().replace(/\s+/g, "");
  const at = email.lastIndexOf("@");
  if (at < 1) return "";
  const user = email.slice(0, at);
  const domain = email.slice(at + 1).replace(/\.+$/, "").replace(/,/g, ".");
  if (!domain || DOMAINS.includes(domain)) return domain !== email.slice(at + 1) ? `${user}@${domain}` : "";
  if (FIXES[domain]) return `${user}@${FIXES[domain]}`;
  let best = "";
  let bestScore = 3;
  for (const known of DOMAINS) {
    const score = distance(domain, known);
    if (score < bestScore) {
      best = known;
      bestScore = score;
    }
  }
  // só sugere quando está bem perto (1 letra; 2 para domínios longos)
  if (best && (bestScore === 1 || (bestScore === 2 && best.length >= 9))) return `${user}@${best}`;
  // Nome do provedor torto com qualquer final (gam.com, gmal.com.br, hotmial.net, outlok.com.br...):
  // mesma primeira letra e no máximo 3 letras de diferença do nome dos maiores provedores.
  const label = domain.split(".")[0];
  const tld = domain.slice(label.length + 1);
  const common = ["com", "com.br", "co", "con", "cm", "om", "br", "net", "c", "co.br"];
  if (common.includes(tld) || tld === "") {
    for (const [name, target] of [["gmail", "gmail.com"], ["hotmail", "hotmail.com"], ["outlook", "outlook.com"], ["yahoo", "yahoo.com.br"], ["icloud", "icloud.com"]]) {
      if (label !== name && label[0] === name[0] && label.length >= 3 && distance(label, name) <= (name.length >= 7 ? 3 : 2)) return `${user}@${target}`;
      if (label === name && domain !== target && !DOMAINS.includes(domain)) return `${user}@${target}`;
    }
  }
  return "";
}
