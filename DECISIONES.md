# DECISIONES.md

Decisiones tomadas por mi cuenta (elegí siempre la opción más sencilla). Cada una dice el porqué.

## Arquitectura
1. **Offline-first con IndexedDB (Dexie) como fuente de lectura.** La interfaz lee siempre de la base local; un motor de sincronización sube/baja cambios con Supabase. Así "Hoy" y el historial funcionan sin red y el historial nunca depende de una respuesta del servidor (origen del fallo "el lunes aparece vacío").
2. **Una base local por usuario** (`gymlog-<uid>`): dos cuentas en el mismo móvil no se mezclan.
3. **Sincronización**: `updated_at` (lo pone el cliente) decide "gana la última edición" mediante un trigger en Postgres (`a_lww`); `synced_at` (lo pone el servidor con `clock_timestamp()`) es el cursor de descarga, con 5 s de solape. IDs UUID creados en el cliente ⇒ `upsert` idempotente, sin duplicados. El peso corporal y los resúmenes semanales usan ID determinista (usuario+fecha / usuario+semana) para que dos dispositivos converjan en la misma fila.
4. **Borrado lógico en todo** (`deleted_at`). Los clientes ni siquiera tienen permiso `DELETE` sobre sesiones, series, pesos ni rutinas (se comprueba en los tests de RLS).
5. **Copias de nombre** en cada sesión (`nombre_dia_copia`, `color_dia_copia`) y serie (`nombre_ejercicio_copia`): editar o borrar la rutina no cambia el pasado.
6. **Columnas extra respecto al esquema pedido** (necesarias): `updated_at/created_at/deleted_at/synced_at` en todas las tablas sincronizables; `sets.orden_ejercicio` (posición del ejercicio en la sesión; `orden` es el nº de serie); `sessions.color_dia_copia`; `routine_day_exercises.unilateral` (ajuste por ejercicio de la rutina, nulo = según el ejercicio); `profiles.email` y `consentimiento_en`.
7. **Una sola rutina activa por usuario** en la interfaz (el esquema admite varias).
8. **Una sesión por (fecha, día de rutina)**; se crea al guardar la primera serie (no al abrir la pantalla, para no llenar el historial de sesiones vacías). Una sesión que cruza la medianoche se asigna a la fecha de inicio y se puede continuar durante 4 h.
9. **Día sugerido**: si hoy ya hay sesión se retoma; si algún día de la rutina se llama como el día de la semana de hoy ("Miércoles · Pierna"), ese (así no se desincroniza al saltarse entrenos); si no (fin de semana o días sin nombre de día), el siguiente en la rotación tras el último entrenado y aún no hecho esta semana; sin historial, el primero.
10. **Series**: se guardan con cada cambio (retardo 450 ms y al salir de la pantalla), incluso incompletas (repeticiones 0 = "sin completar", excluidas de todos los cálculos). El botón ✓ en una fila vacía copia "la anterior / la última vez" y arranca el descanso.
11. **Unidades**: solo kg. Números y fechas se formatean según el idioma; al escribir se acepta coma y punto.
12. **1RM**: Epley, solo hasta 12 repeticiones. **Doble progresión**: sugiere subir cuando TODAS las series de trabajo (al peso más alto) llegan al tope del rango; salto 0,5 kg (<10), 1 kg (<25), 2,5 kg (resto). **Estancado**: ≥4 sesiones y las 3 últimas no superan el mejor 1RM anterior.
13. **Resumen semanal**: se calcula al abrir la app (no con una Action: los entrenos viven en el dispositivo y el administrador no puede leerlos). Se guarda en `weekly_summaries` solo si cambia. Se guarda en forma estructurada (códigos, no frases) y el texto se genera en el idioma actual. Una semana en curso no se compara con una completa.

## Seguridad
14. **La invitación se valida en la base de datos** (trigger sobre `auth.users`), no solo en la app: la clave anónima es pública y cualquiera podría llamar a la API de Auth directamente. El endpoint `/api/register` añade Zod, límite de peticiones y un mensaje de error claro.
15. **El administrador se crea con `npm run create-admin`** (service_role + `app_metadata.provisioned`, que un usuario normal no puede escribir). El administrador gestiona invitaciones y usuarios pero **ninguna política RLS le da acceso a entrenos ajenos**.
16. **Confirmación de correo desactivada** (registro solo por invitación). Con el SMTP gratuito de Supabase solo se envían correos a miembros del equipo y con tope de 2/hora, así que la verificación por correo y el "olvidé mi contraseña" no serían fiables. Si alguien olvida la contraseña: `npm run create-admin -- --email x` (también restablece contraseñas).
17. **Límite de peticiones en memoria por instancia** (Vercel es serverless): frena abuso casual; Supabase Auth aplica además los suyos. Protege registro, avatar, borrado de cuenta y administración.
18. **CSP con `unsafe-inline`** en scripts: Next necesita scripts en línea para hidratar; el resto (connect, img, frame, form…) está cerrado.
19. **Borrado de cuenta/usuario con service_role en el servidor** (hay que borrar también el archivo de la foto, y la base de datos no puede borrar archivos de Storage). La clave nunca llega al navegador.
20. **Proxy (middleware) solo mira la cookie de sesión**, sin consultar a Supabase en cada navegación: abre rápido y no rompe con mala cobertura. La seguridad real son las políticas RLS.

## PWA / iPhone
21. **Service worker propio** (sin librerías): `/_next/static` cache-first, navegaciones red-primero (4 s) con copia de respaldo, precalentado de las 5 pantallas tras iniciar sesión. Versión en la URL de registro ⇒ cada despliegue renueva la caché.
22. **Idioma resuelto en el cliente** (localStorage → cookie del servidor): las páginas cacheadas siguen en el idioma actual. Persistente en `profiles.idioma` y localStorage.
23. **Temporizador con marca de tiempo de fin** en localStorage (sobrevive a bloqueo y recarga). Sin Vibration API; aviso con sonido y al volver a la pantalla.
24. **Se pide `navigator.storage.persist()`** y se sincroniza 1,2 s después de cada cambio, al ocultar la app y al recuperar conexión, por si iOS vacía IndexedDB.
25. **Lecturas en bloque**: cada petición a IndexedDB cuesta en iOS/WebKit, así que las consultas pesadas leen tablas enteras y calculan en memoria (índice de historial, resumen, sincronización).

## Foto de perfil
26. Recorte cuadrado con zoom/arrastre → 512×512 → WebP calidad 0,8 en el cliente (elimina EXIF); HEIC→JPEG con `heic2any` cargado solo si hace falta. Servidor: tipo real por cabecera RIFF/WEBP, ≤500 KB, un archivo por usuario (`<uid>/avatar.webp`, se reemplaza). El bucket además lo exige (límite 500 KB, solo `image/webp`). La imagen se guarda como blob en IndexedDB para verla sin conexión.

## Herramientas
27. **Tests de RLS con PGlite** (Postgres real compilado a WASM) aplicando las migraciones tal cual, con un pequeño "stub" de `auth`/`storage`: corren en 1 s, sin Docker, local y en CI. `npm run doctor -- --deep` repite las comprobaciones esenciales contra el proyecto real.
28. **Gráficas en SVG propio** (sin librería): accesibles, con el color de acento del día y sin peso extra.
29. **Reglas de lint**: se desactiva `react-hooks/set-state-in-effect` (patrón válido: leer localStorage/IndexedDB al montar). Next 16 usa `proxy.ts` en vez de `middleware.ts`.
30. **Node 24 en CI**, TypeScript ejecutado directamente por Node en los scripts (`node scripts/x.ts`).
31. **Despliegue desde Actions con la CLI de Vercel** (no la integración Git) para que las migraciones y los tests anteceden siempre al despliegue.
32. **Copias de seguridad**: `supabase db dump` de datos (`public` + `auth`), cifrado AES-256 con GPG, artefacto privado del repo 90 días. Los archivos de fotos no van en el volcado (son opcionales y se pueden volver a subir).

## Revisión (diciembre 2026)
33. **CI y copias por el pooler IPv4 de Supabase** (`SUPABASE_DB_URL`): los runners de GitHub no tienen IPv6 y la conexión directa al proyecto dejó de funcionar (fallaron las migraciones y las copias del 7 y 14 de diciembre).
34. **La copia se verifica antes de guardarla** (`scripts/verify-dump.ts`: tablas clave, catálogo no vacío, usuarios = perfiles) y se **descifra de prueba** tras cifrarla. Incluye también el esquema (`schema.sql`).
35. **Despliegue solo desde el CI** (`vercel.json`: integración Git desactivada): la integración desplegaba a producción aunque las migraciones hubieran fallado.
36. **CI sin duplicados**: `push` solo en `main`; el resto de ramas (Dependabot) se prueba por `pull_request`. Caché de los navegadores de Playwright.
37. **is_admin() en un esquema privado** (no expuesto por la API), `search_path` fijo en los triggers e índices para las claves foráneas, según `supabase db advisors`.
38. **Idioma: gana la elección más reciente** (hora guardada al elegir en el dispositivo frente a `profiles.updated_at`). Antes, recargar justo después de cambiarlo podía devolver el idioma anterior.
39. **Resumen semanal**: se genera al abrir la app (4 s después) y se compara sin depender del orden de las claves (jsonb las reordena), para no resubirlo en cada arranque.
40. Las capturas de diseño (`docs/screens`) solo se regeneran con `SCREENS=1` (en el CI, como artefacto).

## Funciones nuevas (diciembre 2026)
41. **Material del ejercicio** (`exercises.equipo`: barra, mancuernas, polea, máquina de discos, máquina, peso corporal, otro), con cambio por rutina (`routine_day_exercises.equipo`, NULL = el del ejercicio). La **calculadora de discos** solo aparece con barra o máquina de discos: en la barra se descuenta su peso; en las máquinas el peso apuntado son solo los discos. Barra y discos disponibles se configuran en Ajustes y se guardan en el dispositivo.
42. **Ejercicios por tiempo** (`exercises.medida = 'tiempo'`): la serie guarda `sets.segundos` y `reps = 1`, así todo lo que entiende "serie hecha = reps > 0" sigue funcionando. No suman volumen ni 1RM; los récords y el estancamiento se miden en segundos. Cronómetro que pita al llegar al objetivo.
43. **Descanso propio por ejercicio** (`descanso_seg`, NULL = el de Ajustes) y **superseries** (`superserie` 1–9, letras A–I): los ejercicios con la misma letra se muestran juntos; completar una serie que no es la última del grupo no lanza el descanso (avisa del siguiente) y la última lanza el mayor descanso del grupo.
44. **RIR opcional** (Ajustes): se guarda en la columna `rpe` que ya existía (RPE = 10 − RIR; "4+" = RPE 6). Desactivado por defecto para no recargar la pantalla.
45. **Varias rutinas**: una sola activa (la que usa Hoy y el resumen). Duplicar crea una copia independiente; borrar es lógico y nunca toca entrenos registrados.
46. **Constancia**: racha de semanas seguidas con al menos tantos entrenos como días tiene la rutina activa (la semana en curso no rompe la racha hasta que termina) y mapa de calor de 26 semanas por nº de series.
47. **Objetivos** (tabla `goals`, RLS por usuario, sin DELETE): por ejercicio (peso máx., 1RM estimado o tiempo) o peso corporal (media de 7 días; se sabe si es bajar o subir por el valor inicial). Se marcan solos al alcanzarse (al guardar una serie o un peso, o al abrir la pestaña).
48. **Aviso de descarga** en el resumen semanal: regla fija, ≥3 ejercicios estancados y al menos un tercio de los entrenados esa semana.
49. **Compartir entreno como imagen**: se dibuja en un `<canvas>` en el propio móvil (nada sale a ningún servidor) y se abre la hoja de compartir; si no se puede, se descarga el PNG.
50. **Semillas del catálogo**: las migraciones de semilla ya aplicadas no se tocan; `npm run gen:exercises` escribe la más reciente (`*_exercises_seed.sql`) y el test compara solo esa. Todas las columnas nuevas admiten NULL para que un cliente con una versión anterior pueda seguir subiendo filas sin ellas.
51. **Foto de perfil**: se acepta cualquier imagen que abra el navegador (y HEIC con `heic2any` si no puede). Se guarda en WebP o, si el navegador no genera WebP, en JPEG; el servidor comprueba la cabecera real de los dos.
52. **Amistades por código**: no hay buscador de usuarios; cada perfil tiene un código de 10 caracteres que se puede cambiar. Máx. 20 intentos por hora para frenar a quien pruebe códigos. Bloquear no se le avisa al otro y le impide volver a pedir amistad.
53. **Los amigos nunca leen tablas**: `friendships`, `reactions` y `routine_shares` no tienen permisos directos; todo pasa por funciones `SECURITY DEFINER` que comprueban la amistad y la privacidad (compartir entrenos / pesos / ranking). Pesos y volumen ocultos por defecto.
54. **`activity`**: resumen de cada entreno (últimos 120 días) que genera la app antes de sincronizar, solo si cambiaron sesiones o series. Se sincroniza como el resto (solo lo propio). El entreno de hoy se publica mientras se hace.
55. **Rutinas enviadas**: copia autocontenida; los ejercicios del catálogo viajan por id y los propios se recrean (o se reutiliza uno tuyo con el mismo nombre). Importar no cambia la rutina activa.
56. **Modo demo**: amigos de ejemplo en memoria para probar la pantalla sin cuenta (y para las pruebas automáticas).
