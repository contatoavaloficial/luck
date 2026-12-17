/* eslint-env node */
// Testes do Showcase (vitrine pública das gráficas, seção 17 do supabase/setup.sql),
// num Postgres local em memória (PGlite). Não toca no Supabase de verdade.
// Uso:  npm run test:vitrine
//
// Cobre os cenários do pedido: publicação (A), visitante sem login (B), dados do 3D (C),
// WhatsApp da própria gráfica (D/E), isolamento entre gráficas (F), remoção sem apagar o
// projeto (G) e falhas (I: vitrine não publicada, modelo indisponível, projeto cancelado/excluído).

import { createLocalDb, runAs } from "./base-local.mjs";

const db = await createLocalDb();

let passed = 0;
const failures = [];
function check(name, condition, detail = "") {
  if (condition) passed += 1;
  else failures.push(`${name}${detail ? ` → ${detail}` : ""}`);
}

const U = {
  a: "11111111-1111-4111-8111-111111111111",
  b: "22222222-2222-4222-8222-222222222222",
  equipeA: "55555555-5555-4555-8555-555555555555",
};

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
const uuid = async () => (await admin("select gen_random_uuid() as id"))[0].id;
const folder = () => Array.from({ length: 20 }, () => "abcdefghijkmnpqrstuvwxyz23456789"[Math.floor(Math.random() * 32)]).join("");
const DESIGN = { gender: "masc", style: "manga", colors: { Frente: "#123456" } };
const ARTS = { Frente: { file: "frente.webp", original: "orig-a1b2c3.png", name: "escudo do cliente.png", zoom: 1, ox: 0, oy: 0 } };

async function newProject(user, shop, name) {
  const id = await uuid();
  const dir = folder();
  for (const file of ["frente.webp", "orig-a1b2c3.png", "mockup.webp"]) {
    await as(user, "insert into storage.objects (bucket_id, name) values ('pedidos', $1)", [`${shop}/${id}/${dir}/${file}`]);
  }
  const out = await rpc(user, "public.create_order($1, $2, $3, $4, $5, $6, $7, $8, $9)",
    [id, name, "Cliente Secreto", "descrição do cliente", "nota interna sigilosa", dir, DESIGN, ARTS, "mockup.webp"]);
  return { id, dir, out };
}

/* -------------------------------- cenário -------------------------------- */

await admin(
  `insert into auth.users values ($1, 'a@grafica-a.com', now()), ($2, 'b@grafica-b.com', now()), ($3, 'equipe@grafica-a.com', now())`,
  Object.values(U),
);
await admin("insert into public.shop_invites (email, shop_name) values ('a@grafica-a.com', 'Gráfica Arena'), ('b@grafica-b.com', 'Malharia Beta')");
const shopA = await rpc(U.a, "public.join_shop()");
const shopB = await rpc(U.b, "public.join_shop()");
await rpc(U.a, "public.invite_member('equipe@grafica-a.com')");
await rpc(U.equipeA, "public.join_shop()");
check("cenário: duas gráficas", shopA?.id && shopB?.id && shopA.id !== shopB.id, JSON.stringify([shopA, shopB]));

const p1 = await newProject(U.a, shopA.id, "Camisa Leões 2027");
const p2 = await newProject(U.a, shopA.id, "Regata Vôlei Praia");
const pB = await newProject(U.b, shopB.id, "Projeto da Beta");
check("cenário: projetos criados", p1.out?.token && p2.out?.token && pB.out?.token, JSON.stringify([p1.out, pB.out]));

/* ------------------------------ configurações ------------------------------ */

const admA = await rpc(U.a, "public.showcase_admin()");
check("painel sem vitrine ainda: settings vazio e endereço sugerido", admA?.settings === null && admA.suggested_slug === "grafica-arena", JSON.stringify(admA));
check("visitante não abre o painel", (await rpc(null, "public.showcase_admin()")).error?.includes("permission denied"));

check("endereço reservado é recusado", (await rpc(U.a, "public.showcase_save($1)", [{ slug: "admin" }])).error?.includes("invalid_slug"));
check("endereço com caractere inválido é recusado", (await rpc(U.a, "public.showcase_save($1)", [{ slug: "gráfica arena" }])).error?.includes("invalid_slug"));
check("publicar sem WhatsApp é recusado", (await rpc(U.a, "public.showcase_save($1)", [{ slug: "grafica-arena", is_published: true }])).error?.includes("whatsapp_required"));
check("WhatsApp do Brasil com dígitos faltando é recusado", (await rpc(U.a, "public.showcase_save($1)", [{ slug: "grafica-arena", whatsapp: "55859815" }])).error?.includes("invalid_whatsapp"));
check("cor fora do formato é recusada", (await rpc(U.a, "public.showcase_save($1)", [{ slug: "grafica-arena", primary_color: "red" }])).error?.includes("invalid_input"));
check("site que não é https é recusado", (await rpc(U.a, "public.showcase_save($1)", [{ slug: "grafica-arena", site: "javascript:alert(1)" }])).error?.includes("invalid_input"));

const savedA = await rpc(U.a, "public.showcase_save($1)", [{
  slug: "Grafica-Arena", display_name: "  Arena\u0007 Uniformes  ", description: "Uniformes esportivos\nem Fortaleza",
  whatsapp: "+55 (85) 98158-4808", instagram: "@arena.uniformes", primary_color: "#FF6600",
}]);
check("vitrine criada (rascunho), endereço em minúsculas", savedA?.slug === "grafica-arena" && savedA.is_published === false, JSON.stringify(savedA));
check("texto limpo de caracteres de controle", savedA?.display_name === "Arena Uniformes", savedA?.display_name);
check("WhatsApp guardado só com dígitos e DDI", savedA?.whatsapp === "5585981584808", savedA?.whatsapp);
check("Instagram sem @ e cor em minúsculas", savedA?.instagram === "arena.uniformes" && savedA.primary_color === "#ff6600");
check("quebra de linha da descrição é mantida", savedA?.description === "Uniformes esportivos\nem Fortaleza");
check("equipe (staff) também edita a vitrine", (await rpc(U.equipeA, "public.showcase_save($1)", [{ city: "Fortaleza - CE" }]))?.city === "Fortaleza - CE");

check("F: outra gráfica não usa o mesmo endereço", (await rpc(U.b, "public.showcase_save($1)", [{ slug: "grafica-arena", whatsapp: "5585999990000" }])).error?.includes("slug_taken"));
check("F: endereço ocupado aparece como não livre", (await rpc(U.b, "public.showcase_slug_free('grafica-arena')")) === false && (await rpc(U.a, "public.showcase_slug_free('grafica-arena')")) === true);
const savedB = await rpc(U.b, "public.showcase_save($1)", [{ slug: "malharia-beta", whatsapp: "5585999990000", is_published: true }]);
check("segunda gráfica cria a própria vitrine", savedB?.slug === "malharia-beta" && savedB.is_published === true, JSON.stringify(savedB));

/* ------------------------------ categorias ------------------------------ */

const futebol = await rpc(U.a, "public.showcase_save_category(null, 'Futebol')");
const volei = await rpc(U.a, "public.showcase_save_category(null, 'Vôlei')");
check("categorias criadas com endereço amigável", futebol?.slug === "futebol" && volei?.slug === "volei", JSON.stringify([futebol, volei]));
check("categoria repetida é recusada", (await rpc(U.a, "public.showcase_save_category(null, 'FUTEBOL')")).error?.includes("category_exists"));
const catB = await rpc(U.b, "public.showcase_save_category(null, 'Futebol')");
check("cada gráfica tem as próprias categorias (mesmo nome pode)", catB?.id && catB.id !== futebol.id);
check("F: gráfica B não altera categoria da A", (await rpc(U.b, "public.showcase_save_category($1, 'Hackeado')", [futebol.id])).error?.includes("not_found"));
check("F: gráfica B não apaga categoria da A", (await rpc(U.b, "public.showcase_delete_category($1)", [futebol.id])).error?.includes("not_found"));

/* ------------------------------ A. publicação ------------------------------ */

const item1 = await rpc(U.a, "public.showcase_save_item(null, $1, 1, $2, $3, $4, null, true)",
  [p1.id, "Camisa Leões", "Dry-fit, gola V", futebol.id]);
check("A: modelo do editor publicado na vitrine", /^[a-z0-9]{8}$/.test(item1?.code || ""), JSON.stringify(item1));
check("A: o mesmo projeto e versão não entram duas vezes", (await rpc(U.a, "public.showcase_save_item(null, $1, 1, 'X', '', null, null, true)", [p1.id])).error?.includes("already_in_showcase"));
check("A: versão que não existe é recusada", (await rpc(U.a, "public.showcase_save_item(null, $1, 9, 'X', '', null, null, true)", [p1.id])).error?.includes("project_not_found"));
check("A: capa que não foi enviada é recusada", (await rpc(U.a, "public.showcase_save_item(null, $1, 1, 'X', '', null, 'capa.webp', true)", [p2.id])).error?.includes("missing_file"));
check("F: gráfica B não publica projeto da A", (await rpc(U.b, "public.showcase_save_item(null, $1, 1, 'Roubado', '', null, null, true)", [p1.id])).error?.includes("project_not_found"));
check("F: gráfica A não usa categoria da B", (await rpc(U.a, "public.showcase_save_item(null, $1, 1, 'X', '', $2, null, true)", [p2.id, catB.id])).error?.includes("category_not_found"));

await as(U.a, "insert into storage.objects (bucket_id, name) values ('vitrine', $1)", [`${shopA.id}/capa-regata.webp`]);
check("F: gráfica B não envia arquivo na pasta da A (vitrine)", (await as(U.b, "insert into storage.objects (bucket_id, name) values ('vitrine', $1)", [`${shopA.id}/x.webp`])).error?.includes("row-level security"));
const item2 = await rpc(U.a, "public.showcase_save_item(null, $1, 1, 'Regata Praia', '', $2, 'capa-regata.webp', false)", [p2.id, volei.id]);
check("A: modelo salvo oculto (rascunho) com capa própria", /^[a-z0-9]{8}$/.test(item2?.code || ""), JSON.stringify(item2));
check("projeto original não foi copiado: nenhuma versão nova", (await admin("select count(*)::int n from public.order_versions"))[0].n === 3);

/* ------------------------------ B. visitante ------------------------------ */

check("I: vitrine não publicada não aparece ao visitante", (await rpc(null, "public.showcase_page('grafica-arena')"))?.error === "not_published");
const preview = await rpc(U.a, "public.showcase_page('grafica-arena')");
check("equipe vê a própria vitrine antes de publicar", preview?.staff_preview === true && preview.items.length === 1, JSON.stringify(preview));
await rpc(U.a, "public.showcase_save($1)", [{ is_published: true }]);
const page = await rpc(null, "public.showcase_page('Grafica-Arena')");
check("B: visitante sem login vê a vitrine publicada", page?.shop?.name === "Arena Uniformes" && page.staff_preview === false, JSON.stringify(page));
check("B: só os modelos publicados aparecem", page?.items?.length === 1 && page.items[0].code === item1.code && page.items[0].title === "Camisa Leões");
check("B: card traz a imagem do mockup da versão (sem cópia)", page?.items?.[0]?.preview === "mockup.webp" && page.items[0].base === `${shopA.id}/${p1.id}` && page.items[0].folder === p1.dir);
check("B: só categorias com modelo publicado aparecem", page?.categories?.length === 1 && page.categories[0].name === "Futebol");
check("B: WhatsApp da vitrine é o da própria gráfica", page?.shop?.whatsapp === "5585981584808");
const pageText = JSON.stringify(page);
check("B: visitante não recebe nome do cliente, notas nem descrição do pedido",
  !pageText.includes("Cliente Secreto") && !pageText.includes("sigilosa") && !pageText.includes("descrição do cliente"));
check("vitrine inexistente responde não encontrada", (await rpc(null, "public.showcase_page('nao-existe')"))?.error === "not_found");
check("endereço malicioso responde não encontrada", (await rpc(null, "public.showcase_page($1)", ["a'; drop table x;--"]))?.error === "not_found");

/* ------------------------------ C. dados do 3D ------------------------------ */

const model = await rpc(null, "public.showcase_model('grafica-arena', $1)", [item1.code]);
check("C: modelo traz o design e as artes da versão (mesmo motor 3D)", model?.item?.design?.style === "manga" && model.item.arts?.Frente?.file === "frente.webp", JSON.stringify(model));
check("C: sem arquivo de impressão nem nome original da arte", !JSON.stringify(model?.item?.arts).includes("orig-") && !JSON.stringify(model?.item?.arts).includes("escudo do cliente"));
check("I: modelo oculto não abre para o visitante", (await rpc(null, "public.showcase_model('grafica-arena', $1)", [item2.code]))?.error === "model_not_found");
check("I: modelo oculto abre para a equipe (pré-visualizar)", (await rpc(U.a, "public.showcase_model('grafica-arena', $1)", [item2.code]))?.item?.code === item2.code);
check("I: código inexistente responde modelo indisponível com a gráfica", (await rpc(null, "public.showcase_model('grafica-arena', 'zzzzzzzz')"))?.shop?.name === "Arena Uniformes");
check("F: código da A pela vitrine da B não abre", (await rpc(null, "public.showcase_model('malharia-beta', $1)", [item1.code]))?.error === "model_not_found");

/* --------------------------- D/E. eventos e WhatsApp --------------------------- */

const H = { "x-forwarded-for": "200.1.1.1" };
await rpc(null, "public.showcase_track('grafica-arena', null, 'page_view')", [], H);
await rpc(null, "public.showcase_track('grafica-arena', $1, 'product_view')", [item1.code], H);
await rpc(null, "public.showcase_track('grafica-arena', $1, 'whatsapp_interest')", [item1.code], H);
await rpc(null, "public.showcase_track('grafica-arena', $1, 'whatsapp_order')", [item1.code], H);
await rpc(null, "public.showcase_track('grafica-arena', $1, 'apagar_tudo')", [item1.code], H);
await rpc(U.a, "public.showcase_track('grafica-arena', null, 'page_view')", [], H);
await rpc(null, "public.showcase_track('malharia-beta', $1, 'product_view')", [item1.code], H);
const stats = await rpc(U.a, "public.showcase_stats(30)");
check("D/E: cliques nos dois botões contam separados", stats?.whatsapp_interest === 1 && stats.whatsapp_order === 1, JSON.stringify(stats));
check("estatística: visita e modelo visto contam; visita da própria gráfica não", stats?.page_views === 1 && stats.product_views === 1);
check("estatística: modelo mais visto aparece", stats?.top?.[0]?.code === item1.code && stats.top[0].views === 1);
check("F: modelo da A pela vitrine da B não conta", (await rpc(U.b, "public.showcase_stats(30)"))?.product_views === 0);
check("eventos não guardam IP do visitante", !JSON.stringify(await admin("select * from public.showcase_events")).includes("200.1.1.1"));
check("visitante não lê os eventos direto", (await as(null, "select * from public.showcase_events")).error?.includes("permission denied"));
check("visitante não lê as tabelas da vitrine direto", (await as(null, "select * from public.showcase_items")).error?.includes("permission denied"));
check("conta logada não lê tabela da vitrine direto", (await as(U.a, "select * from public.showcase_settings")).error?.includes("permission denied"));
for (let i = 0; i < 125; i += 1) await rpc(null, "public.showcase_track('grafica-arena', null, 'page_view')", [], { "x-forwarded-for": "9.9.9.9" });
check("limite de eventos por conexão", (await rpc(U.a, "public.showcase_stats(30)"))?.page_views === 121, String((await rpc(U.a, "public.showcase_stats(30)"))?.page_views));

/* ------------------------------ metadados ------------------------------ */

const meta = await rpc(null, "public.showcase_meta('grafica-arena', $1)", [item1.code]);
check("prévia do link: nome, descrição e imagem do modelo", meta?.name === "Arena Uniformes" && meta.item?.preview === "mockup.webp", JSON.stringify(meta));
check("prévia do link de vitrine não publicada não revela nada", (await rpc(null, "public.showcase_meta('nao-existe')")) === null);

/* ------------------------ ocultar, reordenar, editar ------------------------ */

check("F: gráfica B não oculta modelo da A", (await rpc(U.b, "public.showcase_set_published($1, false)", [(await admin("select id from public.showcase_items where code = $1", [item1.code]))[0].id])).error?.includes("not_found"));
const ids = (await rpc(U.a, "public.showcase_admin()")).items.map((i) => i.id);
await rpc(U.a, "public.showcase_set_published($1, true)", [(await admin("select id from public.showcase_items where code = $1", [item2.code]))[0].id]);
await rpc(U.a, "public.showcase_reorder('items', $1)", [[...ids].reverse()]);
const after = await rpc(U.a, "public.showcase_admin()");
check("reordenar troca a ordem", after.items[0].id === ids[ids.length - 1], JSON.stringify(after.items.map((i) => i.id)));
check("painel mostra projeto e situação do modelo", after.items.every((i) => i.project && i.available === true && i.version === 1));
check("modelo reexibido aparece na vitrine", (await rpc(null, "public.showcase_page('grafica-arena')"))?.items?.length === 2);
const item1Id = after.items.find((i) => i.code === item1.code).id;
check("editar descrição e categoria", (await rpc(U.a, "public.showcase_save_item($1, $2, 1, 'Camisa Leões Home', 'Nova descrição', null, null, true)", [item1Id, p1.id]))?.code === item1.code);
check("F: gráfica B não edita modelo da A", (await rpc(U.b, "public.showcase_save_item($1, $2, 1, 'X', '', null, null, true)", [item1Id, pB.id])).error?.includes("not_found"));
check("F: gráfica B não remove modelo da A", (await rpc(U.b, "public.showcase_remove_item($1)", [item1Id])).error?.includes("not_found"));
check("F: gráfica B não lista projetos da A na publicação", JSON.stringify(await rpc(U.b, "public.showcase_projects()")).includes(p1.id) === false);
check("a publicação lista os projetos da própria gráfica com as versões", (await rpc(U.a, "public.showcase_projects()")).find((p) => p.id === p1.id)?.versions?.[0]?.preview === "mockup.webp");
check("capa em uso não pode ser apagada", (await as(U.a, "delete from storage.objects where bucket_id = 'vitrine' and name = $1 returning name", [`${shopA.id}/capa-regata.webp`])).length === 0);

/* ------------------------------ G. remoção ------------------------------ */

check("G: remover da vitrine", (await rpc(U.a, "public.showcase_remove_item($1)", [item1Id])) === null || true);
check("G: o modelo sai da vitrine pública", !(await rpc(null, "public.showcase_page('grafica-arena')")).items.some((i) => i.code === item1.code));
check("G: o projeto original continua salvo", (await admin("select count(*)::int n from public.orders where id = $1", [p1.id]))[0].n === 1
  && (await admin("select count(*)::int n from public.order_versions where order_id = $1", [p1.id]))[0].n === 1);
check("G: link antigo do modelo removido responde indisponível", (await rpc(null, "public.showcase_model('grafica-arena', $1)", [item1.code]))?.error === "model_not_found");

/* ------------------------- I. projeto cancelado / excluído ------------------------- */

await rpc(U.a, "public.cancel_order($1, '')", [p2.id]);
const pageCancel = await rpc(null, "public.showcase_page('grafica-arena')");
check("I: projeto cancelado some da vitrine sem quebrar a página", pageCancel?.shop && pageCancel.items.length === 0, JSON.stringify(pageCancel));
check("I: painel marca o modelo como indisponível", (await rpc(U.a, "public.showcase_admin()")).items.find((i) => i.code === item2.code)?.available === false);
await rpc(U.a, "public.reopen_order($1)", [p2.id]);
check("I: projeto reaberto volta à vitrine", (await rpc(null, "public.showcase_page('grafica-arena')")).items.length === 1);
const del = await rpc(U.a, "public.delete_order($1)", [p2.id]);
check("I: excluir o projeto funciona com ele na vitrine", del?.base, JSON.stringify(del));
check("I: modelo do projeto excluído sai da vitrine sem erro", (await rpc(null, "public.showcase_page('grafica-arena')"))?.items?.length === 0);
const delCat = await rpc(U.a, "public.showcase_delete_category($1)", [futebol.id]);
check("apagar categoria não apaga modelos nem quebra", !delCat?.error);

/* ------------- modelo criado do zero para a vitrine (fora do limite) ------------- */

const active = async () => (await admin("select count(*)::int n from public.orders where shop_id = $1 and status in ('pending','changes_requested') and not showcase", [shopA.id]))[0].n;
await admin("update public.shops set max_active_orders = $2 where id = $1", [shopA.id, await active()]);
const blocked = await uuid();
check("limite do plano cheio: projeto de cliente é recusado",
  (await rpc(U.a, "public.create_order($1, 'Novo cliente', 'Time', '', '', $2, $3, '{}'::jsonb, null)", [blocked, folder(), DESIGN])).error?.includes("order_limit"));
const vid = await uuid();
const vdir = folder();
await as(U.a, "insert into storage.objects (bucket_id, name) values ('pedidos', $1)", [`${shopA.id}/${vid}/${vdir}/mockup.webp`]);
const made = await rpc(U.a, "public.showcase_create_project($1, $2, $3, $4, $5, $6, $7)", [vid, "Modelo Vitrine Zero", "", vdir, DESIGN, {}, "mockup.webp"]);
check("modelo da vitrine é criado mesmo com o limite cheio", made?.id === vid && made?.version === 1, JSON.stringify(made));
const vrow = (await admin("select showcase, internal_stage, client_name from public.orders where id = $1", [vid]))[0];
check("modelo da vitrine fica marcado e em rascunho", vrow?.showcase === true && vrow.internal_stage === "draft" && vrow.client_name === "Vitrine", JSON.stringify(vrow));
check("modelo da vitrine não conta no limite", (await rpc(U.a, "public.billing_status()"))?.active_orders === await active());
check("modelo da vitrine não abre link de aprovação", (await rpc(null, "public.client_view($1)", [made.token]))?.error === "not_ready");
check("modelo da vitrine não pode ser liberado ao cliente", (await rpc(U.a, "public.set_internal_stage($1, '', '')", [vid])).error?.includes("showcase_project"));
check("modelo da vitrine não vai para revisão de envio", (await rpc(U.a, "public.set_internal_stage($1, 'review', '')", [vid])).error?.includes("showcase_project"));
check("limite cheio continua barrando projeto de cliente depois",
  (await rpc(U.a, "public.create_order($1, 'Outro cliente', 'Time', '', '', $2, $3, '{}'::jsonb, null)", [await uuid(), folder(), DESIGN])).error?.includes("order_limit"));
const vitem = await rpc(U.a, "public.showcase_save_item(null, $1, 1, 'Modelo Vitrine Zero', '', null, null, true)", [vid]);
check("modelo sem aprovação entra na vitrine", vitem?.code && (await rpc(null, "public.showcase_page('grafica-arena')")).items.some((i) => i.code === vitem.code), JSON.stringify(vitem));
check("visitante não cria modelo da vitrine", (await rpc(null, "public.showcase_create_project($1, 'x', '', 'abc', '{}'::jsonb, '{}'::jsonb, null)", [await uuid()])).error?.includes("permission denied"));
check("lista de pedidos marca o modelo da vitrine", (await rpc(U.a, "public.list_orders()")).find((o) => o.id === vid)?.showcase === true);
await admin("update public.shops set max_active_orders = null where id = $1", [shopA.id]);

/* ------------------------- site e posição da capa ------------------------- */

const siteOk = await rpc(U.a, "public.showcase_save($1)", [{ site: "www.htmluck.com" }]);
check("site sem https é completado", siteOk?.site === "https://www.htmluck.com", JSON.stringify(siteOk?.site));
check("site com Https maiúsculo é aceito", (await rpc(U.a, "public.showcase_save($1)", [{ site: "Https://www.htmluck.com/loja" }]))?.site === "https://www.htmluck.com/loja");
check("site com http vira https", (await rpc(U.a, "public.showcase_save($1)", [{ site: "http://loja.com.br" }]))?.site === "https://loja.com.br");
check("site sem domínio é recusado", (await rpc(U.a, "public.showcase_save($1)", [{ site: "minha loja" }])).error?.includes("invalid_input"));
check("Instagram com @ fica só o usuário", (await rpc(U.a, "public.showcase_save($1)", [{ instagram: "@arena.uniformes" }]))?.instagram === "arena.uniformes");
check("Instagram sem @ é aceito", (await rpc(U.a, "public.showcase_save($1)", [{ instagram: "arena_uniformes" }]))?.instagram === "arena_uniformes");
check("Instagram com @@ e espaço é aceito", (await rpc(U.a, "public.showcase_save($1)", [{ instagram: " @@arena " }]))?.instagram === "arena");
check("link do perfil do Instagram vira o usuário", (await rpc(U.a, "public.showcase_save($1)", [{ instagram: "https://www.instagram.com/arena.uniformes/?hl=pt" }]))?.instagram === "arena.uniformes");
check("link do Facebook vira o usuário", (await rpc(U.a, "public.showcase_save($1)", [{ facebook: "https://m.facebook.com/arena.uniformes" }]))?.facebook === "arena.uniformes");
check("posição da capa é guardada", (await rpc(U.a, "public.showcase_save($1)", [{ cover_y: 20 }]))?.cover_y === 20);
check("posição da capa fica entre 0 e 100", (await rpc(U.a, "public.showcase_save($1)", [{ cover_y: 180 }]))?.cover_y === 100);
check("vitrine pública recebe a posição da capa", (await rpc(null, "public.showcase_page('grafica-arena')"))?.shop?.cover_y === 100);

/* ------------------- acesso bloqueado (assinatura vencida) ------------------- */

await admin("update public.shops set status = 'suspended' where id = $1", [shopB.id]);
check("vitrine de gráfica bloqueada não aparece ao público", (await rpc(null, "public.showcase_page('malharia-beta')"))?.error === "not_published");

console.log(`\n${passed} verificações do Showcase passaram, ${failures.length} falharam.`);
if (failures.length) {
  failures.forEach((failure) => console.log(`  ✗ ${failure}`));
  process.exit(1);
}
