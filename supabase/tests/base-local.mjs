// Postgres local em memória (PGlite) preparado como o Supabase: os papéis "anon" e
// "authenticated", os esquemas "auth" e "storage" (só o mínimo que as regras usam) e o
// supabase/setup.sql aplicado por cima.
//
// Usado pelos testes do banco (banco.test.mjs) e pelo ambiente de testes local
// (servidor-local.mjs). Não toca no Supabase de verdade.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

// LUCK_SETUP aponta para outra cópia do arquivo (usado para conferir que os testes pegam erros).
const SETUP_FILE = process.env.LUCK_SETUP || fileURLToPath(new URL("../setup.sql", import.meta.url));

const SUPABASE_BASE = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz,
    created_at timestamptz default now(), last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub', '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, unique (bucket_id, name));
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$
    select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant usage on schema auth, storage, public to anon, authenticated;
  grant select, insert, update, delete on storage.objects to anon, authenticated;
  -- o Supabase dá estas permissões por padrão a tudo que é criado em "public";
  -- o setup.sql precisa funcionar apesar delas
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
`;

export async function createLocalDb() {
  const db = new PGlite();
  await db.exec(SUPABASE_BASE);
  const setup = readFileSync(SETUP_FILE, "utf8");
  await db.exec(setup);
  await db.exec(setup); // rodar duas vezes não pode dar erro nem duplicar nada
  return db;
}

/**
 * Executa uma consulta como o Supabase faria: anônimo (user vazio) ou um usuário logado.
 * `headers` imita os cabeçalhos da requisição (o limite de acessos usa o x-forwarded-for).
 */
export async function runAs(db, user, sql, params = [], headers = {}) {
  const role = user ? "authenticated" : "anon";
  await db.exec("reset role");
  await db.query(
    "select set_config('request.jwt.claims', $1, false), set_config('request.headers', $2, false)",
    [user ? JSON.stringify({ sub: user, role, ...(headers["x-session"] ? { session_id: headers["x-session"] } : {}) }) : "", JSON.stringify(headers)],
  );
  await db.exec(`set role ${role}`);
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec("reset role");
  }
}
