// npm run create-admin -- --email tu@correo.com --name "Rafa" [--password ...]
// Crea (o promueve) al administrador con la service_role. La contraseña se pide sin eco si no se pasa;
// también puede ir en ADMIN_PASSWORD. Nunca se imprime ni se guarda.
import { createClient } from "@supabase/supabase-js";
import { createInterface } from "node:readline";
import { loadEnv, c } from "./lib/env.ts";

loadEnv();

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function ask(question: string, hidden = false): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      const w = (rl as unknown as { _writeToOutput: (s: string) => void });
      w._writeToOutput = (s: string) => {
        if (s.includes(question)) process.stdout.write(s);
      };
    }
    rl.question(question, (a) => {
      rl.close();
      if (hidden) process.stdout.write("\n");
      resolve(a.trim());
    });
  });
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error(c.fail("Faltan NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (en .env.local o en el entorno)."));
  process.exit(1);
}

const email = (arg("email") ?? (await ask("Correo del administrador: "))).toLowerCase();
const nombre = arg("name") ?? (await ask("Nombre: "));
const password = arg("password") ?? process.env.ADMIN_PASSWORD ?? (await ask("Contraseña (mín. 8 caracteres): ", true));
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
  console.error(c.fail("Correo no válido."));
  process.exit(1);
}
if (password.length < 8) {
  console.error(c.fail("La contraseña debe tener al menos 8 caracteres."));
  process.exit(1);
}

const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

// ¿Ya existe?
let existing: { id: string } | null = null;
for (let page = 1; page < 20 && !existing; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
  if (error) {
    console.error(c.fail(`No se pudo consultar Auth: ${error.message}`));
    process.exit(1);
  }
  existing = data.users.find((u) => u.email?.toLowerCase() === email) ?? null;
  if (data.users.length < 200) break;
}

if (existing) {
  const { error } = await admin.auth.admin.updateUserById(existing.id, {
    password,
    email_confirm: true,
    app_metadata: { provisioned: true, rol: "admin" },
  });
  if (error) throw error;
  const { error: e2 } = await admin.from("profiles").update({ rol: "admin", updated_at: new Date().toISOString() }).eq("id", existing.id);
  if (e2) throw e2;
  console.log(c.ok(`${email} ya existía: ahora es administrador y se actualizó su contraseña.`));
} else {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { nombre, idioma: "es" },
    app_metadata: { provisioned: true, rol: "admin" },
  });
  if (error) {
    console.error(c.fail(`No se pudo crear el usuario: ${error.message}`));
    process.exit(1);
  }
  const { data: prof } = await admin.from("profiles").select("rol").eq("id", data.user.id).single();
  console.log(c.ok(`Administrador creado: ${email} (rol en la base de datos: ${prof?.rol ?? "?"}).`));
}
console.log(c.dim("Entra en la app con ese correo y contraseña → Ajustes → Administración para crear invitaciones."));
