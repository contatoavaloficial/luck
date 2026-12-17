// Testes do banco (supabase/setup.sql) num Postgres local em memória (PGlite).
// Não toca no Supabase de verdade.   Uso:  npm run test:db
//
// A base (papéis e esquemas do Supabase + setup.sql) vem de base-local.mjs.

import { createLocalDb, runAs } from "./base-local.mjs";

const db = await createLocalDb();

/* ------------------------------ utilidades ------------------------------ */

let passed = 0;
const failures = [];
function check(name, condition, detail = "") {
  if (condition) passed += 1;
  else failures.push(`${name}${detail ? ` → ${detail}` : ""}`);
}

const U = {
  luck: "11111111-1111-4111-8111-111111111111",
  outra: "22222222-2222-4222-8222-222222222222",
  semConvite: "33333333-3333-4333-8333-333333333333",
  naoConfirmado: "44444444-4444-4444-8444-444444444444",
  equipe: "55555555-5555-4555-8555-555555555555",
};

/** Executa como um papel do Supabase: anônimo ou um usuário logado. Devolve linhas ou { error }. */
async function as(user, sql, params = []) {
  try {
    return (await runAs(db, user, sql, params)).rows;
  } catch (error) {
    return { error: error.message };
  }
}
const admin = async (sql, params = []) => (await db.query(sql, params)).rows;
const rpc = async (user, call, params = []) => {
  const rows = await as(user, `select ${call} as r`, params);
  return rows.error ? rows : rows[0].r;
};
const resetLimits = () => admin("delete from public.rate_limits");

const uuid = async () => (await admin("select gen_random_uuid() as id"))[0].id;
const folder = () => Array.from({ length: 20 }, () => "abcdefghijkmnpqrstuvwxyz23456789"[Math.floor(Math.random() * 32)]).join("");
const DESIGN = { gender: "masc", style: "manga", colors: { Frente: "#ffffff" } };

/** Envia os arquivos de uma versão (como o site faz) e devolve a pasta. */
async function uploadVersion(user, shop, order, files = ["frente.webp", "orig-a1b2c3.png", "mockup.webp"]) {
  const dir = folder();
  for (const file of files) {
    const out = await as(user, "insert into storage.objects (bucket_id, name) values ('pedidos', $1)", [`${shop}/${order}/${dir}/${file}`]);
    if (out.error) return { error: out.error };
  }
  return dir;
}
const ARTS = { Frente: { file: "frente.webp", original: "orig-a1b2c3.png", name: "logo do cliente.png", zoom: 1, ox: 0, oy: 0 } };

/* -------------------------------- cenário -------------------------------- */

await admin(
  `insert into auth.users values
   ($1, 'luckfrost100@gmail.com', now()), ($2, 'contato@outragrafica.com', now()),
   ($3, 'curioso@exemplo.com', now()), ($4, 'pendente@exemplo.com', null), ($5, 'equipe@exemplo.com', now())`,
  Object.values(U),
);
await admin("insert into public.shop_invites (email, shop_name) values ('contato@outragrafica.com', 'Outra Gráfica'), ('pendente@exemplo.com', 'Pendente')");

// A. Entrada nas gráficas
check("anônimo não chama join_shop", (await rpc(null, "public.join_shop()")).error?.includes("permission denied"));
check("conta sem convite não entra", (await rpc(U.semConvite, "public.join_shop()")) === null);
check("e-mail convidado mas não confirmado não entra", (await rpc(U.naoConfirmado, "public.join_shop()")) === null);
const luck = await rpc(U.luck, "public.join_shop()");
check("dona do LUCK entra e vira owner", luck?.name === "LUCK" && luck.role === "owner", JSON.stringify(luck));
const luck2 = await rpc(U.luck, "public.join_shop()");
check("entrar de novo não cria outra gráfica", luck2?.id === luck.id && (await admin("select count(*)::int n from public.shops"))[0].n === 1);
const outra = await rpc(U.outra, "public.join_shop()");
check("segunda gráfica é separada", outra?.name === "Outra Gráfica" && outra.id !== luck.id);
check("conta sem gráfica não cria pedido", (await rpc(U.semConvite, "public.create_order($1,'a','b','','','x','{}','{}',null)", [await uuid()])).error?.includes("no_shop"));

// equipe: a dona convida, a pessoa entra como staff
await rpc(U.luck, "public.invite_member('Equipe@Exemplo.com')");
const staff = await rpc(U.equipe, "public.join_shop()");
check("convidada entra como equipe da mesma gráfica", staff?.id === luck.id && staff.role === "staff", JSON.stringify(staff));
check("equipe não convida ninguém", (await rpc(U.equipe, "public.invite_member('x@y.com')")).error?.includes("forbidden"));
check("outra gráfica não vê convites do LUCK", (await as(U.outra, "select * from public.shop_invites")).length === 0);

// B. Armazenamento
const order1 = await uuid();
const dir1 = await uploadVersion(U.luck, luck.id, order1);
check("gráfica envia para a própria pasta", typeof dir1 === "string", dir1?.error);
check("gráfica não envia para a pasta de outra", (await uploadVersion(U.luck, outra.id, order1)).error?.includes("row-level security"));
check("anônimo não envia arquivos", (await uploadVersion(null, luck.id, order1)).error?.includes("row-level security"));
check("conta sem gráfica não envia arquivos", (await uploadVersion(U.semConvite, luck.id, order1)).error?.includes("row-level security"));
check("link rápido (mockups): só conta de gráfica", !(await as(U.luck, "insert into storage.objects (bucket_id, name) values ('mockups', 'abc/mockup.json')")).error
  && (await as(U.semConvite, "insert into storage.objects (bucket_id, name) values ('mockups', 'abd/mockup.json')")).error?.includes("row-level security")
  && (await as(null, "insert into storage.objects (bucket_id, name) values ('mockups', 'abe/mockup.json')")).error?.includes("row-level security"));
check("gráfica não lista arquivos de outra", (await as(U.outra, "select * from storage.objects where bucket_id = 'pedidos'")).length === 0);

// C. Criar pedido
const create = (user, id, dir, arts = ARTS, preview = "mockup.webp") =>
  rpc(user, "public.create_order($1, $2, $3, $4, $5, $6, $7, $8, $9)", [id, " Camiseta Evento 2027 ", "João Silva", "Lote de 24", "cliente antigo, dar desconto", dir, DESIGN, arts, preview]);
check("pedido sem os arquivos enviados é recusado", (await create(U.luck, await uuid(), folder())).error?.includes("missing_file"));
check("parte inválida é recusada", (await create(U.luck, order1, dir1, { Bolso: { file: "frente.webp" } })).error?.includes("invalid_arts"));
const created = await create(U.luck, order1, dir1);
check("pedido criado com link e versão 01", /^[0-9a-f]{32}$/.test(created?.token) && created.version === 1, JSON.stringify(created));
const again = await create(U.luck, order1, dir1);
check("repetir o envio não duplica o pedido", again?.token === created.token && (await admin("select count(*)::int n from public.orders"))[0].n === 1);
check("outra gráfica não reaproveita o id do pedido", (await create(U.outra, order1, dir1)).error?.includes("forbidden"));
const token = created.token;

// D. Página do cliente
await resetLimits();
const ownView = await rpc(U.luck, "public.client_view($1)", [token]);
check("gráfica conferindo o próprio link não conta como abertura do cliente", ownView.staff_preview === true && ownView.preview === "mockup.webp" && (await admin("select count(*)::int n from public.order_events where type = 'link_opened'"))[0].n === 0);
const view = await rpc(null, "public.client_view($1)", [token]);
check("cliente vê o projeto pelo link", view?.project === "Camiseta Evento 2027" && view.client === "João Silva" && view.version === 1 && view.status === "pending", JSON.stringify(view));
check("visitante sem login é tratado como cliente", view.staff_preview === false && view.preview === "mockup.webp");
check("cliente não recebe observações internas", !JSON.stringify(view).includes("desconto") && !("internal_notes" in view));
check("cliente não recebe o arquivo de impressão nem o nome original", !JSON.stringify(view.arts).includes("orig-") && !JSON.stringify(view.arts).includes("logo do cliente") && view.arts.Frente.file === "frente.webp");
await rpc(null, "public.client_view($1)", [token]);
check("abertura do link entra no histórico uma vez só", (await admin("select count(*)::int n from public.order_events where type = 'link_opened'"))[0].n === 1);
check("link inexistente não revela nada", (await rpc(null, "public.client_view($1)", ["0".repeat(32)])).error === "not_found" && (await rpc(null, "public.client_view('abc')")).error === "not_found");

// E. Isolamento e escrita direta
check("anônimo não lê as tabelas", (await as(null, "select * from public.orders")).error?.includes("permission denied"));
check("anônimo não lê versões nem histórico", (await as(null, "select * from public.order_versions")).error?.includes("permission denied") && (await as(null, "select * from public.order_events")).error?.includes("permission denied"));
check("gráfica vê o próprio pedido", (await as(U.luck, "select * from public.orders")).length === 1);
check("equipe vê os pedidos da gráfica", (await as(U.equipe, "select * from public.orders")).length === 1);
check("outra gráfica não vê pedidos, versões, histórico nem notificações",
  (await as(U.outra, "select * from public.orders")).length === 0 && (await as(U.outra, "select * from public.order_versions")).length === 0
  && (await as(U.outra, "select * from public.order_events")).length === 0 && (await as(U.outra, "select * from public.shops")).length === 1);
check("conta sem gráfica não vê nada", (await as(U.semConvite, "select * from public.orders")).length === 0 && (await as(U.semConvite, "select * from public.shops")).length === 0);
for (const [name, call, params] of [
  ["editar", "public.update_order($1,'x','y','','')", [order1]],
  ["cancelar", "public.cancel_order($1,'')", [order1]],
  ["revogar o link", "public.revoke_link($1)", [order1]],
  ["trocar o link", "public.renew_link($1)", [order1]],
  ["criar versão", "public.add_version($1,$2,$3,'{}',null,'')", [order1, folder(), DESIGN]],
  ["registrar envio", "public.log_link($1,'link_sent')", [order1]],
  ["anexar arquivo", "public.add_version_file($1,1,'a.zip','a','zip',1)", [order1]],
]) {
  check(`outra gráfica não consegue ${name} o pedido alheio`, (await rpc(U.outra, call, params)).error?.includes("not_found"));
}
check("ninguém escreve direto nas tabelas",
  (await as(U.luck, "update public.orders set status = 'approved'")).error?.includes("permission denied")
  && (await as(U.luck, "delete from public.order_events")).error?.includes("permission denied")
  && (await as(U.luck, "insert into public.notifications (shop_id, order_id, version_number, kind) values ($1,$2,1,'approved')", [luck.id, order1])).error?.includes("permission denied")
  && (await as(U.luck, "update public.order_versions set decision = 'approved', decided_at = now()")).error?.includes("permission denied"));
check("funções internas não são chamáveis de fora",
  (await rpc(null, "public._allow('x', 1, 1)")).error?.includes("permission denied") && (await rpc(U.luck, "public._allow('x', 1, 1)")).error?.includes("permission denied")
  && (await rpc(null, "public.create_order($1,'a','b','','','x','{}','{}',null)", [order1])).error?.includes("permission denied"));

// F. Aprovação: validação, idempotência, notificação única
await resetLimits();
const decide = (tk, version, action, identity = "João Silva", message = "") =>
  rpc(null, "public.client_decide($1, $2, $3, $4, $5)", [tk, version, action, identity, message]);
check("aprovar sem se identificar é recusado", (await decide(token, 1, "approve", " ")).field === "identity");
check("pedir alteração sem explicar é recusado", (await decide(token, 1, "request_changes", "João", " ")).field === "message");
check("ação desconhecida é recusada", (await decide(token, 1, "produzir")).result === "invalid");
const ok = await decide(token, 1, "approve");
check("aprovação registrada", ok.result === "ok" && ok.decision === "approved" && ok.version === 1, JSON.stringify(ok));
const repeat = await decide(token, 1, "approve", "Outra Pessoa");
check("aprovar de novo devolve o que já estava registrado", repeat.result === "already" && repeat.decision === "approved" && repeat.decided_by === "João Silva", JSON.stringify(repeat));
check("pedir alteração numa versão já aprovada não muda nada", (await decide(token, 1, "request_changes", "João", "mudar tudo")).result === "already");
const count = async (table, where = "true") => (await admin(`select count(*)::int n from public.${table} where ${where}`))[0].n;
check("uma única notificação e um único registro de aprovação", (await count("notifications")) === 1 && (await count("order_events", "type = 'approved'")) === 1);
check("painel mostra APROVADO", (await as(U.luck, "select status from public.orders"))[0].status === "approved");
const note = (await admin("select * from public.notifications"))[0];
check("notificação traz projeto, cliente e versão", note.kind === "approved" && note.status === "queued" && note.payload.project === "Camiseta Evento 2027" && note.payload.version === 1);

// F2. Produção: só pedido aprovado, histórico de cada mudança, isolado por gráfica
const setProd = (user, stage, due = null, owner = "", noteText = "") =>
  rpc(user, "public.set_production($1, $2, $3, $4, $5)", [order1, stage, due, owner, noteText]);
check("etapa inválida é recusada", (await setProd(U.luck, "costura")).error?.includes("invalid_stage"));
check("outra gráfica não mexe na produção alheia", (await setProd(U.outra, "producao")).error?.includes("not_found"));
check("anônimo não mexe na produção", (await setProd(null, "producao")).error?.includes("permission denied"));
const prod1 = await setProd(U.equipe, "preparacao", "2027-01-20", " Marcos ", "separar tecido");
check("equipe põe o pedido aprovado em preparação", prod1?.production_stage === "preparacao" && prod1.production_owner === "Marcos" && prod1.changed === true, JSON.stringify(prod1));
check("repetir a mesma etapa não registra de novo", (await setProd(U.luck, "preparacao", "2027-01-20", "Marcos")).changed === false
  && (await count("order_events", "type = 'production'")) === 1);
await setProd(U.luck, "producao", "2027-01-20", "Marcos");
const listed = (await rpc(U.luck, "public.list_orders()"))[0];
check("lista de pedidos traz a etapa, o prazo, o responsável e quem criou",
  listed.production_stage === "producao" && listed.production_due === "2027-01-20" && listed.production_owner === "Marcos" && listed.created_by_email === "luckfrost100@gmail.com", JSON.stringify(listed));
const prodEvent = (await rpc(U.luck, "public.get_order($1)", [order1])).events.find((e) => e.type === "production");
check("histórico registra de onde para onde foi", prodEvent?.meta?.stage === "producao" && prodEvent.meta.from === "preparacao");
check("o histórico não expõe dados internos de outros registros", (await rpc(U.luck, "public.get_order($1)", [order1])).events.filter((e) => e.type !== "production").every((e) => e.meta === null));

// G. Nova versão: nova decisão obrigatória
const dir2 = await uploadVersion(U.luck, luck.id, order1);
const addVersion = (user, dir, noteText = "Estampa das costas maior") =>
  rpc(user, "public.add_version($1, $2, $3, $4, $5, $6)", [order1, dir, { ...DESIGN, style: "polo" }, ARTS, "mockup.webp", noteText]);
check("versão sem arquivos é recusada", (await addVersion(U.luck, folder())).error?.includes("missing_file"));
const v2 = await addVersion(U.equipe, dir2);
check("versão nova tira o pedido da produção", (await admin("select production_stage from public.orders where id = $1", [order1]))[0].production_stage === null);
check("pedido não aprovado não entra na produção", (await setProd(U.luck, "producao")).error?.includes("not_approved"));
check("equipe cria a versão 02", v2?.version === 2, JSON.stringify(v2));
check("repetir a criação não gera a versão 03", (await addVersion(U.equipe, dir2)).version === 2 && (await count("order_versions")) === 2);
check("pedido volta para PENDENTE", (await as(U.luck, "select status, current_version from public.orders"))[0].status === "pending");
const v1 = (await admin("select * from public.order_versions where number = 1"))[0];
check("versão 01 continua aprovada, com seu conteúdo", v1.decision === "approved" && v1.design.style === "manga" && v1.folder === dir1);
check("aprovação da versão antiga não aprova a nova", (await decide(token, 1, "approve")).result === "outdated" && (await decide(token, 1, "approve")).version === 2);
const view2 = await rpc(null, "public.client_view($1)", [token]);
check("link passa a mostrar a versão 02, sem decisão", view2.version === 2 && view2.decision === null && view2.design.style === "polo" && view2.folder === dir2 && view2.base === `${luck.id}/${order1}`);
const changes = await decide(token, 2, "request_changes", "João Silva", "Gostaria de aumentar a estampa das costas.");
check("alteração solicitada na versão 02", changes.result === "ok" && changes.decision === "changes_requested");
check("painel mostra ALTERAÇÃO SOLICITADA com o texto", (await as(U.luck, "select status from public.orders"))[0].status === "changes_requested"
  && (await as(U.luck, "select change_request from public.order_versions where number = 2"))[0].change_request.includes("aumentar a estampa"));
check("aprovar depois de pedir alteração exige nova versão", (await decide(token, 2, "approve")).result === "already");
check("uma notificação por versão", (await count("notifications")) === 2 && (await count("notifications", "kind = 'changes_requested' and version_number = 2")) === 1);

const dir3 = await uploadVersion(U.luck, luck.id, order1);
await addVersion(U.luck, dir3, "Costas ampliadas");
await rpc(U.luck, "public.log_link($1, 'link_sent')", [order1]);
check("cliente aprova a versão 03", (await decide(token, 3, "approve")).result === "ok" && (await count("notifications")) === 3);
const history = (await as(U.luck, "select type, version_number from public.order_events order by id")).map((e) => `${e.type}:${e.version_number}`);
check("histórico completo e em ordem", history.join(" ") === "version_created:1 link_opened:1 approved:1 production:1 production:1 version_created:2 link_opened:2 changes_requested:2 version_created:3 link_sent:3 approved:3", history.join(" "));

// G2. Arte que não mudou é reaproveitada da versão anterior (sem enviar o arquivo de novo)
const order3 = await uuid();
const dirA = await uploadVersion(U.luck, luck.id, order3);
await rpc(U.luck, "public.create_order($1,'Reuso','Maria','','',$2,$3,$4,'mockup.webp')", [order3, dirA, DESIGN, ARTS]);
const dirB = await uploadVersion(U.luck, luck.id, order3, ["mockup.webp"]); // só a imagem nova do mockup
const reused = { Frente: { ...ARTS.Frente, folder: dirA, zoom: 1.4 } };
const reuse = await rpc(U.luck, "public.add_version($1,$2,$3,$4,'mockup.webp','só mudou o tamanho')", [order3, dirB, DESIGN, reused]);
check("nova versão reaproveita a arte da anterior", reuse?.version === 2, JSON.stringify(reuse));
const reuseView = await rpc(null, "public.client_view($1)", [(await admin("select token from public.orders where id = $1", [order3]))[0].token]);
check("cliente recebe a pasta certa da arte reaproveitada", reuseView.arts.Frente.folder === dirA && reuseView.arts.Frente.zoom === 1.4 && reuseView.folder === dirB);
const dirC = await uploadVersion(U.luck, luck.id, order3, ["mockup.webp"]);
check("arte de outro pedido não pode ser reaproveitada", (await rpc(U.luck, "public.add_version($1,$2,$3,$4,'mockup.webp','')", [order3, dirC, DESIGN, { Frente: { ...ARTS.Frente, folder: dir1 } }])).error?.includes("invalid_arts"));
check("pasta inexistente não é aceita", (await rpc(U.luck, "public.add_version($1,$2,$3,$4,'mockup.webp','')", [order3, dirC, DESIGN, { Frente: { ...ARTS.Frente, folder: folder() } }])).error?.includes("invalid_arts"));

// G3. Leituras do painel
const list = await rpc(U.luck, "public.list_orders()");
check("painel lista os pedidos da gráfica, com modelo, imagem e versão", list.length === 2 && list.every((o) => o.base.startsWith(luck.id) && o.folder && o.design && o.preview === "mockup.webp")
  && list.find((o) => o.id === order1).current_version === 3 && list.find((o) => o.id === order1).status === "approved" && list.find((o) => o.id === order1).versions === 3, JSON.stringify(list).slice(0, 300));
check("lista vem do mais recente para o mais antigo", list[0].updated_at >= list[1].updated_at);
check("outra gráfica recebe a lista vazia", (await rpc(U.outra, "public.list_orders()")).length === 0);
check("conta sem gráfica e anônimo não listam", (await rpc(U.semConvite, "public.list_orders()")).error?.includes("no_shop") && (await rpc(null, "public.list_orders()")).error?.includes("permission denied"));
const detail = await rpc(U.equipe, "public.get_order($1)", [order1]);
check("detalhes trazem link, versões, histórico e notificações", detail.token === token && detail.versions.length === 3 && detail.versions[0].number === 3
  && detail.versions[2].decision === "approved" && detail.versions[1].change_request.includes("estampa") && detail.events.length >= 9 && detail.notifications.length === 3
  && detail.internal_notes.includes("desconto") && !("shop_id" in detail), JSON.stringify(detail).slice(0, 200));
check("outra gráfica não abre os detalhes", (await rpc(U.outra, "public.get_order($1)", [order1])).error?.includes("not_found"));

// G4. Configurações e medidas da gráfica
const shopUpdate = await rpc(U.luck, "public.update_shop('LUCK Malharia', '+55 (93) 98410-2544')");
check("dona ajusta nome e WhatsApp (só os dígitos ficam)", shopUpdate?.whatsapp === "5593984102544" && shopUpdate.name === "LUCK Malharia", JSON.stringify(shopUpdate));
check("WhatsApp curto demais é recusado", (await rpc(U.luck, "public.update_shop('LUCK', '9841')")).error?.includes("invalid_whatsapp"));
check("equipe não muda as configurações", (await rpc(U.equipe, "public.update_shop('X', '')")).error?.includes("forbidden"));
await rpc(U.luck, "public.update_shop('LUCK', '')");
check("WhatsApp vazio remove o número", (await admin("select whatsapp from public.shops where id = $1", [luck.id]))[0].whatsapp === null);
await rpc(U.equipe, "public.save_measures($1)", [{ "masc-manga": { M: { frente: [55, 72] } } }]);
check("medidas ficam na gráfica e voltam no login", (await rpc(U.luck, "public.join_shop()")).measures["masc-manga"].M.frente[1] === 72 && Object.keys((await rpc(U.outra, "public.join_shop()")).measures).length === 0);
check("medidas inválidas são recusadas", (await rpc(U.luck, "public.save_measures($1)", [[1, 2]])).error?.includes("invalid_measures"));

// H. Versões e decisões não mudam, nem pelo painel do Supabase
const frozen = async (sql) => {
  try {
    await db.query(sql);
    return false;
  } catch (error) {
    return /version_is_immutable|decision_is_final/.test(error.message);
  }
};
check("conteúdo de versão não pode ser alterado", await frozen("update public.order_versions set design = '{}' where number = 1") && await frozen("update public.order_versions set arts = '{}' where number = 2") && await frozen("update public.order_versions set folder = 'aaaaaaaaaaaaaaaaaaaa' where number = 1"));
check("decisão registrada não pode ser alterada", await frozen(`update public.order_versions set decision = 'changes_requested' where number = 1 and order_id = '${order1}'`) && await frozen(`update public.order_versions set client_identity = 'Outro' where number = 3 and order_id = '${order1}'`));

// I. Arquivos técnicos por versão
check("arquivo técnico precisa existir no armazenamento", (await rpc(U.luck, "public.add_version_file($1, 1, 'producao.zip', 'Pacote', 'zip', 100)", [order1])).error?.includes("missing_file"));
await as(U.luck, "insert into storage.objects (bucket_id, name) values ('pedidos', $1)", [`${luck.id}/${order1}/${dir1}/producao.zip`]);
await rpc(U.luck, "public.add_version_file($1, 1, 'producao.zip', 'Pacote para gráfica', 'zip', 2048)", [order1]);
await rpc(U.luck, "public.add_version_file($1, 1, 'producao.zip', 'Pacote para gráfica', 'zip', 2048)", [order1]);
const files = await as(U.luck, "select number, files from public.order_versions order by number");
check("arquivo fica só na versão 01, sem duplicar", files[0].files.length === 1 && files[0].files[0].file === "producao.zip" && files[1].files.length === 0 && files[2].files.length === 0);
check("arquivo de outra versão não serve", (await rpc(U.luck, "public.add_version_file($1, 2, 'producao.zip', 'x', 'zip', 1)", [order1])).error?.includes("missing_file"));

// J. Revogar e trocar o link
await rpc(U.luck, "public.revoke_link($1)", [order1]);
check("link revogado não abre nem aceita resposta", (await rpc(null, "public.client_view($1)", [token])).error === "revoked" && (await decide(token, 3, "approve")).result === "revoked");
const fresh = await rpc(U.luck, "public.renew_link($1)", [order1]);
check("link novo funciona e o antigo deixa de existir", /^[0-9a-f]{32}$/.test(fresh) && fresh !== token && (await rpc(null, "public.client_view($1)", [fresh])).version === 3 && (await rpc(null, "public.client_view($1)", [token])).error === "not_found");

// K. Cancelar e reabrir
await rpc(U.luck, "public.cancel_order($1, 'cliente desistiu')", [order1]);
const cancelled = await rpc(null, "public.client_view($1)", [fresh]);
check("pedido cancelado não mostra o projeto nem aceita resposta", cancelled.error === "cancelled" && !("design" in cancelled) && (await decide(fresh, 3, "approve")).result === "cancelled");
check("pedido cancelado não recebe versão", (await addVersion(U.luck, await uploadVersion(U.luck, luck.id, order1))).error?.includes("order_cancelled"));
await rpc(U.luck, "public.reopen_order($1)", [order1]);
check("reabrir volta para a situação da versão atual", (await as(U.luck, "select status from public.orders"))[0].status === "approved");

// L. Limite de acessos
await resetLimits();
const order2 = await uuid();
const second = await create(U.luck, order2, await uploadVersion(U.luck, luck.id, order2));
let limited = 0;
for (let i = 0; i < 26; i += 1) if ((await decide(second.token, 1, "approve", "")).result === "rate_limited") limited += 1;
check("tentativas em excesso são barradas", limited === 6, `barradas: ${limited}`);
check("barrar não registra decisão nem notificação", (await count("order_versions", "decision is not null and order_id = '" + order2 + "'")) === 0);
await resetLimits();
check("passado o limite, a aprovação funciona", (await decide(second.token, 1, "approve")).result === "ok");

// M. Configurações da gráfica
check("dona ajusta o WhatsApp", !(await rpc(U.luck, "public.update_shop('LUCK', '+55 (93) 98410-2544')")).error && (await admin("select whatsapp from public.shops where id = $1", [luck.id]))[0].whatsapp === "5593984102544");
check("WhatsApp inválido é recusado", (await rpc(U.luck, "public.update_shop('LUCK', '123')")).error?.includes("invalid_whatsapp"));
check("equipe não altera as configurações", (await rpc(U.equipe, "public.update_shop('Hackeada', null)")).error?.includes("forbidden") && (await admin("select name from public.shops where id = $1", [luck.id]))[0].name === "LUCK");
check("uma gráfica não altera a outra", !(await as(U.outra, "update public.shops set name = 'X' where id = $1", [luck.id])).error?.includes("xx") && (await admin("select name from public.shops where id = $1", [luck.id]))[0].name === "LUCK");
check("ninguém se promove nem troca de gráfica", (await as(U.equipe, "update public.shop_members set role = 'owner'")).error?.includes("permission denied"));

// N. Excluir pedido (limpeza do painel)
const filesOf = async (order) =>
  (await admin("select name from storage.objects where bucket_id = 'pedidos' and name like $1", [`${luck.id}/${order}/%`])).map((row) => row.name);
/** Tenta apagar um arquivo como o armazenamento faria. Devolve quantos foram apagados. */
const removeAs = async (user, name) => {
  const out = await as(user, "delete from storage.objects where bucket_id = 'pedidos' and name = $1 returning name", [name]);
  return out.error ? out : out.length;
};

const liveFile = (await filesOf(order1))[0];
check("arquivo de pedido ativo não pode ser apagado, nem pela dona", (await removeAs(U.luck, liveFile)) === 0 && (await filesOf(order1)).includes(liveFile));

const staffOrder = await uuid();
const staffDir = await uploadVersion(U.equipe, luck.id, staffOrder);
await rpc(U.equipe, "public.create_order($1,'Pedido da equipe','Ana','','',$2,$3,$4,'mockup.webp')", [staffOrder, staffDir, DESIGN, ARTS]);
check("equipe não exclui pedido enviado por outra pessoa", (await rpc(U.equipe, "public.delete_order($1)", [order1])).error?.includes("forbidden"));
check("outra gráfica não exclui pedido alheio", (await rpc(U.outra, "public.delete_order($1)", [order1])).error?.includes("not_found"));
check("anônimo não exclui", (await rpc(null, "public.delete_order($1)", [order1])).error?.includes("permission denied"));
const staffDeleted = await rpc(U.equipe, "public.delete_order($1)", [staffOrder]);
check("equipe exclui o pedido que ela mesma enviou", staffDeleted?.base === `${luck.id}/${staffOrder}`, JSON.stringify(staffDeleted));

const before = { orders: await count("orders"), files: (await filesOf(order1)).length };
const deleted = await rpc(U.luck, "public.delete_order($1)", [order1]);
check("dona exclui o pedido, mesmo com aprovação registrada", deleted?.base === `${luck.id}/${order1}`, JSON.stringify(deleted));
check("pedido, versões, histórico e notificações somem", (await count("orders")) === before.orders - 1
  && (await count("order_versions", `order_id = '${order1}'`)) === 0 && (await count("order_events", `order_id = '${order1}'`)) === 0
  && (await count("notifications", `order_id = '${order1}'`)) === 0);
check("painel não mostra mais o pedido", !(await rpc(U.luck, "public.list_orders()")).some((o) => o.id === order1) && (await rpc(U.luck, "public.get_order($1)", [order1])).error?.includes("not_found"));
check("link do cliente deixa de existir", (await rpc(null, "public.client_view($1)", [fresh])).error === "not_found" && (await decide(fresh, 3, "approve")).result === "not_found");
const tomb = (await admin("select * from public.order_deletions where order_id = $1", [order1]))[0];
check("fica só o registro de quem excluiu e quando", tomb.project_name.startsWith("Camiseta Evento") && tomb.deleted_by === U.luck && tomb.versions === 3
  && tomb.last_status === "approved" && tomb.files_purged_at === null, JSON.stringify(tomb));
check("registro de exclusões não é lido de fora", (await as(U.luck, "select * from public.order_deletions")).error?.includes("permission denied")
  && (await as(null, "select * from public.order_deletions")).error?.includes("permission denied"));
check("excluir de novo não encontra o pedido", (await rpc(U.luck, "public.delete_order($1)", [order1])).error?.includes("not_found"));
check("pedido excluído não volta com o mesmo identificador", (await create(U.luck, order1, dir1)).error?.includes("invalid_id"));

const pending = await rpc(U.luck, "public.pending_cleanups()");
check("limpeza pendente aparece só para a própria gráfica", pending.some((item) => item.order === order1 && item.base === `${luck.id}/${order1}`)
  && pending.some((item) => item.order === staffOrder) && (await rpc(U.outra, "public.pending_cleanups()")).length === 0, JSON.stringify(pending));
check("limpeza não é dada por feita com arquivos sobrando", (await rpc(U.luck, "public.finish_cleanup($1)", [order1])).error?.includes("files_remain"));
const leftovers = await filesOf(order1);
check("outra gráfica e anônimo não apagam os arquivos do pedido excluído", (await removeAs(U.outra, leftovers[0])) === 0 && (await removeAs(null, leftovers[0])) === 0
  && (await filesOf(order1)).length === before.files);
let removed = 0;
for (const name of leftovers) removed += await removeAs(U.luck, name);
check("gráfica apaga todos os arquivos do pedido excluído", removed === before.files && before.files >= 10 && (await filesOf(order1)).length === 0, `apagados ${removed} de ${before.files}`);
check("arquivos dos outros pedidos continuam no lugar", (await filesOf(order3)).length > 0 && (await filesOf(order2)).length > 0);
await rpc(U.luck, "public.finish_cleanup($1)", [order1]);
check("limpeza concluída sai da fila", !(await rpc(U.luck, "public.pending_cleanups()")).some((item) => item.order === order1)
  && (await admin("select files_purged_at from public.order_deletions where order_id = $1", [order1]))[0].files_purged_at !== null);

// H. Configurações da gráfica (tela Configurações)
{
  const settings = await rpc(U.luck, "public.shop_settings()");
  check("dona vê configurações, equipe e convites", settings?.id === luck.id && settings.role === "owner"
    && Array.isArray(settings.team) && settings.team.some((m) => m.email === "equipe@exemplo.com" && m.role === "staff")
    && settings.team.some((m) => m.me && m.role === "owner") && Array.isArray(settings.invites), JSON.stringify(settings));
  const staffSettings = await rpc(U.equipe, "public.shop_settings()");
  check("equipe vê as configurações mas não os e-mails da equipe", staffSettings?.id === luck.id && staffSettings.team === null && staffSettings.invites === null);
  check("outra gráfica só vê a própria", (await rpc(U.outra, "public.shop_settings()"))?.id === outra.id);
  check("anônimo e conta sem gráfica não leem configurações", (await rpc(null, "public.shop_settings()")).error?.includes("permission denied")
    && (await rpc(U.semConvite, "public.shop_settings()")).error?.includes("no_shop"));

  // medidas: guardadas por gráfica
  const measures = { "masc-manga": { M: { frente: [55, 70], costas: [55, 70] } } };
  check("equipe salva medidas da gráfica", !(await rpc(U.equipe, "public.save_measures($1)", [measures])).error);
  check("medidas ficam na conta da gráfica", (await rpc(U.luck, "public.shop_settings()")).measures["masc-manga"].M.frente[0] === 55);
  check("medidas de uma gráfica não aparecem na outra", Object.keys((await rpc(U.outra, "public.shop_settings()")).measures).length === 0);
  check("medidas em formato errado são recusadas", (await rpc(U.luck, "public.save_measures($1)", [[1, 2]])).error?.includes("invalid_measures"));
  check("ninguém altera a tabela de gráficas direto", (await as(U.luck, "update public.shops set name = 'x', measures = '{}' where id = $1", [luck.id])).error?.includes("permission denied"));

  // preferências
  const prefs = await rpc(U.luck, "public.save_preferences($1)", [{ default_size: "G", default_dpi: 200, sample_measures: true, client_message: "Olá!" }]);
  check("dona salva preferências", prefs?.default_size === "G" && prefs.default_dpi === 200 && prefs.sample_measures === true, JSON.stringify(prefs));
  const merged = await rpc(U.luck, "public.save_preferences($1)", [{ default_style: "polo", client_message: null }]);
  check("preferências se somam e null volta ao padrão", merged?.default_size === "G" && merged.default_style === "polo" && !("client_message" in merged), JSON.stringify(merged));
  check("chave desconhecida é recusada", (await rpc(U.luck, "public.save_preferences($1)", [{ admin: true }])).error?.includes("invalid_preferences"));
  check("valor inválido é recusado", (await rpc(U.luck, "public.save_preferences($1)", [{ default_dpi: 72 }])).error?.includes("invalid_preferences")
    && (await rpc(U.luck, "public.save_preferences($1)", [{ client_message: "x".repeat(700) }])).error?.includes("invalid_preferences"));
  check("equipe não muda preferências", (await rpc(U.equipe, "public.save_preferences($1)", [{ default_size: "P" }])).error?.includes("forbidden"));

  // logo
  check("logo sem arquivo é recusado", (await rpc(U.luck, "public.set_logo('logo-abc.png')")).error?.includes("missing_file"));
  check("equipe não envia logo", (await as(U.equipe, "insert into storage.objects (bucket_id, name) values ('marcas', $1)", [`${luck.id}/logo-x.png`])).error?.includes("row-level security"));
  check("gráfica não envia logo na pasta de outra", (await as(U.luck, "insert into storage.objects (bucket_id, name) values ('marcas', $1)", [`${outra.id}/logo-x.png`])).error?.includes("row-level security"));
  check("dona envia o logo", !(await as(U.luck, "insert into storage.objects (bucket_id, name) values ('marcas', $1)", [`${luck.id}/logo-abc.png`])).error);
  check("outra gráfica não usa o logo do LUCK", (await rpc(U.outra, "public.set_logo('logo-abc.png')")).error?.includes("missing_file"));
  const logo = await rpc(U.luck, "public.set_logo('logo-abc.png')");
  check("logo salvo na gráfica", logo === `${luck.id}/logo-abc.png` && (await rpc(U.luck, "public.shop_settings()")).logo === logo);
  check("equipe não troca o logo", (await rpc(U.equipe, "public.set_logo('')")).error?.includes("forbidden"));
  check("outra gráfica não apaga o logo do LUCK", (await as(U.outra, "delete from storage.objects where bucket_id = 'marcas' returning name")).length === 0);

  // equipe: convites e remoção
  await rpc(U.luck, "public.invite_member('novo@exemplo.com')");
  check("convite pendente aparece para a dona", (await rpc(U.luck, "public.shop_settings()")).invites.some((i) => i.email === "novo@exemplo.com"));
  check("outra gráfica não cancela convite do LUCK", (await rpc(U.outra, "public.cancel_invite('novo@exemplo.com')")).error?.includes("not_found"));
  check("equipe não cancela convites", (await rpc(U.equipe, "public.cancel_invite('novo@exemplo.com')")).error?.includes("forbidden"));
  check("dona cancela o convite", !(await rpc(U.luck, "public.cancel_invite('novo@exemplo.com')")).error
    && !(await rpc(U.luck, "public.shop_settings()")).invites.some((i) => i.email === "novo@exemplo.com"));
  check("dona não se remove", (await rpc(U.luck, "public.remove_member($1)", [U.luck])).error?.includes("cannot_remove_self"));
  check("outra gráfica não remove a equipe do LUCK", (await rpc(U.outra, "public.remove_member($1)", [U.equipe])).error?.includes("not_found"));
  check("equipe não remove ninguém", (await rpc(U.equipe, "public.remove_member($1)", [U.luck])).error?.includes("forbidden"));
  check("dona remove alguém da equipe", !(await rpc(U.luck, "public.remove_member($1)", [U.equipe])).error);
  check("pessoa removida perde o acesso na hora", (await rpc(U.equipe, "public.list_orders()")).error?.includes("no_shop")
    && (await as(U.equipe, "select * from public.orders")).length === 0 && (await rpc(U.equipe, "public.join_shop()")) === null);
  await rpc(U.luck, "public.invite_member('equipe@exemplo.com')");
  // convite já com o papel (seção 16)
  check("convite: outra gráfica não muda o papel do convite do LUCK", (await rpc(U.outra, "public.set_invite_role('equipe@exemplo.com', 'reviewer')")).error?.includes("not_found"));
  check("convite: papel inválido", (await rpc(U.luck, "public.set_invite_role('equipe@exemplo.com', 'owner')")).error?.includes("invalid_role"));
  check("convite: dona escolhe o papel", !(await rpc(U.luck, "public.set_invite_role('Equipe@Exemplo.com', 'reviewer')"))?.error
    && (await rpc(U.luck, "public.shop_settings()")).invites.find((i) => i.email === "equipe@exemplo.com")?.role === "reviewer");
  const rejoined = await rpc(U.equipe, "public.join_shop()");
  check("pessoa removida pode ser convidada de novo", rejoined?.id === luck.id);
  check("convite: entra já com o papel escolhido", rejoined?.role === "reviewer", JSON.stringify(rejoined));
  check("convite: papel de convite usado não muda mais", (await rpc(U.luck, "public.set_invite_role('equipe@exemplo.com', 'production')")).error?.includes("not_found"));
  await rpc(U.luck, "public.set_member_role($1, 'staff')", [U.equipe]);

  // página do cliente mostra o logo da gráfica
  const fresh2 = (await admin("select token from public.orders where shop_id = $1 and token_revoked_at is null and status <> 'cancelled' limit 1", [luck.id]))[0]?.token;
  if (fresh2) {
    await resetLimits();
    check("página do cliente recebe o logo da gráfica", (await rpc(null, "public.client_view($1)", [fresh2])).shop_logo === logo);
  }
}

/* -------------------------------- biblioteca -------------------------------- */
{
  const up = (user, shop, file) => as(user, "insert into storage.objects (bucket_id, name) values ('biblioteca', $1)", [`${shop}/${file}`]);
  check("biblioteca: gráfica envia arquivo na própria pasta", !(await up(U.luck, luck.id, "logo-time-a1.png")).error);
  check("biblioteca: não envia na pasta de outra gráfica", (await up(U.luck, outra.id, "x.png")).error?.includes("row-level security"));
  check("biblioteca: visitante não envia", (await up(null, luck.id, "y.png")).error?.includes("row-level security"));
  const item = await rpc(U.luck, "public.add_library_item('logo', 'Escudo Time Azul', 'logo-time-a1.png', 'image/png', 800, 600, 12345, array['Time', 'escudo', 'time'])");
  check("biblioteca: registra item com arquivo enviado", item?.id && item.file === `${luck.id}/logo-time-a1.png`, JSON.stringify(item));
  check("biblioteca: recusa arquivo que não foi enviado", (await rpc(U.luck, "public.add_library_item('logo', 'X', 'nao-existe.png')")).error?.includes("missing_file"));
  check("biblioteca: recusa tipo inválido", (await rpc(U.luck, "public.add_library_item('virus', 'X', 'logo-time-a1.png')")).error?.includes("invalid_kind"));
  check("biblioteca: outra gráfica não registra arquivo do LUCK", (await rpc(U.outra, "public.add_library_item('logo', 'X', 'logo-time-a1.png')")).error?.includes("missing_file"));
  const list = await rpc(U.luck, "public.list_library()");
  check("biblioteca: lista com etiquetas sem repetição", list.length === 1 && list[0].tags.length === 2 && list[0].mine === true, JSON.stringify(list));
  check("biblioteca: outra gráfica não vê", (await rpc(U.outra, "public.list_library()")).length === 0);
  {
    const direct = await as(U.luck, "select * from public.library_items");
    check("biblioteca: tabela fechada para leitura direta", Boolean(direct.error) || direct.length === 0);
  }
  check("biblioteca: tabela fechada para escrita direta", Boolean((await as(U.luck, "insert into public.library_items (shop_id, kind, name, file) values ($1, 'logo', 'x', 'logo-time-a1.png')", [luck.id])).error));
  check("biblioteca: renomeia e muda tipo", !(await rpc(U.luck, "public.update_library_item($1, 'Escudo novo', 'patrocinador', array['azul'])", [item.id])).error
    && (await rpc(U.luck, "public.list_library()"))[0].kind === "patrocinador");
  check("biblioteca: conta uso", !(await rpc(U.luck, "public.use_library_item($1)", [item.id])).error
    && (await rpc(U.luck, "public.list_library()"))[0].used_count === 1);
  check("biblioteca: arquivo de item ativo não pode ser apagado", (await as(U.luck, "delete from storage.objects where bucket_id = 'biblioteca' and name = $1 returning name", [`${luck.id}/logo-time-a1.png`])).length === 0);
  check("biblioteca: outra gráfica não apaga o item", (await rpc(U.outra, "public.delete_library_item($1)", [item.id])).error?.includes("not_found"));
  const removed = await rpc(U.luck, "public.delete_library_item($1)", [item.id]);
  check("biblioteca: dona apaga o item", removed === `${luck.id}/logo-time-a1.png`, JSON.stringify(removed));
  check("biblioteca: depois o arquivo pode ser apagado", (await as(U.luck, "delete from storage.objects where bucket_id = 'biblioteca' and name = $1 returning name", [`${luck.id}/logo-time-a1.png`])).length === 1);
}

/* ------------------------ papéis e revisão interna ------------------------ */
{
  const role = (r) => rpc(U.luck, "public.set_member_role($1, $2)", [U.equipe, r]);
  check("papéis: dona vê permissões de administradora", (await rpc(U.luck, "public.my_permissions()"))?.manage_team === true);
  check("papéis: designer edita mas não revisa", (await rpc(U.equipe, "public.my_permissions()"))?.edit === true
    && (await rpc(U.equipe, "public.my_permissions()"))?.review === false);
  check("papéis: equipe não muda papéis", (await rpc(U.equipe, "public.set_member_role($1, 'reviewer')", [U.luck])).error?.includes("forbidden"));
  check("papéis: dona não muda o próprio papel", (await rpc(U.luck, "public.set_member_role($1, 'staff')", [U.luck])).error?.includes("cannot_change_self"));
  check("papéis: papel inválido", (await role("owner")).error?.includes("invalid_role"));
  check("papéis: outra gráfica não muda papel da equipe do LUCK", (await rpc(U.outra, "public.set_member_role($1, 'reviewer')", [U.equipe])).error?.includes("not_found"));

  await admin("update public.orders set status = 'pending', internal_stage = null where id = (select id from public.orders where shop_id = $1 and status = 'pending' order by created_at limit 1)", [luck.id]);
  const order = (await admin("select id, token from public.orders where shop_id = $1 and status = 'pending' and token_revoked_at is null order by created_at limit 1", [luck.id]))[0];
  check("revisão: há pedido pendente para testar", Boolean(order));
  if (order) {
    await resetLimits();
    check("revisão: designer manda para revisão", (await rpc(U.equipe, "public.set_internal_stage($1, 'review')", [order.id]))?.stage === "review");
    check("revisão: link do cliente fica bloqueado", (await rpc(null, "public.client_view($1)", [order.token]))?.error === "not_ready");
    check("revisão: equipe ainda vê o próprio link", !(await rpc(U.equipe, "public.client_view($1)", [order.token]))?.error);
    check("revisão: cliente não decide", (await rpc(null, "public.client_decide($1, 1, 'approve', 'Cliente', '')", [order.token]))?.result === "not_ready");
    check("revisão: designer não libera o que está em revisão", (await rpc(U.equipe, "public.set_internal_stage($1, '')", [order.id])).error?.includes("forbidden_role"));
    await role("reviewer");
    check("papéis: revisor não cria pedido", (await rpc(U.equipe, "public.create_order(gen_random_uuid(), 'X', 'Y', '', '', 'abcdefghijklmnopqrst', '{}'::jsonb, '{}'::jsonb, 'mockup.webp')")).error?.includes("forbidden_role"));
    check("papéis: revisor não envia para a biblioteca", (await rpc(U.equipe, "public.add_library_item('logo', 'X', 'x.png')")).error?.includes("forbidden_role"));
    check("revisão: devolver exige observação", (await rpc(U.equipe, "public.set_internal_stage($1, 'draft', '')", [order.id])).error?.includes("note_required"));
    check("revisão: revisor devolve com observação", (await rpc(U.equipe, "public.set_internal_stage($1, 'draft', 'Trocar a cor da gola')", [order.id]))?.stage === "draft"
      && (await rpc(U.luck, "public.get_order($1)", [order.id])).review_note === "Trocar a cor da gola");
    check("revisão: revisor não mexe em rascunho", (await rpc(U.equipe, "public.set_internal_stage($1, 'review')", [order.id])).error?.includes("forbidden_role"));
    await role("production");
    check("papéis: produção comenta", !(await rpc(U.equipe, "public.add_order_comment($1, 'Tecido chega sexta')", [order.id])).error);
    check("papéis: comentário vazio é recusado", (await rpc(U.equipe, "public.add_order_comment($1, '  ')", [order.id])).error?.includes("empty_comment"));
    check("papéis: produção não cancela pedido", (await rpc(U.equipe, "public.cancel_order($1, 'x')", [order.id])).error?.includes("forbidden_role"));
    check("papéis: produção vê os pedidos", Array.isArray(await rpc(U.equipe, "public.list_orders()")));
    await role("staff");
    check("revisão: designer libera o rascunho", (await rpc(U.equipe, "public.set_internal_stage($1, '')", [order.id]))?.stage === null);
    await resetLimits();
    check("revisão: link volta a abrir para o cliente", !(await rpc(null, "public.client_view($1)", [order.token]))?.error);
    const events = (await rpc(U.luck, "public.get_order($1)", [order.id])).events;
    check("revisão: histórico registra etapas e comentário", events.filter((e) => e.type === "review").length === 3
      && events.some((e) => e.type === "comment" && e.note === "Tecido chega sexta"));
    check("revisão: lista mostra a etapa interna", "internal_stage" in (await rpc(U.luck, "public.list_orders()"))[0]);
  }
}

/* -------------------------------- resultado -------------------------------- */

console.log(`\n${passed} verificações passaram, ${failures.length} falharam.`);
failures.forEach((failure) => console.log("  FALHOU:", failure));
process.exit(failures.length ? 1 : 0);
