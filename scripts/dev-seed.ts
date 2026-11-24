// `npm run dev:seed` → servidor de desarrollo en MODO DEMO LOCAL: sin Supabase, sin cuentas,
// con 8 semanas de entrenos y pesos de ejemplo guardados en el navegador (IndexedDB).
import { spawn } from "node:child_process";

const port = process.env.PORT ?? "3000";
console.log(`\n  Modo demo local → http://localhost:${port}\n  (los datos viven solo en este navegador; "Ajustes → Borrar datos de demo" los reinicia)\n`);
const child = spawn("npx", ["next", "dev", "-p", port], {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, NEXT_PUBLIC_DEMO: "1", NEXT_PUBLIC_DEMO_SEED: "1" },
});
child.on("exit", (code) => process.exit(code ?? 0));
