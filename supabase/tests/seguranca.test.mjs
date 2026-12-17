// Testes de segurança e isolamento entre gráficas (supabase/setup.sql), num Postgres local
// em memória (PGlite). Não toca no Supabase de verdade.   Uso:  npm run test:security
//
// Duas partes:
//   1. Travas estruturais: valem para QUALQUER tabela ou função, inclusive as que forem
//      criadas no futuro. Se alguém esquecer o RLS ou um grant, o teste acusa.
//   2. Ataques: uma gráfica (e um visitante anônimo) tentando ler, alterar ou apagar o que
//      é de outra gráfica, por todos os caminhos que o site oferece.

import { readFileSync } from "node:fs";
import { createLocalDb, runAs } from "./base-local.mjs";

const db = await createLocalDb();

let passed = 0;
const failures = [];
function check(name, condition, detail = "") {
  if (condition) passed += 1;
  else failures.push(`${name}${detail ? ` → ${detail}` : ""}`);
}

async function as(user, sql, params = [], headers = {}) {
  try {
    return (await runAs(db, user, sql, params, headers)).rows;
  } catch (error) {
    return { error: error.message };
  }
}
const admin = async (sql, params = []) => (await db.query(sql, params)).rows;
const rpc = async (user, call, params = [], headers = {}) => {
  const rows = await as(user, `select ${call} as r`, params, headers);
  return rows.error ? rows : rows[0].r;
};
const denied = (out) => Boolean(out?.error) && /permission denied|row-level security/.test(out.error);
const uuid = async () => (await admin("select gen_random_uuid() as id"))[0].id;
const folder = () => Array.from({ length: 20 }, () => "abcdefghijkmnpqrstuvwxyz23456789"[Math.floor(Math.random() * 32)]).join("");

/* =========================== 1. TRAVAS ESTRUTURAIS =========================== */

// Funções que o visitante SEM LOGIN pode chamar. Cada uma precisa conferir sozinha quem
// pode o quê (pelo código secreto do link, por exemplo). Para acrescentar uma função aqui,
// confira antes que ela não devolve nem altera dados de gráfica nenhuma sem essa prova.
// list_plans: só a tabela de preços pública. log_events: só GRAVA eventos de uso do site (CRM dos
// sócios), nunca devolve dados, com limite por conexão (testado em supabase/tests/crm.test.mjs).
// showcase_*: vitrine pública (só vitrine publicada e modelos publicados, sem dados de cliente;
// testado em supabase/tests/vitrine.test.mjs). showcase_track só GRAVA eventos, com limite.
const ANON_ALLOWED = new Set(["client_view", "client_decide", "list_plans", "log_events",
  "showcase_page", "showcase_model", "showcase_track", "showcase_meta"]);

const tables = await admin(`
  select c.relname as name, c.relrowsecurity as rls
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')`);
check("existem tabelas para conferir", tables.length >= 9, String(tables.length));
const noRls = tables.filter((t) => !t.rls).map((t) => t.name);
check("toda tabela do banco tem RLS ligado", noRls.length === 0, noRls.join(", "));

const anonTables = await admin(`
  select table_name, privilege_type from information_schema.role_table_grants
  where table_schema = 'public' and grantee in ('anon', 'PUBLIC')`);
check("visitante anônimo não tem acesso direto a tabela nenhuma", anonTables.length === 0,
  anonTables.map((g) => `${g.table_name}:${g.privilege_type}`).join(", "));

const authWrites = await admin(`
  select table_name, privilege_type from information_schema.role_table_grants
  where table_schema = 'public' and grantee = 'authenticated'
    and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'TRIGGER', 'REFERENCES')`);
check("conta logada não escreve direto em tabela nenhuma", authWrites.length === 0,
  authWrites.map((g) => `${g.table_name}:${g.privilege_type}`).join(", "));

const columnUpdates = await admin(`
  select distinct table_name from information_schema.column_privileges
  where table_schema = 'public' and grantee = 'authenticated' and privilege_type in ('INSERT', 'UPDATE')`);
check("só a tabela de gráficas aceita ajuste direto (nome, WhatsApp, medidas)",
  columnUpdates.every((c) => c.table_name === "shops"), columnUpdates.map((c) => c.table_name).join(", "));

const functions = await admin(`
  select p.proname as name, p.prosecdef as definer, p.proconfig as config,
         has_function_privilege('anon', p.oid, 'execute') as anon,
         has_function_privilege('authenticated', p.oid, 'execute') as auth
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'`);
const anonFns = functions.filter((f) => f.anon).map((f) => f.name);
check("anônimo só chama as funções do link do cliente", anonFns.every((name) => ANON_ALLOWED.has(name)), anonFns.join(", "));
const internal = functions.filter((f) => f.name.startsWith("_") && (f.anon || f.auth)).map((f) => f.name);
check("funções internas (_...) não são chamáveis pelo site", internal.length === 0, internal.join(", "));
const noPath = functions
  .filter((f) => f.definer && !(f.config || []).some((c) => c.startsWith("search_path=")))
  .map((f) => f.name);
check("toda função com poderes de administrador fixa o search_path", noPath.length === 0, noPath.join(", "));

// Algo criado DEPOIS do setup.sql (por outra parte do sistema) nasce fechado.
// (simula uma seção nova do setup.sql que esqueceu RLS e grants: cria e roda o setup de novo)
await db.exec("create table public.tabela_esquecida (id int); insert into public.tabela_esquecida values (1)");
await admin("create function public.funcao_esquecida() returns int language sql as 'select 42'");
await db.exec(readFileSync(new URL("../setup.sql", import.meta.url), "utf8"));
check("tabela nova esquecida não fica aberta ao anônimo", denied(await as(null, "select * from public.tabela_esquecida")));
check("tabela nova esquecida não fica aberta à conta logada", denied(await as("11111111-1111-4111-8111-111111111111", "select * from public.tabela_esquecida")));
check("função nova esquecida não fica aberta ao anônimo", denied(await rpc(null, "public.funcao_esquecida()")));
check("função nova esquecida não fica aberta à conta logada", denied(await rpc("11111111-1111-4111-8111-111111111111", "public.funcao_esquecida()")));
await db.exec("drop table public.tabela_esquecida; drop function public.funcao_esquecida()");

/* ================================ 2. ATAQUES ================================ */

const U = {
  a: "11111111-1111-4111-8111-111111111111", // dona da gráfica A
  aStaff: "55555555-5555-4555-8555-555555555555", // equipe da gráfica A
  b: "22222222-2222-4222-8222-222222222222", // dona da gráfica B (a "atacante")
  intruso: "33333333-3333-4333-8333-333333333333", // conta criada sem convite
  fantasma: "99999999-9999-4999-8999-999999999999", // token com usuário que nem existe
};
await admin(
  `insert into auth.users values ($1, 'a@grafica-a.com', now()), ($2, 'equipe@grafica-a.com', now()),
   ($3, 'b@grafica-b.com', now()), ($4, 'intruso@exemplo.com', now())`,
  [U.a, U.aStaff, U.b, U.intruso],
);
await admin("insert into public.shop_invites (email, shop_name) values ('a@grafica-a.com', 'Gráfica A'), ('b@grafica-b.com', 'Gráfica B')");
const A = await rpc(U.a, "public.join_shop()");
const B = await rpc(U.b, "public.join_shop()");
await rpc(U.a, "public.invite_member('equipe@grafica-a.com')");
await rpc(U.aStaff, "public.join_shop()");
await rpc(U.a, "public.save_measures($1)", [{ "masc-manga": { M: { frente: [50, 72] } } }]);
await rpc(U.a, "public.update_shop('Gráfica A', '5511999990000')");
check("cenário: duas gráficas separadas", A?.id && B?.id && A.id !== B.id);

const DESIGN = { gender: "masc", style: "manga" };
async function newOrder(user, shop, extra = {}) {
  const id = await uuid();
  const dir = folder();
  for (const file of ["frente.webp", "original-frente-segredo123456789.png", "mockup.webp"]) {
    await as(user, "insert into storage.objects (bucket_id, name) values ('pedidos', $1)", [`${shop}/${id}/${dir}/${file}`]);
  }
  const arts = { Frente: { file: "frente.webp", original: "original-frente-segredo123456789.png", name: "logo-secreto.ai", zoom: 1, ox: 0, oy: 0, ...extra } };
  const out = await rpc(user, "public.create_order($1,$2,$3,$4,$5,$6,$7,$8,$9)",
    [id, "Uniforme Secreto", "Cliente da A", "descrição", "margem de lucro 40%", dir, DESIGN, arts, "mockup.webp"]);
  return { id, dir, token: out?.token, out };
}
const oA = await newOrder(U.a, A.id);
check("cenário: pedido da gráfica A criado", /^[0-9a-f]{32}$/.test(oA.token || ""), JSON.stringify(oA.out));
const oB = await newOrder(U.b, B.id);

// Leitura direta das tabelas
for (const table of ["shops", "shop_members", "shop_invites", "orders", "order_versions", "order_events", "notifications"]) {
  const rows = await as(U.b, `select * from public.${table}`);
  const text = JSON.stringify(rows);
  check(`gráfica B não lê nada da A em ${table}`, Array.isArray(rows) && !text.includes(A.id) && !text.includes(oA.id), text.slice(0, 200));
}
// Toda tabela que a conta logada consegue ler (inclusive as que forem criadas depois):
// nada da gráfica A pode aparecer para a gráfica B, nem para a equipe de outra gráfica.
const readable = await admin(`
  select distinct table_name from information_schema.role_table_grants
  where table_schema = 'public' and grantee = 'authenticated' and privilege_type = 'SELECT'`);
for (const { table_name: table } of readable) {
  const rows = await as(U.b, `select * from public.${table}`);
  const text = JSON.stringify(rows);
  check(`[qualquer tabela] gráfica B não lê nada da A em ${table}`, Array.isArray(rows) && !text.includes(A.id) && !text.includes(oA.id) && !text.includes(U.a), text.slice(0, 200));
}

// Logo da gráfica (bucket "marcas")
check("dona da A envia o próprio logo", !(await as(U.a, "insert into storage.objects (bucket_id, name) values ('marcas', $1)", [`${A.id}/logo.png`])).error);
check("gráfica B não envia logo na pasta da A", denied(await as(U.b, "insert into storage.objects (bucket_id, name) values ('marcas', $1)", [`${A.id}/falso.png`])));
check("equipe da A não troca o logo (só a dona)", denied(await as(U.aStaff, "insert into storage.objects (bucket_id, name) values ('marcas', $1)", [`${A.id}/equipe.png`])));
check("gráfica B não apaga nem lista o logo da A", (await as(U.b, "delete from storage.objects where bucket_id = 'marcas' returning id")).length === 0
  && (await as(U.b, "select name from storage.objects where bucket_id = 'marcas'")).length === 0);
check("anônimo não envia logo", denied(await as(null, "insert into storage.objects (bucket_id, name) values ('marcas', $1)", [`${A.id}/x.png`])));

check("gráfica B não lê a A nem filtrando pelo id", (await as(U.b, "select * from public.orders where shop_id = $1", [A.id])).length === 0
  && (await as(U.b, "select * from public.shops where id = $1", [A.id])).length === 0);
check("gráfica B não vê medidas nem WhatsApp da A", !JSON.stringify(await as(U.b, "select * from public.shops")).includes("5511999990000")
  && !JSON.stringify((await rpc(U.b, "public.join_shop()"))?.measures ?? {}).includes("masc-manga"));
for (const table of ["rate_limits", "order_deletions"]) {
  check(`conta logada não lê ${table}`, denied(await as(U.a, `select * from public.${table}`)));
}
check("conta sem convite não vê nada", (await as(U.intruso, "select * from public.orders")).length === 0
  && (await as(U.intruso, "select * from public.shops")).length === 0 && (await rpc(U.intruso, "public.join_shop()")) === null);
check("token de usuário inexistente não vê nada", (await as(U.fantasma, "select * from public.orders")).length === 0
  && /no_shop/.test((await rpc(U.fantasma, "public.list_orders()")).error || ""));
check("equipe da A não vê os convites da A (só a dona)", (await as(U.aStaff, "select * from public.shop_invites")).length === 0);

// Escrita direta nas tabelas
const writes = [
  ["inserir pedido", "insert into public.orders (id, shop_id, project_name, client_name, token) values (gen_random_uuid(), $1, 'x', 'y', repeat('a', 32))", [A.id]],
  ["apagar pedidos", "delete from public.orders where shop_id = $1", [A.id]],
  ["mudar o status", "update public.orders set status = 'approved' where shop_id = $1", [A.id]],
  ["se pôr na equipe da A", "insert into public.shop_members (user_id, shop_id, role) values ($1, $2, 'owner')", [U.intruso, A.id]],
  ["mudar de gráfica", "update public.shop_members set shop_id = $1", [A.id]],
  ["criar convite para a A", "insert into public.shop_invites (email, shop_id) values ('ataque@x.com', $1)", [A.id]],
  ["forjar notificação", "insert into public.notifications (shop_id, order_id, version_number, kind) values ($1, $2, 1, 'approved')", [A.id, oA.id]],
  ["apagar histórico", "delete from public.order_events where shop_id = $1", [A.id]],
  ["zerar limite de acessos", "delete from public.rate_limits", []],
];
for (const [what, sql, params] of writes) {
  check(`gráfica B não consegue ${what} direto no banco`, denied(await as(U.b, sql, params)));
  check(`anônimo não consegue ${what} direto no banco`, denied(await as(null, sql, params)));
}
const bUpdate = await as(U.b, "update public.shops set name = 'Hackeada', measures = '{}' where id = $1 returning id", [A.id]);
check("gráfica B não altera nome nem medidas da A", (denied(bUpdate) || (Array.isArray(bUpdate) && bUpdate.length === 0))
  && (await admin("select name from public.shops where id = $1", [A.id]))[0].name === "Gráfica A");

// Funções da gráfica usadas contra o pedido da A
const attacks = [
  ["abrir", "public.get_order($1)", [oA.id]],
  ["editar", "public.update_order($1, 'x', 'y', '', '')", [oA.id]],
  ["cancelar", "public.cancel_order($1, '')", [oA.id]],
  ["reabrir", "public.reopen_order($1)", [oA.id]],
  ["revogar o link de", "public.revoke_link($1)", [oA.id]],
  ["trocar o link de", "public.renew_link($1)", [oA.id]],
  ["registrar envio de", "public.log_link($1, 'link_sent')", [oA.id]],
  ["excluir", "public.delete_order($1)", [oA.id]],
  ["anexar arquivo a", "public.add_version_file($1, 1, 'mockup.webp', 'x', 'mockup', 1)", [oA.id]],
  ["criar versão em", "public.add_version($1, $2, $3, '{}', null, '')", [oA.id, folder(), DESIGN]],
];
for (const [what, call, params] of attacks) {
  const out = await rpc(U.b, call, params);
  check(`gráfica B não consegue ${what} o pedido da A`, /not_found|forbidden/.test(out?.error || ""), JSON.stringify(out));
  check(`anônimo não consegue ${what} o pedido da A`, denied(await rpc(null, call, params)));
}
check("lista da gráfica B não mostra pedidos da A", !JSON.stringify(await rpc(U.b, "public.list_orders()")).includes(oA.id));
check("pedido da A continua intacto depois dos ataques",
  (await admin("select status, project_name, token_revoked_at from public.orders where id = $1", [oA.id]))[0].project_name === "Uniforme Secreto"
  && (await admin("select token_revoked_at from public.orders where id = $1", [oA.id]))[0].token_revoked_at === null);

// Reaproveitar arquivos/pastas da A num pedido da B
const stolenArt = await rpc(U.b, "public.add_version($1, $2, $3, $4, null, '')",
  [oB.id, folder(), DESIGN, { Frente: { file: "frente.webp", folder: oA.dir, zoom: 1, ox: 0, oy: 0 } }]);
check("gráfica B não aponta a arte do pedido dela para a pasta da A", /invalid_arts|missing_file/.test(stolenArt?.error || ""), JSON.stringify(stolenArt));
check("gráfica B não cria pedido com o id do pedido da A", /forbidden/.test((await rpc(U.b, "public.create_order($1,'x','y','','',$2,$3,'{}',null)", [oA.id, oA.dir, DESIGN])).error || ""));

// Armazenamento
const pathA = `${A.id}/${oA.id}/${oA.dir}`;
check("gráfica B não lista os arquivos da A", (await as(U.b, "select name from storage.objects where name like $1", [`${A.id}/%`])).length === 0);
check("gráfica B não envia arquivo para a pasta da A", denied(await as(U.b, "insert into storage.objects (bucket_id, name) values ('pedidos', $1)", [`${pathA}/virus.png`])));
check("gráfica B não sobrescreve arquivo da A", (await as(U.b, "update storage.objects set name = name where name like $1 returning id", [`${A.id}/%`])).length === 0
  || denied(await as(U.b, "update storage.objects set name = name where name like $1 returning id", [`${A.id}/%`])));
check("gráfica B não apaga arquivo da A", (await as(U.b, "delete from storage.objects where name like $1 returning id", [`${A.id}/%`])).length === 0);
check("nem a própria A apaga arquivo de pedido ativo", (await as(U.a, "delete from storage.objects where name like $1 returning id", [`${pathA}/%`])).length === 0);
check("anônimo não lista nem apaga arquivos", (await as(null, "select name from storage.objects")).length === 0
  && (await as(null, "delete from storage.objects returning id")).length === 0);
check("order_deleted não serve para apagar arquivos de outra gráfica",
  (await rpc(U.b, "public.order_deleted($1, $2)", [A.id, oA.id])) === false);
check("limpeza pendente da B não inclui pedidos da A", !JSON.stringify(await rpc(U.b, "public.pending_cleanups()")).includes(A.id));

// Página do cliente (link público)
const view = await rpc(null, "public.client_view($1)", [oA.token]);
const viewText = JSON.stringify(view);
check("cliente vê o próprio projeto", view?.project === "Uniforme Secreto");
const ALLOWED_KEYS = new Set(["shop", "project", "client", "description", "status", "version", "base", "folder", "design", "arts",
  "preview", "decision", "decided_at", "decided_by", "change_request", "staff_preview", "shop_logo"]);
const extraKeys = Object.keys(view || {}).filter((k) => !ALLOWED_KEYS.has(k));
check("página do cliente só recebe os campos previstos", extraKeys.length === 0, extraKeys.join(", "));
check("cliente não recebe observações internas, token, WhatsApp, medidas nem quem criou",
  !viewText.includes("margem de lucro") && !viewText.includes(oA.token) && !viewText.includes("5511999990000")
  && !viewText.includes("frente\":[") && !viewText.includes(U.a));
check("cliente não recebe o arquivo de impressão nem o nome original", !viewText.includes("original-frente") && !viewText.includes("logo-secreto"));
check("link de um pedido não mostra outro pedido", !viewText.includes(oB.id) && !viewText.includes(B.id));
for (const bad of ["", "x", "' or 1=1 --", oA.token.toUpperCase(), `${oA.token}0`, oA.token.slice(0, 31), "%", "*"]) {
  const out = await rpc(null, "public.client_view($1)", [bad]);
  check(`código de link inválido (${JSON.stringify(bad).slice(0, 14)}) não abre nada`, out?.error === "not_found", JSON.stringify(out));
}
const decideBad = await rpc(null, "public.client_decide($1, 1, 'approve', 'Ataque', '')", ["' or 1=1 --"]);
check("aprovar com código forjado não funciona", decideBad?.result === "not_found");
const weird = "<script>alert(1)</script>'; drop table orders; --";
const decided = await rpc(null, "public.client_decide($1, 1, 'request_changes', $2, $2)", [oB.token, weird]);
check("texto malicioso do cliente é guardado como texto, sem efeito", decided?.result === "ok"
  && (await admin("select count(*)::int n from public.orders"))[0].n === 2
  && (await admin("select change_request from public.order_versions where order_id = $1", [oB.id]))[0].change_request === weird);

// Limite de acessos: trocar o x-forwarded-for não engana quando o IP real vem da rede
await admin("delete from public.rate_limits");
let blocked = 0;
for (let i = 0; i < 25; i += 1) {
  const headers = { "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": `10.0.0.${i}` };
  const out = await rpc(null, "public.client_decide($1, 1, 'approve', '', '')", [oA.token], headers);
  if (out?.result === "rate_limited") blocked += 1;
}
check("trocar o x-forwarded-for não fura o limite de tentativas", blocked === 5, `barradas: ${blocked}`);
await admin("delete from public.rate_limits");

/* -------------------------------- resultado -------------------------------- */

console.log(`\n${passed} verificações de segurança passaram, ${failures.length} falharam.`);
failures.forEach((failure) => console.log("  FALHOU:", failure));
process.exit(failures.length ? 1 : 0);
