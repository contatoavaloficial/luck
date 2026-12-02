// Ambiente de testes local: o site ligado a uma imitação do Supabase que roda neste
// computador (servidor-local.mjs). Nada vai para a internet e nada fica gravado: ao
// desligar, os pedidos de teste somem.
//
// Uso:  npm run test:local     →  abre em http://localhost:5180
// Contas de teste: veja TEST_USERS e TEST_PASSWORD em servidor-local.mjs.

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { TEST_KEY, TEST_USERS, startLocalSupabase } from "./servidor-local.mjs";

const API_PORT = 54321;
const SITE_PORT = 5180;
const root = fileURLToPath(new URL("../..", import.meta.url));

const api = await startLocalSupabase(API_PORT);
console.log(`Supabase de teste em ${api.url}`);
console.log(`Contas: ${TEST_USERS.map((user) => user.email).join(", ")} (senha em servidor-local.mjs)`);

const vite = spawn(
  process.execPath,
  [fileURLToPath(new URL("../../node_modules/vite/bin/vite.js", import.meta.url)), "--port", String(SITE_PORT), "--strictPort"],
  {
    cwd: root,
    // variáveis já definidas têm prioridade sobre o .env.local (que aponta para o Supabase real)
    env: { ...process.env, VITE_SUPABASE_URL: api.url, VITE_SUPABASE_ANON_KEY: TEST_KEY },
    stdio: "inherit",
  },
);

const stop = () => {
  vite.kill();
  api.server.close();
  process.exit(0);
};
vite.on("exit", stop);
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
