-- LUCK — banco de dados, regras de acesso e armazenamento (Supabase).
--
-- COMO APLICAR: painel do Supabase > SQL Editor > New query > cole TUDO > Run.
-- Pode rodar de novo sempre que este arquivo mudar: não apaga nenhum dado.
--
-- O que este arquivo cria:
--   1. Tabelas: gráficas, usuários de cada gráfica, pedidos, versões, histórico e notificações.
--   2. Regras de acesso (RLS): cada gráfica só enxerga os próprios dados.
--   3. Funções da gráfica (criar pedido, nova versão, revogar link...).
--   4. Funções do cliente (ver o projeto pelo link, aprovar, pedir alteração).
--   5. Armazenamento dos arquivos.
--
-- Toda regra importante é conferida AQUI, no servidor. O site não escreve nas
-- tabelas diretamente: só chama as funções abaixo.
--
-- Nada é apagado sozinho. A única exclusão que existe é a que a gráfica pede no
-- painel ("Excluir pedido"), e ela deixa um registro de quem excluiu e quando.

-- ============================================================================
-- 0. BLINDAGEM: nada novo nasce aberto
-- ============================================================================
-- O Supabase dá, por padrão, acesso total a anon/authenticated em toda tabela e função
-- criada em "public". Aqui isso é desligado: cada tabela ou função nova só fica
-- acessível com um GRANT explícito (veja a seção 4 e as "TRAVAS FINAIS" no fim).
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- ============================================================================
-- 1. TABELAS
-- ============================================================================

-- Gráficas / malharias que usam a plataforma.
create table if not exists public.shops (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  -- WhatsApp que recebe as notificações: só dígitos, com DDI (ex.: 5593984102544).
  whatsapp text check (whatsapp is null or whatsapp ~ '^[0-9]{10,15}$'),
  -- Medidas reais das peças, por modelo e tamanho (aba Produção).
  measures jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
-- Logo da gráfica (arquivo em marcas/<gráfica>/) e preferências da tela Configurações.
alter table public.shops add column if not exists logo text
  check (logo is null or logo ~ '^[a-z0-9._-]{1,80}$');
alter table public.shops add column if not exists preferences jsonb not null default '{}'::jsonb
  check (jsonb_typeof(preferences) = 'object');

-- Quem pode entrar em cada gráfica. Um usuário pertence a uma gráfica só.
create table if not exists public.shop_members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  shop_id uuid not null references public.shops (id) on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'staff')),
  created_at timestamptz not null default now()
);
create index if not exists shop_members_shop on public.shop_members (shop_id);

-- Convites: só e-mails desta lista conseguem criar ou entrar numa gráfica.
--   shop_id vazio  -> cria uma gráfica nova com o nome shop_name (a pessoa vira dona).
--   shop_id cheio  -> entra na gráfica existente como equipe.
create table if not exists public.shop_invites (
  email text primary key check (email = lower(btrim(email))),
  shop_name text not null default '' check (char_length(shop_name) <= 80),
  shop_id uuid references public.shops (id) on delete cascade,
  created_at timestamptz not null default now(),
  used_at timestamptz
);

-- Pedidos de aprovação.
create table if not exists public.orders (
  id uuid primary key,
  shop_id uuid not null references public.shops (id) on delete restrict,
  project_name text not null check (char_length(btrim(project_name)) between 1 and 120),
  client_name text not null check (char_length(btrim(client_name)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 2000), -- o cliente vê
  internal_notes text not null default '' check (char_length(internal_notes) <= 4000), -- só a gráfica
  -- Situação da VERSÃO ATUAL (ou cancelado). Não há status de produção.
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'changes_requested', 'cancelled')),
  current_version integer not null default 1 check (current_version >= 1),
  -- Código secreto do link do cliente (122 bits aleatórios). Pode ser revogado ou trocado.
  token text not null unique check (token ~ '^[0-9a-f]{32}$'),
  token_revoked_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists orders_shop_updated on public.orders (shop_id, updated_at desc);

-- Versões de cada pedido. Uma versão nunca é alterada depois de criada:
-- mudou a arte, cria-se a versão seguinte.
create table if not exists public.order_versions (
  order_id uuid not null references public.orders (id) on delete restrict,
  number integer not null check (number >= 1),
  shop_id uuid not null references public.shops (id) on delete restrict,
  -- Pasta própria da versão no armazenamento: <gráfica>/<pedido>/<folder>/
  folder text not null unique check (folder ~ '^[a-z0-9]{16,40}$'),
  design jsonb not null check (jsonb_typeof(design) = 'object'), -- modelo, cores, fundo, luz, ângulo
  arts jsonb not null default '{}'::jsonb check (jsonb_typeof(arts) = 'object'), -- arte de cada parte
  preview text check (preview is null or preview ~ '^[a-z0-9._-]{1,80}$'), -- imagem do mockup
  note text not null default '' check (char_length(note) <= 2000), -- o que mudou (só a gráfica)
  -- Arquivos técnicos desta versão (ficha, mapa, peças, ZIP). Só cresce.
  files jsonb not null default '[]'::jsonb check (jsonb_typeof(files) = 'array'),
  -- Resposta do cliente a ESTA versão (uma só, definitiva).
  decision text check (decision in ('approved', 'changes_requested')),
  decided_at timestamptz,
  client_identity text check (client_identity is null or char_length(client_identity) <= 80),
  change_request text check (change_request is null or char_length(change_request) <= 2000),
  created_by uuid,
  created_at timestamptz not null default now(),
  primary key (order_id, number),
  check ((decision is null) = (decided_at is null))
);
create index if not exists order_versions_shop on public.order_versions (shop_id);

-- Histórico (auditoria). Só recebe linhas novas; nada é alterado nem apagado.
create table if not exists public.order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders (id) on delete restrict,
  shop_id uuid not null references public.shops (id) on delete restrict,
  version_number integer,
  type text not null check (type in (
    'version_created', 'link_sent', 'link_copied', 'link_opened', 'link_revoked', 'link_renewed',
    'approved', 'changes_requested', 'info_edited', 'cancelled', 'reopened',
    'files_added', 'notification_sent', 'notification_failed'
  )),
  actor text not null check (actor in ('shop', 'client', 'system')),
  actor_user uuid,
  client_identity text,
  note text not null default '',
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists order_events_order on public.order_events (order_id, id);

-- Fila de notificações para o WhatsApp da gráfica.
-- A chave única garante no máximo UMA notificação de cada tipo por versão.
create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  shop_id uuid not null references public.shops (id) on delete restrict,
  order_id uuid not null references public.orders (id) on delete restrict,
  version_number integer not null,
  kind text not null check (kind in ('approved', 'changes_requested')),
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'skipped')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  provider_message_id text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (order_id, version_number, kind)
);
create index if not exists notifications_queue on public.notifications (status, next_attempt_at);

-- Contadores para limitar acessos abusivos ao link do cliente.
create table if not exists public.rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  hits integer not null default 0
);

-- Pedidos excluídos pela gráfica ("Excluir pedido" no painel).
-- Guarda só o mínimo para auditoria (qual pedido, quem excluiu e quando), sem as artes,
-- e serve de fila para apagar os arquivos: files_purged_at fica vazio até eles sumirem.
create table if not exists public.order_deletions (
  order_id uuid primary key,
  shop_id uuid not null references public.shops (id) on delete cascade,
  project_name text not null,
  client_name text not null,
  last_status text not null,
  versions integer not null default 0,
  deleted_by uuid,
  deleted_at timestamptz not null default now(),
  files_purged_at timestamptz
);
create index if not exists order_deletions_pending on public.order_deletions (shop_id) where files_purged_at is null;

-- Uma versão criada não muda de conteúdo. Vale para qualquer acesso, até pelo painel.
create or replace function public._version_is_immutable()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.order_id is distinct from old.order_id
    or new.number is distinct from old.number
    or new.shop_id is distinct from old.shop_id
    or new.folder is distinct from old.folder
    or new.design is distinct from old.design
    or new.arts is distinct from old.arts
    or new.preview is distinct from old.preview
    or new.created_at is distinct from old.created_at
  then
    raise exception 'version_is_immutable';
  end if;
  -- a resposta do cliente também é definitiva
  if old.decision is not null and (
    new.decision is distinct from old.decision
    or new.decided_at is distinct from old.decided_at
    or new.client_identity is distinct from old.client_identity
    or new.change_request is distinct from old.change_request
  ) then
    raise exception 'decision_is_final';
  end if;
  return new;
end
$$;

drop trigger if exists order_versions_immutable on public.order_versions;
create trigger order_versions_immutable
before update on public.order_versions
for each row execute function public._version_is_immutable();

-- ============================================================================
-- 2. REGRAS DE ACESSO
-- ============================================================================

-- Gráfica do usuário logado (vazio se a conta não pertence a nenhuma).
create or replace function public.my_shop()
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select shop_id from public.shop_members where user_id = auth.uid()
$$;

create or replace function public.my_role()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select role from public.shop_members where user_id = auth.uid()
$$;

alter table public.shops enable row level security;
alter table public.shop_members enable row level security;
alter table public.shop_invites enable row level security;
alter table public.orders enable row level security;
alter table public.order_versions enable row level security;
alter table public.order_events enable row level security;
alter table public.notifications enable row level security;
alter table public.rate_limits enable row level security;
alter table public.order_deletions enable row level security;
revoke all on public.order_deletions from anon, authenticated;

-- Ninguém escreve direto nas tabelas; a leitura é só da própria gráfica.
revoke all on public.shops, public.shop_members, public.shop_invites, public.orders,
  public.order_versions, public.order_events, public.notifications, public.rate_limits
  from anon, authenticated;

grant select on public.shops, public.shop_members, public.shop_invites, public.orders,
  public.order_versions, public.order_events, public.notifications
  to authenticated;
-- Nome, WhatsApp, logo, preferências e medidas só mudam pelas funções (que conferem
-- quem pode e o formato). Nenhuma escrita direta na tabela.

drop policy if exists "shops: ver a propria" on public.shops;
create policy "shops: ver a propria" on public.shops
for select to authenticated using (id = public.my_shop());

drop policy if exists "shops: dona edita" on public.shops;
create policy "shops: dona edita" on public.shops
for update to authenticated
using (id = public.my_shop() and public.my_role() = 'owner')
with check (id = public.my_shop() and public.my_role() = 'owner');

drop policy if exists "members: ver a equipe" on public.shop_members;
create policy "members: ver a equipe" on public.shop_members
for select to authenticated using (shop_id = public.my_shop());

drop policy if exists "invites: dona ve os da grafica" on public.shop_invites;
create policy "invites: dona ve os da grafica" on public.shop_invites
for select to authenticated using (shop_id = public.my_shop() and public.my_role() = 'owner');

drop policy if exists "orders: ver os da grafica" on public.orders;
create policy "orders: ver os da grafica" on public.orders
for select to authenticated using (shop_id = public.my_shop());

drop policy if exists "versions: ver as da grafica" on public.order_versions;
create policy "versions: ver as da grafica" on public.order_versions
for select to authenticated using (shop_id = public.my_shop());

drop policy if exists "events: ver os da grafica" on public.order_events;
create policy "events: ver os da grafica" on public.order_events
for select to authenticated using (shop_id = public.my_shop());

drop policy if exists "notifications: ver as da grafica" on public.notifications;
create policy "notifications: ver as da grafica" on public.notifications
for select to authenticated using (shop_id = public.my_shop());

-- ============================================================================
-- 3. FUNÇÕES INTERNAS
-- ============================================================================

-- Gráfica do usuário logado, ou erro se a conta não tem acesso.
create or replace function public._require_shop()
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select shop_id into v_shop from public.shop_members where user_id = auth.uid();
  if v_shop is null then
    raise exception 'no_shop';
  end if;
  -- Assinatura em dia (seção 9) e aparelho não desconectado pelo limite de aparelhos.
  if not public._shop_has_access(v_shop) then
    raise exception 'subscription_inactive';
  end if;
  if exists (
    select 1 from public.user_devices
    where session_id = nullif(auth.jwt() ->> 'session_id', '') and revoked_at is not null
  ) then
    raise exception 'session_revoked';
  end if;
  return v_shop;
end
$$;

-- Confere o conteúdo de uma versão: formato, tamanho e se os arquivos já estão no armazenamento.
create or replace function public._check_version(
  p_shop uuid, p_order uuid, p_folder text, p_design jsonb, p_arts jsonb, p_preview text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order_base text := p_shop::text || '/' || p_order::text || '/';
  v_base text := v_order_base || p_folder || '/';
  v_part text;
  v_art jsonb;
  v_file text;
  v_dir text;
begin
  if p_folder is null or p_folder !~ '^[a-z0-9]{16,40}$' then
    raise exception 'invalid_folder';
  end if;
  if p_design is null or jsonb_typeof(p_design) <> 'object' or pg_column_size(p_design) > 8000 then
    raise exception 'invalid_design';
  end if;
  if p_arts is null or jsonb_typeof(p_arts) <> 'object' or pg_column_size(p_arts) > 8000 then
    raise exception 'invalid_arts';
  end if;
  if p_preview is not null then
    if p_preview !~ '^[a-z0-9._-]{1,80}$' or not exists (
      select 1 from storage.objects where bucket_id = 'pedidos' and name = v_base || p_preview
    ) then
      raise exception 'missing_file';
    end if;
  end if;
  for v_part, v_art in select key, value from jsonb_each(p_arts) loop
    if v_part not in ('Frente', 'Verso', 'Manga esq.', 'Manga dir.') or jsonb_typeof(v_art) <> 'object' then
      raise exception 'invalid_arts';
    end if;
    -- Pasta dos arquivos da arte: a desta versão ou, quando a arte não mudou, a de uma
    -- versão anterior do MESMO pedido (o arquivo não precisa ser enviado de novo).
    v_dir := p_folder;
    if v_art ? 'folder' then
      v_dir := v_art ->> 'folder';
      if v_dir is null or v_dir !~ '^[a-z0-9]{16,40}$' or (v_dir <> p_folder and not exists (
        select 1 from public.order_versions where order_id = p_order and folder = v_dir
      )) then
        raise exception 'invalid_arts';
      end if;
    end if;
    -- "file" é a arte do 3D (obrigatória); "original" é o arquivo de impressão (opcional)
    v_file := v_art ->> 'file';
    if v_file is null or v_file !~ '^[a-z0-9._-]{1,80}$' or not exists (
      select 1 from storage.objects where bucket_id = 'pedidos' and name = v_order_base || v_dir || '/' || v_file
    ) then
      raise exception 'missing_file';
    end if;
    if v_art ? 'original' then
      v_file := v_art ->> 'original';
      if v_file is null or v_file !~ '^[a-z0-9._-]{1,80}$' or not exists (
        select 1 from storage.objects where bucket_id = 'pedidos' and name = v_order_base || v_dir || '/' || v_file
      ) then
        raise exception 'missing_file';
      end if;
    end if;
  end loop;
end
$$;

-- Endereço IP de quem chamou (para o limite de acessos e a auditoria).
create or replace function public._client_ip()
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  -- cf-connecting-ip é gravado pela rede do Supabase (Cloudflare) e não pode ser forjado
  -- pelo navegador; o x-forwarded-for fica só como reserva.
  select left(coalesce(
    nullif(btrim(nullif(current_setting('request.headers', true), '')::json ->> 'cf-connecting-ip'), ''),
    nullif(btrim(split_part(
      nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ',', 1
    )), ''),
    'desconhecido'
  ), 64)
$$;

-- Limite de acessos: no máximo p_max chamadas por janela de p_seconds para a chave.
-- Devolve false quando o limite estourou (quem chama decide o que responder).
create or replace function public._allow(p_key text, p_max integer, p_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_hits integer;
begin
  insert into public.rate_limits as r (key, window_start, hits)
  values (p_key, now(), 1)
  on conflict (key) do update
  set hits = case when r.window_start < now() - make_interval(secs => p_seconds) then 1 else r.hits + 1 end,
      window_start = case when r.window_start < now() - make_interval(secs => p_seconds) then now() else r.window_start end
  returning hits into v_hits;
  -- faxina ocasional dos contadores antigos
  if random() < 0.02 then
    delete from public.rate_limits where window_start < now() - interval '1 day';
  end if;
  return v_hits <= p_max;
end
$$;

-- ============================================================================
-- 4. FUNÇÕES DA GRÁFICA (precisam de login)
-- ============================================================================

-- Chamada logo após o login. Devolve a gráfica da conta; se a conta ainda não
-- pertence a nenhuma e o e-mail (confirmado) tem convite, cria o vínculo.
-- Devolve vazio quando a conta não foi liberada.
create or replace function public.join_shop()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_shop uuid;
  v_invite public.shop_invites;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select shop_id into v_shop from public.shop_members where user_id = v_uid;
  if v_shop is null then
    select lower(btrim(email)) into v_email
    from auth.users where id = v_uid and email_confirmed_at is not null;
    select * into v_invite from public.shop_invites
    where email = v_email and used_at is null for update;
    if not found then
      return null;
    end if;
    if v_invite.shop_id is null then
      insert into public.shops (name)
      values (coalesce(nullif(btrim(v_invite.shop_name), ''), 'Minha gráfica'))
      returning id into v_shop;
      insert into public.shop_members (user_id, shop_id, role) values (v_uid, v_shop, 'owner');
    else
      v_shop := v_invite.shop_id;
      -- convite de dona: gráfica criada pelo pagamento da assinatura (seção 9)
      insert into public.shop_members (user_id, shop_id, role)
      values (v_uid, v_shop, case when v_invite.role = 'owner' then 'owner' else 'staff' end);
      -- teste grátis: os dias contam a partir da primeira entrada da dona (seção 9)
      if v_invite.role = 'owner' then
        update public.shops set current_period_end = now() + make_interval(days => trial_days)
        where id = v_shop and status = 'trialing' and trial_days is not null;
      end if;
    end if;
    update public.shop_invites set used_at = now() where email = v_email;
  end if;
  return (
    select jsonb_build_object(
      'id', s.id, 'name', s.name, 'whatsapp', s.whatsapp, 'role', m.role, 'measures', s.measures,
      'billing', public._billing_json(s.id))
    from public.shops s join public.shop_members m on m.shop_id = s.id
    where m.user_id = v_uid
  );
end
$$;

-- A dona convida alguém da equipe (a pessoa cria a conta com esse e-mail e entra).
create or replace function public.invite_member(p_email text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if public.my_role() <> 'owner' then
    raise exception 'forbidden';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 200 then
    raise exception 'invalid_email';
  end if;
  -- Limite de lugares do plano: pessoas na equipe + convites ainda não usados.
  if exists (select 1 from public.shop_invites where email = v_email and shop_id = v_shop and used_at is null) then
    return;
  end if;
  if public._seats_used(v_shop) >= (select seat_limit from public.shops where id = v_shop) then
    raise exception 'seat_limit';
  end if;
  insert into public.shop_invites (email, shop_id) values (v_email, v_shop)
  on conflict (email) do nothing;
end
$$;

-- Configurações da gráfica (só a dona): nome e WhatsApp das notificações.
create or replace function public.update_shop(p_name text, p_whatsapp text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
  v_name text := btrim(coalesce(p_name, ''));
  v_whatsapp text := nullif(regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g'), '');
begin
  if public.my_role() <> 'owner' then
    raise exception 'forbidden';
  end if;
  if char_length(v_name) not between 1 and 80 then
    raise exception 'invalid_name';
  end if;
  if v_whatsapp is not null and v_whatsapp !~ '^[0-9]{10,15}$' then
    raise exception 'invalid_whatsapp';
  end if;
  update public.shops set name = v_name, whatsapp = v_whatsapp where id = v_shop;
  return jsonb_build_object('id', v_shop, 'name', v_name, 'whatsapp', v_whatsapp);
end
$$;

-- Medidas reais das peças (aba Produção), guardadas por gráfica.
create or replace function public.save_measures(p_measures jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
begin
  if p_measures is null or jsonb_typeof(p_measures) <> 'object' or pg_column_size(p_measures) > 200000 then
    raise exception 'invalid_measures';
  end if;
  update public.shops set measures = p_measures where id = v_shop;
end
$$;

-- PAINEL DE APROVAÇÕES: todos os pedidos da gráfica, do mais recente para o mais antigo.
create or replace function public.list_orders()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(to_jsonb(o) order by o.updated_at desc), '[]'::jsonb)
  from (
    select o.id, o.project_name, o.client_name, o.status, o.current_version,
           o.created_at, o.updated_at, (o.token_revoked_at is not null) as link_revoked,
           v.design, v.preview, v.decided_at, v.client_identity,
           (select count(*) from public.order_versions x where x.order_id = o.id) as versions,
           o.shop_id::text || '/' || o.id::text as base, v.folder
    from public.orders o
    join public.order_versions v on v.order_id = o.id and v.number = o.current_version
    where o.shop_id = public._require_shop()
  ) o
$$;

-- Detalhes de um pedido: informações, link, todas as versões, histórico e notificações.
create or replace function public.get_order(p_order uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_shop();
  v_order public.orders;
begin
  select * into v_order from public.orders where id = p_order and shop_id = v_shop;
  if not found then
    raise exception 'not_found';
  end if;
  return (to_jsonb(v_order) - 'shop_id') || jsonb_build_object(
    'base', v_shop::text || '/' || p_order::text,
    'versions', (
      select coalesce(jsonb_agg(to_jsonb(v) - 'shop_id' - 'order_id' order by v.number desc), '[]'::jsonb)
      from public.order_versions v where v.order_id = p_order
    ),
    'events', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', e.id, 'type', e.type, 'version', e.version_number, 'actor', e.actor,
        'who', e.client_identity, 'note', e.note, 'at', e.created_at) order by e.id desc), '[]'::jsonb)
      from public.order_events e where e.order_id = p_order
    ),
    'notifications', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'kind', n.kind, 'version', n.version_number, 'status', n.status, 'attempts', n.attempts,
        'created_at', n.created_at, 'sent_at', n.sent_at, 'error', n.last_error) order by n.id desc), '[]'::jsonb)
      from public.notifications n where n.order_id = p_order
    )
  );
end
$$;

-- ENVIAR PARA APROVAÇÃO: cria o pedido, a versão 01 e o link do cliente.
-- O site envia os arquivos antes (para <gráfica>/<p_id>/<p_folder>/) e só então chama aqui.
-- Repetir a chamada com o mesmo p_id devolve o mesmo pedido (não duplica).
create or replace function public.create_order(
  p_id uuid, p_project text, p_client text, p_description text, p_notes text,
  p_folder text, p_design jsonb, p_arts jsonb, p_preview text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
  v_order public.orders;
  v_token text := replace(gen_random_uuid()::text, '-', '');
begin
  perform public._check_order_limit(v_shop);
  if p_id is null then
    raise exception 'invalid_id';
  end if;
  select * into v_order from public.orders where id = p_id;
  if found then
    if v_order.shop_id <> v_shop then
      raise exception 'forbidden';
    end if;
    return jsonb_build_object('id', v_order.id, 'token', v_order.token, 'version', v_order.current_version);
  end if;
  -- um pedido excluído não volta com o mesmo identificador (os arquivos dele estão sendo apagados)
  if exists (select 1 from public.order_deletions where order_id = p_id) then
    raise exception 'invalid_id';
  end if;

  perform public._check_version(v_shop, p_id, p_folder, p_design, p_arts, p_preview);
  insert into public.orders (id, shop_id, project_name, client_name, description, internal_notes, token, created_by)
  values (p_id, v_shop, btrim(p_project), btrim(p_client), coalesce(btrim(p_description), ''),
          coalesce(btrim(p_notes), ''), v_token, auth.uid());
  insert into public.order_versions (order_id, number, shop_id, folder, design, arts, preview, created_by)
  values (p_id, 1, v_shop, p_folder, p_design, p_arts, p_preview, auth.uid());
  insert into public.order_events (order_id, shop_id, version_number, type, actor, actor_user)
  values (p_id, v_shop, 1, 'version_created', 'shop', auth.uid());
  return jsonb_build_object('id', p_id, 'token', v_token, 'version', 1);
end
$$;

-- NOVA VERSÃO: a anterior fica no histórico e o pedido volta para PENDENTE.
-- A aprovação de uma versão antiga não vale para a nova.
create or replace function public.add_version(
  p_order uuid, p_folder text, p_design jsonb, p_arts jsonb, p_preview text, p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
  v_order public.orders;
  v_number integer;
begin
  select * into v_order from public.orders where id = p_order and shop_id = v_shop for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_order.status = 'cancelled' then
    raise exception 'order_cancelled';
  end if;
  -- repetir a chamada com a mesma pasta não cria outra versão
  select number into v_number from public.order_versions where order_id = p_order and folder = p_folder;
  if found then
    return jsonb_build_object('id', p_order, 'token', v_order.token, 'version', v_number);
  end if;

  perform public._check_version(v_shop, p_order, p_folder, p_design, p_arts, p_preview);
  v_number := v_order.current_version + 1;
  insert into public.order_versions (order_id, number, shop_id, folder, design, arts, preview, note, created_by)
  values (p_order, v_number, v_shop, p_folder, p_design, p_arts, p_preview, coalesce(btrim(p_note), ''), auth.uid());
  update public.orders set current_version = v_number, status = 'pending', updated_at = now() where id = p_order;
  insert into public.order_events (order_id, shop_id, version_number, type, actor, actor_user, note)
  values (p_order, v_shop, v_number, 'version_created', 'shop', auth.uid(), coalesce(btrim(p_note), ''));
  return jsonb_build_object('id', p_order, 'token', v_order.token, 'version', v_number);
end
$$;

-- Editar as informações do pedido (não mexe em versão nem em aprovação).
create or replace function public.update_order(
  p_order uuid, p_project text, p_client text, p_description text, p_notes text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
begin
  update public.orders
  set project_name = btrim(p_project), client_name = btrim(p_client),
      description = coalesce(btrim(p_description), ''), internal_notes = coalesce(btrim(p_notes), ''),
      updated_at = now()
  where id = p_order and shop_id = v_shop;
  if not found then
    raise exception 'not_found';
  end if;
  insert into public.order_events (order_id, shop_id, type, actor, actor_user)
  values (p_order, v_shop, 'info_edited', 'shop', auth.uid());
end
$$;

-- Cancelar / reabrir o pedido.
create or replace function public.cancel_order(p_order uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_shop();
  v_order public.orders;
begin
  select * into v_order from public.orders where id = p_order and shop_id = v_shop for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_order.status = 'cancelled' then
    return;
  end if;
  update public.orders set status = 'cancelled', updated_at = now() where id = p_order;
  insert into public.order_events (order_id, shop_id, version_number, type, actor, actor_user, note)
  values (p_order, v_shop, v_order.current_version, 'cancelled', 'shop', auth.uid(), left(coalesce(btrim(p_reason), ''), 2000));
end
$$;

create or replace function public.reopen_order(p_order uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
  v_order public.orders;
  v_decision text;
begin
  perform public._check_order_limit(v_shop);
  select * into v_order from public.orders where id = p_order and shop_id = v_shop for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_order.status <> 'cancelled' then
    return;
  end if;
  -- volta para a situação da versão atual
  select decision into v_decision from public.order_versions
  where order_id = p_order and number = v_order.current_version;
  update public.orders set status = coalesce(v_decision, 'pending'), updated_at = now() where id = p_order;
  insert into public.order_events (order_id, shop_id, version_number, type, actor, actor_user)
  values (p_order, v_shop, v_order.current_version, 'reopened', 'shop', auth.uid());
end
$$;

-- Revogar o link (o cliente deixa de abrir) e gerar um link novo.
create or replace function public.revoke_link(p_order uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_shop();
begin
  update public.orders set token_revoked_at = now(), updated_at = now()
  where id = p_order and shop_id = v_shop and token_revoked_at is null;
  if found then
    insert into public.order_events (order_id, shop_id, type, actor, actor_user)
    values (p_order, v_shop, 'link_revoked', 'shop', auth.uid());
  elsif not exists (select 1 from public.orders where id = p_order and shop_id = v_shop) then
    raise exception 'not_found';
  end if;
end
$$;

create or replace function public.renew_link(p_order uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
  v_token text := replace(gen_random_uuid()::text, '-', '');
begin
  update public.orders set token = v_token, token_revoked_at = null, updated_at = now()
  where id = p_order and shop_id = v_shop;
  if not found then
    raise exception 'not_found';
  end if;
  insert into public.order_events (order_id, shop_id, type, actor, actor_user)
  values (p_order, v_shop, 'link_renewed', 'shop', auth.uid());
  return v_token;
end
$$;

-- Registrar no histórico que o link foi copiado ou enviado ao cliente.
create or replace function public.log_link(p_order uuid, p_type text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_shop();
  v_version integer;
begin
  if p_type not in ('link_sent', 'link_copied') then
    raise exception 'invalid_type';
  end if;
  select current_version into v_version from public.orders where id = p_order and shop_id = v_shop;
  if not found then
    raise exception 'not_found';
  end if;
  insert into public.order_events (order_id, shop_id, version_number, type, actor, actor_user)
  values (p_order, v_shop, v_version, p_type, 'shop', auth.uid());
end
$$;

-- Anexar um arquivo técnico a uma versão (ficha, mapa, peça, ZIP).
-- A lista só cresce: nenhum arquivo de versão é substituído.
create or replace function public.add_version_file(
  p_order uuid, p_number integer, p_file text, p_label text, p_kind text, p_size bigint
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
  v_version public.order_versions;
begin
  select * into v_version from public.order_versions
  where order_id = p_order and number = p_number and shop_id = v_shop for update;
  if not found then
    raise exception 'not_found';
  end if;
  if p_file is null or p_file !~ '^[a-z0-9._-]{1,80}$'
    or p_kind not in ('zip', 'sheet', 'map', 'piece', 'mockup', 'art')
    or not exists (
      select 1 from storage.objects
      where bucket_id = 'pedidos'
        and name = v_shop::text || '/' || p_order::text || '/' || v_version.folder || '/' || p_file
    )
  then
    raise exception 'missing_file';
  end if;
  if exists (select 1 from jsonb_array_elements(v_version.files) f where f ->> 'file' = p_file) then
    return;
  end if;
  if jsonb_array_length(v_version.files) >= 60 then
    raise exception 'too_many_files';
  end if;
  update public.order_versions
  set files = files || jsonb_build_object(
    'file', p_file, 'label', left(coalesce(p_label, p_file), 120), 'kind', p_kind,
    'size', greatest(coalesce(p_size, 0), 0), 'at', now())
  where order_id = p_order and number = p_number;
  insert into public.order_events (order_id, shop_id, version_number, type, actor, actor_user, note)
  values (p_order, v_shop, p_number, 'files_added', 'shop', auth.uid(), left(coalesce(p_label, p_file), 120));
end
$$;

-- EXCLUIR PEDIDO: apaga o pedido, as versões, as respostas do cliente e o histórico.
-- O link do cliente deixa de existir e os arquivos podem ser apagados em seguida.
-- A dona exclui qualquer pedido da gráfica; a equipe, só os que ela mesma enviou.
-- Não dá para desfazer: fica só o registro mínimo em order_deletions.
create or replace function public.delete_order(p_order uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_shop();
  v_order public.orders;
  v_versions integer;
begin
  select * into v_order from public.orders where id = p_order and shop_id = v_shop for update;
  if not found then
    raise exception 'not_found';
  end if;
  if public.my_role() <> 'owner' and v_order.created_by is distinct from auth.uid() then
    raise exception 'forbidden';
  end if;

  select count(*) into v_versions from public.order_versions where order_id = p_order;
  insert into public.order_deletions (order_id, shop_id, project_name, client_name, last_status, versions, deleted_by)
  values (p_order, v_shop, v_order.project_name, v_order.client_name, v_order.status, v_versions, auth.uid());

  delete from public.notifications where order_id = p_order;
  delete from public.order_events where order_id = p_order;
  delete from public.order_versions where order_id = p_order;
  delete from public.orders where id = p_order;

  -- pasta dos arquivos, para o site apagá-los pelo armazenamento
  return jsonb_build_object('base', v_shop::text || '/' || p_order::text);
end
$$;

-- Um arquivo só pode ser apagado se o pedido dele foi excluído por delete_order.
-- (Usada na regra de exclusão do armazenamento: arquivos de pedidos ativos são intocáveis.)
create or replace function public.order_deleted(p_shop text, p_order text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_shop = public.my_shop()::text
    and exists (
      select 1 from public.order_deletions d
      where d.shop_id::text = p_shop and d.order_id::text = p_order
    )
    and not exists (select 1 from public.orders o where o.id::text = p_order)
$$;

-- Pedidos excluídos cujos arquivos ainda não foram apagados (o painel tenta de novo ao abrir).
create or replace function public.pending_cleanups()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'order', d.order_id, 'base', d.shop_id::text || '/' || d.order_id::text)), '[]'::jsonb)
  from public.order_deletions d
  where d.shop_id = public._require_shop() and d.files_purged_at is null
$$;

-- O site avisa que apagou os arquivos; o servidor confere antes de dar a limpeza por feita.
create or replace function public.finish_cleanup(p_order uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_shop();
begin
  if exists (
    select 1 from storage.objects
    where bucket_id = 'pedidos' and name like v_shop::text || '/' || p_order::text || '/%'
  ) then
    raise exception 'files_remain';
  end if;
  update public.order_deletions set files_purged_at = now()
  where order_id = p_order and shop_id = v_shop and files_purged_at is null;
end
$$;

-- ============================================================================
-- 5. FUNÇÕES DO CLIENTE (pelo link, sem conta)
-- ============================================================================

-- Dados que a página do cliente mostra. Nada de observações internas.
create or replace function public.client_view(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
  v_version public.order_versions;
  v_shop public.shops;
  v_arts jsonb;
  v_member boolean;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then
    return jsonb_build_object('error', 'not_found');
  end if;
  if not public._allow('ver:' || public._client_ip(), 120, 60) then
    return jsonb_build_object('error', 'rate_limited');
  end if;
  select * into v_order from public.orders where token = p_token;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if v_order.token_revoked_at is not null then
    return jsonb_build_object('error', 'revoked');
  end if;
  select * into v_shop from public.shops where id = v_order.shop_id;
  if v_order.status = 'cancelled' then
    return jsonb_build_object('error', 'cancelled', 'shop', v_shop.name, 'project', v_order.project_name);
  end if;
  select * into v_version from public.order_versions
  where order_id = v_order.id and number = v_order.current_version;

  -- só o que o 3D precisa: sem o nome original do arquivo e sem o arquivo de impressão
  select coalesce(jsonb_object_agg(key, value - 'original' - 'name'), '{}'::jsonb)
  into v_arts from jsonb_each(v_version.arts);

  -- Registra a primeira abertura de cada versão. A gráfica conferindo o próprio link
  -- (logada no mesmo navegador) não conta como abertura do cliente.
  v_member := auth.uid() is not null and exists (
    select 1 from public.shop_members where user_id = auth.uid() and shop_id = v_order.shop_id
  );
  if not v_member and not exists (
    select 1 from public.order_events
    where order_id = v_order.id and version_number = v_version.number and type = 'link_opened'
  ) then
    insert into public.order_events (order_id, shop_id, version_number, type, actor)
    values (v_order.id, v_order.shop_id, v_version.number, 'link_opened', 'client');
  end if;

  return jsonb_build_object(
    'shop', v_shop.name,
    'shop_logo', case when v_shop.logo is not null then v_shop.id::text || '/' || v_shop.logo end,
    'project', v_order.project_name,
    'client', v_order.client_name,
    'description', v_order.description,
    'status', v_order.status,
    'version', v_version.number,
    'base', v_order.shop_id::text || '/' || v_order.id::text,
    'folder', v_version.folder,
    'design', v_version.design,
    'arts', v_arts,
    'preview', v_version.preview,
    'decision', v_version.decision,
    'decided_at', v_version.decided_at,
    'decided_by', v_version.client_identity,
    'change_request', v_version.change_request,
    'staff_preview', v_member -- a gráfica conferindo o próprio link
  );
end
$$;

-- APROVAR ou SOLICITAR ALTERAÇÃO.
--   p_version  versão que o cliente estava vendo (uma versão antiga não aprova a nova)
--   p_action   'approve' | 'request_changes'
--   p_identity nome informado pelo cliente
--   p_message  o que mudar (obrigatório em 'request_changes')
-- A linha do pedido fica travada durante a chamada: cliques simultâneos entram em fila,
-- o primeiro decide e os demais recebem "already" (sem nova notificação).
create or replace function public.client_decide(
  p_token text, p_version integer, p_action text, p_identity text, p_message text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
  v_version public.order_versions;
  v_decision text;
  v_identity text := left(btrim(coalesce(p_identity, '')), 80);
  v_message text := left(btrim(coalesce(p_message, '')), 2000);
  v_now timestamptz := now();
begin
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then
    return jsonb_build_object('result', 'not_found');
  end if;
  if p_action not in ('approve', 'request_changes') then
    return jsonb_build_object('result', 'invalid');
  end if;
  if not public._allow('decidir:' || public._client_ip(), 20, 600)
    or not public._allow('decidir:' || p_token, 30, 600) then
    return jsonb_build_object('result', 'rate_limited');
  end if;

  select * into v_order from public.orders where token = p_token for update;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;
  if v_order.token_revoked_at is not null then
    return jsonb_build_object('result', 'revoked');
  end if;
  if v_order.status = 'cancelled' then
    return jsonb_build_object('result', 'cancelled');
  end if;
  if p_version is distinct from v_order.current_version then
    return jsonb_build_object('result', 'outdated', 'version', v_order.current_version);
  end if;

  select * into v_version from public.order_versions
  where order_id = v_order.id and number = v_order.current_version for update;
  if v_version.decision is not null then
    return jsonb_build_object(
      'result', 'already', 'decision', v_version.decision, 'decided_at', v_version.decided_at,
      'decided_by', v_version.client_identity, 'version', v_version.number);
  end if;

  if char_length(v_identity) < 2 then
    return jsonb_build_object('result', 'invalid', 'field', 'identity');
  end if;
  v_decision := case p_action when 'approve' then 'approved' else 'changes_requested' end;
  if v_decision = 'changes_requested' and char_length(v_message) < 3 then
    return jsonb_build_object('result', 'invalid', 'field', 'message');
  end if;

  update public.order_versions
  set decision = v_decision, decided_at = v_now, client_identity = v_identity,
      change_request = case when v_decision = 'changes_requested' then v_message end
  where order_id = v_order.id and number = v_version.number;
  update public.orders set status = v_decision, updated_at = v_now where id = v_order.id;

  insert into public.order_events (order_id, shop_id, version_number, type, actor, client_identity, note, meta)
  values (v_order.id, v_order.shop_id, v_version.number, v_decision, 'client', v_identity,
          case when v_decision = 'changes_requested' then v_message else '' end,
          jsonb_build_object('ip', public._client_ip(), 'member', auth.uid() is not null and exists (
            select 1 from public.shop_members where user_id = auth.uid() and shop_id = v_order.shop_id)));

  -- entra na fila do WhatsApp; a chave única impede a segunda notificação da mesma versão
  insert into public.notifications (shop_id, order_id, version_number, kind, payload)
  values (v_order.shop_id, v_order.id, v_version.number, v_decision, jsonb_build_object(
    'project', v_order.project_name, 'client', v_order.client_name, 'identity', v_identity,
    'version', v_version.number, 'at', v_now))
  on conflict (order_id, version_number, kind) do nothing;

  return jsonb_build_object(
    'result', 'ok', 'decision', v_decision, 'decided_at', v_now,
    'decided_by', v_identity, 'version', v_version.number);
end
$$;

-- Quem pode chamar cada função.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.my_shop(), public.my_role() to authenticated;
grant execute on function
  public.join_shop(),
  public.invite_member(text),
  public.update_shop(text, text),
  public.save_measures(jsonb),
  public.list_orders(),
  public.get_order(uuid),
  public.create_order(uuid, text, text, text, text, text, jsonb, jsonb, text),
  public.add_version(uuid, text, jsonb, jsonb, text, text),
  public.update_order(uuid, text, text, text, text),
  public.cancel_order(uuid, text),
  public.reopen_order(uuid),
  public.revoke_link(uuid),
  public.renew_link(uuid),
  public.log_link(uuid, text),
  public.add_version_file(uuid, integer, text, text, text, bigint),
  public.delete_order(uuid),
  public.order_deleted(text, text),
  public.pending_cleanups(),
  public.finish_cleanup(uuid)
  to authenticated;
grant execute on function
  public.client_view(text),
  public.client_decide(text, integer, text, text, text)
  to anon, authenticated;

-- ============================================================================
-- 6. ARMAZENAMENTO
-- ============================================================================

-- "pedidos": arquivos de cada versão, em <gráfica>/<pedido>/<pasta da versão>/arquivo.
-- Quem tem o endereço completo de um arquivo consegue abrir (é o que a página do
-- cliente precisa); os endereços têm pastas aleatórias e não podem ser listados.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'pedidos', 'pedidos', true, 52428800,
  array['image/webp', 'image/png', 'image/jpeg', 'image/svg+xml', 'application/pdf', 'application/zip']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Cada gráfica só envia para a própria pasta. Não há regra de alterar, e só dá para
-- apagar os arquivos de um pedido que a gráfica excluiu: enquanto o pedido existe,
-- os arquivos de cada versão ficam como foram enviados.
drop policy if exists "LUCK: enviar arquivos do pedido" on storage.objects;
create policy "LUCK: enviar arquivos do pedido"
on storage.objects for insert to authenticated
with check (bucket_id = 'pedidos' and (storage.foldername(name))[1] = public.my_shop()::text);

drop policy if exists "LUCK: ver arquivos do pedido" on storage.objects;
create policy "LUCK: ver arquivos do pedido"
on storage.objects for select to authenticated
using (bucket_id = 'pedidos' and (storage.foldername(name))[1] = public.my_shop()::text);

drop policy if exists "LUCK: apagar arquivos de pedido excluido" on storage.objects;
create policy "LUCK: apagar arquivos de pedido excluido"
on storage.objects for delete to authenticated
using (
  bucket_id = 'pedidos'
  and public.order_deleted((storage.foldername(name))[1], (storage.foldername(name))[2])
);

-- "mockups": links rápidos do editor (sem pedido). Só contas de uma gráfica enviam.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'mockups', 'mockups', true, 10485760,
  array['image/webp', 'image/png', 'image/jpeg', 'application/json']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "LUCK: enviar mockups" on storage.objects;
create policy "LUCK: enviar mockups"
on storage.objects for insert to authenticated
with check (bucket_id = 'mockups' and public.my_shop() is not null);

-- ============================================================================
-- 7. PRIMEIRO ACESSO
-- ============================================================================

-- E-mail que pode criar a primeira gráfica. Para liberar outra gráfica depois,
-- acrescente uma linha igual com o e-mail e o nome dela e rode este trecho.
insert into public.shop_invites (email, shop_name)
values ('luckfrost100@gmail.com', 'LUCK')
on conflict (email) do nothing;

-- ============================================================================
-- 8. NOTIFICAÇÕES DA GRÁFICA
-- ============================================================================
-- Quando o cliente aprova ou pede alteração, client_decide põe uma linha em
-- public.notifications. A partir dela:
--   * a central de notificações do site (sino) mostra o aviso na hora (Realtime),
--     com lida/não lida POR PESSOA da equipe;
--   * o disparador (api/dispatch.js, na Vercel) manda push para os aparelhos
--     cadastrados, e-mail para a equipe e WhatsApp da gráfica, quando configurados.
-- Tudo preso à gráfica: ninguém lê, marca ou recebe aviso de outra gráfica.

-- Resultado de cada canal no último envio (push, email, whatsapp).
alter table public.notifications add column if not exists channels jsonb not null default '{}'::jsonb;

-- Quem da equipe já viu cada notificação.
create table if not exists public.notification_reads (
  notification_id bigint not null references public.notifications (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (notification_id, user_id)
);
create index if not exists notification_reads_user on public.notification_reads (user_id);

-- Aparelhos (navegador/celular) que recebem push. Um aparelho pertence a uma pessoa.
create table if not exists public.push_subscriptions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  shop_id uuid not null references public.shops (id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://[^\s]+$' and char_length(endpoint) <= 1000),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_=-]{40,200}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_=-]{8,100}$'),
  device text not null default '' check (char_length(device) <= 120),
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  failures integer not null default 0
);
create index if not exists push_subscriptions_shop on public.push_subscriptions (shop_id);
create index if not exists push_subscriptions_user on public.push_subscriptions (user_id);

-- Cada pessoa escolhe se recebe os avisos por e-mail.
alter table public.shop_members add column if not exists notify_email boolean not null default true;

-- Configuração interna (sem acesso pelo site). Para o banco chamar o disparador
-- assim que uma notificação entra na fila, rode uma vez (trocando o endereço):
--   insert into public.app_config (key, value)
--   values ('dispatch_url', 'https://SEU-SITE.vercel.app/api/dispatch')
--   on conflict (key) do update set value = excluded.value;
-- e ative a extensão pg_net (Database > Extensions). Sem isso, o envio acontece
-- quando a página do cliente chama o disparador (e no agendamento diário).
create table if not exists public.app_config (
  key text primary key,
  value text not null
);

alter table public.notification_reads enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.app_config enable row level security;
revoke all on public.notification_reads, public.push_subscriptions, public.app_config from anon, authenticated;

-- Realtime: o sino recebe a notificação nova na hora. A regra "notifications: ver as
-- da grafica" (RLS) garante que cada gráfica só recebe as suas.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
    ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end
$$;

-- Lista da central de notificações (mais novas primeiro) + total de não lidas desta pessoa.
-- Só conta como não lida o que chegou depois que a pessoa entrou na equipe.
create or replace function public.list_notifications(p_limit integer default 30, p_before bigint default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_shop();
  v_since timestamptz;
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
begin
  select created_at - interval '1 day' into v_since from public.shop_members where user_id = auth.uid();
  return jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(item order by (item ->> 'id')::bigint desc)
      from (
        select jsonb_build_object(
          'id', n.id,
          'order_id', n.order_id,
          'version', n.version_number,
          'kind', n.kind,
          'project', coalesce(o.project_name, n.payload ->> 'project'),
          'client', coalesce(o.client_name, n.payload ->> 'client'),
          'identity', n.payload ->> 'identity',
          'message', v.change_request,
          'created_at', n.created_at,
          'read', exists (select 1 from public.notification_reads r where r.notification_id = n.id and r.user_id = auth.uid())
                  or n.created_at < v_since
        ) as item
        from public.notifications n
        left join public.orders o on o.id = n.order_id
        left join public.order_versions v on v.order_id = n.order_id and v.number = n.version_number
        where n.shop_id = v_shop and (p_before is null or n.id < p_before)
        order by n.id desc
        limit v_limit
      ) list
    ), '[]'::jsonb),
    'unread', (
      select count(*) from public.notifications n
      where n.shop_id = v_shop and n.created_at >= v_since
        and not exists (select 1 from public.notification_reads r where r.notification_id = n.id and r.user_id = auth.uid())
    ),
    'settings', jsonb_build_object(
      'email', coalesce((select notify_email from public.shop_members where user_id = auth.uid()), true),
      'whatsapp', (select whatsapp is not null from public.shops where id = v_shop),
      'devices', (select count(*) from public.push_subscriptions where user_id = auth.uid())
    )
  );
end
$$;

-- Marca como lidas (p_ids vazio = todas da gráfica). Devolve quantas continuam não lidas.
create or replace function public.mark_notifications_read(p_ids bigint[] default null)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_shop();
  v_since timestamptz;
begin
  if p_ids is not null and cardinality(p_ids) > 500 then
    raise exception 'too_many';
  end if;
  insert into public.notification_reads (notification_id, user_id)
  select n.id, auth.uid() from public.notifications n
  where n.shop_id = v_shop and (p_ids is null or n.id = any (p_ids))
  on conflict do nothing;

  select created_at - interval '1 day' into v_since from public.shop_members where user_id = auth.uid();
  return (
    select count(*) from public.notifications n
    where n.shop_id = v_shop and n.created_at >= v_since
      and not exists (select 1 from public.notification_reads r where r.notification_id = n.id and r.user_id = auth.uid())
  );
end
$$;

-- Volta a marcar como não lida (só as da própria gráfica, só para quem pediu).
create or replace function public.mark_notification_unread(p_id bigint)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_shop();
begin
  delete from public.notification_reads r
  using public.notifications n
  where r.notification_id = p_id and r.user_id = auth.uid() and n.id = r.notification_id and n.shop_id = v_shop;
end
$$;

-- Cadastra (ou atualiza) este aparelho para receber push. Se o aparelho era de outra
-- conta, passa a ser desta (quem entrou por último é quem recebe).
create or replace function public.save_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text, p_device text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_shop();
begin
  if not public._allow('push:' || auth.uid()::text, 30, 3600) then
    raise exception 'rate_limited';
  end if;
  insert into public.push_subscriptions (user_id, shop_id, endpoint, p256dh, auth, device)
  values (auth.uid(), v_shop, p_endpoint, p_p256dh, p_auth, left(coalesce(p_device, ''), 120))
  on conflict (endpoint) do update
  set user_id = excluded.user_id, shop_id = excluded.shop_id, p256dh = excluded.p256dh,
      auth = excluded.auth, device = excluded.device, failures = 0;
  -- no máximo 10 aparelhos por pessoa: sai o mais antigo
  delete from public.push_subscriptions
  where user_id = auth.uid() and id not in (
    select id from public.push_subscriptions where user_id = auth.uid() order by created_at desc, id desc limit 10
  );
end
$$;

create or replace function public.delete_push_subscription(p_endpoint text)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid()
$$;

-- Liga/desliga os avisos por e-mail desta pessoa.
create or replace function public.set_notify_email(p_on boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public._require_shop();
  update public.shop_members set notify_email = coalesce(p_on, true) where user_id = auth.uid();
end
$$;

-- ---------- Disparador (só a chave de serviço, usada pela api/dispatch.js) ----------

-- Pega até p_limit notificações prontas para envio e as reserva por 5 minutos
-- (se o disparador cair no meio, elas voltam para a fila sozinhas).
create or replace function public.claim_notifications(p_limit integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ids bigint[];
begin
  select array_agg(id) into v_ids from (
    select id from public.notifications
    where status in ('queued', 'sending') and next_attempt_at <= now() and attempts < 6
    order by id
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
    for update skip locked
  ) pick;
  if v_ids is null then
    return '[]'::jsonb;
  end if;

  update public.notifications
  set status = 'sending', attempts = attempts + 1, next_attempt_at = now() + interval '5 minutes'
  where id = any (v_ids);

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', n.id,
      'kind', n.kind,
      'order_id', n.order_id,
      'version', n.version_number,
      'attempts', n.attempts,
      'project', coalesce(o.project_name, n.payload ->> 'project'),
      'client', coalesce(o.client_name, n.payload ->> 'client'),
      'identity', n.payload ->> 'identity',
      'message', v.change_request,
      'created_at', n.created_at,
      'shop', jsonb_build_object('id', s.id, 'name', s.name, 'whatsapp', s.whatsapp),
      'emails', coalesce((
        select jsonb_agg(u.email) from public.shop_members m join auth.users u on u.id = m.user_id
        where m.shop_id = n.shop_id and m.notify_email and u.email is not null and u.email_confirmed_at is not null
      ), '[]'::jsonb),
      'push', coalesce((
        select jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth))
        from public.push_subscriptions p
        join public.shop_members m on m.user_id = p.user_id and m.shop_id = p.shop_id
        where p.shop_id = n.shop_id
      ), '[]'::jsonb)
    ) order by n.id), '[]'::jsonb)
    from public.notifications n
    join public.shops s on s.id = n.shop_id
    left join public.orders o on o.id = n.order_id
    left join public.order_versions v on v.order_id = n.order_id and v.number = n.version_number
    where n.id = any (v_ids)
  );
end
$$;

-- Fecha um envio. p_ok = algum canal entregou (ou não havia canal: 'skipped').
-- Falhou: volta para a fila com espera crescente; na 6ª tentativa fica 'failed'.
create or replace function public.finish_notification(
  p_id bigint, p_status text, p_channels jsonb, p_error text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v public.notifications;
begin
  select * into v from public.notifications where id = p_id for update;
  if not found or v.status <> 'sending' then
    return;
  end if;
  if p_status in ('sent', 'skipped') then
    update public.notifications
    set status = p_status, sent_at = case when p_status = 'sent' then now() end,
        channels = coalesce(p_channels, '{}'::jsonb), last_error = left(p_error, 500)
    where id = p_id;
    if p_status = 'sent' then
      insert into public.order_events (order_id, shop_id, version_number, type, actor, meta)
      values (v.order_id, v.shop_id, v.version_number, 'notification_sent', 'system', coalesce(p_channels, '{}'::jsonb));
    end if;
  else
    update public.notifications
    set status = case when v.attempts >= 6 then 'failed' else 'queued' end,
        next_attempt_at = now() + make_interval(mins => power(2, v.attempts)::integer),
        channels = coalesce(p_channels, '{}'::jsonb), last_error = left(p_error, 500)
    where id = p_id;
    if v.attempts >= 6 then
      insert into public.order_events (order_id, shop_id, version_number, type, actor, note, meta)
      values (v.order_id, v.shop_id, v.version_number, 'notification_failed', 'system', left(coalesce(p_error, ''), 300),
              coalesce(p_channels, '{}'::jsonb));
    end if;
  end if;
end
$$;

-- Aparelho que o serviço de push disse que não existe mais (404/410): sai da lista.
create or replace function public.push_result(p_endpoint text, p_ok boolean, p_gone boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_gone then
    delete from public.push_subscriptions where endpoint = p_endpoint;
  elsif p_ok then
    update public.push_subscriptions set last_ok_at = now(), failures = 0 where endpoint = p_endpoint;
  else
    update public.push_subscriptions set failures = failures + 1 where endpoint = p_endpoint;
    delete from public.push_subscriptions where endpoint = p_endpoint and failures >= 20;
  end if;
end
$$;

-- Assim que uma notificação entra na fila, o banco chama o disparador (se configurado).
-- Qualquer falha aqui é ignorada: a resposta do cliente nunca deixa de ser registrada.
create or replace function public._notification_dispatch()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_url text;
begin
  select value into v_url from public.app_config where key = 'dispatch_url';
  if v_url is not null and v_url ~ '^https://' then
    begin
      execute 'select net.http_post(url := $1, body := $2, headers := $3)'
      using v_url, jsonb_build_object('id', new.id), '{"Content-Type": "application/json"}'::jsonb;
    exception when others then
      null;
    end;
  end if;
  return new;
end
$$;

drop trigger if exists notifications_dispatch on public.notifications;
create trigger notifications_dispatch
after insert on public.notifications
for each row execute function public._notification_dispatch();

revoke execute on function
  public.list_notifications(integer, bigint),
  public.mark_notifications_read(bigint[]),
  public.mark_notification_unread(bigint),
  public.save_push_subscription(text, text, text, text),
  public.delete_push_subscription(text),
  public.set_notify_email(boolean),
  public.claim_notifications(integer),
  public.finish_notification(bigint, text, jsonb, text),
  public.push_result(text, boolean, boolean),
  public._notification_dispatch()
  from public, anon, authenticated;
grant execute on function
  public.list_notifications(integer, bigint),
  public.mark_notifications_read(bigint[]),
  public.mark_notification_unread(bigint),
  public.save_push_subscription(text, text, text, text),
  public.delete_push_subscription(text),
  public.set_notify_email(boolean)
  to authenticated;
grant execute on function
  public.claim_notifications(integer),
  public.finish_notification(bigint, text, jsonb, text),
  public.push_result(text, boolean, boolean)
  to service_role;


-- ============================================================================
-- 9. ASSINATURA E ACESSO (cadastro pago, cobrança mensal, lugares e aparelhos)
-- ============================================================================
--
-- Como funciona:
--   1. A gráfica se cadastra em #/assinar. O servidor (api/assinar.js) chama signup_start
--      e cria a assinatura no Asaas (cartão, Pix ou boleto).
--   2. Quando o pagamento entra, o Asaas avisa api/asaas-webhook.js, que chama billing_event:
--      a gráfica é criada, o e-mail da dona vira um convite de "dona" e ela recebe por e-mail
--      um código/link de acesso (sem precisar criar senha).
--   3. Pagamentos seguintes estendem o período (1 mês ou 1 ano). Atraso, contado do vencimento:
--      D0 a D7 acesso normal com aviso; D7 a D15 só leitura (vê tudo, não cria nem envia);
--      a partir de D15 bloqueado até pagar. Avisos por e-mail em D0, D3, D7 e D15
--      (api/cobranca.js, todo dia). O link dos clientes continua abrindo; os dados ficam
--      guardados por 60 dias depois do bloqueio (veja public.shops_to_purge).
--   5. Teste grátis de 3 dias, sem cartão: a gráfica se cadastra em #/teste (api/teste.js chama
--      trial_start). Um teste por e-mail e por WhatsApp, para sempre (tabela trial_claims). Os 3 dias
--      contam a partir da primeira entrada. Ao assinar, o período pago começa no dia do pagamento.
--   4. Contra repasse/revenda: limite de pessoas por plano (seat_limit), limite de aparelhos
--      conectados por pessoa (o mais antigo é desconectado) e registro de acessos (access_log).
--
-- Gráficas criadas por convite manual (como a do LUCK) ficam com plano "cortesia", sem cobrança.

alter table public.shops add column if not exists status text not null default 'active';
alter table public.shops add column if not exists plan text not null default 'cortesia';
alter table public.shops add column if not exists seat_limit integer not null default 3;
alter table public.shops add column if not exists device_limit integer not null default 2;
alter table public.shops add column if not exists current_period_end timestamptz;
alter table public.shops add column if not exists grace_until timestamptz;
alter table public.shops add column if not exists pay_url text;
alter table public.shops add column if not exists owner_email text;
alter table public.shops add column if not exists asaas_customer text;
alter table public.shops add column if not exists asaas_subscription text;
alter table public.shops add column if not exists terms_accepted_at timestamptz;
alter table public.shops add column if not exists billing_cycle text not null default 'monthly';
alter table public.shops add column if not exists max_active_orders integer; -- vazio = ilimitado
alter table public.shops add column if not exists overdue_since timestamptz; -- vencimento da cobrança em atraso
alter table public.shops add column if not exists dunning_stage integer not null default 0;
alter table public.shops add column if not exists trial_days integer; -- teste: dias contados da 1ª entrada

-- Quem já usou o teste grátis (nunca é apagado, nem se a gráfica for excluída): impede
-- refazer o cadastro para ganhar outro teste. email_key = e-mail sem pontos/"+apelido" no Gmail.
create table if not exists public.trial_claims (
  email_key text primary key,
  email text not null,
  whatsapp text,
  ip text,
  shop_id uuid references public.shops (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists trial_claims_whatsapp on public.trial_claims (whatsapp) where whatsapp is not null;
do $$ begin
  alter table public.shops add constraint shops_status_check
    check (status in ('active', 'trialing', 'past_due', 'suspended', 'canceled'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.shops add constraint shops_limits_check
    check (seat_limit between 1 and 100 and device_limit between 1 and 10);
exception when duplicate_object then null; end $$;
create unique index if not exists shops_asaas_subscription on public.shops (asaas_subscription)
  where asaas_subscription is not null;

-- Convite de dona (gráfica criada pelo pagamento) ou de equipe.
alter table public.shop_invites add column if not exists role text not null default 'staff';
do $$ begin
  alter table public.shop_invites add constraint shop_invites_role_check check (role in ('owner', 'staff'));
exception when duplicate_object then null; end $$;

-- Planos à venda. Para mudar preço ou limites, edite aqui (ou na tabela, pelo painel do
-- Supabase). Gráficas que já assinam mantêm o que contrataram; o preço novo vale para novos cadastros.
create table if not exists public.plans (
  id text primary key check (id ~ '^[a-z0-9-]{2,30}$'),
  name text not null,
  price numeric(10, 2) not null check (price > 0),
  seat_limit integer not null check (seat_limit between 1 and 100),
  device_limit integer not null default 2 check (device_limit between 1 and 10),
  active boolean not null default true,
  sort integer not null default 0
);
alter table public.plans add column if not exists price_yearly numeric(10, 2);   -- vazio = sem anual
alter table public.plans add column if not exists max_active_orders integer;     -- vazio = ilimitado
alter table public.plans add column if not exists max_subscribers integer;       -- vagas (plano Fundador)
alter table public.plans add column if not exists available_until timestamptz;   -- vende até esta data
alter table public.plans add column if not exists description text not null default '';

-- Planos aprovados em 03/12/2026. Anual = preço de 10 meses.
-- Fundador: R$ 99/mês travado para sempre (o valor da assinatura no Asaas não muda),
-- 20 vagas, vendido até 31/01/2027.
insert into public.plans (id, name, price, price_yearly, seat_limit, device_limit, max_active_orders,
  max_subscribers, available_until, description, sort)
values
  ('fundador', 'Fundador', 99.00, 990.00, 5, 2, null, 20, '2027-02-01 03:00:00+00',
   'Preço travado para sempre. Só 20 vagas, até 31/01.', 0),
  ('essencial', 'Essencial', 149.00, 1490.00, 2, 2, 40, null, null, 'Para começar: 2 pessoas e até 40 projetos ativos.', 1),
  ('profissional', 'Profissional', 249.00, 2490.00, 5, 2, null, null, null, 'Equipe de até 5 pessoas e projetos ilimitados.', 2),
  ('equipe', 'Equipe', 449.00, 4490.00, 15, 2, null, null, null, 'Para gráficas maiores: até 15 pessoas.', 3)
on conflict (id) do nothing;
-- plano provisório de R$ 100 (antes da tabela aprovada) sai da venda
insert into public.plans (id, name, price, seat_limit, active, sort)
values ('mensal', 'Mensal (antigo)', 100.00, 3, false, 9)
on conflict (id) do update set active = false;

-- Cadastros feitos em #/assinar, antes e depois do pagamento.
create table if not exists public.signups (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(btrim(email)) and char_length(email) <= 200),
  shop_name text not null check (char_length(btrim(shop_name)) between 1 and 80),
  owner_name text not null check (char_length(btrim(owner_name)) between 1 and 120),
  whatsapp text check (whatsapp is null or whatsapp ~ '^[0-9]{10,15}$'),
  document text not null check (document ~ '^([0-9]{11}|[0-9]{14})$'), -- CPF ou CNPJ, só dígitos
  plan text not null references public.plans (id),
  ip text,
  terms_accepted_at timestamptz not null default now(),
  asaas_customer text,
  asaas_subscription text unique,
  shop_id uuid references public.shops (id) on delete set null,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists signups_email on public.signups (email);
alter table public.signups add column if not exists cycle text not null default 'monthly';
alter table public.signups add column if not exists target_shop uuid references public.shops (id) on delete set null;
alter table public.signups add column if not exists abandoned_at timestamptz; -- assinatura apagada no Asaas sem pagar
do $$ begin
  alter table public.signups add constraint signups_cycle_check check (cycle in ('monthly', 'yearly'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.shops add constraint shops_cycle_check check (billing_cycle in ('monthly', 'yearly'));
exception when duplicate_object then null; end $$;

-- Aparelhos conectados (uma linha por sessão de login do Supabase).
create table if not exists public.user_devices (
  session_id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  shop_id uuid not null references public.shops (id) on delete cascade,
  label text not null default '' check (char_length(label) <= 120),
  ip text,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_reason text
);
create index if not exists user_devices_user on public.user_devices (user_id, last_seen desc);

-- Registro de acessos (auditoria contra repasse de conta).
create table if not exists public.access_log (
  id bigint generated always as identity primary key,
  shop_id uuid not null references public.shops (id) on delete cascade,
  user_id uuid not null,
  session_id text,
  ip text,
  label text,
  at timestamptz not null default now()
);
create index if not exists access_log_shop on public.access_log (shop_id, at desc);

-- Eventos do Asaas já processados (o mesmo aviso pode chegar mais de uma vez).
create table if not exists public.billing_events (
  event_id text primary key,
  event text not null,
  subscription text,
  payload jsonb not null default '{}'::jsonb,
  result text,
  received_at timestamptz not null default now()
);

alter table public.plans enable row level security;
alter table public.signups enable row level security;
alter table public.user_devices enable row level security;
alter table public.access_log enable row level security;
alter table public.billing_events enable row level security;
alter table public.trial_claims enable row level security;
revoke all on public.plans, public.signups, public.user_devices, public.access_log, public.billing_events,
  public.trial_claims from anon, authenticated;

-- Nível de acesso da gráfica agora: 'full' (normal), 'read' (só leitura) ou 'none' (bloqueada).
-- Atraso é contado do vencimento da cobrança em aberto (overdue_since) ou, se o aviso do
-- Asaas não chegou, do fim do período pago: até 7 dias normal, até 15 só leitura, depois bloqueia.
create or replace function public._shop_access_level(p_shop uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((
    select case
      when s.status = 'suspended' then 'none'
      when s.status = 'trialing' then case when s.current_period_end > now() then 'full' else 'none' end
      when s.status = 'canceled' then case when coalesce(s.current_period_end, now()) > now() then 'full' else 'none' end
      else (
        select case
          when ref is null then 'full'
          when now() < ref + interval '7 days' then 'full'
          when now() < ref + interval '15 days' then 'read'
          else 'none'
        end
        from (select coalesce(s.overdue_since,
                case when s.current_period_end < now() then s.current_period_end end) as ref) r
      )
    end
    from public.shops s where s.id = p_shop
  ), 'none')
$$;

-- A gráfica pode entrar e ver os dados?
create or replace function public._shop_has_access(p_shop uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public._shop_access_level(p_shop) <> 'none'
$$;

-- Como _require_shop, mas recusa quem está só com leitura (atraso entre D7 e D15).
-- Usada nas funções que criam ou mudam trabalho (pedido, versão, convite, configurações).
create or replace function public._require_writable_shop()
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_shop();
begin
  if public._shop_access_level(v_shop) <> 'full' then
    raise exception 'read_only';
  end if;
  return v_shop;
end
$$;

-- Limite de projetos ativos do plano (Essencial: 40). Ativo = aguardando o cliente ou em alteração.
create or replace function public._check_order_limit(p_shop uuid)
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_max integer;
begin
  select max_active_orders into v_max from public.shops where id = p_shop;
  if v_max is not null and (
    select count(*) from public.orders
    where shop_id = p_shop and status in ('pending', 'changes_requested')
  ) >= v_max then
    raise exception 'order_limit';
  end if;
end
$$;

-- Lugares ocupados: pessoas na equipe + convites de equipe ainda não usados.
create or replace function public._seats_used(p_shop uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select (select count(*) from public.shop_members where shop_id = p_shop)::integer
       + (select count(*) from public.shop_invites where shop_id = p_shop and used_at is null and role = 'staff')::integer
$$;

-- Situação da assinatura, como o site mostra.
create or replace function public._billing_json(p_shop uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'status', s.status,
    'plan', s.plan,
    'plan_name', case when s.plan = 'gratis' then 'Teste grátis'
                 else coalesce((select p.name from public.plans p where p.id = s.plan), initcap(s.plan)) end,
    'trial_ends_at', case when s.status = 'trialing' then s.current_period_end end,
    'cycle', s.billing_cycle,
    'level', lvl.level,
    'access', lvl.level <> 'none',
    'read_only', lvl.level = 'read',
    'warning', (s.status = 'past_due' or ref.ref is not null) and lvl.level <> 'none',
    'seat_limit', s.seat_limit,
    'seats_used', public._seats_used(s.id),
    'device_limit', s.device_limit,
    'max_active_orders', s.max_active_orders,
    'active_orders', (select count(*) from public.orders o
                      where o.shop_id = s.id and o.status in ('pending', 'changes_requested')),
    'current_period_end', s.current_period_end,
    'read_only_at', ref.ref + interval '7 days',
    'blocked_at', ref.ref + interval '15 days',
    'grace_until', ref.ref + interval '15 days',
    'pay_url', s.pay_url,
    'has_subscription', s.asaas_subscription is not null and s.status in ('active', 'past_due'),
    'can_subscribe', s.status in ('trialing', 'canceled', 'suspended') or s.asaas_subscription is null and s.plan <> 'cortesia')
  from public.shops s
  cross join lateral (select public._shop_access_level(s.id) as level) lvl
  cross join lateral (select case when s.status in ('active', 'past_due') then coalesce(s.overdue_since,
      case when s.current_period_end < now() then s.current_period_end end) end as ref) ref
  where s.id = p_shop
$$;

-- Situação da assinatura da gráfica logada (funciona mesmo com a gráfica bloqueada).
create or replace function public.billing_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public.my_shop();
begin
  if v_shop is null then
    raise exception 'no_shop';
  end if;
  return public._billing_json(v_shop);
end
$$;

-- Chamado pelo site logo após entrar e de tempos em tempos. Registra o aparelho e, se a
-- pessoa passou do limite de aparelhos, desconecta os mais antigos.
create or replace function public.register_device(p_label text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_session text := nullif(auth.jwt() ->> 'session_id', '');
  v_shop uuid := public.my_shop();
  v_label text := left(btrim(coalesce(p_label, '')), 120);
  v_row public.user_devices;
  v_limit integer;
  v_revoked integer := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if v_shop is null then
    raise exception 'no_shop';
  end if;
  if v_session is null then
    return jsonb_build_object('ok', true);
  end if;
  select * into v_row from public.user_devices where session_id = v_session;
  if found and v_row.revoked_at is not null then
    raise exception 'session_revoked';
  end if;
  if not found then
    insert into public.user_devices (session_id, user_id, shop_id, label, ip)
    values (v_session, v_uid, v_shop, v_label, public._client_ip());
    insert into public.access_log (shop_id, user_id, session_id, ip, label)
    values (v_shop, v_uid, v_session, public._client_ip(), v_label);
  else
    if v_row.last_seen < now() - interval '1 hour' then
      insert into public.access_log (shop_id, user_id, session_id, ip, label)
      values (v_shop, v_uid, v_session, public._client_ip(), v_label);
    end if;
    update public.user_devices set last_seen = now(), ip = public._client_ip()
    where session_id = v_session;
  end if;

  -- Limite de aparelhos por pessoa: fica o aparelho atual e os usados mais recentemente.
  select device_limit into v_limit from public.shops where id = v_shop;
  with ranked as (
    select session_id from public.user_devices
    where user_id = v_uid and revoked_at is null and session_id <> v_session
    order by last_seen desc
    offset greatest(v_limit - 1, 0)
  )
  update public.user_devices d set revoked_at = now(), revoked_reason = 'device_limit'
  from ranked where d.session_id = ranked.session_id;
  get diagnostics v_revoked = row_count;
  return jsonb_build_object('ok', true, 'limit', v_limit, 'disconnected', v_revoked);
end
$$;

-- Aparelhos conectados: a dona vê os da equipe toda; as outras pessoas, só os seus.
create or replace function public.list_devices()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'session', d.session_id, 'user', d.user_id, 'email', u.email, 'label', d.label,
      'last_seen', d.last_seen, 'first_seen', d.first_seen,
      'current', d.session_id = nullif(auth.jwt() ->> 'session_id', ''))
    order by d.last_seen desc), '[]'::jsonb)
  from public.user_devices d join auth.users u on u.id = d.user_id
  where d.shop_id = public.my_shop() and d.revoked_at is null
    and (d.user_id = auth.uid() or public.my_role() = 'owner')
$$;

-- Desconecta um aparelho (o próprio, ou qualquer um da equipe se for a dona).
create or replace function public.revoke_device(p_session text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or public.my_shop() is null then
    raise exception 'not_authenticated';
  end if;
  update public.user_devices set revoked_at = now(), revoked_reason = 'manual'
  where session_id = p_session and shop_id = public.my_shop() and revoked_at is null
    and (user_id = auth.uid() or public.my_role() = 'owner');
end
$$;

-- Planos à venda, para a página de cadastro (pública).
create or replace function public.list_plans()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'name', p.name, 'price', p.price, 'price_yearly', p.price_yearly,
    'seat_limit', p.seat_limit, 'device_limit', p.device_limit, 'max_active_orders', p.max_active_orders,
    'description', p.description, 'available_until', p.available_until,
    'spots_left', case when p.max_subscribers is null then null
      else greatest(p.max_subscribers - (select count(*) from public.shops s where s.plan = p.id), 0) end)
    order by p.sort, p.price), '[]'::jsonb)
  from public.plans p
  where p.active and (p.available_until is null or p.available_until > now())
    and (p.max_subscribers is null or (select count(*) from public.shops s where s.plan = p.id) < p.max_subscribers)
$$;

-- --- Funções do servidor (só a chave service_role, usada em /api na Vercel) ---

-- Novo cadastro pelo site (ou assinatura de quem está no teste grátis / cancelou).
-- Devolve { id, plan, name, cycle, price } — price já é o valor do ciclo (mensal ou anual).
drop function if exists public.signup_start(text, text, text, text, text, text, text);
create or replace function public.signup_start(
  p_email text, p_shop_name text, p_owner_name text, p_whatsapp text, p_document text, p_ip text,
  p_plan text, p_cycle text default 'monthly'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_doc text := regexp_replace(coalesce(p_document, ''), '\D', '', 'g');
  v_whatsapp text := nullif(regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g'), '');
  v_cycle text := coalesce(nullif(p_cycle, ''), 'monthly');
  v_id uuid;
  v_plan public.plans;
  v_target uuid;
  v_price numeric;
begin
  if not public._allow('signup:' || coalesce(p_ip, '?'), 5, 3600) then
    raise exception 'rate_limited';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 200 then
    raise exception 'invalid_email';
  end if;
  if v_doc !~ '^([0-9]{11}|[0-9]{14})$' then
    raise exception 'invalid_document';
  end if;
  if char_length(btrim(coalesce(p_shop_name, ''))) not between 1 and 80
     or char_length(btrim(coalesce(p_owner_name, ''))) not between 1 and 120 then
    raise exception 'invalid_name';
  end if;
  if v_whatsapp is not null and v_whatsapp !~ '^[0-9]{10,15}$' then
    raise exception 'invalid_whatsapp';
  end if;
  if v_cycle not in ('monthly', 'yearly') then
    raise exception 'invalid_plan';
  end if;

  -- Dona de uma gráfica em teste, cancelada ou suspensa assina para a MESMA gráfica.
  select m.shop_id into v_target
  from public.shop_members m join auth.users u on u.id = m.user_id join public.shops s on s.id = m.shop_id
  where lower(u.email) = v_email and m.role = 'owner'
    and (s.status in ('trialing', 'canceled', 'suspended') or (s.asaas_subscription is null and s.plan <> 'cortesia'));
  if v_target is null and (
    exists (select 1 from public.shop_members m join auth.users u on u.id = m.user_id where lower(u.email) = v_email)
    or exists (select 1 from public.shop_invites i where i.email = v_email and i.used_at is null
               and not exists (select 1 from public.shops s where s.id = i.shop_id and s.status = 'trialing'))
  ) then
    raise exception 'already_customer';
  end if;
  if v_target is null then
    -- convite de teste ainda não usado: a assinatura vale para a gráfica do teste
    select i.shop_id into v_target from public.shop_invites i
    where i.email = v_email and i.used_at is null and i.role = 'owner';
  end if;

  select * into v_plan from public.plans
  where id = coalesce(nullif(p_plan, ''), 'profissional') and active
    and (available_until is null or available_until > now());
  if v_plan.id is null
     or (v_plan.max_subscribers is not null
         and (select count(*) from public.shops where plan = v_plan.id) >= v_plan.max_subscribers)
     or (v_cycle = 'yearly' and v_plan.price_yearly is null) then
    raise exception 'invalid_plan';
  end if;
  v_price := case when v_cycle = 'yearly' then v_plan.price_yearly else v_plan.price end;

  insert into public.signups (email, shop_name, owner_name, whatsapp, document, plan, ip, cycle, target_shop)
  values (v_email, btrim(p_shop_name), btrim(p_owner_name), v_whatsapp, v_doc, v_plan.id, p_ip, v_cycle, v_target)
  returning id into v_id;
  -- Cancelou e ainda tem dias pagos: a assinatura nova só cobra quando eles acabam.
  return jsonb_build_object('id', v_id, 'plan', v_plan.id, 'name', v_plan.name, 'cycle', v_cycle, 'price', v_price,
    'existing_shop', v_target is not null,
    'starts_on', (select (s.current_period_end at time zone 'America/Sao_Paulo')::date from public.shops s
                  where s.id = v_target and s.status = 'canceled' and s.current_period_end > now() + interval '1 day'));
end
$$;

-- A dona muda de plano ou cancela pelo site (api/conta.js). p_user vem do login conferido
-- pelo servidor. p_apply = false só confere (o servidor confere, muda no Asaas e depois aplica).
--   change: plano/ciclo novos. Limites mudam na hora; o valor novo vale a partir da próxima
--           cobrança (sem cobrança proporcional). Recusa se a equipe ou os projetos ativos
--           passam do limite do plano novo.
--   cancel: nada mais é cobrado; o acesso segue até o fim do período pago.
create or replace function public.billing_manage(p_user uuid, p_action text, p_plan text default null,
  p_cycle text default null, p_apply boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop public.shops;
  v_plan public.plans;
  v_cycle text;
  v_price numeric;
  v_active integer;
begin
  select s.* into v_shop from public.shops s join public.shop_members m on m.shop_id = s.id
  where m.user_id = p_user and m.role = 'owner'
  for update of s;
  if v_shop.id is null then
    raise exception 'not_owner';
  end if;
  if v_shop.asaas_subscription is null or v_shop.status not in ('active', 'past_due') then
    raise exception 'no_subscription';
  end if;

  if p_action = 'cancel' then
    if p_apply then
      update public.shops set status = 'canceled' where id = v_shop.id;
    end if;
    return jsonb_build_object('subscription', v_shop.asaas_subscription, 'access_until', v_shop.current_period_end);
  end if;

  if p_action <> 'change' then
    raise exception 'invalid_action';
  end if;
  if v_shop.status = 'past_due' then
    raise exception 'pay_first';
  end if;
  v_cycle := case when p_cycle = 'yearly' then 'yearly' else 'monthly' end;
  select * into v_plan from public.plans where id = p_plan
    and (id = v_shop.plan or (active and (available_until is null or available_until > now())));
  if v_plan.id is null
     or (v_plan.id <> v_shop.plan and v_plan.max_subscribers is not null
         and (select count(*) from public.shops where plan = v_plan.id) >= v_plan.max_subscribers)
     or (v_cycle = 'yearly' and v_plan.price_yearly is null) then
    raise exception 'invalid_plan';
  end if;
  if v_plan.id = v_shop.plan and v_cycle = v_shop.billing_cycle then
    raise exception 'same_plan';
  end if;
  if public._seats_used(v_shop.id) > v_plan.seat_limit then
    raise exception 'too_many_seats';
  end if;
  select count(*) into v_active from public.orders
  where shop_id = v_shop.id and status in ('pending', 'changes_requested');
  if v_plan.max_active_orders is not null and v_active > v_plan.max_active_orders then
    raise exception 'too_many_orders';
  end if;
  v_price := case when v_cycle = 'yearly' then v_plan.price_yearly else v_plan.price end;
  if p_apply then
    update public.shops
    set plan = v_plan.id, seat_limit = v_plan.seat_limit, device_limit = v_plan.device_limit,
        max_active_orders = v_plan.max_active_orders, billing_cycle = v_cycle
    where id = v_shop.id;
  end if;
  return jsonb_build_object('subscription', v_shop.asaas_subscription, 'plan', v_plan.id, 'name', v_plan.name,
    'cycle', v_cycle, 'price', v_price, 'shop_name', v_shop.name);
end
$$;

-- Liga o cadastro ao cliente e à assinatura criados no Asaas.
create or replace function public.signup_attach(p_signup uuid, p_customer text, p_subscription text)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.signups set asaas_customer = p_customer, asaas_subscription = p_subscription
  where id = p_signup and shop_id is null
$$;

-- Assinaturas do Asaas que ficaram sem pagamento e devem ser apagadas lá (senão o Asaas segue
-- gerando cobrança e mandando lembrete todo mês para quem desistiu):
--   com e-mail: cadastros anteriores do mesmo e-mail (a pessoa voltou e escolheu outro plano);
--   sem e-mail: cadastros sem pagamento há mais de 5 dias (rotina diária).
-- Marca como abandonados e devolve os ids das assinaturas para o servidor apagar no Asaas.
create or replace function public.signups_to_drop(p_email text default null, p_keep uuid default null)
returns text[]
language sql
security definer
set search_path = public, pg_temp
as $$
  with dropped as (
    update public.signups set abandoned_at = now()
    where paid_at is null and shop_id is null and abandoned_at is null and asaas_subscription is not null
      and (id is distinct from p_keep)
      and case when p_email is not null then email = lower(btrim(p_email))
               else created_at < now() - interval '5 days' end
    returning asaas_subscription
  )
  select coalesce(array_agg(asaas_subscription), '{}') from dropped
$$;

-- Aviso do Asaas (webhook). Idempotente: o mesmo evento processado duas vezes não muda nada.
-- Devolve { action, email, shop } para o servidor saber se manda e-mail.
create or replace function public.billing_event(
  p_event_id text, p_event text, p_subscription text, p_payment jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop public.shops;
  v_signup public.signups;
  v_plan public.plans;
  v_due timestamptz;
  v_step interval;
  v_action text := 'ignored';
  v_email text;
begin
  if p_event_id is null or p_event is null then
    raise exception 'invalid_event';
  end if;
  insert into public.billing_events (event_id, event, subscription, payload)
  values (p_event_id, p_event, p_subscription, coalesce(p_payment, '{}'::jsonb))
  on conflict (event_id) do nothing;
  if not found then
    return jsonb_build_object('action', 'duplicate');
  end if;
  if p_subscription is null then
    update public.billing_events set result = 'ignored' where event_id = p_event_id;
    return jsonb_build_object('action', 'ignored');
  end if;

  select * into v_shop from public.shops where asaas_subscription = p_subscription for update;
  v_due := coalesce(nullif(p_payment ->> 'dueDate', '')::date, current_date)::timestamptz;

  if p_event in ('PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED') then
    if v_shop.id is null then
      select * into v_signup from public.signups where asaas_subscription = p_subscription for update;
      if v_signup.id is not null then
        select * into v_plan from public.plans where id = v_signup.plan;
        v_step := case when v_signup.cycle = 'yearly' then interval '1 year' else interval '1 month' end;
        if v_signup.target_shop is not null then
          -- teste grátis / gráfica cancelada que assinou: continua a mesma gráfica, com os dados
          update public.shops
          set status = 'active', plan = v_plan.id, seat_limit = v_plan.seat_limit, device_limit = v_plan.device_limit,
              max_active_orders = v_plan.max_active_orders, billing_cycle = v_signup.cycle,
              current_period_end = v_due + v_step, overdue_since = null, dunning_stage = 0, pay_url = null,
              owner_email = v_signup.email, asaas_customer = v_signup.asaas_customer,
              asaas_subscription = p_subscription, terms_accepted_at = v_signup.terms_accepted_at
          where id = v_signup.target_shop
          returning * into v_shop;
          v_action := 'reactivated';
        else
          insert into public.shops (name, whatsapp, status, plan, seat_limit, device_limit, max_active_orders,
            billing_cycle, current_period_end, owner_email, asaas_customer, asaas_subscription, terms_accepted_at)
          values (v_signup.shop_name, v_signup.whatsapp, 'active', v_plan.id, v_plan.seat_limit, v_plan.device_limit,
            v_plan.max_active_orders, v_signup.cycle, v_due + v_step, v_signup.email, v_signup.asaas_customer,
            p_subscription, v_signup.terms_accepted_at)
          returning * into v_shop;
          insert into public.shop_invites (email, shop_name, shop_id, role)
          values (v_signup.email, v_signup.shop_name, v_shop.id, 'owner')
          on conflict (email) do update
            set shop_id = excluded.shop_id, shop_name = excluded.shop_name, role = 'owner', used_at = null;
          v_action := 'activated';
        end if;
        update public.signups set shop_id = v_shop.id, paid_at = now() where id = v_signup.id;
        v_email := v_signup.email;
      end if;
    else
      v_step := case when v_shop.billing_cycle = 'yearly' then interval '1 year' else interval '1 month' end;
      update public.shops
      set status = 'active', overdue_since = null, dunning_stage = 0, pay_url = null,
          current_period_end = greatest(coalesce(current_period_end, v_due), v_due + v_step)
      where id = v_shop.id;
      v_action := 'renewed';
      v_email := v_shop.owner_email;
    end if;
  elsif v_shop.id is null then
    v_action := 'ignored';
  elsif p_event = 'PAYMENT_OVERDUE' then
    update public.shops
    set status = case when status in ('active', 'trialing') then 'past_due' else status end,
        overdue_since = coalesce(overdue_since, v_due),
        dunning_stage = greatest(dunning_stage, 1), -- o aviso do D0 sai agora, pelo webhook
        pay_url = coalesce(nullif(p_payment ->> 'invoiceUrl', ''), pay_url)
    where id = v_shop.id;
    v_action := 'overdue';
    v_email := v_shop.owner_email;
  elsif p_event in ('PAYMENT_CREATED', 'PAYMENT_UPDATED') then
    update public.shops set pay_url = coalesce(nullif(p_payment ->> 'invoiceUrl', ''), pay_url)
    where id = v_shop.id;
    v_action := 'invoice';
  elsif p_event in ('PAYMENT_REFUNDED', 'PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_CHARGEBACK_DISPUTE') then
    update public.shops set status = 'suspended' where id = v_shop.id;
    v_action := 'suspended';
    v_email := v_shop.owner_email;
  elsif p_event in ('SUBSCRIPTION_DELETED', 'SUBSCRIPTION_INACTIVATED') then
    update public.shops set status = 'canceled' where id = v_shop.id and status <> 'suspended';
    v_action := 'canceled';
    v_email := v_shop.owner_email;
  end if;

  update public.billing_events set result = v_action where event_id = p_event_id;
  return jsonb_build_object('action', v_action, 'email', v_email, 'shop', v_shop.id);
end
$$;

-- Chave do e-mail para o controle de teste: minúsculas, sem "+apelido" e, no Gmail, sem pontos
-- (fulano.silva+2@gmail.com e fulanosilva@gmail.com são a mesma caixa de entrada).
create or replace function public._email_key(p_email text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when split_part(e, '@', 2) in ('gmail.com', 'googlemail.com')
      then replace(split_part(split_part(e, '@', 1), '+', 1), '.', '') || '@gmail.com'
    else split_part(split_part(e, '@', 1), '+', 1) || '@' || split_part(e, '@', 2)
  end
  from (select lower(btrim(coalesce(p_email, ''))) as e) x
$$;

-- Cria a gráfica em teste e o convite de dona. Usada pelo cadastro do site e pelos donos.
create or replace function public._create_trial(p_email text, p_shop_name text, p_whatsapp text, p_ip text,
  p_plan text, p_days integer)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text := coalesce(nullif(btrim(p_shop_name), ''), 'Minha gráfica');
  v_plan public.plans;
  v_seats integer := 2;
  v_devices integer := 2;
  v_orders integer := 10;
  v_shop uuid;
begin
  -- 'gratis' = teste do site: 2 pessoas e 10 projetos ativos. Outro plano = limites do plano.
  if p_plan <> 'gratis' then
    select * into v_plan from public.plans where id = p_plan;
    if v_plan.id is null then
      raise exception 'invalid_plan';
    end if;
    v_seats := v_plan.seat_limit; v_devices := v_plan.device_limit; v_orders := v_plan.max_active_orders;
  end if;
  insert into public.shops (name, whatsapp, status, plan, seat_limit, device_limit, max_active_orders,
    current_period_end, trial_days, owner_email)
  values (v_name, p_whatsapp, 'trialing', p_plan, v_seats, v_devices, v_orders,
    now() + make_interval(days => p_days), p_days, v_email)
  returning id into v_shop;
  insert into public.shop_invites (email, shop_name, shop_id, role)
  values (v_email, v_name, v_shop, 'owner')
  on conflict (email) do update set shop_id = excluded.shop_id, shop_name = excluded.shop_name, role = 'owner', used_at = null;
  insert into public.trial_claims (email_key, email, whatsapp, ip, shop_id)
  values (public._email_key(v_email), v_email, p_whatsapp, p_ip, v_shop)
  on conflict (email_key) do update set shop_id = excluded.shop_id;
  return v_shop;
end
$$;

-- Testes grátis que nunca foram usados (ninguém digitou o código: e-mail errado ou inexistente).
-- Depois de p_hours sem a 1ª entrada, somem por completo: gráfica, convite e a vaga do teste
-- (o e-mail e o WhatsApp ficam livres de novo). Roda no começo de cada trial_start e na rotina diária.
create or replace function public.purge_unverified_trials(p_hours integer default 24)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ids uuid[];
begin
  select coalesce(array_agg(s.id), '{}') into v_ids
  from public.shops s
  where s.plan = 'gratis' and s.status = 'trialing'
    and s.created_at < now() - make_interval(hours => greatest(coalesce(p_hours, 24), 1))
    and not exists (select 1 from public.shop_members m where m.shop_id = s.id)
    and not exists (select 1 from public.orders o where o.shop_id = s.id)
    and not exists (select 1 from public.signups g where g.target_shop = s.id or g.shop_id = s.id);
  if cardinality(v_ids) = 0 then
    return 0;
  end if;
  delete from public.trial_claims where shop_id = any (v_ids);
  delete from public.notifications where shop_id = any (v_ids);
  delete from public.shops where id = any (v_ids);
  return cardinality(v_ids);
end
$$;

-- Teste grátis pelo site (#/teste → api/teste.js). Sem cartão. Recusa:
--   trial_used        este e-mail (ou o mesmo Gmail com pontos/+apelido) ou este WhatsApp já teve teste
--   already_customer  o e-mail já tem acesso a uma gráfica
--   rate_limited      muitos testes a partir da mesma conexão (3 por dia)
create or replace function public.trial_start(p_email text, p_shop_name text, p_owner_name text,
  p_whatsapp text, p_ip text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_whatsapp text := nullif(regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g'), '');
  v_shop uuid;
  v_claim public.trial_claims;
begin
  perform public.purge_unverified_trials(24);
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 200 then
    raise exception 'invalid_email';
  end if;
  if char_length(btrim(coalesce(p_shop_name, ''))) not between 1 and 80
     or char_length(btrim(coalesce(p_owner_name, ''))) not between 1 and 120 then
    raise exception 'invalid_name';
  end if;
  if v_whatsapp is null or v_whatsapp !~ '^[0-9]{12,13}$' then
    raise exception 'invalid_whatsapp';
  end if;
  if exists (select 1 from public.shop_members m join auth.users u on u.id = m.user_id where lower(u.email) = v_email)
     or exists (select 1 from public.shop_invites where email = v_email and used_at is null) then
    raise exception 'already_customer';
  end if;
  -- E-mail digitado errado: quem pediu o teste com este WhatsApp e ainda não entrou nenhuma vez
  -- pode corrigir o e-mail. O mesmo teste (ainda sem uso) passa para o e-mail novo.
  select c.* into v_claim from public.trial_claims c where c.whatsapp = v_whatsapp;
  if v_claim.email_key is not null and v_claim.email_key <> public._email_key(v_email)
     and v_claim.shop_id is not null and v_claim.created_at > now() - interval '7 days'
     and not exists (select 1 from public.shop_members m where m.shop_id = v_claim.shop_id)
     and not exists (select 1 from public.trial_claims where email_key = public._email_key(v_email))
     and exists (select 1 from public.shops s where s.id = v_claim.shop_id and s.status = 'trialing') then
    if not public._allow('trial-fix:' || coalesce(p_ip, '?'), 5, 86400) then
      raise exception 'rate_limited';
    end if;
    delete from public.shop_invites where email = v_claim.email and shop_id = v_claim.shop_id and used_at is null;
    update public.shops set owner_email = v_email,
      name = coalesce(nullif(btrim(coalesce(p_shop_name, '')), ''), name)
    where id = v_claim.shop_id;
    insert into public.shop_invites (email, shop_name, shop_id, role)
    select v_email, s.name, s.id, 'owner' from public.shops s where s.id = v_claim.shop_id
    on conflict (email) do update set shop_id = excluded.shop_id, shop_name = excluded.shop_name, role = 'owner', used_at = null;
    update public.trial_claims set email_key = public._email_key(v_email), email = v_email where email_key = v_claim.email_key;
    return jsonb_build_object('shop', v_claim.shop_id, 'days', 3, 'emailChanged', true);
  end if;
  if exists (select 1 from public.trial_claims where email_key = public._email_key(v_email) or whatsapp = v_whatsapp) then
    raise exception 'trial_used';
  end if;
  if not public._allow('trial:' || coalesce(p_ip, '?'), 3, 86400) then
    raise exception 'rate_limited';
  end if;
  v_shop := public._create_trial(v_email, p_shop_name, v_whatsapp, p_ip, 'gratis', 3);
  return jsonb_build_object('shop', v_shop, 'days', 3);
end
$$;

-- Teste dado à mão pelos donos (ex.: depois de uma demonstração), no SQL Editor do Supabase:
--   select public.grant_trial('dona@grafica.com', 'Gráfica Exemplo', 'profissional');
-- Padrão: 3 dias. Ignora a regra de "um teste por pessoa" (decisão dos donos).
create or replace function public.grant_trial(p_email text, p_shop_name text, p_plan text default 'profissional',
  p_days integer default 3)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid_email';
  end if;
  if p_days not between 1 and 30 then
    raise exception 'invalid_days';
  end if;
  if exists (select 1 from public.shop_members m join auth.users u on u.id = m.user_id where lower(u.email) = v_email)
     or exists (select 1 from public.shop_invites where email = v_email and used_at is null) then
    raise exception 'already_customer';
  end if;
  return public._create_trial(v_email, p_shop_name, null, null, coalesce(nullif(p_plan, ''), 'profissional'), p_days);
end
$$;

-- Rotina diária de cobrança (api/cobranca.js). Avança o estágio de aviso de cada gráfica
-- e devolve quem deve receber e-mail hoje:
--   d3: 3 dias de atraso   d7: entrou em só leitura   d15: bloqueada   trial_end: teste acaba em menos de 1 dia
create or replace function public.dunning_due()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_out jsonb := '[]'::jsonb;
  r record;
  v_stage integer;
  v_kind text;
begin
  for r in
    select s.*, coalesce(s.overdue_since, case when s.current_period_end < now() then s.current_period_end end) as ref
    from public.shops s
    where s.plan <> 'cortesia' and s.status in ('active', 'past_due', 'trialing')
    for update
  loop
    v_kind := null;
    if r.status = 'trialing' then
      if r.dunning_stage < 1 and r.current_period_end < now() + interval '1 day'
         and exists (select 1 from public.shop_members m where m.shop_id = r.id) then
        v_stage := 1; v_kind := 'trial_end';
      end if;
    elsif r.ref is not null then
      if now() >= r.ref + interval '15 days' and r.dunning_stage < 4 then
        v_stage := 4; v_kind := 'd15';
      elsif now() >= r.ref + interval '7 days' and now() < r.ref + interval '15 days' and r.dunning_stage < 3 then
        v_stage := 3; v_kind := 'd7';
      elsif now() >= r.ref + interval '3 days' and now() < r.ref + interval '7 days' and r.dunning_stage < 2 then
        v_stage := 2; v_kind := 'd3';
      end if;
    end if;
    if v_kind is not null then
      update public.shops set dunning_stage = v_stage,
        status = case when status = 'active' and v_kind <> 'trial_end' then 'past_due' else status end
      where id = r.id;
      v_out := v_out || jsonb_build_object('shop', r.id, 'name', r.name, 'email', r.owner_email, 'kind', v_kind,
        'pay_url', r.pay_url, 'blocked_at', r.ref + interval '15 days', 'trial_end', r.current_period_end);
    end if;
  end loop;
  return v_out;
end
$$;

-- Gráficas bloqueadas há mais de 60 dias: os dados podem ser apagados (decisão manual dos donos).
create or replace view public.shops_to_purge as
select s.id, s.name, s.owner_email, s.status, s.plan,
  coalesce(s.overdue_since + interval '15 days', s.current_period_end) as blocked_since
from public.shops s
where s.plan <> 'cortesia' and public._shop_access_level(s.id) = 'none'
  and coalesce(s.overdue_since + interval '15 days', s.current_period_end, now()) < now() - interval '60 days';
revoke all on public.shops_to_purge from anon, authenticated;

-- Relatório para os donos do LUCK (painel do Supabase > SQL Editor):
--   select * from public.sharing_report;
-- Mostra, por gráfica, pessoas, aparelhos ativos e endereços de internet diferentes nos
-- últimos 7 dias. Muitos aparelhos/IPs para poucas pessoas indica conta repassada.
create or replace view public.sharing_report as
select s.id as shop_id, s.name, s.status, s.plan, s.seat_limit,
  (select count(*) from public.shop_members m where m.shop_id = s.id) as people,
  (select count(*) from public.user_devices d where d.shop_id = s.id and d.revoked_at is null) as active_devices,
  (select count(*) from public.user_devices d where d.shop_id = s.id and d.revoked_reason = 'device_limit'
     and d.revoked_at > now() - interval '7 days') as kicked_7d,
  (select count(distinct a.ip) from public.access_log a where a.shop_id = s.id and a.at > now() - interval '7 days') as ips_7d,
  (select max(a.at) from public.access_log a where a.shop_id = s.id) as last_access
from public.shops s;
revoke all on public.sharing_report from anon, authenticated;

revoke execute on function
  public._shop_access_level(uuid), public._require_writable_shop(), public._check_order_limit(uuid),
  public.grant_trial(text, text, text, integer), public.dunning_due(),
  public._shop_has_access(uuid), public._seats_used(uuid), public._billing_json(uuid),
  public.billing_status(), public.register_device(text), public.list_devices(), public.revoke_device(text),
  public.list_plans(), public.signup_start(text, text, text, text, text, text, text, text), public.signup_attach(uuid, text, text),
  public.billing_event(text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function
  public.billing_status(), public.register_device(text), public.list_devices(), public.revoke_device(text)
  to authenticated;
grant execute on function public.list_plans() to anon, authenticated;
grant execute on function
  public.signup_start(text, text, text, text, text, text, text, text), public.signup_attach(uuid, text, text),
  public.billing_event(text, text, text, jsonb), public.grant_trial(text, text, text, integer),
  public.trial_start(text, text, text, text, text), public.dunning_due(), public.signups_to_drop(text, uuid),
  public.billing_manage(uuid, text, text, text, boolean), public.purge_unverified_trials(integer)
  to service_role;

-- ============================================================================
-- 10. CONFIGURAÇÕES DA GRÁFICA (tela Configurações)
-- ============================================================================
--
-- Tudo aqui vale só para a gráfica da conta logada: nenhuma função recebe o id da
-- gráfica, ele sempre vem de _require_shop(). Mudanças de nome, logo, equipe e
-- preferências são só da dona; medidas, qualquer pessoa da equipe.

-- Tudo o que a tela Configurações mostra, numa chamada só.
-- A equipe (com e-mails) e os convites pendentes só vão para a dona.
create or replace function public.shop_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_shop();
  v_role text := public.my_role();
  v_row public.shops;
  v_team jsonb := null;
  v_invites jsonb := null;
begin
  select * into v_row from public.shops where id = v_shop;
  if v_role = 'owner' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'user_id', m.user_id, 'email', u.email, 'role', m.role, 'since', m.created_at,
      'me', m.user_id = auth.uid()) order by m.role desc, m.created_at), '[]'::jsonb)
    into v_team
    from public.shop_members m left join auth.users u on u.id = m.user_id
    where m.shop_id = v_shop;
    select coalesce(jsonb_agg(jsonb_build_object('email', i.email, 'at', i.created_at)
      order by i.created_at), '[]'::jsonb)
    into v_invites
    from public.shop_invites i
    where i.shop_id = v_shop and i.used_at is null;
  end if;
  return jsonb_build_object(
    'id', v_row.id,
    'name', v_row.name,
    'whatsapp', v_row.whatsapp,
    'role', v_role,
    'logo', case when v_row.logo is not null then v_row.id::text || '/' || v_row.logo end,
    'preferences', v_row.preferences,
    'measures', v_row.measures,
    -- limite de lugares do plano, quando existir (seção de assinatura)
    'seat_limit', to_jsonb(v_row) -> 'seat_limit',
    'team', v_team,
    'invites', v_invites
  );
end
$$;

-- Preferências da gráfica. Só entram chaves conhecidas, com o formato certo; as
-- chaves enviadas substituem as atuais e as outras ficam como estavam.
-- Chave com valor null volta ao padrão (é removida).
create or replace function public.save_preferences(p_prefs jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
  v_current jsonb;
  v_key text;
  v_value jsonb;
  v_ok boolean;
begin
  if public.my_role() <> 'owner' then
    raise exception 'forbidden';
  end if;
  if p_prefs is null or jsonb_typeof(p_prefs) <> 'object' or pg_column_size(p_prefs) > 4000 then
    raise exception 'invalid_preferences';
  end if;
  select preferences into v_current from public.shops where id = v_shop for update;
  for v_key, v_value in select key, value from jsonb_each(p_prefs) loop
    if jsonb_typeof(v_value) = 'null' then
      v_ok := v_key in ('default_gender', 'default_style', 'default_size', 'default_dpi',
        'sample_measures', 'client_message');
      if v_ok then
        v_current := v_current - v_key;
        continue;
      end if;
    end if;
    v_ok := case v_key
      when 'default_gender' then v_value in ('"masc"', '"fem"')
      when 'default_style' then v_value in ('"manga"', '"polo"', '"longa"', '"lakers"')
      when 'default_size' then v_value in ('"PP"', '"P"', '"M"', '"G"', '"GG"', '"XG"', '"XGG"')
      when 'default_dpi' then v_value in ('300', '200', '150')
      when 'sample_measures' then jsonb_typeof(v_value) = 'boolean'
      when 'client_message' then jsonb_typeof(v_value) = 'string'
        and char_length(v_value #>> '{}') <= 600
      else false
    end;
    if not v_ok then
      raise exception 'invalid_preferences';
    end if;
    v_current := v_current || jsonb_build_object(v_key, v_value);
  end loop;
  update public.shops set preferences = v_current where id = v_shop;
  return v_current;
end
$$;

-- Logo da gráfica. O site envia o arquivo para marcas/<gráfica>/<nome> e depois chama
-- aqui; vazio remove o logo. O arquivo antigo pode ser apagado depois pela dona.
create or replace function public.set_logo(p_file text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
begin
  if public.my_role() <> 'owner' then
    raise exception 'forbidden';
  end if;
  if p_file is null or p_file = '' then
    update public.shops set logo = null where id = v_shop;
    return null;
  end if;
  if p_file !~ '^[a-z0-9._-]{1,80}$' or not exists (
    select 1 from storage.objects where bucket_id = 'marcas' and name = v_shop::text || '/' || p_file
  ) then
    raise exception 'missing_file';
  end if;
  update public.shops set logo = p_file where id = v_shop;
  return v_shop::text || '/' || p_file;
end
$$;

-- A dona tira alguém da equipe. A conta perde o acesso na hora (todas as regras
-- passam por my_shop()), e o e-mail pode ser convidado de novo depois.
create or replace function public.remove_member(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_shop();
  v_email text;
begin
  if public.my_role() <> 'owner' then
    raise exception 'forbidden';
  end if;
  if p_user is null or p_user = auth.uid() then
    raise exception 'cannot_remove_self';
  end if;
  delete from public.shop_members where user_id = p_user and shop_id = v_shop;
  if not found then
    raise exception 'not_found';
  end if;
  select lower(btrim(email)) into v_email from auth.users where id = p_user;
  delete from public.shop_invites where email = v_email and shop_id = v_shop;
end
$$;

-- A dona cancela um convite que ainda não foi usado.
create or replace function public.cancel_invite(p_email text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_shop();
begin
  if public.my_role() <> 'owner' then
    raise exception 'forbidden';
  end if;
  delete from public.shop_invites
  where email = lower(btrim(coalesce(p_email, ''))) and shop_id = v_shop and used_at is null;
  if not found then
    raise exception 'not_found';
  end if;
end
$$;

revoke execute on function
  public.shop_settings(),
  public.save_preferences(jsonb),
  public.set_logo(text),
  public.remove_member(uuid),
  public.cancel_invite(text)
  from public, anon;
grant execute on function
  public.shop_settings(),
  public.save_preferences(jsonb),
  public.set_logo(text),
  public.remove_member(uuid),
  public.cancel_invite(text)
  to authenticated;

-- "marcas": logo de cada gráfica, em <gráfica>/<arquivo>. Público porque aparece na
-- página do cliente. Sem SVG (pode carregar código). Só a dona envia e apaga, e só
-- na pasta da própria gráfica.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('marcas', 'marcas', true, 2097152, array['image/webp', 'image/png', 'image/jpeg'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "LUCK: enviar logo" on storage.objects;
create policy "LUCK: enviar logo"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'marcas'
  and (storage.foldername(name))[1] = public.my_shop()::text
  and public.my_role() = 'owner'
);

drop policy if exists "LUCK: ver logo" on storage.objects;
create policy "LUCK: ver logo"
on storage.objects for select to authenticated
using (bucket_id = 'marcas' and (storage.foldername(name))[1] = public.my_shop()::text);

drop policy if exists "LUCK: apagar logo" on storage.objects;
create policy "LUCK: apagar logo"
on storage.objects for delete to authenticated
using (
  bucket_id = 'marcas'
  and (storage.foldername(name))[1] = public.my_shop()::text
  and public.my_role() = 'owner'
);

-- ============================================================================
-- TRAVAS FINAIS (deixe esta seção SEMPRE por último no arquivo)
-- ============================================================================
-- Rede de segurança contra esquecimentos em qualquer seção acima:
--   * toda tabela de "public" fica com RLS ligado (sem política, ninguém lê nada);
--   * o visitante anônimo não acessa tabela nenhuma direto (só as funções do link);
--   * conta logada não insere nem apaga direto em tabela (só pelas funções);
--   * funções internas (nome começando com "_") não podem ser chamadas pelo site.
do $$
declare
  r record;
begin
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', r.tablename);
    execute format('revoke all on public.%I from anon', r.tablename);
    execute format('revoke insert, delete, truncate, references, trigger on public.%I from authenticated', r.tablename);
  end loop;
  for r in
    select p.oid::regprocedure as fn
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like '\_%'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.fn);
  end loop;
  -- O Postgres deixa toda função nova executável por PUBLIC (todo mundo). Aqui isso sai de
  -- todas as funções de "public"; quem deve chamar cada uma recebe GRANT explícito acima.
  for r in
    select p.oid::regprocedure as fn
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
  loop
    execute format('revoke execute on function %s from public', r.fn);
  end loop;
end
$$;
