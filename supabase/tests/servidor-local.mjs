// Imitação local do Supabase, para testar o site inteiro sem tocar no projeto de verdade.
//
// Atende só o que o site usa: login por e-mail e senha, chamadas às funções do banco
// (/rest/v1/rpc/...) e envio, leitura, listagem e exclusão de arquivos. As regras são as do supabase/setup.sql
// de verdade, rodando num Postgres em memória: tudo some ao desligar.
//
// As contas abaixo são fictícias e só existem aqui.

import { createServer } from "node:http";
import { createLocalDb, runAs } from "./base-local.mjs";

export const TEST_KEY = "chave-publica-de-teste";
export const TEST_PASSWORD = "luck-teste-local";
// Login por código: aqui o código é sempre este (não manda e-mail de verdade).
export const TEST_CODE = "123456";
// Chave "service_role" de mentira, para rodar as rotas /api contra esta imitação.
export const TEST_SERVICE_KEY = "chave-secreta-de-teste";
export const TEST_USERS = [
  { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", email: "dona@teste.local", shop: "Gráfica Teste" },
  { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", email: "outra@teste.local", shop: "Outra Gráfica" },
  { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", email: "semconvite@teste.local", shop: null },
];

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

const parseJson = (buffer) => {
  try {
    return buffer.length ? JSON.parse(buffer.toString("utf8")) : {};
  } catch {
    return {};
  }
};

export async function startLocalSupabase(port = 54321) {
  const db = await createLocalDb();
  await db.exec("grant usage on schema public, auth to service_role");
  // contas criadas aqui pelo login por código (além das TEST_USERS)
  const users = new Map(TEST_USERS.map((user) => [user.id, user]));
  const files = new Map(); // "<bucket>/<caminho>" -> { body, type }

  for (const user of TEST_USERS) {
    await db.query("insert into auth.users values ($1, $2, now())", [user.id, user.email]);
    if (user.shop) {
      await db.query("insert into public.shop_invites (email, shop_name) values ($1, $2)", [user.email, user.shop]);
    }
  }

  // O banco em memória atende uma consulta por vez: as requisições entram em fila.
  let queue = Promise.resolve();
  const exclusive = (task) => {
    const run = queue.then(task);
    queue = run.catch(() => {});
    return run;
  };

  // Token com o mesmo formato de um JWT (o site lê o e-mail do meio dele), mas sem assinatura de verdade.
  const tokenFor = (user) => `teste.${Buffer.from(JSON.stringify({ sub: user.id, email: user.email })).toString("base64url")}.local`;
  const session = (user) => ({
    access_token: tokenFor(user),
    refresh_token: `renova.${user.id}`,
    token_type: "bearer",
    expires_in: 3600,
    user: { id: user.id, email: user.email },
  });

  /** Quem está chamando: { user } (logado), { user: null } (anônimo) ou { invalid: true }. */
  function caller(req) {
    const bearer = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (req.headers.apikey === TEST_SERVICE_KEY && (!bearer || bearer === TEST_SERVICE_KEY)) return { user: null, service: true };
    if (!bearer || bearer === TEST_KEY) return { user: null };
    const known = [...users.values()].find((user) => bearer === tokenFor(user));
    return known ? { user: known.id } : { invalid: true };
  }

  const headersOf = (req) => ({ "x-forwarded-for": req.headers["x-forwarded-for"] || "127.0.0.1" });

  async function rpc(name, args, req) {
    const who = caller(req);
    if (who.invalid) return [401, { code: "PGRST301", message: "JWT inválido" }];
    const keys = Object.keys(args);
    if (keys.some((key) => !/^[a-z_]+$/.test(key))) return [400, { code: "PGRST100", message: "argumento inválido" }];
    return exclusive(async () => {
      const found = await db.query(
        "select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1",
        [name],
      );
      if (!found.rows.length) {
        return [404, { code: "PGRST202", message: `Could not find the function public.${name} in the schema cache` }];
      }
      const list = keys.map((key, i) => `${key} => $${i + 1}`).join(", ");
      try {
        const sql = `select public.${name}(${list}) as r`;
        const values = keys.map((key) => args[key]);
        let result;
        if (who.service) {
          await db.exec("set role service_role");
          try {
            result = await db.query(sql, values);
          } finally {
            await db.exec("reset role");
          }
        } else {
          result = await runAs(db, who.user, sql, values, headersOf(req));
        }
        const value = result.rows[0]?.r;
        return value === undefined || value === "" ? [204, null] : [200, value];
      } catch (error) {
        const message = error.message || String(error);
        if (/permission denied/.test(message)) return [who.user ? 403 : 401, { code: "42501", message }];
        if (/does not exist/.test(message)) return [404, { code: "PGRST202", message }];
        return [400, { code: error.code || "P0001", message }];
      }
    });
  }

  async function upload(bucket, path, body, req) {
    const who = caller(req);
    const fail = (statusCode, error, message) => [400, { statusCode: String(statusCode), error, message }];
    if (who.invalid) return fail(403, "Unauthorized", "Invalid Compact JWS");
    return exclusive(async () => {
      const found = await db.query("select * from storage.buckets where id = $1", [bucket]);
      const rules = found.rows[0];
      if (!rules) return fail(404, "Bucket not found", "Bucket not found");
      const type = (req.headers["content-type"] || "").split(";")[0].trim();
      if (rules.allowed_mime_types && !rules.allowed_mime_types.includes(type)) {
        return fail(415, "invalid_mime_type", `mime type ${type} is not supported`);
      }
      if (rules.file_size_limit && body.length > Number(rules.file_size_limit)) {
        return fail(413, "Payload too large", "The object exceeded the maximum allowed size");
      }
      try {
        if (who.service) await db.query("insert into storage.objects (bucket_id, name) values ($1, $2) on conflict do nothing", [bucket, path]);
        else await runAs(db, who.user, "insert into storage.objects (bucket_id, name) values ($1, $2)", [bucket, path]);
      } catch (error) {
        if (/row-level security/.test(error.message)) {
          return fail(403, "Unauthorized", "new row violates row-level security policy");
        }
        if (/duplicate key/.test(error.message)) {
          if (req.headers["x-upsert"] !== "true") return fail(409, "Duplicate", "The resource already exists");
        } else {
          return fail(500, "Internal", error.message);
        }
      }
      files.set(`${bucket}/${path}`, { body, type });
      return [200, { Key: `${bucket}/${path}` }];
    });
  }

  /** Lista o conteúdo de uma pasta, como o Supabase: pastas vêm com id vazio, arquivos com id. */
  async function listFiles(bucket, body, req) {
    const who = caller(req);
    if (who.invalid) return [400, { statusCode: "403", error: "Unauthorized", message: "Invalid Compact JWS" }];
    const prefix = String(body.prefix || "").replace(/\/+$/, "");
    return exclusive(async () => {
      const found = await runAs(
        db,
        who.user,
        "select name from storage.objects where bucket_id = $1 and name like $2 order by name",
        [bucket, `${prefix}/%`],
      );
      const entries = new Map();
      for (const { name } of found.rows) {
        const [first, ...deeper] = name.slice(prefix.length + 1).split("/");
        entries.set(
          first,
          deeper.length
            ? { name: first, id: null, metadata: null }
            : { name: first, id: `arquivo-${entries.size}`, metadata: { size: files.get(`${bucket}/${name}`)?.body.length ?? 0 } },
        );
      }
      return [200, [...entries.values()]];
    });
  }

  /** Apaga arquivos pelo caminho completo. Como no Supabase, o que a regra não deixa apagar é só ignorado. */
  async function removeFiles(bucket, body, req) {
    const who = caller(req);
    if (who.invalid) return [400, { statusCode: "403", error: "Unauthorized", message: "Invalid Compact JWS" }];
    const paths = Array.isArray(body.prefixes) ? body.prefixes : [];
    return exclusive(async () => {
      const removed = [];
      for (const name of paths) {
        const out = await runAs(
          db,
          who.user,
          "delete from storage.objects where bucket_id = $1 and name = $2 returning name",
          [bucket, name],
        );
        if (out.rows.length) {
          files.delete(`${bucket}/${name}`);
          removed.push({ name });
        }
      }
      return [200, removed];
    });
  }

  function auth(grant, body) {
    if (grant === "password") {
      const user = TEST_USERS.find((item) => item.email === String(body.email || "").trim().toLowerCase());
      if (!user || body.password !== TEST_PASSWORD) {
        return [400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" }];
      }
      return [200, session(user)];
    }
    if (grant === "refresh_token") {
      const user = [...users.values()].find((item) => body.refresh_token === `renova.${item.id}`);
      if (!user) return [400, { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" }];
      return [200, session(user)];
    }
    return [400, { code: 400, error_code: "unsupported_grant_type", msg: "unsupported grant" }];
  }

  const server = createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      const json = body !== null && body !== undefined && !Buffer.isBuffer(body);
      res.writeHead(status, { ...CORS, ...(json ? { "content-type": "application/json" } : {}), ...headers });
      res.end(json ? JSON.stringify(body) : body ?? undefined);
    };
    if (req.method === "OPTIONS") return send(204, null);
    try {
      const url = new URL(req.url, "http://localhost");
      const path = decodeURIComponent(url.pathname);
      const body = await readBody(req);
      let match;
      if (path === "/auth/v1/token" && req.method === "POST") {
        return send(...auth(url.searchParams.get("grant_type"), parseJson(body)));
      }
      if (path === "/auth/v1/logout") return send(204, null);
      if (path === "/auth/v1/otp" && req.method === "POST") return send(200, {});
      if (path === "/auth/v1/user" && req.method === "GET") {
        const who = caller(req);
        const user = who.user && users.get(who.user);
        return user ? send(200, { id: user.id, email: user.email }) : send(401, { code: 401, msg: "invalid JWT" });
      }
      if (path === "/auth/v1/verify" && req.method === "POST") {
        const { email, token } = parseJson(body);
        const address = String(email || "").trim().toLowerCase();
        if (token !== TEST_CODE || !address) return send(403, { code: 403, error_code: "otp_expired", msg: "Token has expired or is invalid" });
        let user = [...users.values()].find((item) => item.email === address);
        if (!user) {
          user = { id: crypto.randomUUID(), email: address };
          users.set(user.id, user);
          await exclusive(() => db.query("insert into auth.users values ($1, $2, now())", [user.id, address]));
        }
        return send(200, session(user));
      }
      if (path === "/auth/v1/settings") return send(200, { disable_signup: true, external: { email: true } });
      if ((match = path.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/)) && req.method === "POST") {
        return send(...(await rpc(match[1], parseJson(body), req)));
      }
      if ((match = path.match(/^\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/)) && req.method === "GET") {
        const file = files.get(`${match[1]}/${match[2]}`);
        if (!file) return send(400, { statusCode: "404", error: "not_found", message: "Object not found" });
        return send(200, file.body, { "content-type": file.type, "cache-control": "max-age=3600" });
      }
      // Arquivo de bucket privado: com a sessão (só se a regra deixar ver) ou com a chave de serviço.
      if ((match = path.match(/^\/storage\/v1\/object\/(?:authenticated\/)?([^/]+)\/(.+)$/)) && req.method === "GET") {
        const who = caller(req);
        const file = files.get(`${match[1]}/${match[2]}`);
        if (who.invalid || (!who.service && !who.user)) return send(400, { statusCode: "403", error: "Unauthorized", message: "no session" });
        if (!who.service) {
          const seen = await exclusive(() => runAs(db, who.user, "select 1 from storage.objects where bucket_id = $1 and name = $2", [match[1], match[2]]));
          if (!seen.rows.length) return send(400, { statusCode: "404", error: "not_found", message: "Object not found" });
        }
        if (!file) return send(400, { statusCode: "404", error: "not_found", message: "Object not found" });
        return send(200, file.body, { "content-type": file.type });
      }
      if ((match = path.match(/^\/storage\/v1\/object\/list\/([^/]+)$/)) && req.method === "POST") {
        return send(...(await listFiles(match[1], parseJson(body), req)));
      }
      if ((match = path.match(/^\/storage\/v1\/object\/([^/]+)$/)) && req.method === "DELETE") {
        return send(...(await removeFiles(match[1], parseJson(body), req)));
      }
      if ((match = path.match(/^\/storage\/v1\/object\/([^/]+)\/(.+)$/)) && req.method === "POST") {
        return send(...(await upload(match[1], match[2], body, req)));
      }
      return send(404, { message: `rota não imitada: ${req.method} ${path}` });
    } catch (error) {
      return send(500, { message: String(error?.message || error) });
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, resolve);
  });
  return { server, db, files, url: `http://localhost:${port}` };
}
