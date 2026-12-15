# Gym Log

PWA multiusuario (móvil primero) para registrar los pesos de cada ejercicio, ver el progreso y editar la rutina. Español/inglés, modo claro/oscuro, funciona sin conexión. **Coste: 0 €** (Supabase Free + Vercel Hobby + GitHub Actions).

- **Stack:** Next.js 16 (App Router) · TypeScript · Tailwind 4 · Supabase (Postgres, Auth, RLS, Storage; región UE) · Dexie (IndexedDB) · next-intl · Zod · Vitest · Playwright (WebKit, iPhone 13 Pro).
- **Decisiones:** [DECISIONES.md](DECISIONES.md) · **Pruebas en el iPhone:** [CHECKLIST-IPHONE.md](CHECKLIST-IPHONE.md) · **Capturas de diseño:** `docs/screens/`.

## La idea clave: el historial nunca se vacía
La rutina es una **plantilla**; cada sesión se guarda con su fecha y **copia** el nombre del día y de cada ejercicio. Editar o borrar la rutina no toca el pasado, las sesiones nunca se sobrescriben y no se borra nada de verdad (borrado lógico; los clientes ni tienen permiso `DELETE`). Hay un test de regresión unitario y otro e2e: *registrar el lunes → abrir el martes → el lunes sigue completo*.

## Probar en local (sin cuenta, sin Supabase)
```powershell
npm install
npm run dev:seed     # modo demo con 8 semanas de datos de ejemplo → http://localhost:3000
```
En modo demo todo vive en el navegador. Sin variables de Supabase la app arranca siempre en modo demo.

## Scripts
| Comando | Qué hace |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm run lint` · `typecheck` | ESLint · TypeScript |
| `npm test` | Unitarios + RLS (1–2 s) |
| `npm run test:e2e` | Playwright en WebKit con perfil iPhone 13 Pro (compila en modo demo) |
| `npm run doctor` | Comprueba variables, base de datos, migraciones, RLS, bucket y despliegue (`-- --deep` prueba RLS en vivo con dos usuarios temporales) |
| `npm run create-admin` | Crea o promueve al administrador (y restablece su contraseña) |
| `npm run dev:seed` | Modo demo local con datos |
| `npm run gen:exercises` | Regenera la migración del catálogo de ejercicios desde `src/lib/domain/catalog.ts` |

## Puesta en marcha en la nube (una vez)
1. **Iniciar sesión** en las tres CLIs: `gh auth login`, `npx supabase login`, `npx vercel login`.
2. **GitHub:** `gh repo create gym-log --private --source . --push`.
3. **Supabase (UE):** `npx supabase projects create gym-log --org-id <ORG> --region eu-west-2 --db-password <PW>` → `npx supabase link --project-ref <REF>` → `npx supabase db push`. En el panel de Auth: desactivar "Confirm email" (o `supabase config push`).
4. **Vercel:** `npx vercel link` y variables de entorno (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` públicas; `SUPABASE_SERVICE_ROLE_KEY` **secreta**, solo servidor).
5. **Secretos de GitHub Actions:** `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_URL` (URL del **pooler** IPv4 con la contraseña: `postgresql://postgres.<REF>:<PW>@aws-1-<región>.pooler.supabase.com:5432/postgres`; los runners de GitHub no tienen IPv6), `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_REF`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `BACKUP_PASSPHRASE`.
   Los despliegues automáticos de la integración Git de Vercel están desactivados (`vercel.json`): solo despliega el CI, **después** de aplicar las migraciones.
6. **Administrador:** `npm run create-admin -- --email tu@correo --name Rafa`, entra en la app → Ajustes → Administración → *Nueva* invitación y compártela.

Nunca se guarda ningún secreto en el repositorio (`.env*` está en `.gitignore`); se usan variables de Vercel y secretos de GitHub.

## CI/CD (`.github/workflows`)
- **ci.yml** — en cada push a `main` y en cada pull request: lint, tipos, unitarios, **tests de RLS** y **e2e (WebKit)**. En `main`, si todo pasa: migraciones (`supabase db push` por el pooler) y despliegue a Vercel.
- **keepalive.yml** — cada 3 días llama a `rpc/keepalive` (SQL real) para evitar la pausa por inactividad de Supabase Free.
- **backup.yml** — cada lunes: volcado de esquema y datos, **verificado** (`scripts/verify-dump.ts`: tablas clave presentes, catálogo no vacío, usuarios = perfiles; el resumen del job muestra las filas por tabla), cifrado con AES-256 y **comprobado descifrándolo** antes de guardarlo como artefacto privado 90 días.
- **dependabot.yml** — actualizaciones semanales de npm y Actions.

### Copias de seguridad: restaurar
1. Descarga el artefacto `gym-log-backup` de la pestaña *Actions* y descífralo:
   ```powershell
   gpg --output backup.tar.gz --decrypt gym-log-backup-AAAA-MM-DD.tar.gz.gpg
   tar -xzf backup.tar.gz     # → dump/schema.sql, dump/public-data.sql y dump/auth-data.sql
   node scripts/verify-dump.ts dump   # filas por tabla
   ```
2. Crea un proyecto Supabase nuevo y aplica el esquema: `npx supabase link --project-ref <NUEVO>` + `npx supabase db push` (las migraciones del repo; `dump/schema.sql` sirve de referencia del esquema exacto de esa fecha).
3. Restaura los datos con `psql "<cadena de conexión del pooler>"`, en este orden y en una sola sesión:
   ```sql
   set session_replication_role = replica;            -- sin triggers (el alta exige invitación)
   delete from public.exercises where owner_id is null; -- el volcado ya trae el catálogo global
   \i dump/auth-data.sql
   \i dump/public-data.sql
   ```
   Antes puedes ensayarlo sin tocar nada: `node scripts/restore-test.ts dump` carga la copia en un Postgres en memoria con las migraciones y comprueba filas y relaciones (el CI lo hace con cada copia).
4. Actualiza las variables en Vercel y los secretos de GitHub. Las fotos de perfil (opcionales) no van en el volcado: cada usuario puede volver a subirla.
5. Verifica con `npm run doctor -- --deep`.

## Seguridad y privacidad
- RLS en todas las tablas, probado con 40 tests; el administrador gestiona invitaciones y usuarios pero **no puede leer entrenos**.
- Registro solo con invitación, validada en la base de datos. Zod en el servidor, límite de peticiones, cabeceras de seguridad (CSP, HSTS, X-Frame-Options…), rutas protegidas.
- Datos en la UE, sin analítica ni cookies de seguimiento, exportación (CSV/JSON con foto) y borrado de cuenta (con foto) desde Ajustes. Política en `/privacy`.

## Estructura
```
src/app          pantallas (today, routine, history, progress, settings, admin, privacy) y /api
src/components   sistema de diseño (ui.tsx), editor de sesión, gráficas, calendario…
src/lib/domain   lógica pura y testeada (1RM, progresión, récords, resumen, fechas, plantillas)
src/lib/data     IndexedDB (Dexie), repositorio, sincronización, resumen semanal
supabase/        migraciones SQL versionadas
tests/           unit · rls (PGlite) · e2e (Playwright)
scripts/         doctor, create-admin, dev-seed, generadores
```
