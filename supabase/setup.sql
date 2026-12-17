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
-- Produção (seção 13): etapa de fabricação do pedido APROVADO. Vazio = aprovado, na fila.
alter table public.orders add column if not exists production_stage text;
alter table public.orders add column if not exists production_due date;
alter table public.orders add column if not exists production_owner text not null default '';
alter table public.orders add column if not exists production_updated_at timestamptz;
-- Revisão interna (seção 16): 'draft' = rascunho, 'review' = em revisão. Vazio = liberado ao cliente.
-- Enquanto houver etapa interna, o link do cliente não abre.
alter table public.orders add column if not exists internal_stage text;
alter table public.orders add column if not exists review_note text not null default '';
-- Modelo feito só para a vitrine (seção 17): não conta no limite de projetos ativos do plano
-- e não tem link de aprovação para cliente (fica sempre em rascunho).
alter table public.orders add column if not exists showcase boolean not null default false;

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
      -- papel escolhido no convite (seção 16); sem escolha, Designer
      values (v_uid, v_shop, case when v_invite.role = 'owner' then 'owner'
                                  else coalesce(v_invite.team_role, 'staff') end);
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
           o.production_stage, o.production_due, o.production_owner, o.production_updated_at,
           o.internal_stage, o.review_note, o.showcase,
           (select u.email from auth.users u where u.id = o.created_by) as created_by_email,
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
        'who', e.client_identity, 'note', e.note, 'meta', case when e.type in ('production', 'review', 'comment') then e.meta end, 'at', e.created_at) order by e.id desc), '[]'::jsonb)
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
  perform public._require_role(array['owner', 'staff']); -- papéis: seção 16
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
  perform public._require_role(array['owner', 'staff']); -- papéis: seção 16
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
  -- versão nova: a produção da versão aprovada anterior deixa de valer (volta quando aprovarem de novo)
  update public.orders set current_version = v_number, status = 'pending', updated_at = now(),
    production_stage = null, production_updated_at = null
  where id = p_order;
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
  perform public._require_role(array['owner', 'staff']); -- papéis: seção 16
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
  perform public._require_role(array['owner', 'staff']); -- papéis: seção 16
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
  perform public._require_role(array['owner', 'staff']); -- papéis: seção 16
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
  perform public._require_role(array['owner', 'staff']); -- papéis: seção 16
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
  perform public._require_role(array['owner', 'staff']); -- papéis: seção 16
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
  perform public._require_role(array['owner', 'staff']); -- papéis: seção 16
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
  perform public._require_role(array['owner', 'staff']); -- papéis: seção 16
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
  -- rascunho ou em revisão interna: só a equipe da gráfica vê
  if v_order.internal_stage is not null and not v_member then
    return jsonb_build_object('error', 'not_ready');
  end if;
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
  if v_order.internal_stage is not null then
    return jsonb_build_object('result', 'not_ready');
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
  -- Projeto novo da vitrine (showcase_create_project): não conta no limite.
  if coalesce(current_setting('aval.showcase', true), '') = '1' then
    return;
  end if;
  select max_active_orders into v_max from public.shops where id = p_shop;
  if v_max is not null and (
    select count(*) from public.orders
    where shop_id = p_shop and status in ('pending', 'changes_requested') and not showcase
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
                      where o.shop_id = s.id and o.status in ('pending', 'changes_requested') and not o.showcase),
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
  where shop_id = v_shop.id and status in ('pending', 'changes_requested') and not showcase;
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
    select coalesce(jsonb_agg(jsonb_build_object('email', i.email, 'at', i.created_at,
      'role', coalesce(i.team_role, 'staff')) order by i.created_at), '[]'::jsonb)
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
-- 11. CRM DOS ADMINISTRADORES (só os sócios da Aval)
-- ============================================================================
--
-- Mostra a jornada de cada lead e gráfica: de onde veio (UTM do anúncio), cadastro no teste,
-- primeira entrada, o que usou, por onde clicou, se abriu o pagamento, se tentou pagar e se pagou.
--
-- Quem vê: só os e-mails da tabela platform_admins (conferido AQUI no servidor, em cada função,
-- com o e-mail confirmado da conta logada). Para incluir alguém, no SQL Editor:
--   insert into public.platform_admins (email, name) values ('email@gmail.com', 'Nome');
--
-- Rastreamento (src/track.js): o site manda eventos de uso por log_events. Nunca entram:
-- conteúdo de artes, nomes de pedidos, textos digitados, nem nada do link do cliente final (?p=).
-- Só nome do evento, a tela (#/rota, sem parâmetros) e rótulos curtos de botões.

create table if not exists public.platform_admins (
  email text primary key check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  name text not null default '',
  created_at timestamptz not null default now()
);
insert into public.platform_admins (email, name)
values ('contatoavaloficial@gmail.com', 'Cauã'), ('luckfrost.lk100@gmail.com', 'Lucas')
on conflict (email) do nothing;

-- Um navegador (id aleatório guardado no aparelho). Guarda a PRIMEIRA origem (first touch).
create table if not exists public.app_visitors (
  visitor text primary key check (visitor ~ '^[a-z0-9]{12,40}$'),
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  utm_source text, utm_medium text, utm_campaign text, utm_content text, utm_term text,
  fbclid boolean not null default false,
  referrer text,
  landing text,
  device text,
  user_id uuid,
  email_key text
);
create index if not exists app_visitors_user on public.app_visitors (user_id) where user_id is not null;
create index if not exists app_visitors_email on public.app_visitors (email_key) where email_key is not null;

-- Eventos de uso. Uma linha por ação (abrir tela, clicar, enviar pedido, abrir o pagamento...).
create table if not exists public.app_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  visitor text not null,
  session text,
  user_id uuid,
  shop_id uuid references public.shops (id) on delete set null,
  name text not null check (name ~ '^[a-z][a-z0-9_.]{1,47}$'),
  path text check (char_length(path) <= 120),
  props jsonb not null default '{}'::jsonb
);
create index if not exists app_events_visitor on public.app_events (visitor, at desc);
create index if not exists app_events_user on public.app_events (user_id, at desc) where user_id is not null;
create index if not exists app_events_at on public.app_events (at desc);

-- O que os sócios anotam de cada contato: nome, etapa escolhida à mão e etiquetas.
create table if not exists public.crm_contacts (
  key text primary key check (char_length(key) between 3 and 200),
  name text check (char_length(name) <= 120),
  stage text,
  tags text[] not null default '{}',
  whatsapp text check (whatsapp ~ '^[0-9]{10,15}$'),
  trial_at timestamptz, -- pediu o teste grátis (fica mesmo se o teste sem uso for apagado)
  updated_at timestamptz not null default now(),
  updated_by text
);
create table if not exists public.crm_notes (
  id bigint generated always as identity primary key,
  key text not null,
  author text not null,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  at timestamptz not null default now()
);
create index if not exists crm_notes_key on public.crm_notes (key, at desc);
-- Tipo da anotação: nota escrita, contato feito (WhatsApp, e-mail, ligação) ou tarefa marcada como feita.
alter table public.crm_notes add column if not exists kind text not null default 'note';
do $$ begin
  alter table public.crm_notes add constraint crm_notes_kind_check check (kind in ('note', 'whatsapp', 'email', 'call', 'done'));
exception when duplicate_object then null; end $$;

alter table public.platform_admins enable row level security;
alter table public.app_visitors enable row level security;
alter table public.app_events enable row level security;
alter table public.crm_contacts enable row level security;
alter table public.crm_notes enable row level security;
revoke all on public.platform_admins, public.app_visitors, public.app_events, public.crm_contacts, public.crm_notes
  from anon, authenticated;

-- Contas dos sócios (para tirar as próprias visitas das contas do funil).
create or replace function public._crm_admin_users()
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select u.id from auth.users u join public.platform_admins a on a.email = lower(btrim(u.email))
$$;

-- E-mail da conta logada, se ela for de um sócio (e-mail confirmado). Senão, erro.
create or replace function public._require_admin()
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text;
begin
  select a.email into v_email
  from auth.users u join public.platform_admins a on a.email = lower(btrim(u.email))
  where u.id = auth.uid() and u.email_confirmed_at is not null;
  if v_email is null then
    raise exception 'forbidden';
  end if;
  return v_email;
end
$$;

-- O site pergunta se mostra o botão do CRM. Não revela nada além de sim/não para a própria conta.
create or replace function public.crm_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from auth.users u join public.platform_admins a on a.email = lower(btrim(u.email))
    where u.id = auth.uid() and u.email_confirmed_at is not null
  )
$$;

-- Texto curto e limpo (UTM, origem...): sem quebras de linha, no máximo p_max caracteres.
create or replace function public._crm_text(p_value text, p_max integer)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select nullif(left(btrim(regexp_replace(coalesce(p_value, ''), '[[:cntrl:]]', ' ', 'g')), p_max), '')
$$;

-- Recebe os eventos do site (visitante sem login ou conta logada). Só escreve, nunca devolve dados.
--   p_visitor  id aleatório do navegador     p_session  id da visita (aba)
--   p_events   [{ "n": nome, "p": "#/rota", "d": {..}, "ago": ms desde que aconteceu }]  (até 40)
--   p_context  { utm_source.., fbclid, ref, landing, device } (só usado na primeira visita)
-- Devolve quantos eventos foram gravados. Limite: 2.000 envios (de até 40 eventos) por hora por conexão.
create or replace function public.log_events(p_visitor text, p_session text, p_events jsonb, p_context jsonb default '{}'::jsonb)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_shop uuid;
  v_session text := case when p_session ~ '^[a-z0-9]{8,40}$' then p_session end;
  v_ctx jsonb := case when jsonb_typeof(p_context) = 'object' and pg_column_size(p_context) <= 3000 then p_context else '{}'::jsonb end;
  v_count integer := 0;
  v_ev jsonb;
  v_name text;
  v_path text;
  v_props jsonb;
  v_ago bigint;
begin
  if p_visitor is null or p_visitor !~ '^[a-z0-9]{12,40}$' then
    raise exception 'invalid_visitor';
  end if;
  if jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) not between 1 and 40
     or pg_column_size(p_events) > 24000 then
    raise exception 'invalid_events';
  end if;
  if not public._allow('ev:' || coalesce(public._client_ip(), '?'), 2000, 3600) then
    return 0; -- excesso: descarta em silêncio (o site não precisa saber)
  end if;
  if v_uid is not null then
    v_shop := public.my_shop();
  end if;

  insert into public.app_visitors as v (visitor, utm_source, utm_medium, utm_campaign, utm_content, utm_term,
    fbclid, referrer, landing, device, user_id)
  values (p_visitor,
    public._crm_text(v_ctx ->> 'utm_source', 100), public._crm_text(v_ctx ->> 'utm_medium', 100),
    public._crm_text(v_ctx ->> 'utm_campaign', 150), public._crm_text(v_ctx ->> 'utm_content', 150),
    public._crm_text(v_ctx ->> 'utm_term', 100),
    coalesce((v_ctx ->> 'fbclid') = 'true', false),
    public._crm_text(v_ctx ->> 'ref', 100),
    public._crm_text(split_part(coalesce(v_ctx ->> 'landing', ''), '?', 1), 120),
    case when v_ctx ->> 'device' in ('mobile', 'tablet', 'desktop') then v_ctx ->> 'device' end,
    v_uid)
  on conflict (visitor) do update set
    last_seen = now(),
    user_id = coalesce(excluded.user_id, v.user_id),
    -- a primeira origem conhecida fica; uma visita sem UTM não apaga a do anúncio
    utm_source = coalesce(v.utm_source, excluded.utm_source),
    utm_medium = coalesce(v.utm_medium, excluded.utm_medium),
    utm_campaign = coalesce(v.utm_campaign, excluded.utm_campaign),
    utm_content = coalesce(v.utm_content, excluded.utm_content),
    utm_term = coalesce(v.utm_term, excluded.utm_term),
    fbclid = v.fbclid or excluded.fbclid,
    referrer = coalesce(v.referrer, excluded.referrer),
    device = coalesce(excluded.device, v.device);

  for v_ev in select value from jsonb_array_elements(p_events) loop
    continue when jsonb_typeof(v_ev) <> 'object';
    v_name := v_ev ->> 'n';
    continue when v_name is null or v_name !~ '^[a-z][a-z0-9_.]{1,47}$';
    -- só a rota (#/teste, #/aprovacoes...), sem nada depois de "?" (lá podem ir códigos)
    v_path := left(split_part(coalesce(v_ev ->> 'p', ''), '?', 1), 120);
    if v_path !~ '^(#/|/)[A-Za-z0-9/_:.-]*$' then
      v_path := null;
    end if;
    v_props := v_ev -> 'd';
    if v_props is null or jsonb_typeof(v_props) <> 'object' or pg_column_size(v_props) > 600 then
      v_props := '{}'::jsonb;
    end if;
    v_ago := least(greatest(coalesce(case when (v_ev ->> 'ago') ~ '^[0-9]{1,9}$' then (v_ev ->> 'ago')::bigint end, 0), 0), 600000);
    insert into public.app_events (at, visitor, session, user_id, shop_id, name, path, props)
    values (now() - make_interval(secs => v_ago / 1000.0), p_visitor, v_session, v_uid, v_shop, v_name, v_path, v_props);
    v_count := v_count + 1;
  end loop;
  return v_count;
end
$$;

-- O cadastro do teste e o dos planos (api/teste.js e api/assinar.js, com a chave secreta) ligam o
-- navegador ao e-mail do lead, para o CRM saber de qual anúncio veio mesmo que a pessoa nunca entre.
-- Nome, WhatsApp e a data do pedido de teste ficam no CRM mesmo se o teste sem uso for apagado
-- depois de 24 h (purge_unverified_trials).
create or replace function public.crm_link_visitor(p_visitor text, p_email text, p_name text default null,
  p_whatsapp text default null, p_trial boolean default false)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_key text := public._email_key(p_email);
begin
  if v_key is null or v_key !~ '^[^@\s]+@[^@\s]+$' then
    return;
  end if;
  if p_visitor ~ '^[a-z0-9]{12,40}$' then
    insert into public.app_visitors as v (visitor, email_key) values (p_visitor, v_key)
    on conflict (visitor) do update set email_key = excluded.email_key, last_seen = now();
  end if;
  insert into public.crm_contacts as c (key, name, whatsapp, trial_at)
  values (v_key, public._crm_text(p_name, 120),
    case when regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g') ~ '^[0-9]{10,15}$'
      then regexp_replace(p_whatsapp, '\D', '', 'g') end,
    case when p_trial then now() end)
  on conflict (key) do update set name = coalesce(c.name, excluded.name), whatsapp = coalesce(excluded.whatsapp, c.whatsapp),
    trial_at = coalesce(c.trial_at, excluded.trial_at);
end
$$;

-- Eventos com mais de p_days dias saem (rotina diária). Padrão: 1 ano.
create or replace function public.crm_purge_events(p_days integer default 365)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_n integer;
begin
  delete from public.app_events where at < now() - make_interval(days => greatest(coalesce(p_days, 365), 30));
  get diagnostics v_n = row_count;
  return v_n;
end
$$;

-- Uma linha por contato (e-mail): junta teste, cadastro, conta, gráfica, uso, pagamento e origem.
-- Etapas automáticas, da mais avançada para a mais simples:
--   interno       conta dos sócios ou cortesia
--   cancelou      assinatura cancelada
--   cliente       plano pago em dia (ou com atraso de até 15 dias)
--   tentou_pagar  gerou cobrança (Pix/cartão/boleto) ou abriu a fatura e não pagou
--   checkout      abriu a página de planos/pagamento
--   teste_vencido entrou, o teste acabou e não pagou
--   usando        entrou e usou o editor (3+ ações) ou enviou pedido
--   entrou        digitou o código e entrou na gráfica
--   cadastrou     pediu o teste e nunca digitou o código
--   sem_teste     criou conta pelo "Entrar" sem ter pedido o teste (ficou em "conta não liberada")
drop function if exists public._crm_rows(); -- o formato da tabela mudou (último contato)
create or replace function public._crm_rows()
returns table (
  key text, email text, name text, whatsapp text, user_id uuid, shop_id uuid, shop_name text,
  plan text, status text, period_end timestamptz, signed_up timestamptz, confirmed boolean,
  member boolean, last_seen timestamptz, sessions integer, events integer, editor_actions integer,
  orders integer, checkout_events integer, pay_attempts integer, invoice_views integer, pay_failures integer,
  paid boolean, source text, medium text, campaign text, ad text, referrer text, device text, landing text,
  stage_auto text, stage text, score integer, internal boolean, tags text[],
  last_contact timestamptz, contacts integer
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with emails as (
    select public._email_key(t.email) as key, lower(btrim(t.email)) as email, t.created_at as at from public.trial_claims t
    union all
    select public._email_key(s.email), s.email, s.created_at from public.signups s
    union all
    select public._email_key(s.owner_email), lower(btrim(s.owner_email)), s.created_at from public.shops s where s.owner_email is not null
    union all
    select public._email_key(u.email), lower(btrim(u.email)), u.created_at from auth.users u where u.email is not null
    union all
    -- trial_at: quando o teste foi pedido (o pedido some de trial_claims em 24 h se o código não for usado);
    -- updated_at muda quando um sócio edita o contato, então só vale sem trial_at
    select c.key, null, coalesce(c.trial_at, c.updated_at) from public.crm_contacts c
  ),
  keys as (
    select e.key, coalesce((array_agg(e.email order by e.at desc) filter (where e.email is not null))[1], e.key) as email, min(e.at) as signed_up
    from emails e where e.key like '%@%' group by e.key
  ),
  base as (
    select k.key, k.email, k.signed_up, u.id as uid, u.email_confirmed_at, u.last_sign_in_at,
      m.shop_id as member_shop, tc.whatsapp as tc_whatsapp, tc.shop_id as tc_shop, tc.email_key as tc_key,
      sg.owner_name, sg.whatsapp as sg_whatsapp, coalesce(sg.shop_id, sg.target_shop) as sg_shop
    from keys k
    left join lateral (
      select u.* from auth.users u where public._email_key(u.email) = k.key
      order by u.email_confirmed_at desc nulls last limit 1
    ) u on true
    left join lateral (select m.* from public.shop_members m where m.user_id = u.id limit 1) m on true
    left join public.trial_claims tc on tc.email_key = k.key
    left join lateral (
      select s.* from public.signups s where public._email_key(s.email) = k.key
      order by (s.paid_at is not null) desc, s.created_at desc limit 1
    ) sg on true
  ),
  full_rows as (
    select b.*, sh.id as sid, sh.name as sname, sh.plan as splan, sh.status as sstatus, sh.current_period_end, sh.whatsapp as sh_whatsapp,
      c.name as cname, c.stage as cstage, coalesce(c.tags, '{}') as ctags, c.whatsapp as c_whatsapp, c.trial_at as c_trial,
      vis.utm_source, vis.utm_medium, vis.utm_campaign, vis.utm_content, vis.referrer as vref, vis.device as vdevice, vis.landing as vlanding,
      coalesce(ev.events, 0) as ev_events, coalesce(ev.sessions, 0) as ev_sessions, ev.last_at as ev_last,
      coalesce(ev.editor, 0) as ev_editor, coalesce(ev.checkout, 0) as ev_checkout,
      al.last_at as al_last, coalesce(o.n, 0) as n_orders,
      coalesce(pay.attempts, 0) as attempts, coalesce(pay.paid, false) as was_paid,
      coalesce(bill.views, 0) as views, coalesce(bill.failures, 0) as failures,
      (b.key in (select public._email_key(a.email) from public.platform_admins a) or coalesce(sh.plan = 'cortesia', false)) as is_internal,
      nt.last_contact, coalesce(nt.contacts, 0) as n_contacts
    from base b
    left join lateral (
      select s.* from public.shops s
      where s.id = coalesce(b.member_shop, b.tc_shop, b.sg_shop,
        (select x.id from public.shops x where public._email_key(x.owner_email) = b.key order by x.created_at desc limit 1))
    ) sh on true
    left join public.crm_contacts c on c.key = b.key
    left join lateral (
      select v.* from public.app_visitors v
      where v.email_key = b.key or (b.uid is not null and v.user_id = b.uid)
      order by (v.utm_source is not null) desc, (v.referrer is not null) desc, v.first_seen limit 1
    ) vis on true
    left join lateral (
      select count(*)::int as events, count(distinct e.session)::int as sessions, max(e.at) as last_at,
        count(*) filter (where e.name like 'editor.%' or e.name like 'order.%' or e.name like 'share.%')::int as editor,
        count(*) filter (where e.name like 'checkout.%' or e.path like '#/pagar%' or e.path like '#/assinar%')::int as checkout
      from public.app_events e
      where (b.uid is not null and e.user_id = b.uid)
         or e.visitor in (select v.visitor from public.app_visitors v where v.email_key = b.key or (b.uid is not null and v.user_id = b.uid))
    ) ev on true
    left join lateral (select max(a.at) as last_at from public.access_log a where b.uid is not null and a.user_id = b.uid) al on true
    left join lateral (select count(*)::int as n from public.orders o where o.shop_id = sh.id) o on true
    left join lateral (
      select count(*)::int as attempts, bool_or(s.paid_at is not null) as paid
      from public.signups s where public._email_key(s.email) = b.key
    ) pay on true
    left join lateral (
      select count(*) filter (where be.event = 'PAYMENT_CHECKOUT_VIEWED')::int as views,
        count(*) filter (where be.event ~ '(REFUSED|REPROVED|DECLINED|FAILED|CHARGEBACK)')::int as failures
      from public.billing_events be
      where be.subscription in (select s.asaas_subscription from public.signups s
        where public._email_key(s.email) = b.key and s.asaas_subscription is not null)
    ) bill on true
    left join lateral (
      select max(n.at) filter (where n.kind <> 'note') as last_contact,
        count(*) filter (where n.kind in ('whatsapp', 'email', 'call'))::int as contacts
      from public.crm_notes n where n.key = b.key
    ) nt on true
  ),
  staged as (
    select r.*,
      case
        when r.is_internal then 'interno'
        when r.sstatus = 'canceled' then 'cancelou'
        when r.splan not in ('gratis', 'cortesia') and r.sstatus in ('active', 'past_due') then 'cliente'
        when r.attempts > 0 or r.views > 0 then 'tentou_pagar'
        when r.ev_checkout > 0 then 'checkout'
        when r.member_shop is not null and r.sstatus = 'trialing' and r.current_period_end < now() then 'teste_vencido'
        when r.member_shop is not null and (r.ev_editor >= 3 or r.n_orders > 0) then 'usando'
        when r.member_shop is not null then 'entrou'
        when r.tc_key is not null or r.sid is not null or r.c_trial is not null then 'cadastrou'
        else 'sem_teste'
      end as auto_stage
    from full_rows r
  )
  select s.key, s.email, coalesce(s.cname, s.owner_name), coalesce(s.tc_whatsapp, s.sg_whatsapp, s.sh_whatsapp, s.c_whatsapp),
    s.uid, s.sid, s.sname, s.splan, s.sstatus, s.current_period_end, s.signed_up,
    s.email_confirmed_at is not null, s.member_shop is not null,
    nullif(greatest(coalesce(s.last_sign_in_at, '-infinity'), coalesce(s.ev_last, '-infinity'), coalesce(s.al_last, '-infinity')), '-infinity'),
    s.ev_sessions, s.ev_events, s.ev_editor, s.n_orders, s.ev_checkout, s.attempts, s.views, s.failures, s.was_paid,
    coalesce(s.utm_source, case when s.vref is not null then 'site:' || s.vref end, case when s.ev_events > 0 then 'direto' end),
    s.utm_medium, s.utm_campaign, s.utm_content, s.vref, s.vdevice, s.vlanding,
    s.auto_stage, coalesce(s.cstage, s.auto_stage),
    case when s.auto_stage = 'cliente' or s.was_paid then 100 else least(99,
      (case when s.email_confirmed_at is not null then 10 else 0 end)
      + (case when s.member_shop is not null then 15 else 0 end)
      + least(s.ev_editor, 10) * 3
      + least(s.n_orders, 3) * 8
      + (case when s.ev_checkout > 0 then 12 else 0 end)
      + (case when s.attempts > 0 or s.views > 0 then 15 else 0 end)
      + (case when s.ev_sessions > 1 then 5 else 0 end)
      + (case when coalesce(s.tc_whatsapp, s.sg_whatsapp, s.c_whatsapp) is not null then 5 else 0 end)) end,
    s.is_internal, s.ctags, s.last_contact, s.n_contacts
  from staged s
$$;

-- Lista de contatos do CRM (mais recentes primeiro).
create or replace function public.crm_contacts()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public._require_admin();
  return coalesce((
    select jsonb_agg(to_jsonb(r) - 'user_id' - 'shop_id' order by coalesce(r.last_seen, r.signed_up) desc nulls last)
    from public._crm_rows() r
  ), '[]'::jsonb);
end
$$;

-- Ficha de um contato: dados, origem, aparelhos/visitas e a linha do tempo completa.
create or replace function public.crm_contact(p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_row record;
  v_visitors text[];
  v_subs text[];
  v_timeline jsonb;
begin
  perform public._require_admin();
  select * into v_row from public._crm_rows() r where r.key = p_key;
  if v_row.key is null then
    raise exception 'not_found';
  end if;
  select coalesce(array_agg(v.visitor), '{}') into v_visitors from public.app_visitors v
  where v.email_key = p_key or (v_row.user_id is not null and v.user_id = v_row.user_id);
  select coalesce(array_agg(s.asaas_subscription), '{}') into v_subs from public.signups s
  where public._email_key(s.email) = p_key and s.asaas_subscription is not null;

  select coalesce(jsonb_agg(t order by t.at desc), '[]'::jsonb) into v_timeline from (
    (select e.at, 'event' as kind, e.name as what, e.path, e.props as data
     from public.app_events e
     where e.visitor = any (v_visitors) or (v_row.user_id is not null and e.user_id = v_row.user_id)
     order by e.at desc limit 600)
    union all
    select u.created_at, 'milestone', 'account.created', null, '{}'::jsonb from auth.users u where u.id = v_row.user_id
    union all
    select u.email_confirmed_at, 'milestone', 'account.code_ok', null, '{}'::jsonb from auth.users u
      where u.id = v_row.user_id and u.email_confirmed_at is not null
    union all
    select t.created_at, 'milestone', 'trial.claimed', null, '{}'::jsonb from public.trial_claims t where t.email_key = p_key
    union all
    select m.created_at, 'milestone', 'shop.joined', null, jsonb_build_object('role', m.role)
      from public.shop_members m where m.user_id = v_row.user_id
    union all
    select s.created_at, 'milestone', 'checkout.started', null, jsonb_build_object('plan', s.plan, 'cycle', s.cycle)
      from public.signups s where public._email_key(s.email) = p_key
    union all
    select s.paid_at, 'milestone', 'checkout.paid', null, jsonb_build_object('plan', s.plan)
      from public.signups s where public._email_key(s.email) = p_key and s.paid_at is not null
    union all
    select b.received_at, 'billing', b.event, null, jsonb_build_object('result', b.result)
      from public.billing_events b where b.subscription = any (v_subs)
    union all
    (select a.at, 'access', 'access', null, jsonb_build_object('device', a.label)
     from public.access_log a where v_row.user_id is not null and a.user_id = v_row.user_id order by a.at desc limit 100)
    union all
    select o.created_at, 'milestone', 'order.created', null, '{}'::jsonb
      from public.orders o where v_row.shop_id is not null and o.shop_id = v_row.shop_id
  ) t where t.at is not null;

  return jsonb_build_object(
    'contact', to_jsonb(v_row) - 'user_id' - 'shop_id',
    'visitors', coalesce((select jsonb_agg(jsonb_build_object(
        'first_seen', v.first_seen, 'last_seen', v.last_seen, 'utm_source', v.utm_source, 'utm_medium', v.utm_medium,
        'utm_campaign', v.utm_campaign, 'utm_content', v.utm_content, 'utm_term', v.utm_term, 'fbclid', v.fbclid,
        'referrer', v.referrer, 'landing', v.landing, 'device', v.device) order by v.first_seen)
      from public.app_visitors v where v.visitor = any (v_visitors)), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'author', n.author, 'body', n.body, 'at', n.at, 'kind', n.kind)
      order by n.at desc) from public.crm_notes n where n.key = p_key), '[]'::jsonb),
    'timeline', v_timeline
  );
end
$$;

-- Visão geral dos últimos p_days dias: funil, origens, campanhas, telas, cliques, erros e dia a dia.
-- As visitas e contas dos sócios ficam de fora.
create or replace function public.crm_overview(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 1), 365);
  v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365));
  v_out jsonb;
begin
  perform public._require_admin();
  with lr as (
    select * from public._crm_rows() r where not r.internal and r.signed_up >= v_since
  ),
  vis as (
    select v.* from public.app_visitors v
    where v.last_seen >= v_since and (v.user_id is null or v.user_id not in (select public._crm_admin_users()))
      and (v.email_key is null or v.email_key not in (select public._email_key(a.email) from public.platform_admins a))
  ),
  ev as (
    select e.* from public.app_events e join vis on vis.visitor = e.visitor where e.at >= v_since
  )
  select jsonb_build_object(
    'days', v_days,
    'funnel', jsonb_build_object(
      'visitors', (select count(distinct ev.visitor) from ev),
      'saw_trial', (select count(distinct ev.visitor) from ev where ev.path like '#/teste%' or ev.name like 'trial.%'),
      'saw_plans', (select count(distinct ev.visitor) from ev where ev.path like '#/assinar%'),
      'leads', (select count(*) from lr),
      'no_trial', (select count(*) from lr where stage_auto = 'sem_teste'),
      'trials', (select count(*) from lr where stage_auto <> 'sem_teste'),
      'entered', (select count(*) from lr where member),
      'used', (select count(*) from lr where member and (editor_actions >= 3 or orders > 0)),
      'sent_order', (select count(*) from lr where orders > 0),
      'checkout', (select count(*) from lr where checkout_events > 0 or pay_attempts > 0),
      'tried_pay', (select count(*) from lr where pay_attempts > 0 or invoice_views > 0),
      'paid', (select count(*) from lr where paid or stage_auto = 'cliente')
    ),
    'stages', (select coalesce(jsonb_object_agg(stage, n), '{}'::jsonb) from (select stage, count(*) n from lr group by stage) s),
    'sources', (select coalesce(jsonb_agg(x order by x.visitors desc), '[]'::jsonb) from (
      select coalesce(vis.utm_source, case when vis.referrer is not null then 'site:' || vis.referrer end, 'direto') as source,
        count(*) as visitors,
        count(*) filter (where vis.email_key is not null or vis.user_id is not null) as leads,
        count(*) filter (where vis.fbclid) as from_meta_click
      from vis group by 1) x),
    'campaigns', (select coalesce(jsonb_agg(x order by x.visitors desc), '[]'::jsonb) from (
      select coalesce(vis.utm_campaign, '(sem campanha)') as campaign, coalesce(vis.utm_content, '') as ad,
        count(*) as visitors, count(*) filter (where vis.email_key is not null or vis.user_id is not null) as leads
      from vis where vis.utm_source is not null or vis.fbclid group by 1, 2) x),
    'lead_sources', (select coalesce(jsonb_agg(x order by x.leads desc), '[]'::jsonb) from (
      select coalesce(source, '(desconhecida)') as source, count(*) as leads,
        count(*) filter (where member) as entered, count(*) filter (where paid or stage_auto = 'cliente') as paid,
        round(avg(score)) as avg_score
      from lr group by 1) x),
    'devices', (select coalesce(jsonb_object_agg(d, n), '{}'::jsonb) from (
      select coalesce(vis.device, '?') d, count(*) n from vis group by 1) x),
    'pages', (select coalesce(jsonb_agg(x order by x.visitors desc), '[]'::jsonb) from (
      select coalesce(ev.path, '/') as path, count(*) as views, count(distinct ev.visitor) as visitors
      from ev where ev.name = 'page.view' group by 1 order by 3 desc limit 25) x),
    'clicks', (select coalesce(jsonb_agg(x order by x.clicks desc), '[]'::jsonb) from (
      select coalesce(ev.props ->> 'label', '?') as label, coalesce(ev.path, '/') as path,
        count(*) as clicks, count(distinct ev.visitor) as visitors
      from ev where ev.name = 'ui.click' group by 1, 2 order by 3 desc limit 40) x),
    'actions', (select coalesce(jsonb_agg(x order by x.times desc), '[]'::jsonb) from (
      select ev.name, count(*) as times, count(distinct ev.visitor) as visitors
      from ev where ev.name not in ('page.view', 'ui.click') group by 1 order by 2 desc limit 40) x),
    'errors', (select coalesce(jsonb_agg(x order by x.times desc), '[]'::jsonb) from (
      select ev.name, coalesce(ev.props ->> 'code', ev.props ->> 'message', '') as detail, count(*) as times,
        count(distinct ev.visitor) as visitors, max(ev.at) as last_at
      from ev where ev.name like '%error%' or ev.name like '%.fail%' group by 1, 2 order by 3 desc limit 30) x),
    'daily', (select coalesce(jsonb_agg(x order by x.day), '[]'::jsonb) from (
      select d::date as day,
        (select count(distinct ev.visitor) from ev where ev.at >= d and ev.at < d + interval '1 day') as visitors,
        (select count(*) from lr where lr.signed_up >= d and lr.signed_up < d + interval '1 day') as leads
      from generate_series(date_trunc('day', v_since at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo',
        now(), interval '1 day') d) x)
  ) into v_out;
  return v_out;
end
$$;

-- Etapa à mão (vazio = automática), nome e etiquetas de um contato.
create or replace function public.crm_save_contact(p_key text, p_stage text, p_name text, p_tags text[])
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_admin text := public._require_admin();
  v_stage text := nullif(btrim(coalesce(p_stage, '')), '');
  v_tags text[];
begin
  if p_key is null or p_key !~ '^[^@\s]+@[^@\s]+$' or char_length(p_key) > 200 then
    raise exception 'invalid_key';
  end if;
  if v_stage is not null and v_stage not in ('sem_teste', 'cadastrou', 'entrou', 'usando', 'teste_vencido', 'checkout',
      'tentou_pagar', 'cliente', 'cancelou', 'perdido', 'interno') then
    raise exception 'invalid_stage';
  end if;
  select coalesce(array_agg(distinct left(btrim(t), 30)) filter (where btrim(t) <> ''), '{}') into v_tags
  from unnest(coalesce(p_tags, '{}')) t;
  if cardinality(v_tags) > 12 then
    raise exception 'invalid_tags';
  end if;
  insert into public.crm_contacts as c (key, name, stage, tags, updated_at, updated_by)
  values (p_key, public._crm_text(p_name, 120), v_stage, v_tags, now(), v_admin)
  on conflict (key) do update set name = excluded.name, stage = excluded.stage, tags = excluded.tags,
    updated_at = now(), updated_by = v_admin;
end
$$;

-- Anotação feita por um sócio. p_kind: 'note' (texto livre), 'whatsapp'/'email'/'call' (contato feito,
-- registrado sozinho quando o sócio clica no botão do CRM) ou 'done' (tarefa do dia marcada como feita).
drop function if exists public.crm_add_note(text, text);
create or replace function public.crm_add_note(p_key text, p_body text, p_kind text default 'note')
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_admin text := public._require_admin();
  v_row public.crm_notes;
begin
  if p_key is null or p_key !~ '^[^@\s]+@[^@\s]+$' or char_length(p_key) > 200 then
    raise exception 'invalid_key';
  end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 2000 then
    raise exception 'invalid_note';
  end if;
  if coalesce(p_kind, 'note') not in ('note', 'whatsapp', 'email', 'call', 'done') then
    raise exception 'invalid_kind';
  end if;
  insert into public.crm_notes (key, author, body, kind) values (p_key, v_admin, btrim(p_body), coalesce(p_kind, 'note'))
  returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'author', v_row.author, 'body', v_row.body, 'at', v_row.at, 'kind', v_row.kind);
end
$$;

create or replace function public.crm_delete_note(p_id bigint)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public._require_admin();
  delete from public.crm_notes where id = p_id;
  if not found then
    raise exception 'not_found';
  end if;
end
$$;

-- TAREFAS DE HOJE: quem chamar, em ordem de prioridade. Some da lista por 24 h depois de um contato
-- registrado (botão de WhatsApp/e-mail do CRM, "Feito" ou crm_log_contact). Mesma lista do resumo diário.
create or replace function public._crm_tasks()
returns table (key text, email text, name text, whatsapp text, shop_name text, stage text, score integer,
  priority integer, reason text, last_contact timestamptz, signed_up timestamptz, last_seen timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select * from (
    select r.key, r.email, r.name, r.whatsapp, r.shop_name, r.stage, r.score,
      case
        when r.stage = 'tentou_pagar' then 1
        when r.stage in ('entrou', 'usando') and r.status = 'trialing' and r.period_end between now() and now() + interval '1 day' then 2
        when r.stage = 'teste_vencido' and r.period_end > now() - interval '7 days' then 3
        when r.stage = 'checkout' then 4
        when r.stage = 'cadastrou' and r.signed_up < now() - interval '30 minutes' then 5
        when r.stage = 'sem_teste' then 6
        when r.stage = 'entrou' and r.signed_up < now() - interval '2 hours' then 7
        when r.stage = 'usando' and r.contacts = 0 then 8
      end as priority,
      case
        when r.stage = 'tentou_pagar' then 'Tentou pagar e não concluiu'
        when r.stage in ('entrou', 'usando') and r.status = 'trialing' and r.period_end between now() and now() + interval '1 day' then 'Teste acaba em menos de 24 h'
        when r.stage = 'teste_vencido' and r.period_end > now() - interval '7 days' then 'Teste acabou e não pagou'
        when r.stage = 'checkout' then 'Viu os planos e não assinou'
        when r.stage = 'cadastrou' and r.signed_up < now() - interval '30 minutes' then 'Pediu o teste e não entrou (código não usado)'
        when r.stage = 'sem_teste' then 'Criou conta sem pedir o teste'
        when r.stage = 'entrou' and r.signed_up < now() - interval '2 hours' then 'Entrou e quase não usou'
        when r.stage = 'usando' and r.contacts = 0 then 'Está usando: ofereça ajuda e o plano'
      end as reason,
      r.last_contact, r.signed_up, r.last_seen
    from public._crm_rows() r
    where not r.internal
      and (r.last_contact is null or r.last_contact < now() - interval '24 hours')
      and coalesce(r.last_seen, r.signed_up) > now() - case when r.stage = 'tentou_pagar' then interval '30 days' else interval '14 days' end
  ) x
  where x.priority is not null
  order by x.priority, x.score desc, coalesce(x.last_seen, x.signed_up) desc
  limit 50
$$;

create or replace function public.crm_tasks()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public._require_admin();
  return coalesce((select jsonb_agg(to_jsonb(t) order by t.priority, t.score desc) from public._crm_tasks() t), '[]'::jsonb);
end
$$;

-- Registro de contato feito por uma automação ou por outro sistema (só com a chave secreta do servidor).
--   select public.crm_log_contact('fulano@gmail.com', 'email', 'Boas-vindas do teste enviadas');
-- p_channel: 'whatsapp', 'email', 'call' ou 'note'. Aparece na ficha e tira o contato das tarefas por 24 h
-- (menos 'note', que é só anotação).
create or replace function public.crm_log_contact(p_email text, p_channel text, p_text text, p_author text default 'automático')
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_key text := public._email_key(p_email);
  v_id bigint;
begin
  if v_key is null or v_key !~ '^[^@\s]+@[^@\s]+$' or char_length(v_key) > 200 then
    raise exception 'invalid_key';
  end if;
  if coalesce(p_channel, '') not in ('whatsapp', 'email', 'call', 'note') then
    raise exception 'invalid_kind';
  end if;
  if char_length(btrim(coalesce(p_text, ''))) not between 1 and 2000 then
    raise exception 'invalid_note';
  end if;
  insert into public.crm_notes (key, author, body, kind)
  values (v_key, left(coalesce(nullif(btrim(p_author), ''), 'automático'), 60), btrim(p_text), p_channel)
  returning id into v_id;
  return v_id;
end
$$;

-- Avisos por e-mail aos sócios (api/teste.js, api/assinar.js, api/asaas-webhook.js): e-mails dos sócios
-- e o resumo do contato. Contas internas não geram aviso (contact vem vazio).
create or replace function public.crm_alert(p_email text)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'admins', coalesce((select jsonb_agg(a.email order by a.email) from public.platform_admins a), '[]'::jsonb),
    'contact', (select jsonb_build_object('key', r.key, 'email', r.email, 'name', r.name, 'whatsapp', r.whatsapp,
        'shop_name', r.shop_name, 'source', r.source, 'campaign', r.campaign, 'ad', r.ad, 'device', r.device,
        'stage', r.stage, 'score', r.score, 'plan', r.plan)
      from public._crm_rows() r where r.key = public._email_key(p_email) and not r.internal)
  )
$$;

-- Resumo diário para os sócios (api/cobranca.js, todo dia às 9h): números das últimas 24 h e as tarefas.
create or replace function public.crm_digest()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with r as (select * from public._crm_rows() where not internal)
  select jsonb_build_object(
    'admins', coalesce((select jsonb_agg(a.email order by a.email) from public.platform_admins a), '[]'::jsonb),
    'leads_24h', (select count(*) from r where r.signed_up > now() - interval '24 hours'),
    'entered_24h', (select count(*) from r where r.member and r.signed_up > now() - interval '7 days'
      and r.last_seen > now() - interval '24 hours'),
    'visitors_24h', (select count(distinct e.visitor) from public.app_events e where e.at > now() - interval '24 hours'
      and (e.user_id is null or e.user_id not in (select public._crm_admin_users()))),
    'paid_total', (select count(*) from r where r.stage_auto = 'cliente'),
    'trialing', (select count(*) from r where r.status = 'trialing' and r.member and r.period_end > now()),
    'tasks', coalesce((select jsonb_agg(to_jsonb(t) order by t.priority, t.score desc) from (select * from public._crm_tasks() limit 15) t), '[]'::jsonb)
  )
$$;

-- Trava do resumo diário: só o primeiro pedido de cada dia (horário de Brasília) manda o e-mail,
-- mesmo que a rotina rode duas vezes.
create or replace function public.crm_digest_claim()
returns boolean
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select public._allow('crm:digest:' || to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD'), 1, 86400)
$$;

revoke execute on function
  public.crm_is_admin(), public.log_events(text, text, jsonb, jsonb), public.crm_link_visitor(text, text, text, text, boolean),
  public.crm_purge_events(integer), public._crm_rows(), public.crm_contacts(), public.crm_contact(text),
  public.crm_overview(integer), public.crm_save_contact(text, text, text, text[]), public.crm_add_note(text, text, text),
  public.crm_delete_note(bigint), public._crm_tasks(), public.crm_tasks(), public.crm_log_contact(text, text, text, text),
  public.crm_alert(text), public.crm_digest(), public.crm_digest_claim()
  from public, anon, authenticated;
-- log_events: o único ponto novo aberto ao visitante sem login. Só grava (com limite por conexão).
grant execute on function public.log_events(text, text, jsonb, jsonb) to anon, authenticated;
grant execute on function
  public.crm_is_admin(), public.crm_contacts(), public.crm_contact(text), public.crm_overview(integer),
  public.crm_save_contact(text, text, text, text[]), public.crm_add_note(text, text, text), public.crm_delete_note(bigint),
  public.crm_tasks()
  to authenticated;
grant execute on function public.crm_link_visitor(text, text, text, text, boolean), public.crm_purge_events(integer),
  public.crm_log_contact(text, text, text, text), public.crm_alert(text), public.crm_digest(), public.crm_digest_claim()
  to service_role;

-- ============================================================================
-- 12. JORNADA DO TESTE GRÁTIS (e-mails automáticos e ativação)
-- ============================================================================
--
-- E-mails que a Aval manda sozinha para quem está no teste grátis (textos em api/_jornada.js):
--   1 boas-vindas  na 1ª entrada da dona (o site chama /api/conta {action:"boas_vindas"});
--                  se o site não chamar, a rotina diária manda (rede de segurança);
--   2 dia 1        16 h ou mais depois da 1ª entrada; o texto muda se já mandou link ao cliente;
--     (o aviso "seu teste está acabando", nas últimas 24 h, continua no dunning_due, seção 9)
--   3 acabou       até 3 dias depois do fim, se não assinou: tudo fica guardado, assine em 1 minuto.
-- shops.nurture_stage guarda o último enviado: nada se repete, mesmo rodando várias vezes.
--
-- Ativação = a gráfica mandou (ou copiou) o 1º link de aprovação para um cliente até 24 h depois
-- da 1ª entrada. É o sinal que mais prevê assinatura: activation_report() mostra para os sócios.
alter table public.shops add column if not exists nurture_stage integer not null default 0;

-- Dados de cada teste: 1ª entrada da dona, pedidos e 1º link enviado/copiado/aberto pelo cliente.
create or replace function public._trial_facts(p_shop uuid)
returns table (started_at timestamptz, orders bigint, first_order_at timestamptz, first_link_at timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    (select min(m.created_at) from public.shop_members m where m.shop_id = p_shop and m.role = 'owner'),
    (select count(*) from public.orders o where o.shop_id = p_shop),
    (select min(o.created_at) from public.orders o where o.shop_id = p_shop),
    (select min(e.created_at) from public.order_events e
      where e.shop_id = p_shop and e.type in ('link_sent', 'link_copied', 'link_opened'))
$$;

-- O plano Fundador ainda tem vaga? (os e-mails só oferecem o que existe)
create or replace function public._fundador_open()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.plans p
    where p.id = 'fundador' and p.active and (p.available_until is null or p.available_until > now())
      and (p.max_subscribers is null or (select count(*) from public.shops s where s.plan = p.id) < p.max_subscribers)
  )
$$;

-- Boas-vindas na 1ª entrada (api/conta.js). Só a dona, só no teste, só uma vez.
-- Devolve o que o e-mail precisa ou null (já mandado, não é dona, não está no teste).
create or replace function public.trial_welcome_claim(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop public.shops;
  v_email text;
begin
  select s.* into v_shop
  from public.shops s join public.shop_members m on m.shop_id = s.id
  where m.user_id = p_user and m.role = 'owner' and s.status = 'trialing'
    and s.nurture_stage < 1 and s.current_period_end > now()
  for update of s;
  if not found then
    return null;
  end if;
  update public.shops set nurture_stage = 1 where id = v_shop.id;
  select lower(btrim(email)) into v_email from auth.users where id = p_user;
  return jsonb_build_object('shop', v_shop.id, 'name', v_shop.name, 'kind', 'welcome',
    'email', coalesce(v_shop.owner_email, v_email), 'trial_end', v_shop.current_period_end,
    'fundador', public._fundador_open());
end
$$;

-- Rotina diária (api/cobranca.js): quem deve receber qual e-mail agora. Marca antes de devolver,
-- como o dunning_due: se a rotina rodar de novo no mesmo dia, ninguém recebe repetido.
-- Devolve { fundador: o plano Fundador tem vaga?, items: [...] }.
create or replace function public.trial_nurture_due()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_out jsonb := '[]'::jsonb;
  v_fundador boolean := public._fundador_open();
  r record;
  v_kind text;
  v_stage integer;
begin
  for r in
    select s.id, s.name, s.owner_email, s.current_period_end, s.nurture_stage, f.*
    from public.shops s cross join lateral public._trial_facts(s.id) f
    where s.status = 'trialing' and s.plan <> 'cortesia' and s.nurture_stage < 3
      and s.current_period_end is not null and s.owner_email is not null
    for update of s
  loop
    v_kind := null;
    if r.started_at is null then
      continue; -- nunca entrou: quem cuida é o resgate de cadastro (CRM)
    end if;
    if r.current_period_end > now() then
      -- nas últimas 24 h só vai o aviso de fim do teste (dunning_due)
      if r.current_period_end > now() + interval '1 day' then
        if r.nurture_stage < 1 then
          v_kind := 'welcome'; v_stage := 1;
        elsif r.nurture_stage < 2 and now() >= r.started_at + interval '16 hours' then
          v_kind := 'd1'; v_stage := 2;
        end if;
      end if;
    elsif now() < r.current_period_end + interval '3 days' then
      v_kind := 'expired'; v_stage := 3;
    end if;
    if v_kind is not null then
      update public.shops set nurture_stage = v_stage where id = r.id;
      v_out := v_out || jsonb_build_object('shop', r.id, 'name', r.name, 'email', r.owner_email, 'kind', v_kind,
        'trial_end', r.current_period_end, 'orders', r.orders, 'has_link', r.first_link_at is not null,
        'fundador', v_fundador);
    end if;
  end loop;
  return jsonb_build_object('fundador', v_fundador, 'items', v_out);
end
$$;

-- Ativação dos testes (só sócios da Aval, tela do CRM ou SQL Editor). p_days: testes que começaram
-- nos últimos N dias. Cada linha: gráfica, quando entrou, 1º pedido, 1º link, horas até o link,
-- se ativou em 24 h e se virou assinante.
create or replace function public.activation_report(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_rows jsonb;
begin
  -- conta logada: só sócio; chave service_role (servidor) não tem auth.uid() e passa
  if auth.uid() is not null and not public.crm_is_admin() then
    raise exception 'forbidden';
  end if;
  with t as (
    select s.id, s.name, s.owner_email, s.status, s.plan, s.trial_days, f.*,
      (s.trial_days is not null or s.plan = 'gratis' or exists (
        select 1 from public.trial_claims c where c.shop_id = s.id)) as was_trial
    from public.shops s cross join lateral public._trial_facts(s.id) f
    where s.plan <> 'cortesia'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'shop', t.id, 'name', t.name, 'email', t.owner_email, 'status', t.status, 'plan', t.plan,
      'started_at', t.started_at, 'orders', t.orders, 'first_order_at', t.first_order_at,
      'first_link_at', t.first_link_at,
      'hours_to_link', round((extract(epoch from (t.first_link_at - t.started_at)) / 3600)::numeric, 1),
      'activated_24h', t.first_link_at is not null and t.first_link_at <= t.started_at + interval '24 hours',
      'paying', t.status in ('active', 'past_due') and t.plan not in ('gratis', 'cortesia'))
    order by t.started_at desc), '[]'::jsonb)
  into v_rows
  from t
  where t.was_trial and t.started_at is not null
    and t.started_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
  return jsonb_build_object(
    'days', greatest(1, least(coalesce(p_days, 30), 365)),
    'trials', jsonb_array_length(v_rows),
    'activated_24h', (select count(*) from jsonb_array_elements(v_rows) x where (x ->> 'activated_24h')::boolean),
    'with_link', (select count(*) from jsonb_array_elements(v_rows) x where x ->> 'first_link_at' is not null),
    'paying', (select count(*) from jsonb_array_elements(v_rows) x where (x ->> 'paying')::boolean),
    'rows', v_rows);
end
$$;

revoke execute on function public._trial_facts(uuid), public._fundador_open(), public.trial_welcome_claim(uuid),
  public.trial_nurture_due(), public.activation_report(integer)
  from public, anon, authenticated;
grant execute on function public.trial_welcome_claim(uuid), public.trial_nurture_due(), public.activation_report(integer)
  to service_role;
grant execute on function public.activation_report(integer) to authenticated; -- a função confere se é sócio

-- ============================================================================
-- 13. PRODUÇÃO (acompanhamento da fabricação dos pedidos aprovados)
-- ============================================================================
-- Fluxo: Criação (editor) → Revisão/Aprovação (link do cliente) → Preparação → Produção → Finalizado.
-- Só pedido APROVADO entra na produção, e sempre na versão aprovada (a atual). Uma versão nova
-- tira o pedido da produção (add_version limpa a etapa). Cada mudança fica no histórico do pedido.

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_production_stage_check') then
    alter table public.orders add constraint orders_production_stage_check
      check (production_stage is null or production_stage in ('preparacao', 'producao', 'finalizado'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'orders_production_owner_check') then
    alter table public.orders add constraint orders_production_owner_check check (char_length(production_owner) <= 80);
  end if;
end
$$;

-- o histórico do pedido ganha o tipo 'production'
alter table public.order_events drop constraint if exists order_events_type_check;
alter table public.order_events add constraint order_events_type_check check (type in (
  'version_created', 'link_sent', 'link_copied', 'link_opened', 'link_revoked', 'link_renewed',
  'approved', 'changes_requested', 'info_edited', 'cancelled', 'reopened',
  'files_added', 'notification_sent', 'notification_failed', 'production', 'review', 'comment'
));

create index if not exists orders_shop_production on public.orders (shop_id, production_stage) where status = 'approved';

-- Muda a etapa, o prazo e/ou o responsável. p_stage: '' = fila (aprovado, ainda não começou).
-- Devolve o pedido como fica. Não faz nada (nem registra) quando nada mudou.
create or replace function public.set_production(p_order uuid, p_stage text, p_due date, p_owner text, p_note text default '')
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
  v_order public.orders;
  v_stage text := nullif(btrim(coalesce(p_stage, '')), '');
  v_owner text := left(btrim(coalesce(p_owner, '')), 80);
begin
  perform public._require_role(array['owner', 'staff', 'production']); -- papéis: seção 16
  if v_stage is not null and v_stage not in ('preparacao', 'producao', 'finalizado') then
    raise exception 'invalid_stage';
  end if;
  select * into v_order from public.orders where id = p_order and shop_id = v_shop for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_order.status <> 'approved' then
    raise exception 'not_approved';
  end if;
  if v_order.production_stage is not distinct from v_stage
     and v_order.production_due is not distinct from p_due
     and v_order.production_owner = v_owner then
    return jsonb_build_object('id', p_order, 'production_stage', v_stage, 'production_due', p_due,
      'production_owner', v_owner, 'production_updated_at', v_order.production_updated_at, 'changed', false);
  end if;
  update public.orders
     set production_stage = v_stage, production_due = p_due, production_owner = v_owner,
         production_updated_at = now(), updated_at = now()
   where id = p_order;
  insert into public.order_events (order_id, shop_id, version_number, type, actor, actor_user, note, meta)
  values (p_order, v_shop, v_order.current_version, 'production', 'shop', auth.uid(),
    left(coalesce(btrim(p_note), ''), 500),
    jsonb_build_object('stage', coalesce(v_stage, 'fila'), 'from', coalesce(v_order.production_stage, 'fila'),
      'due', p_due, 'owner', v_owner));
  return jsonb_build_object('id', p_order, 'production_stage', v_stage, 'production_due', p_due,
    'production_owner', v_owner, 'production_updated_at', now(), 'changed', true);
end
$$;

revoke execute on function public.set_production(uuid, text, date, text, text) from public, anon;
grant execute on function public.set_production(uuid, text, date, text, text) to authenticated;

-- ============================================================================
-- 14. AI DESIGN STUDIO (reconstrução de artes em camadas, créditos por gráfica)
-- ============================================================================
--
-- Como funciona:
--   * A gráfica envia uma imagem (bucket privado "studio", pasta <gráfica>/<tarefa>/). O servidor
--     (api/studio.js) chama studio_start_job, que confere acesso e RESERVA 1 crédito, e então manda a
--     imagem para a IA (Gemini). Deu certo: studio_finish_job confirma o crédito. Falhou: devolve.
--   * Os créditos são da GRÁFICA (todos da equipe usam o mesmo saldo) e ficam em "lotes":
--       trial   5 créditos, 3 dias, uma vez por gráfica, começa na 1ª ativação do Studio;
--       monthly 15 por ciclo de cobrança dos planos pagos; vencem no fim do ciclo;
--       topup   recargas pagas (R$ 30 = 5, R$ 60 = 10), saldo separado, validade de 12 meses;
--       promo   créditos dados pelos sócios (com justificativa).
--     O gasto sai sempre do lote que vence primeiro. Nenhum lote fica negativo.
--   * Toda movimentação vai para studio_credit_moves, que nunca é alterada nem apagada.
--   * Os números (créditos, preços, limites, orçamento) ficam em studio_config e só os sócios
--     mudam (studio_admin_config), sempre com registro em studio_audit.
--   * Enquanto o Studio não estiver pronto para todos, só vê quem está liberado:
--     studio_config.open_to_all = false e a gráfica em studio_beta (ou com um sócio na equipe).

create table if not exists public.studio_config (
  id integer primary key default 1 check (id = 1),
  open_to_all boolean not null default false,
  trial_days integer not null default 3 check (trial_days between 0 and 60),
  trial_credits integer not null default 5 check (trial_credits between 0 and 100),
  monthly_credits integer not null default 15 check (monthly_credits between 0 and 1000),
  monthly_excluded_plans text[] not null default array['gratis', 'cortesia'],
  topup_months integer not null default 12 check (topup_months between 1 and 60),
  packs jsonb not null default '[{"id":"basico","name":"Pacote básico","credits":5,"price":30},{"id":"duplo","name":"Pacote duplo","credits":10,"price":60}]'::jsonb
    check (jsonb_typeof(packs) = 'array'),
  max_running_per_shop integer not null default 2 check (max_running_per_shop between 1 and 20),
  max_jobs_per_shop_day integer not null default 30 check (max_jobs_per_shop_day between 1 and 1000),
  daily_budget_usd numeric(10, 2) not null default 10 check (daily_budget_usd >= 0),
  est_cost_usd numeric(10, 4) not null default 0.12 check (est_cost_usd >= 0),
  high_cost_usd numeric(10, 4) not null default 0.40 check (high_cost_usd >= 0),
  max_attempts integer not null default 3 check (max_attempts between 1 and 5),
  updated_at timestamptz not null default now()
);
insert into public.studio_config (id) values (1) on conflict (id) do nothing;

-- Gráficas liberadas antes do lançamento.
create table if not exists public.studio_beta (
  shop_id uuid primary key references public.shops (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Situação do Studio em cada gráfica (o teste nunca reinicia: a linha não é apagada pela equipe).
create table if not exists public.studio_accounts (
  shop_id uuid primary key references public.shops (id) on delete cascade,
  trial_started_at timestamptz,
  trial_ends_at timestamptz,
  suspended_at timestamptz,
  suspended_reason text,
  created_at timestamptz not null default now()
);

-- Lotes de crédito. remaining nunca fica negativo; source_ref impede lote duplicado
-- (ex.: o mesmo pagamento avisado duas vezes, o mesmo ciclo mensal).
create table if not exists public.studio_credit_lots (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  kind text not null check (kind in ('trial', 'monthly', 'topup', 'promo')),
  amount integer not null check (amount > 0),
  remaining integer not null check (remaining >= 0),
  expires_at timestamptz,
  source_ref text not null,
  note text,
  created_at timestamptz not null default now(),
  unique (shop_id, source_ref),
  check (remaining <= amount)
);
create index if not exists studio_lots_shop on public.studio_credit_lots (shop_id, expires_at);

-- Reconstruções (fila). Uma tarefa = uma reconstrução completa = 1 crédito.
create table if not exists public.studio_jobs (
  id uuid primary key,
  shop_id uuid not null references public.shops (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  mode text not null default 'art' check (mode in ('art', 'photo')),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  stage text not null default 'recebendo',
  name text not null default 'Arte' check (char_length(name) <= 80),
  input_path text not null check (input_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[a-z0-9._-]{1,60}$'),
  input_mime text not null check (input_mime in ('image/png', 'image/jpeg', 'image/webp')),
  input_w integer not null check (input_w between 64 and 8192),
  input_h integer not null check (input_h between 64 and 8192),
  input_bytes integer not null check (input_bytes between 1 and 20971520),
  attempts integer not null default 0,
  lease_until timestamptz,
  provider text,
  model text,
  svg_path text,
  preview_path text,
  warnings jsonb not null default '[]'::jsonb,
  confidence text check (confidence is null or confidence in ('alta', 'media', 'baixa')),
  document jsonb,
  document_rev integer not null default 0,
  error text,
  lot_id uuid references public.studio_credit_lots (id) on delete set null,
  credit_state text not null default 'reserved' check (credit_state in ('reserved', 'charged', 'refunded')),
  cost_usd numeric(10, 4) not null default 0,
  usage jsonb not null default '{}'::jsonb,
  duration_ms integer,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists studio_jobs_shop on public.studio_jobs (shop_id, created_at desc);
create index if not exists studio_jobs_open on public.studio_jobs (status) where status in ('queued', 'running');

-- Histórico imutável de créditos.
create table if not exists public.studio_credit_moves (
  id bigint generated always as identity primary key,
  shop_id uuid not null references public.shops (id) on delete cascade,
  lot_id uuid references public.studio_credit_lots (id) on delete set null,
  job_id uuid references public.studio_jobs (id) on delete set null,
  kind text not null check (kind in ('grant', 'reserve', 'charge', 'refund', 'adjust')),
  amount integer not null,
  user_id uuid,
  actor text,
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists studio_moves_shop on public.studio_credit_moves (shop_id, created_at desc);

-- Recargas compradas (Asaas). asaas_payment é único: o mesmo pagamento nunca vira crédito duas vezes.
create table if not exists public.studio_topups (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  pack text not null,
  credits integer not null check (credits > 0),
  price numeric(10, 2) not null check (price > 0),
  status text not null default 'pending' check (status in ('pending', 'paid', 'canceled')),
  asaas_customer text,
  asaas_payment text unique,
  invoice_url text,
  lot_id uuid references public.studio_credit_lots (id) on delete set null,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists studio_topups_shop on public.studio_topups (shop_id, created_at desc);

-- Registro das ações dos sócios (corrigir saldo, suspender, mudar preços e limites).
create table if not exists public.studio_audit (
  id bigint generated always as identity primary key,
  admin_email text not null,
  action text not null,
  shop_id uuid,
  detail jsonb not null default '{}'::jsonb,
  reason text,
  created_at timestamptz not null default now()
);

-- Histórico de créditos e auditoria não mudam nunca.
create or replace function public._studio_append_only()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'append_only';
end
$$;
drop trigger if exists studio_moves_append_only on public.studio_credit_moves;
create trigger studio_moves_append_only before update or delete on public.studio_credit_moves
for each row execute function public._studio_append_only();
drop trigger if exists studio_audit_append_only on public.studio_audit;
create trigger studio_audit_append_only before update or delete on public.studio_audit
for each row execute function public._studio_append_only();

alter table public.studio_config enable row level security;
alter table public.studio_beta enable row level security;
alter table public.studio_accounts enable row level security;
alter table public.studio_credit_lots enable row level security;
alter table public.studio_jobs enable row level security;
alter table public.studio_credit_moves enable row level security;
alter table public.studio_topups enable row level security;
alter table public.studio_audit enable row level security;
revoke all on public.studio_config, public.studio_beta, public.studio_accounts, public.studio_credit_lots,
  public.studio_jobs, public.studio_credit_moves, public.studio_topups, public.studio_audit
  from anon, authenticated;

-- ---------- Funções internas ----------

-- O Studio está liberado para esta gráfica?
create or replace function public._studio_allowed(p_shop uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((select open_to_all from public.studio_config where id = 1), false)
    or exists (select 1 from public.studio_beta where shop_id = p_shop)
    or exists (
      select 1 from public.shop_members m
      join public._crm_admin_users() a(id) on a.id = m.user_id
      where m.shop_id = p_shop
    )
$$;

-- Garante a franquia do ciclo atual (planos pagos). Idempotente: um lote por ciclo.
-- O ciclo é mensal mesmo no plano anual (fatias de 1 mês até o fim do período pago).
create or replace function public._studio_refresh(p_shop uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop public.shops;
  v_cfg public.studio_config;
  v_end timestamptz;
begin
  select * into v_cfg from public.studio_config where id = 1;
  select * into v_shop from public.shops where id = p_shop;
  if v_shop.id is null or v_cfg.monthly_credits <= 0 then
    return;
  end if;
  if v_shop.status not in ('active', 'past_due') or v_shop.plan = any (v_cfg.monthly_excluded_plans)
     or v_shop.current_period_end is null or v_shop.current_period_end <= now()
     or public._shop_access_level(p_shop) <> 'full' then
    return;
  end if;
  v_end := v_shop.current_period_end;
  while v_end - interval '1 month' > now() loop
    v_end := v_end - interval '1 month';
  end loop;
  insert into public.studio_credit_lots (shop_id, kind, amount, remaining, expires_at, source_ref, note)
  values (p_shop, 'monthly', v_cfg.monthly_credits, v_cfg.monthly_credits, v_end,
          'monthly:' || to_char(v_end at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI'), 'Franquia do ciclo')
  on conflict (shop_id, source_ref) do nothing;
  if found then
    insert into public.studio_credit_moves (shop_id, lot_id, kind, amount, actor, reason)
    select p_shop, l.id, 'grant', l.amount, 'sistema', 'Franquia mensal'
    from public.studio_credit_lots l
    where l.shop_id = p_shop and l.source_ref = 'monthly:' || to_char(v_end at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI');
  end if;
end
$$;

-- Saldo por tipo (só lotes válidos).
create or replace function public._studio_balance(p_shop uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'total', coalesce(sum(remaining), 0),
    'trial', coalesce(sum(remaining) filter (where kind = 'trial'), 0),
    'monthly', coalesce(sum(remaining) filter (where kind = 'monthly'), 0),
    'topup', coalesce(sum(remaining) filter (where kind = 'topup'), 0),
    'promo', coalesce(sum(remaining) filter (where kind = 'promo'), 0),
    'monthly_expires_at', min(expires_at) filter (where kind = 'monthly' and remaining > 0),
    'trial_expires_at', min(expires_at) filter (where kind = 'trial'),
    'topup_next_expiry', min(expires_at) filter (where kind = 'topup' and remaining > 0)
  )
  from public.studio_credit_lots
  where shop_id = p_shop and remaining > 0 and (expires_at is null or expires_at > now())
$$;

-- Gráfica do usuário (chamado pelo servidor com o id do usuário já conferido no Auth).
create or replace function public._studio_member(p_user uuid)
returns public.shop_members
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select * from public.shop_members where user_id = p_user
$$;

-- Devolve o crédito reservado de uma tarefa (uma vez só).
create or replace function public._studio_refund(p_job uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job public.studio_jobs;
begin
  select * into v_job from public.studio_jobs where id = p_job for update;
  if v_job.id is null or v_job.credit_state <> 'reserved' then
    return;
  end if;
  if v_job.lot_id is not null then
    update public.studio_credit_lots set remaining = least(amount, remaining + 1) where id = v_job.lot_id;
  end if;
  update public.studio_jobs set credit_state = 'refunded', updated_at = now() where id = p_job;
  insert into public.studio_credit_moves (shop_id, lot_id, job_id, kind, amount, user_id, actor, reason)
  values (v_job.shop_id, v_job.lot_id, p_job, 'refund', 1, v_job.user_id, 'sistema', p_reason);
end
$$;

-- Resumo de uma tarefa para a tela (sem caminhos internos de outras gráficas, só os desta).
create or replace function public._studio_job_json(j public.studio_jobs, p_full boolean)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', j.id, 'name', j.name, 'mode', j.mode, 'status', j.status, 'stage', j.stage,
    'input_path', j.input_path, 'input_w', j.input_w, 'input_h', j.input_h,
    'svg_path', j.svg_path, 'preview_path', j.preview_path, 'warnings', j.warnings,
    'confidence', j.confidence, 'error', j.error, 'credit_state', j.credit_state,
    'attempts', j.attempts, 'lease_until', j.lease_until, 'document_rev', j.document_rev,
    'has_document', j.document is not null,
    'created_at', j.created_at, 'started_at', j.started_at, 'finished_at', j.finished_at,
    'by', (select u.email from auth.users u where u.id = j.user_id)
  ) || case when p_full then jsonb_build_object('document', j.document) else '{}'::jsonb end
$$;

-- ---------- Funções da gráfica (site, com login) ----------

-- O site pergunta se mostra o botão do Studio (sim/não para a própria gráfica).
create or replace function public.studio_allowed()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.my_shop() is not null and public._studio_allowed(public.my_shop())
$$;

-- Tela inicial do Studio: liberado?, saldo, teste, recargas, últimas reconstruções.
create or replace function public.studio_overview()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_shop();
  v_cfg public.studio_config;
  v_acc public.studio_accounts;
  v_allowed boolean := public._studio_allowed(v_shop);
begin
  if not v_allowed then
    return jsonb_build_object('allowed', false);
  end if;
  perform public._studio_refresh(v_shop);
  select * into v_cfg from public.studio_config where id = 1;
  select * into v_acc from public.studio_accounts where shop_id = v_shop;
  return jsonb_build_object(
    'allowed', true,
    'role', public.my_role(),
    'balance', public._studio_balance(v_shop),
    'suspended', v_acc.suspended_at is not null,
    'trial', jsonb_build_object(
      'available', v_acc.trial_started_at is null and v_cfg.trial_credits > 0,
      'started_at', v_acc.trial_started_at, 'ends_at', v_acc.trial_ends_at,
      'active', v_acc.trial_ends_at > now() and exists (
        select 1 from public.studio_credit_lots where shop_id = v_shop and kind = 'trial' and remaining > 0),
      'days', v_cfg.trial_days, 'credits', v_cfg.trial_credits),
    'monthly', jsonb_build_object(
      'credits', v_cfg.monthly_credits,
      'eligible', (select s.plan <> all (v_cfg.monthly_excluded_plans) and s.status in ('active', 'past_due')
                   from public.shops s where s.id = v_shop),
      'renews_at', (select max(expires_at) from public.studio_credit_lots
                    where shop_id = v_shop and kind = 'monthly' and expires_at > now())),
    'packs', v_cfg.packs,
    'topup_months', v_cfg.topup_months,
    'running', (select count(*) from public.studio_jobs where shop_id = v_shop and status in ('queued', 'running')),
    'jobs', coalesce((
      select jsonb_agg(public._studio_job_json(j, false) order by j.created_at desc)
      from (select * from public.studio_jobs where shop_id = v_shop order by created_at desc limit 30) j
    ), '[]'::jsonb)
  );
end
$$;

-- Ativa o teste do Studio (uma vez por gráfica, para sempre).
create or replace function public.studio_start_trial()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
  v_cfg public.studio_config;
  v_acc public.studio_accounts;
  v_lot uuid;
begin
  if not public._studio_allowed(v_shop) then
    raise exception 'studio_unavailable';
  end if;
  select * into v_cfg from public.studio_config where id = 1;
  insert into public.studio_accounts (shop_id) values (v_shop) on conflict (shop_id) do nothing;
  select * into v_acc from public.studio_accounts where shop_id = v_shop for update;
  if v_acc.trial_started_at is not null then
    raise exception 'trial_used';
  end if;
  if v_cfg.trial_credits <= 0 then
    raise exception 'trial_unavailable';
  end if;
  update public.studio_accounts
  set trial_started_at = now(), trial_ends_at = now() + make_interval(days => v_cfg.trial_days)
  where shop_id = v_shop;
  insert into public.studio_credit_lots (shop_id, kind, amount, remaining, expires_at, source_ref, note)
  values (v_shop, 'trial', v_cfg.trial_credits, v_cfg.trial_credits, now() + make_interval(days => v_cfg.trial_days),
          'trial', 'Teste grátis do Studio')
  returning id into v_lot;
  insert into public.studio_credit_moves (shop_id, lot_id, kind, amount, user_id, actor, reason)
  values (v_shop, v_lot, 'grant', v_cfg.trial_credits, auth.uid(), 'sistema', 'Teste grátis');
  return public.studio_overview();
end
$$;

-- Uma reconstrução, com o documento de camadas.
create or replace function public.studio_job(p_job uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_shop();
  v_job public.studio_jobs;
begin
  select * into v_job from public.studio_jobs where id = p_job and shop_id = v_shop;
  if v_job.id is null then
    raise exception 'not_found';
  end if;
  return public._studio_job_json(v_job, true);
end
$$;

-- Salva as camadas editadas. p_rev = revisão que a tela abriu (evita sobrescrever outra aba).
create or replace function public.studio_save_document(p_job uuid, p_document jsonb, p_rev integer)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
  v_job public.studio_jobs;
begin
  if p_document is null or jsonb_typeof(p_document) <> 'object' or jsonb_typeof(p_document -> 'layers') <> 'array' then
    raise exception 'invalid_document';
  end if;
  if octet_length(p_document::text) > 4000000 or jsonb_array_length(p_document -> 'layers') > 400 then
    raise exception 'document_too_large';
  end if;
  select * into v_job from public.studio_jobs where id = p_job and shop_id = v_shop for update;
  if v_job.id is null then
    raise exception 'not_found';
  end if;
  if v_job.status <> 'done' then
    raise exception 'not_ready';
  end if;
  if coalesce(p_rev, -1) <> v_job.document_rev then
    raise exception 'stale_document';
  end if;
  update public.studio_jobs
  set document = p_document, document_rev = document_rev + 1, updated_at = now()
  where id = p_job;
  return v_job.document_rev + 1;
end
$$;

-- Consumo e compras (para a dona): créditos por pessoa, movimentações e recargas.
create or replace function public.studio_usage()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_shop();
begin
  if public.my_role() <> 'owner' then
    raise exception 'not_owner';
  end if;
  return jsonb_build_object(
    'by_user', coalesce((
      select jsonb_agg(jsonb_build_object('email', coalesce(u.email, 'conta removida'), 'used', x.used, 'last', x.last))
      from (select user_id, count(*) filter (where credit_state = 'charged') as used, max(created_at) as last
            from public.studio_jobs where shop_id = v_shop group by user_id) x
      left join auth.users u on u.id = x.user_id
    ), '[]'::jsonb),
    'moves', coalesce((
      select jsonb_agg(jsonb_build_object('at', m.created_at, 'kind', m.kind, 'amount', m.amount, 'reason', m.reason,
               'lot', l.kind, 'job', m.job_id) order by m.id desc)
      from (select * from public.studio_credit_moves where shop_id = v_shop order by id desc limit 100) m
      left join public.studio_credit_lots l on l.id = m.lot_id
    ), '[]'::jsonb),
    'topups', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'pack', t.pack, 'credits', t.credits, 'price', t.price,
               'status', t.status, 'invoice_url', t.invoice_url, 'created_at', t.created_at, 'paid_at', t.paid_at)
             order by t.created_at desc)
      from public.studio_topups t where t.shop_id = v_shop
    ), '[]'::jsonb),
    'lots', coalesce((
      select jsonb_agg(jsonb_build_object('kind', kind, 'amount', amount, 'remaining', remaining,
               'expires_at', expires_at, 'created_at', created_at) order by created_at desc)
      from public.studio_credit_lots where shop_id = v_shop
    ), '[]'::jsonb)
  );
end
$$;

-- ---------- Funções do servidor (api/studio.js, chave service_role) ----------

-- Cria a tarefa e reserva 1 crédito. Repetir com o mesmo p_job devolve a mesma tarefa.
create or replace function public.studio_start_job(
  p_user uuid, p_job uuid, p_mode text, p_name text, p_input text, p_mime text,
  p_w integer, p_h integer, p_bytes integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_member public.shop_members := public._studio_member(p_user);
  v_shop uuid := v_member.shop_id;
  v_cfg public.studio_config;
  v_acc public.studio_accounts;
  v_job public.studio_jobs;
  v_lot public.studio_credit_lots;
  v_spent numeric;
begin
  if v_shop is null then
    raise exception 'no_shop';
  end if;
  select * into v_job from public.studio_jobs where id = p_job;
  if v_job.id is not null then
    if v_job.shop_id <> v_shop then
      raise exception 'not_found';
    end if;
    return public._studio_job_json(v_job, false);
  end if;
  if public._shop_access_level(v_shop) <> 'full' then
    raise exception 'read_only';
  end if;
  if not public._studio_allowed(v_shop) then
    raise exception 'studio_unavailable';
  end if;
  if split_part(coalesce(p_input, ''), '/', 1) <> v_shop::text or split_part(p_input, '/', 2) <> p_job::text then
    raise exception 'invalid_input';
  end if;
  select * into v_cfg from public.studio_config where id = 1;
  -- Trava a gráfica: duas reconstruções ao mesmo tempo não gastam o mesmo crédito.
  insert into public.studio_accounts (shop_id) values (v_shop) on conflict (shop_id) do nothing;
  select * into v_acc from public.studio_accounts where shop_id = v_shop for update;
  if v_acc.suspended_at is not null then
    raise exception 'studio_suspended';
  end if;
  if (select count(*) from public.studio_jobs where shop_id = v_shop and status in ('queued', 'running')) >= v_cfg.max_running_per_shop then
    raise exception 'too_many_running';
  end if;
  if (select count(*) from public.studio_jobs where shop_id = v_shop and created_at > now() - interval '1 day') >= v_cfg.max_jobs_per_shop_day then
    raise exception 'daily_limit';
  end if;
  select coalesce(sum(case when status in ('queued', 'running') then v_cfg.est_cost_usd else cost_usd end), 0) into v_spent
  from public.studio_jobs where created_at > now() - interval '1 day';
  if v_spent + v_cfg.est_cost_usd > v_cfg.daily_budget_usd then
    raise exception 'budget_exceeded';
  end if;
  perform public._studio_refresh(v_shop);
  select * into v_lot from public.studio_credit_lots
  where shop_id = v_shop and remaining > 0 and (expires_at is null or expires_at > now())
  order by expires_at nulls last, created_at
  limit 1
  for update;
  if v_lot.id is null then
    raise exception 'no_credits';
  end if;
  update public.studio_credit_lots set remaining = remaining - 1 where id = v_lot.id;
  insert into public.studio_jobs (id, shop_id, user_id, mode, name, input_path, input_mime, input_w, input_h, input_bytes, lot_id)
  values (p_job, v_shop, p_user, case when p_mode = 'photo' then 'photo' else 'art' end,
          coalesce(nullif(left(btrim(coalesce(p_name, '')), 80), ''), 'Arte'),
          p_input, p_mime, p_w, p_h, p_bytes, v_lot.id)
  returning * into v_job;
  insert into public.studio_credit_moves (shop_id, lot_id, job_id, kind, amount, user_id, actor, reason)
  values (v_shop, v_lot.id, p_job, 'reserve', -1, p_user, 'sistema', 'Reconstrução iniciada');
  return public._studio_job_json(v_job, false);
end
$$;

-- Pega a tarefa para processar (com prazo). Devolve null se outra execução está com ela,
-- se já terminou ou se as tentativas acabaram (aí devolve o crédito).
create or replace function public.studio_claim_job(p_job uuid, p_user uuid, p_seconds integer default 300)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job public.studio_jobs;
  v_max integer := (select max_attempts from public.studio_config where id = 1);
begin
  select * into v_job from public.studio_jobs where id = p_job for update;
  if v_job.id is null or (p_user is not null and v_job.shop_id <> (public._studio_member(p_user)).shop_id) then
    raise exception 'not_found';
  end if;
  if v_job.status not in ('queued', 'running') or (v_job.status = 'running' and v_job.lease_until > now()) then
    return null;
  end if;
  if v_job.attempts >= v_max then
    update public.studio_jobs
    set status = 'failed', stage = 'falhou', error = coalesce(error, 'A reconstrução não terminou depois de várias tentativas.'),
        finished_at = now(), updated_at = now(), lease_until = null
    where id = p_job;
    perform public._studio_refund(p_job, 'Falhou depois de várias tentativas');
    return null;
  end if;
  update public.studio_jobs
  set status = 'running', attempts = attempts + 1, lease_until = now() + make_interval(secs => greatest(30, p_seconds)),
      started_at = coalesce(started_at, now()), stage = 'recebendo', error = null, updated_at = now()
  where id = p_job
  returning * into v_job;
  return to_jsonb(v_job) - 'document';
end
$$;

-- Etapa real do processamento (a tela mostra).
create or replace function public.studio_job_stage(p_job uuid, p_stage text)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.studio_jobs set stage = left(p_stage, 40), updated_at = now()
  where id = p_job and status = 'running'
$$;

-- Fim de uma tentativa. Deu certo: confirma o crédito. Erro definitivo (ou tentativas esgotadas):
-- devolve o crédito. Erro passageiro: volta para a fila (sem cobrar de novo).
create or replace function public.studio_finish_job(p_job uuid, p_ok boolean, p_result jsonb, p_error text, p_retry boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job public.studio_jobs;
  v_max integer := (select max_attempts from public.studio_config where id = 1);
  v_res jsonb := coalesce(p_result, '{}'::jsonb);
begin
  select * into v_job from public.studio_jobs where id = p_job for update;
  if v_job.id is null then
    raise exception 'not_found';
  end if;
  if v_job.status in ('done', 'failed') then
    return public._studio_job_json(v_job, false);
  end if;
  update public.studio_jobs
  set cost_usd = cost_usd + coalesce((v_res ->> 'cost_usd')::numeric, 0),
      usage = usage || coalesce(v_res -> 'usage', '{}'::jsonb),
      provider = coalesce(v_res ->> 'provider', provider),
      model = coalesce(v_res ->> 'model', model),
      duration_ms = coalesce(duration_ms, 0) + coalesce((v_res ->> 'duration_ms')::integer, 0),
      updated_at = now()
  where id = p_job;
  if p_ok then
    if coalesce(v_res ->> 'svg_path', '') !~ ('^' || v_job.shop_id::text || '/' || p_job::text || '/') then
      raise exception 'invalid_result';
    end if;
    update public.studio_jobs
    set status = 'done', stage = 'pronto', svg_path = v_res ->> 'svg_path', preview_path = v_res ->> 'preview_path',
        warnings = coalesce(v_res -> 'warnings', '[]'::jsonb),
        confidence = nullif(v_res ->> 'confidence', ''),
        credit_state = case when credit_state = 'reserved' then 'charged' else credit_state end,
        finished_at = now(), lease_until = null, error = null
    where id = p_job
    returning * into v_job;
    if v_job.credit_state = 'charged' then
      insert into public.studio_credit_moves (shop_id, lot_id, job_id, kind, amount, user_id, actor, reason)
      values (v_job.shop_id, v_job.lot_id, p_job, 'charge', 0, v_job.user_id, 'sistema', 'Reconstrução concluída');
    end if;
  elsif p_retry and v_job.attempts < v_max then
    update public.studio_jobs
    set status = 'queued', stage = 'na fila', lease_until = null, error = left(p_error, 300)
    where id = p_job
    returning * into v_job;
  else
    update public.studio_jobs
    set status = 'failed', stage = 'falhou', error = left(coalesce(p_error, 'Falhou.'), 300),
        finished_at = now(), lease_until = null
    where id = p_job;
    perform public._studio_refund(p_job, left(coalesce(p_error, 'Falhou'), 120));
    select * into v_job from public.studio_jobs where id = p_job;
  end if;
  return public._studio_job_json(v_job, false);
end
$$;

-- Tarefas presas (a execução caiu): devolve para a fila ou encerra com devolução do crédito.
-- Chamada pela rotina diária (api/cobranca.js).
create or replace function public.studio_sweep()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select id from public.studio_jobs
    where (status = 'running' and lease_until < now() - interval '2 minutes')
       or (status = 'queued' and updated_at < now() - interval '30 minutes')
  loop
    update public.studio_jobs
    set status = 'failed', stage = 'falhou', error = 'A reconstrução parou no meio. O crédito foi devolvido.',
        finished_at = now(), lease_until = null, updated_at = now()
    where id = r.id;
    perform public._studio_refund(r.id, 'Reconstrução interrompida');
    n := n + 1;
  end loop;
  return n;
end
$$;

-- Recarga: a dona escolhe o pacote. Devolve o que o servidor precisa para cobrar no Asaas.
create or replace function public.studio_topup_create(p_user uuid, p_pack text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_member public.shop_members := public._studio_member(p_user);
  v_pack jsonb;
  v_topup public.studio_topups;
  v_shop public.shops;
begin
  if v_member.shop_id is null then
    raise exception 'no_shop';
  end if;
  if v_member.role <> 'owner' then
    raise exception 'not_owner';
  end if;
  if not public._studio_allowed(v_member.shop_id) then
    raise exception 'studio_unavailable';
  end if;
  if public._shop_access_level(v_member.shop_id) = 'none' then
    raise exception 'subscription_inactive';
  end if;
  select p into v_pack from public.studio_config c, jsonb_array_elements(c.packs) p
  where c.id = 1 and p ->> 'id' = p_pack;
  if v_pack is null then
    raise exception 'invalid_pack';
  end if;
  -- Recarga em aberto há pouco tempo: reaproveita (clique duplo não gera duas cobranças).
  select * into v_topup from public.studio_topups
  where shop_id = v_member.shop_id and pack = p_pack and status = 'pending' and created_at > now() - interval '1 day'
    and asaas_payment is not null
  order by created_at desc limit 1;
  if v_topup.id is null then
    insert into public.studio_topups (shop_id, user_id, pack, credits, price)
    values (v_member.shop_id, p_user, p_pack, (v_pack ->> 'credits')::integer, (v_pack ->> 'price')::numeric)
    returning * into v_topup;
  end if;
  select * into v_shop from public.shops where id = v_member.shop_id;
  return jsonb_build_object('id', v_topup.id, 'credits', v_topup.credits, 'price', v_topup.price,
    'name', v_pack ->> 'name', 'shop_name', v_shop.name, 'customer', v_shop.asaas_customer,
    'payment', v_topup.asaas_payment, 'invoice_url', v_topup.invoice_url,
    'owner_email', (select email from auth.users where id = p_user));
end
$$;

-- Guarda a cobrança criada no Asaas.
create or replace function public.studio_topup_attach(p_topup uuid, p_customer text, p_payment text, p_invoice text)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.studio_topups
  set asaas_customer = p_customer, asaas_payment = p_payment, invoice_url = p_invoice
  where id = p_topup and status = 'pending' and asaas_payment is null
$$;

-- Pagamento da recarga confirmado (webhook). Idempotente: o mesmo pagamento libera uma vez só,
-- e só se o valor pago cobre o preço.
create or replace function public.studio_topup_paid(p_topup uuid, p_payment text, p_value numeric)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_topup public.studio_topups;
  v_lot uuid;
  v_months integer := (select topup_months from public.studio_config where id = 1);
begin
  select * into v_topup from public.studio_topups where id = p_topup for update;
  if v_topup.id is null then
    return jsonb_build_object('action', 'unknown');
  end if;
  if v_topup.status = 'paid' then
    return jsonb_build_object('action', 'duplicate');
  end if;
  if v_topup.asaas_payment is not null and v_topup.asaas_payment <> p_payment then
    return jsonb_build_object('action', 'mismatch');
  end if;
  if coalesce(p_value, 0) < v_topup.price then
    return jsonb_build_object('action', 'underpaid');
  end if;
  insert into public.studio_credit_lots (shop_id, kind, amount, remaining, expires_at, source_ref, note)
  values (v_topup.shop_id, 'topup', v_topup.credits, v_topup.credits, now() + make_interval(months => v_months),
          'topup:' || v_topup.id, 'Recarga ' || v_topup.pack)
  on conflict (shop_id, source_ref) do nothing
  returning id into v_lot;
  update public.studio_topups
  set status = 'paid', paid_at = now(), asaas_payment = coalesce(asaas_payment, p_payment), lot_id = v_lot
  where id = p_topup;
  if v_lot is not null then
    insert into public.studio_credit_moves (shop_id, lot_id, kind, amount, user_id, actor, reason)
    values (v_topup.shop_id, v_lot, 'grant', v_topup.credits, v_topup.user_id, 'asaas', 'Recarga paga ' || p_payment);
  end if;
  return jsonb_build_object('action', 'credited', 'shop', v_topup.shop_id, 'credits', v_topup.credits,
    'email', (select email from auth.users where id = v_topup.user_id));
end
$$;

-- ---------- Painel dos sócios ----------

create or replace function public.studio_admin_overview()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public._require_admin();
  return jsonb_build_object(
    'config', (select to_jsonb(c) from public.studio_config c where id = 1),
    'today', (select jsonb_build_object(
        'jobs', count(*), 'done', count(*) filter (where status = 'done'),
        'failed', count(*) filter (where status = 'failed'), 'cost_usd', coalesce(sum(cost_usd), 0))
      from public.studio_jobs where created_at > now() - interval '1 day'),
    'month', (select jsonb_build_object(
        'jobs', count(*), 'done', count(*) filter (where status = 'done'),
        'failed', count(*) filter (where status = 'failed'), 'cost_usd', coalesce(sum(cost_usd), 0),
        'avg_seconds', round(avg(duration_ms) filter (where status = 'done') / 1000.0, 1))
      from public.studio_jobs where created_at > now() - interval '30 days'),
    'revenue', (select jsonb_build_object('total', coalesce(sum(price), 0), 'count', count(*),
        'month', coalesce(sum(price) filter (where paid_at > now() - interval '30 days'), 0))
      from public.studio_topups where status = 'paid'),
    'shops', coalesce((
      select jsonb_agg(x order by x ->> 'last_job' desc nulls last) from (
        select jsonb_build_object(
          'id', s.id, 'name', s.name, 'plan', s.plan, 'status', s.status,
          'beta', exists (select 1 from public.studio_beta b where b.shop_id = s.id),
          'allowed', public._studio_allowed(s.id),
          'suspended', a.suspended_at is not null, 'suspended_reason', a.suspended_reason,
          'trial_started_at', a.trial_started_at,
          'balance', public._studio_balance(s.id),
          'jobs', (select count(*) from public.studio_jobs j where j.shop_id = s.id),
          'failed', (select count(*) from public.studio_jobs j where j.shop_id = s.id and j.status = 'failed'),
          'cost_usd', (select coalesce(sum(cost_usd), 0) from public.studio_jobs j where j.shop_id = s.id),
          'paid', (select coalesce(sum(price), 0) from public.studio_topups t where t.shop_id = s.id and t.status = 'paid'),
          'last_job', (select max(created_at) from public.studio_jobs j where j.shop_id = s.id)
        ) as x
        from public.shops s left join public.studio_accounts a on a.shop_id = s.id
      ) q
    ), '[]'::jsonb),
    'recent_jobs', coalesce((
      select jsonb_agg(jsonb_build_object('id', j.id, 'shop', s.name, 'status', j.status, 'stage', j.stage,
               'error', j.error, 'cost_usd', j.cost_usd, 'model', j.model, 'mode', j.mode,
               'seconds', round(coalesce(j.duration_ms, 0) / 1000.0, 1), 'attempts', j.attempts,
               'credit', j.credit_state, 'size', j.input_w || 'x' || j.input_h, 'usage', j.usage,
               'high_cost', j.cost_usd >= (select high_cost_usd from public.studio_config where id = 1),
               'by', (select email from auth.users u where u.id = j.user_id), 'at', j.created_at)
             order by j.created_at desc)
      from (select * from public.studio_jobs order by created_at desc limit 60) j
      join public.shops s on s.id = j.shop_id
    ), '[]'::jsonb),
    'topups', coalesce((
      select jsonb_agg(jsonb_build_object('shop', s.name, 'pack', t.pack, 'credits', t.credits, 'price', t.price,
               'status', t.status, 'at', t.created_at, 'paid_at', t.paid_at) order by t.created_at desc)
      from (select * from public.studio_topups order by created_at desc limit 60) t
      join public.shops s on s.id = t.shop_id
    ), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(jsonb_build_object('at', a.created_at, 'by', a.admin_email, 'action', a.action,
               'shop', s.name, 'detail', a.detail, 'reason', a.reason) order by a.id desc)
      from (select * from public.studio_audit order by id desc limit 60) a
      left join public.shops s on s.id = a.shop_id
    ), '[]'::jsonb)
  );
end
$$;

-- Dar créditos (promo) ou corrigir saldo (negativo tira dos lotes que vencem primeiro). Justificativa obrigatória.
create or replace function public.studio_admin_adjust(p_shop uuid, p_amount integer, p_reason text, p_days integer default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_admin text := public._require_admin();
  v_lot uuid;
  v_left integer;
  r record;
  v_take integer;
begin
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'reason_required';
  end if;
  if p_amount = 0 or abs(p_amount) > 1000 then
    raise exception 'invalid_amount';
  end if;
  if not exists (select 1 from public.shops where id = p_shop) then
    raise exception 'not_found';
  end if;
  insert into public.studio_accounts (shop_id) values (p_shop) on conflict (shop_id) do nothing;
  perform 1 from public.studio_accounts where shop_id = p_shop for update;
  if p_amount > 0 then
    insert into public.studio_credit_lots (shop_id, kind, amount, remaining, expires_at, source_ref, note)
    values (p_shop, 'promo', p_amount, p_amount,
            case when p_days is null then null else now() + make_interval(days => p_days) end,
            'promo:' || gen_random_uuid(), left(p_reason, 200))
    returning id into v_lot;
    insert into public.studio_credit_moves (shop_id, lot_id, kind, amount, actor, reason)
    values (p_shop, v_lot, 'adjust', p_amount, v_admin, left(p_reason, 200));
  else
    v_left := -p_amount;
    if (public._studio_balance(p_shop) ->> 'total')::integer < v_left then
      raise exception 'insufficient_balance';
    end if;
    for r in
      select id, remaining from public.studio_credit_lots
      where shop_id = p_shop and remaining > 0 and (expires_at is null or expires_at > now())
      order by expires_at nulls last, created_at
      for update
    loop
      exit when v_left = 0;
      v_take := least(v_left, r.remaining);
      update public.studio_credit_lots set remaining = remaining - v_take where id = r.id;
      insert into public.studio_credit_moves (shop_id, lot_id, kind, amount, actor, reason)
      values (p_shop, r.id, 'adjust', -v_take, v_admin, left(p_reason, 200));
      v_left := v_left - v_take;
    end loop;
  end if;
  insert into public.studio_audit (admin_email, action, shop_id, detail, reason)
  values (v_admin, 'ajuste_saldo', p_shop, jsonb_build_object('amount', p_amount, 'days', p_days), left(p_reason, 300));
  return public._studio_balance(p_shop);
end
$$;

-- Suspender (abuso) ou liberar o uso do Studio por uma gráfica.
create or replace function public.studio_admin_suspend(p_shop uuid, p_on boolean, p_reason text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_admin text := public._require_admin();
begin
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'reason_required';
  end if;
  insert into public.studio_accounts (shop_id) values (p_shop) on conflict (shop_id) do nothing;
  update public.studio_accounts
  set suspended_at = case when p_on then now() end, suspended_reason = case when p_on then left(p_reason, 200) end
  where shop_id = p_shop;
  insert into public.studio_audit (admin_email, action, shop_id, reason)
  values (v_admin, case when p_on then 'suspender' else 'liberar' end, p_shop, left(p_reason, 300));
end
$$;

-- Liberar o Studio para uma gráfica antes do lançamento.
create or replace function public.studio_admin_beta(p_shop uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_admin text := public._require_admin();
begin
  if p_on then
    insert into public.studio_beta (shop_id) values (p_shop) on conflict do nothing;
  else
    delete from public.studio_beta where shop_id = p_shop;
  end if;
  insert into public.studio_audit (admin_email, action, shop_id)
  values (v_admin, case when p_on then 'beta_liberar' else 'beta_tirar' end, p_shop);
end
$$;

-- Mudar números do Studio (créditos, preços, limites, orçamento). Só os campos enviados mudam.
create or replace function public.studio_admin_config(p_patch jsonb, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_admin text := public._require_admin();
  v_before jsonb;
  v_allowed text[] := array['open_to_all', 'trial_days', 'trial_credits', 'monthly_credits', 'topup_months', 'packs',
    'max_running_per_shop', 'max_jobs_per_shop_day', 'daily_budget_usd', 'est_cost_usd', 'high_cost_usd', 'max_attempts'];
  k text;
  p jsonb;
begin
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'invalid_patch';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'reason_required';
  end if;
  for k in select jsonb_object_keys(p_patch) loop
    if not k = any (v_allowed) then
      raise exception 'invalid_field';
    end if;
  end loop;
  if p_patch ? 'packs' then
    if jsonb_typeof(p_patch -> 'packs') <> 'array' or jsonb_array_length(p_patch -> 'packs') not between 1 and 6 then
      raise exception 'invalid_packs';
    end if;
    for p in select * from jsonb_array_elements(p_patch -> 'packs') loop
      if coalesce(p ->> 'id', '') !~ '^[a-z0-9_-]{2,20}$' or coalesce((p ->> 'credits')::integer, 0) not between 1 and 500
         or coalesce((p ->> 'price')::numeric, 0) not between 1 and 5000 or char_length(coalesce(p ->> 'name', '')) not between 2 and 40 then
        raise exception 'invalid_packs';
      end if;
    end loop;
  end if;
  select to_jsonb(c) into v_before from public.studio_config c where id = 1;
  update public.studio_config c set
    open_to_all = coalesce((p_patch ->> 'open_to_all')::boolean, c.open_to_all),
    trial_days = coalesce((p_patch ->> 'trial_days')::integer, c.trial_days),
    trial_credits = coalesce((p_patch ->> 'trial_credits')::integer, c.trial_credits),
    monthly_credits = coalesce((p_patch ->> 'monthly_credits')::integer, c.monthly_credits),
    topup_months = coalesce((p_patch ->> 'topup_months')::integer, c.topup_months),
    packs = coalesce(p_patch -> 'packs', c.packs),
    max_running_per_shop = coalesce((p_patch ->> 'max_running_per_shop')::integer, c.max_running_per_shop),
    max_jobs_per_shop_day = coalesce((p_patch ->> 'max_jobs_per_shop_day')::integer, c.max_jobs_per_shop_day),
    daily_budget_usd = coalesce((p_patch ->> 'daily_budget_usd')::numeric, c.daily_budget_usd),
    est_cost_usd = coalesce((p_patch ->> 'est_cost_usd')::numeric, c.est_cost_usd),
    high_cost_usd = coalesce((p_patch ->> 'high_cost_usd')::numeric, c.high_cost_usd),
    max_attempts = coalesce((p_patch ->> 'max_attempts')::integer, c.max_attempts),
    updated_at = now()
  where id = 1;
  insert into public.studio_audit (admin_email, action, detail, reason)
  values (v_admin, 'config', jsonb_build_object('before', v_before, 'patch', p_patch), left(p_reason, 300));
  return (select to_jsonb(c) from public.studio_config c where id = 1);
end
$$;

-- ---------- Armazenamento: bucket PRIVADO "studio" (<gráfica>/<tarefa>/arquivo) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('studio', 'studio', false, 20971520, array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'])
on conflict (id) do update
set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Studio: enviar imagem" on storage.objects;
create policy "Studio: enviar imagem"
on storage.objects for insert to authenticated
with check (bucket_id = 'studio' and (storage.foldername(name))[1] = public.my_shop()::text);

drop policy if exists "Studio: ver arquivos da grafica" on storage.objects;
create policy "Studio: ver arquivos da grafica"
on storage.objects for select to authenticated
using (bucket_id = 'studio' and (storage.foldername(name))[1] = public.my_shop()::text);

grant execute on function
  public.studio_allowed(), public.studio_overview(), public.studio_start_trial(), public.studio_job(uuid),
  public.studio_save_document(uuid, jsonb, integer), public.studio_usage(),
  public.studio_admin_overview(), public.studio_admin_adjust(uuid, integer, text, integer),
  public.studio_admin_suspend(uuid, boolean, text), public.studio_admin_beta(uuid, boolean),
  public.studio_admin_config(jsonb, text)
  to authenticated;
grant execute on function
  public.studio_start_job(uuid, uuid, text, text, text, text, integer, integer, integer),
  public.studio_claim_job(uuid, uuid, integer), public.studio_job_stage(uuid, text),
  public.studio_finish_job(uuid, boolean, jsonb, text, boolean), public.studio_sweep(),
  public.studio_topup_create(uuid, text), public.studio_topup_attach(uuid, text, text, text),
  public.studio_topup_paid(uuid, text, numeric)
  to service_role;

-- ============================================================================
-- 15. BIBLIOTECA (logos, patrocinadores, texturas, artes e fontes da gráfica)
-- ============================================================================
--
-- Arquivos reaproveitáveis da gráfica. O site envia o arquivo para biblioteca/<gráfica>/<nome>
-- e depois chama add_library_item, que confere se o arquivo existe na pasta da própria gráfica.
-- Toda a equipe vê, envia e usa; apagar é da dona ou de quem enviou.

create table if not exists public.library_items (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  kind text not null check (kind in ('logo', 'patrocinador', 'textura', 'arte', 'fonte')),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  file text not null check (file ~ '^[a-z0-9._-]{1,100}$'),
  mime text not null default '',
  width integer check (width is null or width between 1 and 20000),
  height integer check (height is null or height between 1 and 20000),
  size_bytes integer check (size_bytes is null or size_bytes >= 0),
  tags text[] not null default '{}',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  used_count integer not null default 0,
  last_used_at timestamptz,
  unique (shop_id, file)
);
create index if not exists library_items_shop on public.library_items (shop_id, kind, created_at desc);

create or replace function public.list_library()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', l.id, 'kind', l.kind, 'name', l.name, 'file', l.shop_id::text || '/' || l.file,
    'mime', l.mime, 'width', l.width, 'height', l.height, 'size', l.size_bytes, 'tags', to_jsonb(l.tags),
    'created_at', l.created_at, 'created_by_email', u.email, 'mine', l.created_by = auth.uid(),
    'used_count', l.used_count, 'last_used_at', l.last_used_at
  ) order by coalesce(l.last_used_at, l.created_at) desc), '[]'::jsonb)
  from public.library_items l
  left join auth.users u on u.id = l.created_by
  where l.shop_id = public.my_shop()
$$;

create or replace function public.add_library_item(
  p_kind text, p_name text, p_file text, p_mime text default '',
  p_width integer default null, p_height integer default null, p_size integer default null,
  p_tags text[] default '{}'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
  v_id uuid;
  v_tags text[];
begin
  perform public._require_role(array['owner', 'staff']); -- papéis: seção 16
  if p_kind is null or p_kind not in ('logo', 'patrocinador', 'textura', 'arte', 'fonte') then
    raise exception 'invalid_kind';
  end if;
  if p_file is null or p_file !~ '^[a-z0-9._-]{1,100}$' or not exists (
    select 1 from storage.objects where bucket_id = 'biblioteca' and name = v_shop::text || '/' || p_file
  ) then
    raise exception 'missing_file';
  end if;
  if (select count(*) from public.library_items where shop_id = v_shop) >= 2000 then
    raise exception 'library_full';
  end if;
  select coalesce(array_agg(distinct left(lower(btrim(t)), 30)), '{}') into v_tags
  from unnest(coalesce(p_tags, '{}')) as t where btrim(t) <> '';
  if cardinality(v_tags) > 12 then
    raise exception 'too_many_tags';
  end if;
  insert into public.library_items (shop_id, kind, name, file, mime, width, height, size_bytes, tags, created_by)
  values (v_shop, p_kind, left(btrim(p_name), 120), p_file, left(coalesce(p_mime, ''), 60),
          p_width, p_height, p_size, v_tags, auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'file', v_shop::text || '/' || p_file);
end
$$;

create or replace function public.update_library_item(p_id uuid, p_name text, p_kind text, p_tags text[])
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
  v_tags text[];
begin
  perform public._require_role(array['owner', 'staff']); -- papéis: seção 16
  if p_kind not in ('logo', 'patrocinador', 'textura', 'arte', 'fonte') then
    raise exception 'invalid_kind';
  end if;
  select coalesce(array_agg(distinct left(lower(btrim(t)), 30)), '{}') into v_tags
  from unnest(coalesce(p_tags, '{}')) as t where btrim(t) <> '';
  if cardinality(v_tags) > 12 then
    raise exception 'too_many_tags';
  end if;
  update public.library_items
  set name = left(btrim(p_name), 120), kind = p_kind, tags = v_tags
  where id = p_id and shop_id = v_shop;
  if not found then
    raise exception 'not_found';
  end if;
end
$$;

-- Conta quando um item é usado no editor (ordena a biblioteca pelos mais usados/recentes).
create or replace function public.use_library_item(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.library_items
  set used_count = used_count + 1, last_used_at = now()
  where id = p_id and shop_id = public._require_shop();
  if not found then
    raise exception 'not_found';
  end if;
end
$$;

-- Apaga o registro; o arquivo sai do armazenamento pelo site (política abaixo).
create or replace function public.delete_library_item(p_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
  v_file text;
begin
  perform public._require_role(array['owner', 'staff']); -- papéis: seção 16
  delete from public.library_items
  where id = p_id and shop_id = v_shop
    and (created_by = auth.uid() or public.my_role() = 'owner')
  returning file into v_file;
  if v_file is null then
    if exists (select 1 from public.library_items where id = p_id and shop_id = v_shop) then
      raise exception 'forbidden';
    end if;
    raise exception 'not_found';
  end if;
  return v_shop::text || '/' || v_file;
end
$$;

-- O arquivo só pode ser apagado depois que o registro saiu (ninguém some com o arquivo de um item ativo).
create or replace function public.library_file_free(p_shop text, p_name text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_shop = public.my_shop()::text and not exists (
    select 1 from public.library_items where shop_id::text = p_shop and shop_id::text || '/' || file = p_name
  )
$$;

grant execute on function
  public.list_library(),
  public.add_library_item(text, text, text, text, integer, integer, integer, text[]),
  public.update_library_item(uuid, text, text, text[]),
  public.use_library_item(uuid),
  public.delete_library_item(uuid),
  public.library_file_free(text, text)
  to authenticated;

-- "biblioteca": público (as imagens entram no 3D e nos links), em <gráfica>/<arquivo> com nome
-- aleatório. Sem SVG (pode carregar código). Fontes para a ferramenta de texto do editor.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('biblioteca', 'biblioteca', true, 15728640, array[
  'image/png', 'image/jpeg', 'image/webp', 'font/woff2', 'font/woff', 'font/ttf', 'font/otf'
])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Aval: enviar para a biblioteca" on storage.objects;
create policy "Aval: enviar para a biblioteca"
on storage.objects for insert to authenticated
with check (bucket_id = 'biblioteca' and (storage.foldername(name))[1] = public.my_shop()::text);

drop policy if exists "Aval: ver a biblioteca" on storage.objects;
create policy "Aval: ver a biblioteca"
on storage.objects for select to authenticated
using (bucket_id = 'biblioteca' and (storage.foldername(name))[1] = public.my_shop()::text);

drop policy if exists "Aval: apagar da biblioteca" on storage.objects;
create policy "Aval: apagar da biblioteca"
on storage.objects for delete to authenticated
using (bucket_id = 'biblioteca' and public.library_file_free((storage.foldername(name))[1], name));

-- ============================================================================
-- 16. PAPÉIS DA EQUIPE E REVISÃO INTERNA
-- ============================================================================
--
-- Papéis (shop_members.role):
--   owner      Administrador: tudo, inclusive equipe, plano e papéis.
--   staff      Designer: cria e envia projetos, versões, links e biblioteca (era o papel "equipe").
--   reviewer   Revisor: vê tudo, comenta e libera (ou devolve) projetos em revisão interna.
--   production Produção: vê tudo, comenta e move os pedidos aprovados na produção.
-- O cliente final não tem conta: ele usa o link do pedido.
--
-- Revisão interna (orders.internal_stage): 'draft' (rascunho) ou 'review' (em revisão).
-- Enquanto houver etapa interna, o link do cliente responde "not_ready".

alter table public.shop_members drop constraint if exists shop_members_role_check;
alter table public.shop_members add constraint shop_members_role_check
  check (role in ('owner', 'staff', 'reviewer', 'production'));

-- Convite já com o papel: vale quando a pessoa entra (join_shop). Vazio = Designer.
alter table public.shop_invites add column if not exists team_role text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'shop_invites_team_role_check') then
    alter table public.shop_invites add constraint shop_invites_team_role_check
      check (team_role is null or team_role in ('staff', 'reviewer', 'production'));
  end if;
end
$$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_internal_stage_check') then
    alter table public.orders add constraint orders_internal_stage_check
      check (internal_stage is null or internal_stage in ('draft', 'review'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'orders_review_note_check') then
    alter table public.orders add constraint orders_review_note_check check (char_length(review_note) <= 1000);
  end if;
end
$$;

-- o histórico do pedido ganha 'review' (mudança de etapa interna) e 'comment' (comentário da equipe)
alter table public.order_events drop constraint if exists order_events_type_check;
alter table public.order_events add constraint order_events_type_check check (type in (
  'version_created', 'link_sent', 'link_copied', 'link_opened', 'link_revoked', 'link_renewed',
  'approved', 'changes_requested', 'info_edited', 'cancelled', 'reopened',
  'files_added', 'notification_sent', 'notification_failed', 'production', 'review', 'comment'
));

-- Interrompe se o papel de quem chama não está na lista.
create or replace function public._require_role(p_roles text[])
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if public.my_role() is null or not (public.my_role() = any (p_roles)) then
    raise exception 'forbidden_role';
  end if;
end
$$;

-- O que a conta logada pode fazer (o site usa para mostrar só os botões que funcionam;
-- o servidor confere de novo em cada função).
create or replace function public.my_permissions()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'role', r.role,
    'edit', r.role in ('owner', 'staff'),
    'review', r.role in ('owner', 'reviewer'),
    'production', r.role in ('owner', 'staff', 'production'),
    'comment', r.role is not null,
    'manage_team', r.role = 'owner'
  )
  from (select public.my_role() as role) r
$$;

-- A dona muda o papel de alguém da equipe (não o próprio: sempre fica um administrador).
create or replace function public.set_member_role(p_user uuid, p_role text)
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
  if p_role is null or p_role not in ('staff', 'reviewer', 'production') then
    raise exception 'invalid_role';
  end if;
  if p_user is null or p_user = auth.uid() then
    raise exception 'cannot_change_self';
  end if;
  update public.shop_members set role = p_role
  where user_id = p_user and shop_id = v_shop and role <> 'owner';
  if not found then
    raise exception 'not_found';
  end if;
end
$$;

-- A dona escolhe o papel de um convite ainda não usado (a pessoa entra já com ele).
create or replace function public.set_invite_role(p_email text, p_role text)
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
  if p_role is null or p_role not in ('staff', 'reviewer', 'production') then
    raise exception 'invalid_role';
  end if;
  update public.shop_invites set team_role = p_role
  where email = lower(btrim(coalesce(p_email, ''))) and shop_id = v_shop and used_at is null and role = 'staff';
  if not found then
    raise exception 'not_found';
  end if;
end
$$;

-- Muda a etapa interna do pedido.
--   p_stage 'draft' | 'review' | '' (liberar ao cliente)
--   Designer/Administrador: põe em rascunho, manda para revisão e libera um rascunho.
--   Revisor/Administrador: libera ou devolve (para rascunho, com observação) o que está em revisão.
create or replace function public.set_internal_stage(p_order uuid, p_stage text, p_note text default '')
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
  v_role text := public.my_role();
  v_order public.orders;
  v_to text := nullif(btrim(coalesce(p_stage, '')), '');
  v_note text := left(btrim(coalesce(p_note, '')), 1000);
begin
  if v_to is not null and v_to not in ('draft', 'review') then
    raise exception 'invalid_stage';
  end if;
  select * into v_order from public.orders where id = p_order and shop_id = v_shop for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_order.status <> 'pending' and v_to is not null then
    -- aprovado, com alteração pedida ou cancelado não volta para a etapa interna
    raise exception 'not_pending';
  end if;
  if v_order.showcase and v_to is distinct from 'draft' then
    -- modelo da vitrine não vai para cliente (nem para revisão de envio): fica em rascunho
    raise exception 'showcase_project';
  end if;
  if v_order.internal_stage is not distinct from v_to then
    return jsonb_build_object('changed', false, 'stage', v_to);
  end if;

  if v_order.internal_stage = 'review' then
    -- só quem revisa decide o que está em revisão
    if v_role not in ('owner', 'reviewer') then
      raise exception 'forbidden_role';
    end if;
    if v_to = 'draft' and v_note = '' then
      raise exception 'note_required';
    end if;
  elsif v_role not in ('owner', 'staff') then
    raise exception 'forbidden_role';
  end if;

  update public.orders
  set internal_stage = v_to,
      review_note = case when v_to = 'draft' and v_order.internal_stage = 'review' then v_note
                         when v_to is null then '' else review_note end,
      updated_at = now()
  where id = p_order;
  insert into public.order_events (order_id, shop_id, version_number, type, actor, actor_user, note, meta)
  values (p_order, v_shop, v_order.current_version, 'review', 'shop', auth.uid(), v_note,
          jsonb_build_object('from', v_order.internal_stage, 'to', v_to));
  return jsonb_build_object('changed', true, 'stage', v_to);
end
$$;

-- Comentário interno da equipe num pedido (o cliente não vê). Qualquer papel comenta.
create or replace function public.add_order_comment(p_order uuid, p_text text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_shop();
  v_order public.orders;
  v_text text := left(btrim(coalesce(p_text, '')), 2000);
begin
  if v_text = '' then
    raise exception 'empty_comment';
  end if;
  if not public._allow('comentar:' || auth.uid()::text, 60, 600) then
    raise exception 'rate_limited';
  end if;
  select * into v_order from public.orders where id = p_order and shop_id = v_shop;
  if not found then
    raise exception 'not_found';
  end if;
  insert into public.order_events (order_id, shop_id, version_number, type, actor, actor_user, note, meta)
  values (p_order, v_shop, v_order.current_version, 'comment', 'shop', auth.uid(), v_text,
          jsonb_build_object('by', (select email from auth.users where id = auth.uid())));
end
$$;

grant execute on function
  public.my_permissions(),
  public.set_member_role(uuid, text),
  public.set_invite_role(text, text),
  public.set_internal_stage(uuid, text, text),
  public.add_order_comment(uuid, text)
  to authenticated;

-- ============================================================================
-- 17. SHOWCASE (vitrine pública de cada gráfica, com os modelos do editor 3D)
-- ============================================================================
--
-- Cada gráfica tem UMA vitrine com endereço próprio (/vitrine/<slug>). Os modelos da vitrine
-- são REFERÊNCIAS a uma versão de um projeto (orders + order_versions): nenhuma arte ou
-- arquivo 3D é copiado. A foto do card é a imagem do mockup que a versão já guarda.
-- Tirar um modelo da vitrine apaga só a referência; o projeto continua salvo.
-- Projeto cancelado ou excluído: o modelo some da vitrine pública sem quebrar a página.
-- O visitante só vê vitrine publicada, de gráfica com acesso ativo, e só os modelos publicados.

create table if not exists public.showcase_settings (
  shop_id uuid primary key references public.shops (id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' and slug !~ '--'),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 600),
  cover text check (cover is null or cover ~ '^[a-z0-9._-]{1,100}$'), -- vitrine/<gráfica>/<arquivo>
  primary_color text not null default '#00d879' check (primary_color ~ '^#[0-9a-f]{6}$'),
  secondary_color text not null default '#0b1210' check (secondary_color ~ '^#[0-9a-f]{6}$'),
  theme text not null default 'escuro' check (theme in ('escuro', 'claro')),
  -- WhatsApp comercial da vitrine: só dígitos, com DDI (ex.: 5585981584808). Nunca o da Aval.
  whatsapp text check (whatsapp is null or whatsapp ~ '^[1-9][0-9]{9,14}$'),
  instagram text not null default '' check (instagram ~ '^[A-Za-z0-9._]{0,30}$'),
  facebook text not null default '' check (facebook ~ '^[A-Za-z0-9.]{0,50}$'),
  site text not null default '' check (site = '' or (site ~ '^https://[^\s<>"'']{4,200}$')),
  city text not null default '' check (char_length(city) <= 80),
  hours text not null default '' check (char_length(hours) <= 120),
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Posição vertical da capa (0 = topo da foto, 100 = base), escolhida pela gráfica ao arrastar.
alter table public.showcase_settings add column if not exists cover_y smallint not null default 50;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'showcase_settings_cover_y_check') then
    alter table public.showcase_settings add constraint showcase_settings_cover_y_check check (cover_y between 0 and 100);
  end if;
end
$$;

create table if not exists public.showcase_categories (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  slug text not null check (slug ~ '^[a-z0-9-]{1,48}$'),
  sort integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (shop_id, slug)
);
create index if not exists showcase_categories_shop on public.showcase_categories (shop_id, sort);

create table if not exists public.showcase_items (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  -- código curto do endereço do modelo: /vitrine/<slug>/<code>
  code text not null unique check (code ~ '^[a-z0-9]{8}$'),
  order_id uuid not null,
  version_number integer not null,
  -- a versão referenciada; se o projeto for excluído, a referência sai junto (o resto da vitrine segue)
  foreign key (order_id, version_number) references public.order_versions (order_id, number) on delete cascade,
  category_id uuid references public.showcase_categories (id) on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 600),
  cover text check (cover is null or cover ~ '^[a-z0-9._-]{1,100}$'), -- capa própria (opcional)
  sort integer not null default 0,
  is_published boolean not null default true,
  published_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, order_id, version_number)
);
create index if not exists showcase_items_shop on public.showcase_items (shop_id, sort);
create index if not exists showcase_items_order on public.showcase_items (order_id, version_number);

-- Eventos da vitrine (estatísticas). Sem IP, sem nome, sem telefone do visitante.
create table if not exists public.showcase_events (
  id bigint generated always as identity primary key,
  shop_id uuid not null references public.shops (id) on delete cascade,
  item_id uuid references public.showcase_items (id) on delete set null,
  type text not null check (type in ('page_view', 'product_view', 'whatsapp_interest', 'whatsapp_order', 'share')),
  meta jsonb not null default '{}'::jsonb check (jsonb_typeof(meta) = 'object'),
  occurred_at timestamptz not null default now()
);
create index if not exists showcase_events_shop on public.showcase_events (shop_id, occurred_at desc);

alter table public.showcase_settings enable row level security;
alter table public.showcase_categories enable row level security;
alter table public.showcase_items enable row level security;
alter table public.showcase_events enable row level security;
revoke all on public.showcase_settings, public.showcase_categories, public.showcase_items, public.showcase_events
  from anon, authenticated;

-- Endereços que não podem virar vitrine (páginas do site e palavras confusas).
create or replace function public._showcase_slug_ok(p_slug text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select p_slug is not null
    and p_slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' and p_slug !~ '--'
    and p_slug <> all (array['admin', 'api', 'app', 'aval', 'avalgroup', 'assets', 'login', 'entrar',
      'assinar', 'teste', 'pagar', 'crm', 'studio', 'vitrine', 'showcase', 'suporte', 'ajuda', 'www',
      'static', 'public', 'novo', 'nova', 'configuracoes', 'conta'])
$$;

-- Texto curto sem quebras e sem caracteres de controle.
create or replace function public._showcase_text(p_text text, p_max integer)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select left(btrim(regexp_replace(regexp_replace(coalesce(p_text, ''), '[[:cntrl:]]+', '', 'g'), '\s+', ' ', 'g')), p_max)
$$;

-- Texto longo: mantém as quebras de linha, tira os outros caracteres de controle.
create or replace function public._showcase_long_text(p_text text, p_max integer)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select left(btrim(regexp_replace(coalesce(p_text, ''), '[\x01-\x09\x0b-\x1f\x7f]+', ' ', 'g')), p_max)
$$;

create or replace function public._showcase_slugify(p_text text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select left(btrim(regexp_replace(lower(translate(coalesce(p_text, ''),
    'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
    'aaaaaeeeeiiiiooooouuuucnaaaaaeeeeiiiiooooouuuucn')), '[^a-z0-9]+', '-', 'g'), '-'), 48)
$$;

-- O modelo pode aparecer para o visitante? (projeto existe, não cancelado, versão existe)
create or replace function public._showcase_item_available(p_item public.showcase_items)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.orders o
    join public.order_versions v on v.order_id = o.id and v.number = p_item.version_number
    where o.id = p_item.order_id and o.shop_id = p_item.shop_id and o.status <> 'cancelled'
  )
$$;

-- Card do modelo (o que a grade mostra). Nada de nome de cliente, notas ou arquivos de impressão.
create or replace function public._showcase_card(p_item public.showcase_items)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'code', p_item.code,
    'title', p_item.title,
    'description', p_item.description,
    'category', p_item.category_id,
    'cover', case when p_item.cover is not null then p_item.shop_id::text || '/' || p_item.cover end,
    'base', p_item.shop_id::text || '/' || p_item.order_id::text,
    'folder', v.folder,
    'preview', v.preview,
    'model', jsonb_build_object('gender', v.design ->> 'gender', 'style', v.design ->> 'style')
  )
  from public.order_versions v
  where v.order_id = p_item.order_id and v.number = p_item.version_number
$$;

/* ------------------------------ painel da gráfica ------------------------------ */

-- Tudo do painel "Minha vitrine": configurações, categorias, modelos e situação de cada um.
create or replace function public.showcase_admin()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_shop();
  v_settings jsonb;
  v_shop_row public.shops;
begin
  select * into v_shop_row from public.shops where id = v_shop;
  select to_jsonb(s) - 'shop_id' into v_settings from public.showcase_settings s where s.shop_id = v_shop;
  return jsonb_build_object(
    'settings', v_settings,
    'shop', jsonb_build_object('name', v_shop_row.name, 'whatsapp', v_shop_row.whatsapp,
      'logo', case when v_shop_row.logo is not null then v_shop::text || '/' || v_shop_row.logo end),
    'suggested_slug', public._showcase_slugify(v_shop_row.name),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug, 'sort', c.sort,
        'is_active', c.is_active,
        'items', (select count(*) from public.showcase_items i where i.category_id = c.id))
        order by c.sort, c.created_at)
      from public.showcase_categories c where c.shop_id = v_shop), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(public._showcase_card(i) || jsonb_build_object(
          'id', i.id, 'order_id', i.order_id, 'version', i.version_number, 'sort', i.sort,
          'is_published', i.is_published, 'published_at', i.published_at, 'updated_at', i.updated_at,
          'project', o.project_name, 'client', o.client_name, 'order_status', o.status,
          'current_version', o.current_version,
          'available', public._showcase_item_available(i))
        order by i.sort, i.created_at)
      from public.showcase_items i
      join public.orders o on o.id = i.order_id
      where i.shop_id = v_shop), '[]'::jsonb)
  );
end
$$;

-- Projetos que podem ir para a vitrine (com as versões), para a tela de publicação.
create or replace function public.showcase_projects()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', o.id, 'project', o.project_name, 'client', o.client_name, 'status', o.status, 'showcase', o.showcase,
    'current_version', o.current_version, 'updated_at', o.updated_at,
    'base', o.shop_id::text || '/' || o.id::text,
    'versions', (select jsonb_agg(jsonb_build_object('number', v.number, 'folder', v.folder,
        'preview', v.preview, 'decision', v.decision, 'created_at', v.created_at,
        'model', jsonb_build_object('gender', v.design ->> 'gender', 'style', v.design ->> 'style'))
        order by v.number desc)
      from public.order_versions v where v.order_id = o.id),
    'in_showcase', (select coalesce(jsonb_agg(i.version_number), '[]'::jsonb)
      from public.showcase_items i where i.order_id = o.id)
  ) order by o.updated_at desc), '[]'::jsonb)
  from public.orders o
  where o.shop_id = public._require_shop() and o.status <> 'cancelled'
$$;

-- O endereço está livre? (true também quando já é desta gráfica)
create or replace function public.showcase_slug_free(p_slug text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public._showcase_slug_ok(lower(btrim(p_slug))) and not exists (
    select 1 from public.showcase_settings
    where slug = lower(btrim(p_slug)) and shop_id <> public._require_shop()
  )
$$;

-- Cria ou altera a vitrine. Campos ausentes no JSON ficam como estão.
create or replace function public.showcase_save(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
  v_cur public.showcase_settings;
  v_new public.showcase_settings;
  v_slug text;
  v_cover text;
begin
  perform public._require_role(array['owner', 'staff']); -- papéis: seção 16
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'invalid_input';
  end if;
  select * into v_cur from public.showcase_settings where shop_id = v_shop for update;

  v_slug := lower(btrim(coalesce(p ->> 'slug', v_cur.slug, '')));
  if not public._showcase_slug_ok(v_slug) then
    raise exception 'invalid_slug';
  end if;
  if exists (select 1 from public.showcase_settings where slug = v_slug and shop_id <> v_shop) then
    raise exception 'slug_taken';
  end if;

  v_cover := case when p ? 'cover' then nullif(p ->> 'cover', '') else v_cur.cover end;
  if v_cover is not null and (v_cover !~ '^[a-z0-9._-]{1,100}$' or not exists (
    select 1 from storage.objects where bucket_id = 'vitrine' and name = v_shop::text || '/' || v_cover
  )) then
    raise exception 'missing_file';
  end if;

  v_new.shop_id := v_shop;
  v_new.slug := v_slug;
  v_new.display_name := public._showcase_text(coalesce(p ->> 'display_name', v_cur.display_name,
    (select name from public.shops where id = v_shop)), 80);
  v_new.description := public._showcase_long_text(coalesce(p ->> 'description', v_cur.description, ''), 600);
  v_new.cover := v_cover;
  v_new.primary_color := lower(coalesce(p ->> 'primary_color', v_cur.primary_color, '#00d879'));
  v_new.secondary_color := lower(coalesce(p ->> 'secondary_color', v_cur.secondary_color, '#0b1210'));
  v_new.theme := coalesce(p ->> 'theme', v_cur.theme, 'escuro');
  v_new.whatsapp := case when p ? 'whatsapp' then nullif(regexp_replace(coalesce(p ->> 'whatsapp', ''), '\D', '', 'g'), '')
    else v_cur.whatsapp end;
  -- Brasil: com DDI 55, celular/fixo tem 12 ou 13 dígitos
  if v_new.whatsapp is not null and v_new.whatsapp like '55%' and char_length(v_new.whatsapp) not in (12, 13) then
    raise exception 'invalid_whatsapp';
  end if;
  -- usuário com ou sem @, com espaços ou o link do perfil: fica só o usuário
  v_new.instagram := regexp_replace(split_part(split_part(split_part(regexp_replace(
    btrim(coalesce(p ->> 'instagram', v_cur.instagram, '')),
    '^(https?://)?(www\.)?instagr(am\.com|\.am)/', '', 'i'), '/', 1), '?', 1), '#', 1), '^@+|\s+', '', 'g');
  v_new.facebook := regexp_replace(split_part(split_part(split_part(regexp_replace(
    btrim(coalesce(p ->> 'facebook', v_cur.facebook, '')),
    '^(https?://)?(www\.|m\.)?(facebook|fb)\.com/', '', 'i'), '/', 1), '?', 1), '#', 1), '^@+|\s+', '', 'g');
  v_new.site := btrim(coalesce(p ->> 'site', v_cur.site, ''));
  -- site digitado sem https:// (ou com http://, ou com "Https://"): completa com https://
  if v_new.site <> '' then
    v_new.site := 'https://' || regexp_replace(v_new.site, '^[a-zA-Z]+://', '');
    if v_new.site !~* '^https://[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]{2,5})?([/?#][^\s<>"'']*)?$' then
      raise exception 'invalid_input';
    end if;
  end if;
  v_new.cover_y := least(greatest(coalesce((p ->> 'cover_y')::numeric, v_cur.cover_y, 50), 0), 100)::smallint;
  v_new.city := public._showcase_text(coalesce(p ->> 'city', v_cur.city, ''), 80);
  v_new.hours := public._showcase_text(coalesce(p ->> 'hours', v_cur.hours, ''), 120);
  v_new.is_published := coalesce((p ->> 'is_published')::boolean, v_cur.is_published, false);
  if v_new.is_published and v_new.whatsapp is null then
    raise exception 'whatsapp_required'; -- sem WhatsApp, os botões da vitrine não teriam destino
  end if;

  insert into public.showcase_settings as s (shop_id, slug, display_name, description, cover, primary_color,
    secondary_color, theme, whatsapp, instagram, facebook, site, city, hours, is_published, cover_y)
  values (v_shop, v_new.slug, v_new.display_name, v_new.description, v_new.cover, v_new.primary_color,
    v_new.secondary_color, v_new.theme, v_new.whatsapp, v_new.instagram, v_new.facebook, v_new.site,
    v_new.city, v_new.hours, v_new.is_published, v_new.cover_y)
  on conflict (shop_id) do update set
    slug = excluded.slug, display_name = excluded.display_name, description = excluded.description,
    cover = excluded.cover, primary_color = excluded.primary_color, secondary_color = excluded.secondary_color,
    theme = excluded.theme, whatsapp = excluded.whatsapp, instagram = excluded.instagram,
    facebook = excluded.facebook, site = excluded.site, city = excluded.city, hours = excluded.hours,
    is_published = excluded.is_published, cover_y = excluded.cover_y, updated_at = now();

  select to_jsonb(s) - 'shop_id' into p from public.showcase_settings s where s.shop_id = v_shop;
  return p;
exception
  when invalid_text_representation then raise exception 'invalid_input';
  when check_violation then raise exception 'invalid_input';
  when unique_violation then raise exception 'slug_taken';
end
$$;

-- Cria (p_id vazio) ou altera uma categoria.
create or replace function public.showcase_save_category(p_id uuid, p_name text, p_active boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
  v_name text := public._showcase_text(p_name, 40);
  v_slug text := public._showcase_slugify(p_name);
  v_id uuid;
begin
  perform public._require_role(array['owner', 'staff']);
  if v_name = '' or v_slug = '' then
    raise exception 'invalid_name';
  end if;
  if exists (select 1 from public.showcase_categories where shop_id = v_shop and slug = v_slug
             and id is distinct from p_id) then
    raise exception 'category_exists';
  end if;
  if p_id is null then
    if (select count(*) from public.showcase_categories where shop_id = v_shop) >= 30 then
      raise exception 'too_many_categories';
    end if;
    insert into public.showcase_categories (shop_id, name, slug, sort, is_active)
    values (v_shop, v_name, v_slug,
      coalesce((select max(sort) + 1 from public.showcase_categories where shop_id = v_shop), 0),
      coalesce(p_active, true))
    returning id into v_id;
  else
    update public.showcase_categories set name = v_name, slug = v_slug, is_active = coalesce(p_active, true)
    where id = p_id and shop_id = v_shop
    returning id into v_id;
    if v_id is null then
      raise exception 'not_found';
    end if;
  end if;
  return jsonb_build_object('id', v_id, 'name', v_name, 'slug', v_slug);
end
$$;

-- Apaga a categoria; os modelos dela continuam na vitrine, sem categoria.
create or replace function public.showcase_delete_category(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
begin
  perform public._require_role(array['owner', 'staff']);
  delete from public.showcase_categories where id = p_id and shop_id = v_shop;
  if not found then
    raise exception 'not_found';
  end if;
end
$$;

-- Publica (p_id vazio) ou altera um modelo da vitrine. Confere que projeto, versão, categoria
-- e capa são desta gráfica. Não copia arquivo nenhum.
create or replace function public.showcase_save_item(
  p_id uuid, p_order uuid, p_version integer, p_title text, p_description text,
  p_category uuid, p_cover text, p_published boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
  v_item public.showcase_items;
  v_title text := public._showcase_text(p_title, 80);
  v_code text;
begin
  perform public._require_role(array['owner', 'staff']);
  if v_title = '' then
    raise exception 'invalid_title';
  end if;
  if not exists (
    select 1 from public.orders o join public.order_versions v on v.order_id = o.id
    where o.id = p_order and o.shop_id = v_shop and v.number = p_version and o.status <> 'cancelled'
  ) then
    raise exception 'project_not_found';
  end if;
  if p_category is not null and not exists (
    select 1 from public.showcase_categories where id = p_category and shop_id = v_shop
  ) then
    raise exception 'category_not_found';
  end if;
  if nullif(p_cover, '') is not null and (p_cover !~ '^[a-z0-9._-]{1,100}$' or not exists (
    select 1 from storage.objects where bucket_id = 'vitrine' and name = v_shop::text || '/' || p_cover
  )) then
    raise exception 'missing_file';
  end if;

  if p_id is null then
    if exists (select 1 from public.showcase_items where shop_id = v_shop and order_id = p_order
               and version_number = p_version) then
      raise exception 'already_in_showcase';
    end if;
    if (select count(*) from public.showcase_items where shop_id = v_shop) >= 500 then
      raise exception 'showcase_full';
    end if;
    loop
      v_code := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
      exit when not exists (select 1 from public.showcase_items where code = v_code);
    end loop;
    insert into public.showcase_items (shop_id, code, order_id, version_number, category_id, title, description,
      cover, sort, is_published, published_at, created_by)
    values (v_shop, v_code, p_order, p_version, p_category, v_title,
      public._showcase_long_text(p_description, 600), nullif(p_cover, ''),
      coalesce((select min(sort) - 1 from public.showcase_items where shop_id = v_shop), 0),
      coalesce(p_published, true), case when coalesce(p_published, true) then now() end, auth.uid())
    returning * into v_item;
  else
    update public.showcase_items set
      order_id = p_order, version_number = p_version, category_id = p_category, title = v_title,
      description = public._showcase_long_text(p_description, 600), cover = nullif(p_cover, ''),
      is_published = coalesce(p_published, is_published),
      published_at = case when coalesce(p_published, is_published) and published_at is null then now() else published_at end,
      updated_at = now()
    where id = p_id and shop_id = v_shop
    returning * into v_item;
    if v_item.id is null then
      raise exception 'not_found';
    end if;
  end if;
  return jsonb_build_object('id', v_item.id, 'code', v_item.code);
exception
  when unique_violation then raise exception 'already_in_showcase';
end
$$;

-- Mostrar ou ocultar temporariamente.
create or replace function public.showcase_set_published(p_id uuid, p_published boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
begin
  perform public._require_role(array['owner', 'staff']);
  update public.showcase_items
  set is_published = coalesce(p_published, false),
      published_at = case when p_published and published_at is null then now() else published_at end,
      updated_at = now()
  where id = p_id and shop_id = v_shop;
  if not found then
    raise exception 'not_found';
  end if;
end
$$;

-- Tira da vitrine. Só a referência sai: o projeto e as versões continuam intactos.
create or replace function public.showcase_remove_item(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
begin
  perform public._require_role(array['owner', 'staff']);
  delete from public.showcase_items where id = p_id and shop_id = v_shop;
  if not found then
    raise exception 'not_found';
  end if;
end
$$;

-- Nova ordem dos modelos (ou das categorias): a lista completa de ids, na ordem desejada.
create or replace function public.showcase_reorder(p_kind text, p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop uuid := public._require_writable_shop();
begin
  perform public._require_role(array['owner', 'staff']);
  if p_kind = 'items' then
    update public.showcase_items i set sort = x.pos, updated_at = now()
    from unnest(p_ids) with ordinality as x(id, pos)
    where i.id = x.id and i.shop_id = v_shop;
  elsif p_kind = 'categories' then
    update public.showcase_categories c set sort = x.pos
    from unnest(p_ids) with ordinality as x(id, pos)
    where c.id = x.id and c.shop_id = v_shop;
  else
    raise exception 'invalid_kind';
  end if;
end
$$;

-- Estatísticas reais da vitrine nos últimos p_days dias (sem números inventados).
create or replace function public.showcase_stats(p_days integer default 30)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with e as (
    select * from public.showcase_events
    where shop_id = public._require_shop()
      and occurred_at > now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365))
  )
  select jsonb_build_object(
    'days', least(greatest(coalesce(p_days, 30), 1), 365),
    'page_views', (select count(*) from e where type = 'page_view'),
    'product_views', (select count(*) from e where type = 'product_view'),
    'whatsapp_interest', (select count(*) from e where type = 'whatsapp_interest'),
    'whatsapp_order', (select count(*) from e where type = 'whatsapp_order'),
    'shares', (select count(*) from e where type = 'share'),
    'top', coalesce((
      select jsonb_agg(t order by t.views desc, t.clicks desc) from (
        select i.code, i.title,
          count(*) filter (where e.type = 'product_view') as views,
          count(*) filter (where e.type in ('whatsapp_interest', 'whatsapp_order')) as clicks
        from e join public.showcase_items i on i.id = e.item_id
        group by i.code, i.title
        order by 3 desc, 4 desc
        limit 10
      ) t), '[]'::jsonb)
  )
$$;

/* ------------------------------ visitante (sem login) ------------------------------ */

-- Vitrine pública: dados da gráfica, categorias com modelos e os cards publicados.
-- A equipe da própria gráfica (logada) vê a vitrine antes de publicar (staff_preview).
create or replace function public.showcase_page(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_set public.showcase_settings;
  v_shop public.shops;
  v_member boolean;
begin
  if not public._showcase_slug_ok(lower(btrim(coalesce(p_slug, '')))) then
    return jsonb_build_object('error', 'not_found');
  end if;
  select * into v_set from public.showcase_settings where slug = lower(btrim(p_slug));
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  select * into v_shop from public.shops where id = v_set.shop_id;
  v_member := auth.uid() is not null and exists (
    select 1 from public.shop_members where user_id = auth.uid() and shop_id = v_set.shop_id
  );
  if not v_member and (not v_set.is_published or public._shop_access_level(v_set.shop_id) = 'none') then
    return jsonb_build_object('error', 'not_published', 'name', v_set.display_name);
  end if;
  return jsonb_build_object(
    'shop', jsonb_build_object(
      'slug', v_set.slug, 'name', v_set.display_name, 'description', v_set.description,
      'logo', case when v_shop.logo is not null then v_shop.id::text || '/' || v_shop.logo end,
      'cover', case when v_set.cover is not null then v_shop.id::text || '/' || v_set.cover end,
      'cover_y', v_set.cover_y,
      'primary_color', v_set.primary_color, 'secondary_color', v_set.secondary_color, 'theme', v_set.theme,
      'whatsapp', v_set.whatsapp, 'instagram', v_set.instagram, 'facebook', v_set.facebook,
      'site', v_set.site, 'city', v_set.city, 'hours', v_set.hours),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug) order by c.sort, c.created_at)
      from public.showcase_categories c
      where c.shop_id = v_set.shop_id and c.is_active and exists (
        select 1 from public.showcase_items i where i.category_id = c.id and i.is_published
          and public._showcase_item_available(i))), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(public._showcase_card(i) order by i.sort, i.created_at)
      from public.showcase_items i
      where i.shop_id = v_set.shop_id and i.is_published and public._showcase_item_available(i)
        and (i.category_id is null or exists (
          select 1 from public.showcase_categories c where c.id = i.category_id and c.is_active))
      ), '[]'::jsonb),
    'published', v_set.is_published,
    'staff_preview', v_member
  );
end
$$;

-- Um modelo da vitrine com o que o 3D precisa (como o link do cliente, sem dados do cliente).
create or replace function public.showcase_model(p_slug text, p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_page jsonb := public.showcase_page(p_slug);
  v_item public.showcase_items;
  v_version public.order_versions;
  v_arts jsonb;
  v_member boolean;
begin
  if v_page ? 'error' then
    return v_page;
  end if;
  v_member := coalesce((v_page ->> 'staff_preview')::boolean, false);
  if p_code is null or p_code !~ '^[a-z0-9]{8}$' then
    return jsonb_build_object('error', 'model_not_found', 'shop', v_page -> 'shop');
  end if;
  select i.* into v_item from public.showcase_items i
  join public.showcase_settings s on s.shop_id = i.shop_id
  where i.code = p_code and s.slug = lower(btrim(p_slug));
  if not found or not public._showcase_item_available(v_item) or (not v_item.is_published and not v_member) then
    return jsonb_build_object('error', 'model_not_found', 'shop', v_page -> 'shop');
  end if;
  select * into v_version from public.order_versions
  where order_id = v_item.order_id and number = v_item.version_number;
  -- só o que o 3D precisa: sem o nome original do arquivo e sem o arquivo de impressão
  select coalesce(jsonb_object_agg(key, value - 'original' - 'name'), '{}'::jsonb)
  into v_arts from jsonb_each(v_version.arts);
  return jsonb_build_object(
    'shop', v_page -> 'shop',
    'categories', v_page -> 'categories',
    'item', public._showcase_card(v_item) || jsonb_build_object(
      'design', v_version.design, 'arts', v_arts, 'is_published', v_item.is_published),
    'staff_preview', v_member
  );
end
$$;

-- Registra um evento da vitrine (visita, modelo aberto, clique no WhatsApp).
-- Não devolve dado nenhum. Visitas da própria gráfica não contam. Limite por conexão.
create or replace function public.showcase_track(p_slug text, p_code text, p_type text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_set public.showcase_settings;
  v_item uuid;
begin
  if p_type is null or p_type not in ('page_view', 'product_view', 'whatsapp_interest', 'whatsapp_order', 'share') then
    return;
  end if;
  if not public._allow('vitrine:' || public._client_ip(), 120, 60) then
    return;
  end if;
  select * into v_set from public.showcase_settings where slug = lower(btrim(coalesce(p_slug, '')));
  if not found or not v_set.is_published then
    return;
  end if;
  if auth.uid() is not null and exists (
    select 1 from public.shop_members where user_id = auth.uid() and shop_id = v_set.shop_id
  ) then
    return;
  end if;
  if p_code is not null then
    select id into v_item from public.showcase_items where code = p_code and shop_id = v_set.shop_id;
  end if;
  if p_type <> 'page_view' and p_type <> 'share' and v_item is null then
    return;
  end if;
  insert into public.showcase_events (shop_id, item_id, type) values (v_set.shop_id, v_item, p_type);
end
$$;

-- Título, descrição e imagem para a prévia do link (WhatsApp, Instagram, Facebook).
-- Usada pela rota /api/vitrine na Vercel. Só devolve o que a própria vitrine pública mostra.
create or replace function public.showcase_meta(p_slug text, p_code text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_set public.showcase_settings;
  v_shop public.shops;
  v_item public.showcase_items;
  v_card jsonb;
begin
  select * into v_set from public.showcase_settings where slug = lower(btrim(coalesce(p_slug, '')));
  if not found or not v_set.is_published or public._shop_access_level(v_set.shop_id) = 'none' then
    return null;
  end if;
  select * into v_shop from public.shops where id = v_set.shop_id;
  if p_code is not null then
    select * into v_item from public.showcase_items
    where code = p_code and shop_id = v_set.shop_id and is_published;
    if found and public._showcase_item_available(v_item) then
      v_card := public._showcase_card(v_item);
    end if;
  end if;
  return jsonb_build_object(
    'name', v_set.display_name, 'description', v_set.description,
    'logo', case when v_shop.logo is not null then v_shop.id::text || '/' || v_shop.logo end,
    'cover', case when v_set.cover is not null then v_shop.id::text || '/' || v_set.cover end,
    'color', v_set.primary_color,
    'first', (select public._showcase_card(i) from public.showcase_items i
      where i.shop_id = v_set.shop_id and i.is_published and public._showcase_item_available(i)
      order by i.sort, i.created_at limit 1),
    'item', v_card
  );
end
$$;

-- O arquivo da vitrine pode ser apagado? Só os da própria gráfica que não estão em uso.
create or replace function public.showcase_file_free(p_shop text, p_name text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_shop = public.my_shop()::text
    and not exists (select 1 from public.showcase_settings
      where shop_id::text = p_shop and shop_id::text || '/' || cover = p_name)
    and not exists (select 1 from public.showcase_items
      where shop_id::text = p_shop and shop_id::text || '/' || cover = p_name)
$$;

-- Modelo novo feito do zero para a vitrine (botão "Criar modelo novo" em Minha vitrine).
-- Usa o mesmo create_order (mesmas checagens, arquivos e versão 1), mas:
--   * não conta no limite de projetos ativos do plano;
--   * fica marcado como da vitrine e em rascunho, sem link de aprovação para cliente.
create or replace function public.showcase_create_project(
  p_id uuid, p_project text, p_notes text, p_folder text, p_design jsonb, p_arts jsonb, p_preview text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
begin
  perform public._require_role(array['owner', 'staff']);
  perform set_config('aval.showcase', '1', true);
  v_result := public.create_order(p_id, p_project, 'Vitrine', '', coalesce(p_notes, ''), p_folder, p_design, p_arts, p_preview);
  perform set_config('aval.showcase', '', true);
  update public.orders set showcase = true, internal_stage = 'draft'
  where id = p_id and shop_id = public.my_shop();
  return v_result;
end
$$;

-- Projetos criados antes pelo botão "Adicionar ao Showcase" (cliente "Vitrine") viram modelos da vitrine.
update public.orders
set showcase = true,
    internal_stage = case when status = 'pending' then 'draft' else internal_stage end
where not showcase and client_name = 'Vitrine' and status in ('pending', 'changes_requested')
  and (internal_notes like 'Projeto criado pelo botão Adicionar ao Showcase.%' or internal_notes like 'Criado a partir de % para a vitrine.');

grant execute on function
  public.showcase_create_project(uuid, text, text, text, jsonb, jsonb, text),
  public.showcase_admin(),
  public.showcase_projects(),
  public.showcase_slug_free(text),
  public.showcase_save(jsonb),
  public.showcase_save_category(uuid, text, boolean),
  public.showcase_delete_category(uuid),
  public.showcase_save_item(uuid, uuid, integer, text, text, uuid, text, boolean),
  public.showcase_set_published(uuid, boolean),
  public.showcase_remove_item(uuid),
  public.showcase_reorder(text, uuid[]),
  public.showcase_stats(integer),
  public.showcase_file_free(text, text)
  to authenticated;

-- Funções do visitante: cada uma confere sozinha o que pode mostrar (vitrine publicada,
-- modelo publicado, projeto ativo) e nunca devolve dado de cliente, nota ou arquivo de impressão.
grant execute on function
  public.showcase_page(text),
  public.showcase_model(text, text),
  public.showcase_track(text, text, text),
  public.showcase_meta(text, text)
  to anon, authenticated;

-- "vitrine": capas da vitrine e dos modelos, em <gráfica>/<arquivo> com nome aleatório.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vitrine', 'vitrine', true, 5242880, array['image/webp', 'image/png', 'image/jpeg'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Aval: enviar para a vitrine" on storage.objects;
create policy "Aval: enviar para a vitrine"
on storage.objects for insert to authenticated
with check (bucket_id = 'vitrine' and (storage.foldername(name))[1] = public.my_shop()::text);

drop policy if exists "Aval: ver arquivos da vitrine" on storage.objects;
create policy "Aval: ver arquivos da vitrine"
on storage.objects for select to authenticated
using (bucket_id = 'vitrine' and (storage.foldername(name))[1] = public.my_shop()::text);

drop policy if exists "Aval: apagar da vitrine" on storage.objects;
create policy "Aval: apagar da vitrine"
on storage.objects for delete to authenticated
using (bucket_id = 'vitrine' and public.showcase_file_free((storage.foldername(name))[1], name));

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
