// Compila la app en modo demo (sin Supabase) y la sirve para Playwright.
import { spawn, spawnSync } from "node:child_process";

const port = process.env.E2E_PORT ?? "3100";
const env = { ...process.env, NEXT_PUBLIC_DEMO: "1", NEXT_DIST_DIR: ".next-e2e" };

if (!process.env.E2E_SKIP_BUILD) {
  const b = spawnSync("npx", ["next", "build"], { stdio: "inherit", shell: true, env });
  if (b.status !== 0) process.exit(b.status ?? 1);
}
const child = spawn("npx", ["next", "start", "-p", port], { stdio: "inherit", shell: true, env });
child.on("exit", (code) => process.exit(code ?? 0));
