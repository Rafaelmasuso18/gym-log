import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";

const MONDAY = new Date("2026-11-23T10:00:00+01:00");
const TUESDAY = new Date("2026-11-24T10:00:00+01:00");

async function startFresh(page: Page, when = MONDAY) {
  await page.clock.setFixedTime(when);
  await page.goto("/today");
  await page.getByRole("button", { name: /Usar la rutina inicial/ }).click();
  await expect(page).toHaveURL(/\/today/);
  await expect(page.getByRole("heading", { name: "Hoy", level: 1 })).toBeVisible();
}

async function logSet(page: Page, exercise: string, serie: number, peso: string, reps: string) {
  const card = page.getByRole("group", { name: exercise });
  await card.getByLabel(`Peso (kg) serie ${serie}`, { exact: true }).fill(peso);
  await card.getByLabel(`Repeticiones serie ${serie}`, { exact: true }).fill(reps);
  await card.getByLabel(`Repeticiones serie ${serie}`, { exact: true }).blur();
}

test.describe("Gym Log (modo demo, iPhone 13 Pro / WebKit)", () => {
  test.beforeEach(async ({ page, context }) => {
    await context.clearCookies();
    await page.addInitScript(() => {
      // Cada test arranca sin datos
      if (!sessionStorage.getItem("__e2e_init")) {
        sessionStorage.setItem("__e2e_init", "1");
        indexedDB.databases?.().then((dbs) => dbs.forEach((d) => d.name && indexedDB.deleteDatabase(d.name)));
        localStorage.clear();
      }
    });
  });

  test("REGRESIÓN CRÍTICA: registrar el lunes, abrir el martes y el lunes sigue completo", async ({ page }) => {
    await startFresh(page, MONDAY);

    // Hoy es lunes → el día sugerido es el primero
    await expect(page.getByText("Lunes · Pecho, hombro, tríceps").first()).toBeVisible();

    await logSet(page, "Press inclinado", 1, "62,5", "8");
    await logSet(page, "Press inclinado", 2, "62,5", "7");
    await logSet(page, "Press inclinado", 3, "60", "8");
    await logSet(page, "Elevaciones laterales en polea", 1, "10", "12");
    await expect(page.getByRole("group", { name: "Press inclinado" }).getByText("3/3")).toBeVisible();
    await page.waitForTimeout(800); // el guardado se confirma con un pequeño retardo

    // ---- Martes: se abre la app otro día
    await page.clock.setFixedTime(TUESDAY);
    await page.reload();
    await expect(page.getByText("Martes · Espalda, bíceps").first()).toBeVisible();
    // El martes está VACÍO para sus series nuevas…
    const jalon = page.getByRole("group", { name: "Jalón con barra" });
    await expect(jalon.getByLabel("Peso (kg) serie 1", { exact: true })).toHaveValue("");
    // …pero muestra "última vez" leído del historial del lunes (laterales se hacen ambos días)
    const lat = page.getByRole("group", { name: "Elevaciones laterales en polea" });
    await expect(lat.getByText(/última vez/).first()).toContainText("10 × 12");

    // ---- El lunes sigue completo en el historial
    await page.goto("/history");
    await page.getByRole("button", { name: /^2026-11-23/ }).click();
    await page.getByRole("link", { name: /Lunes · Pecho/ }).click();
    await expect(page).toHaveURL(/history\/session/);
    const press = page.getByRole("group", { name: "Press inclinado" });
    await expect(press.getByLabel("Peso (kg) serie 1", { exact: true })).toHaveValue("62,5");
    await expect(press.getByLabel("Repeticiones serie 1", { exact: true })).toHaveValue("8");
    await expect(press.getByLabel("Peso (kg) serie 2", { exact: true })).toHaveValue("62,5");
    await expect(press.getByLabel("Repeticiones serie 2", { exact: true })).toHaveValue("7");
    await expect(press.getByLabel("Peso (kg) serie 3", { exact: true })).toHaveValue("60");
    await expect(page.getByRole("group", { name: "Elevaciones laterales en polea" }).getByLabel("Peso (kg) serie 1", { exact: true })).toHaveValue("10");
  });

  test("tras varios días sin entrenar, Hoy sugiere el día de la semana correcto", async ({ page }) => {
    await startFresh(page, MONDAY);
    await logSet(page, "Press inclinado", 1, "60", "8");
    await page.waitForTimeout(800);
    // Sin entrenar martes: el miércoles de la semana siguiente debe proponer "Miércoles", no "Martes"
    await page.clock.setFixedTime(new Date("2026-12-02T10:00:00+01:00"));
    await page.reload();
    await expect(page.getByRole("heading", { level: 2, name: "Miércoles · Pierna" })).toBeVisible();
    await expect(page.getByRole("tab", { name: /Miércoles/ })).toHaveAttribute("aria-selected", "true");
  });

  test("editar la rutina no cambia el pasado", async ({ page }) => {
    await startFresh(page);
    await logSet(page, "Press inclinado", 1, "60", "8");
    await page.waitForTimeout(800);

    await page.goto("/routine");
    await page.getByRole("button", { name: /Lunes · Pecho/ }).click();
    await page.getByRole("button", { name: /Nombre y color/ }).click();
    await page.getByLabel("Nombre del día").fill("Push renombrado");
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText("Push renombrado")).toBeVisible();

    await page.goto("/history");
    await page.getByRole("link", { name: /Lunes · Pecho/ }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: /Lunes · Pecho/ })).toBeVisible();
    await expect(page.getByRole("group", { name: "Press inclinado" }).getByLabel("Peso (kg) serie 1", { exact: true })).toHaveValue("60");
  });

  test("acepta coma y punto decimal y guarda el valor numérico", async ({ page }) => {
    await startFresh(page);
    await logSet(page, "Press inclinado", 1, "62,5", "8");
    await logSet(page, "Press inclinado", 2, "62.5", "8");
    await page.waitForTimeout(800);
    await page.reload();
    const card = page.getByRole("group", { name: "Press inclinado" });
    await expect(card.getByLabel("Peso (kg) serie 1", { exact: true })).toHaveValue("62,5");
    await expect(card.getByLabel("Peso (kg) serie 2", { exact: true })).toHaveValue("62,5");
  });

  test("el idioma elegido se mantiene tras recargar", async ({ page }) => {
    await startFresh(page);
    await page.goto("/settings");
    await page.getByRole("radio", { name: "English" }).click();
    await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
    await page.goto("/today");
    await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible();
  });

  test("la barra inferior respeta las safe areas y todo cabe en 390 px", async ({ page }) => {
    await startFresh(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const nav = page.getByRole("navigation", { name: "Navegación principal" });
    await expect(nav).toBeVisible();
    const box = await nav.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(64);
  });

  test("funciona sin conexión: abre Hoy y guarda series en modo avión", async ({ page, context }) => {
    await startFresh(page);
    // Espera a que el service worker esté activo y haya precalentado las pantallas
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            const k = (await caches.keys()).find((x) => x.startsWith("gym-pages"));
            return k ? (await (await caches.open(k)).keys()).length : 0;
          }),
        { timeout: 40_000, intervals: [500, 1000, 2000] },
      )
      .toBeGreaterThanOrEqual(5);
    await context.setOffline(true);
    await page.goto("/today");
    await expect(page.getByRole("heading", { name: "Hoy", level: 1 })).toBeVisible();
    await logSet(page, "Press inclinado", 1, "65", "6");
    await page.waitForTimeout(800);
    await page.reload();
    await expect(page.getByRole("group", { name: "Press inclinado" }).getByLabel("Peso (kg) serie 1", { exact: true })).toHaveValue("65");
    await context.setOffline(false);
  });

  test("temporizador de descanso con marca de tiempo de fin", async ({ page }) => {
    await startFresh(page);
    await logSet(page, "Press inclinado", 1, "60", "8");
    await page.getByRole("group", { name: "Press inclinado" }).getByRole("button", { name: /Completar serie 1/ }).click();
    const timer = page.getByRole("timer");
    await expect(timer).toBeVisible();
    const ends = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-rest")!).endsAt as number);
    expect(ends).toBeGreaterThan(0);
  });

  test("series unilaterales se registran por lado", async ({ page }) => {
    await startFresh(page, new Date("2026-11-25T10:00:00+01:00"));
    await page.getByRole("tab", { name: /Miércoles/ }).click();
    await expect(page.getByRole("heading", { name: /Miércoles · Pierna/ })).toBeVisible();
    const card = page.getByRole("group", { name: "Extensión de cuádriceps" });
    await card.getByLabel("Peso (kg) serie 1 Izq", { exact: true }).fill("40");
    await card.getByLabel("Repeticiones serie 1 Izq", { exact: true }).fill("12");
    await card.getByLabel("Peso (kg) serie 1 Der", { exact: true }).fill("40");
    await card.getByLabel("Repeticiones serie 1 Der", { exact: true }).fill("11");
    await card.getByLabel("Repeticiones serie 1 Der", { exact: true }).blur();
    await expect(card.getByText("2/4")).toBeVisible();
  });

  test("foto de perfil: recorta a 512×512 WebP ≤500 KB y la guarda", async ({ page }) => {
    await startFresh(page);
    await page.goto("/settings");
    // Foto rectangular grande con degradado (simula una foto de cámara)
    const png = await sharp({ create: { width: 1600, height: 1000, channels: 3, background: { r: 200, g: 90, b: 60 } } })
      .composite([{ input: Buffer.from('<svg width="1600" height="1000"><circle cx="800" cy="500" r="300" fill="#2244aa"/></svg>') }])
      .png()
      .toBuffer();
    await page.getByTestId("avatar-input").setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: png });
    await expect(page.getByRole("dialog", { name: "Foto de perfil" })).toBeVisible();
    await expect(page.getByAltText("Vista previa de la foto")).toBeVisible();
    await page.getByRole("button", { name: "Guardar" }).last().click();
    await expect(page.getByRole("dialog")).toBeHidden();
    const info = await page.evaluate(async () => {
      const g = (window as unknown as { __gym: { db: { blobs: { get: (k: string) => Promise<{ data: ArrayBuffer; type: string }> } } } }).__gym;
      const row = await g.db.blobs.get("avatar");
      const blob = new Blob([row.data], { type: row.type });
      const bmp = await createImageBitmap(blob);
      return { type: blob.type, size: blob.size, w: bmp.width, h: bmp.height };
    });
    expect(info.type).toBe("image/webp");
    expect(info.size).toBeLessThanOrEqual(500 * 1024);
    expect([info.w, info.h]).toEqual([512, 512]);
    await expect(page.locator('img[width="76"]')).toBeVisible();
  });

  test("importar entrenos desde un CSV de Excel (; y coma decimal) y reimportar sin duplicar", async ({ page }) => {
    await startFresh(page, TUESDAY);
    await page.goto("/settings");
    const csv = [
      "Fecha;Día;Ejercicio;Serie;Peso;Reps",
      "16/11/2026;Lunes;Press inclinado;1;60;8",
      "16/11/2026;Lunes;Press inclinado;2;62,5;7",
      "16/11/2026;Lunes;Mi ejercicio raro;1;20;12",
    ].join("\n");
    const file = { name: "viejo.csv", mimeType: "text/csv", buffer: Buffer.from(csv) };
    for (let i = 0; i < 2; i++) {
      await page.getByTestId("import-input").setInputFiles(file);
      // Se busca DENTRO de la hoja de vista previa: el aviso de la importación anterior también dice "1 entreno"
      const preview = page.getByRole("dialog", { name: "Importar entrenos" });
      await expect(preview.getByText("1 entreno", { exact: true })).toBeVisible();
      await expect(preview.getByText("3 series", { exact: true })).toBeVisible();
      if (i === 0) await expect(preview.getByText(/1 ejercicio nuevo/)).toBeVisible();
      await page.getByRole("button", { name: "Importar", exact: true }).click();
      await expect(page.getByRole("dialog")).toBeHidden();
    }
    await page.goto("/history");
    await page.getByRole("button", { name: /^2026-11-16/ }).click();
    await page.getByRole("link", { name: /Lunes/ }).first().click();
    const press = page.getByRole("group", { name: "Press inclinado" });
    await expect(press.getByLabel("Peso (kg) serie 2", { exact: true })).toHaveValue("62,5");
    await expect(press.getByLabel("Peso (kg) serie 3", { exact: true })).toHaveValue(""); // fila objetivo vacía, no un duplicado
    await expect(press.getByText("2/3")).toBeVisible();
    await expect(page.getByRole("group", { name: "Mi ejercicio raro" })).toBeVisible();
  });

  test("calculadora de discos, superseries y descanso propio por ejercicio", async ({ page }) => {
    await startFresh(page);
    // Press inclinado va con barra: la calculadora reparte 62,5 kg en 20 + 1,25 por lado
    await logSet(page, "Press inclinado", 1, "62,5", "8");
    const press = page.getByRole("group", { name: "Press inclinado" });
    await press.getByRole("button", { name: "Discos" }).click();
    await expect(page.getByText("20 + 1,25")).toBeVisible();
    await page.getByRole("button", { name: "Cerrar" }).click();
    // Las mancuernas no muestran calculadora
    await expect(page.getByRole("group", { name: "Aperturas" }).getByRole("button", { name: "Discos" })).toHaveCount(0);

    // Superserie A: laterales + aperturas, con 2 min de descanso
    await page.goto("/routine");
    await page.getByRole("button", { name: /Lunes · Pecho/ }).click();
    for (const name of ["Elevaciones laterales en polea", "Aperturas"]) {
      await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
      await page.getByRole("radio", { name: "A", exact: true }).click();
      if (name === "Aperturas") {
        await page.getByLabel("Descanso").selectOption("120");
        await expect(page.getByLabel("Descanso")).toHaveValue("120");
      }
      await page.getByRole("button", { name: "Listo" }).click();
    }
    await expect(page.getByRole("button", { name: /^A ?Aperturas/ })).toContainText("2:00");
    await page.goto("/today");
    const ss = page.getByRole("region", { name: "Superserie A" });
    await expect(ss.getByRole("group", { name: "Elevaciones laterales en polea" })).toBeVisible();
    await expect(ss.getByRole("group", { name: "Aperturas" })).toBeVisible();
    // Completar una serie del primero NO inicia el descanso; el del último sí, con 2:00
    await ss.getByRole("group", { name: "Elevaciones laterales en polea" }).getByLabel("Peso (kg) serie 1", { exact: true }).fill("10");
    await ss.getByRole("group", { name: "Elevaciones laterales en polea" }).getByLabel("Repeticiones serie 1", { exact: true }).fill("12");
    await ss.getByRole("group", { name: "Elevaciones laterales en polea" }).getByRole("button", { name: "Completar serie 1 e iniciar descanso" }).click();
    await expect(page.getByText(/Superserie: ahora Aperturas/)).toBeVisible();
    await expect(page.getByRole("timer")).toHaveCount(0);
    await ss.getByRole("group", { name: "Aperturas" }).getByLabel("Peso (kg) serie 1", { exact: true }).fill("14");
    await ss.getByRole("group", { name: "Aperturas" }).getByLabel("Repeticiones serie 1", { exact: true }).fill("10");
    await ss.getByRole("group", { name: "Aperturas" }).getByRole("button", { name: "Completar serie 1 e iniciar descanso" }).click();
    await expect(page.getByRole("timer")).toContainText("2:00");
  });

  test("ejercicio por tiempo, RIR, objetivo cumplido y varias rutinas", async ({ page }) => {
    await startFresh(page);
    // Activar RIR en Ajustes
    await page.goto("/settings");
    await page.getByRole("switch", { name: "Anotar RIR (esfuerzo)" }).click();
    await page.goto("/today");

    // Plancha (por tiempo) añadida a la sesión
    await page.getByRole("button", { name: "Añadir ejercicio a esta sesión" }).click();
    await page.getByLabel("Buscar ejercicio…").fill("Plancha");
    await page.getByRole("button", { name: /^Plancha/ }).first().click();
    const plank = page.getByRole("group", { name: "Plancha" });
    await plank.getByLabel("Segundos serie 1", { exact: true }).fill("45");
    await plank.getByLabel("Segundos serie 1", { exact: true }).blur();
    await expect(plank.getByText("1/3")).toBeVisible();

    // RIR en una serie hecha
    await logSet(page, "Press inclinado", 1, "62,5", "8");
    const press = page.getByRole("group", { name: "Press inclinado" });
    await press.getByLabel("Repeticiones en reserva de la serie 1").selectOption({ label: "RIR 2" });
    await page.waitForTimeout(800);

    // Objetivo que ya se cumple con la marca de hoy
    await page.goto("/progress");
    await page.getByRole("radio", { name: "Objetivos" }).click();
    await page.getByRole("button", { name: "Nuevo objetivo" }).first().click();
    await page.getByRole("button", { name: /Elegir ejercicio/ }).click();
    await page.getByLabel("Buscar ejercicio…").fill("Press inclinado");
    await page.getByRole("button", { name: /^Press inclinado/ }).first().click();
    // Regresión: al escribir tecla a tecla el foco no debe saltar (en el iPhone se cerraba el teclado)
    const target = page.getByLabel("Objetivo (kg)");
    await target.click();
    await target.pressSequentially("60");
    await expect(target).toBeFocused();
    await expect(target).toHaveValue("60");
    await page.getByRole("button", { name: "Guardar objetivo" }).click();
    await expect(page.getByText(/Conseguido el/)).toBeVisible();

    // Historial: racha y mapa de calor
    await page.goto("/history");
    await expect(page.getByRole("group", { name: "Días entrenados en los últimos 6 meses" })).toBeVisible();

    // Nueva rutina vacía → pasa a ser la activa; volver a la anterior
    await page.goto("/routine");
    await page.getByRole("button", { name: /Mis rutinas/ }).click();
    await page.getByRole("button", { name: "Nueva rutina" }).click();
    await page.getByLabel("Nombre de la rutina").fill("Verano");
    await page.getByRole("button", { name: "Empezar desde cero" }).click();
    await expect(page.getByText("Verano", { exact: true })).toBeVisible();
    await page.goto("/today");
    await expect(page.getByText("Aún no tienes días en tu rutina")).toBeVisible();
    await page.goto("/routine");
    await page.getByRole("button", { name: /Mis rutinas/ }).click();
    await page.getByRole("button", { name: /^Mi rutina/ }).click();
    await expect(page.getByText("Rutina activa: Mi rutina")).toBeVisible();
    await page.goto("/today");
    await expect(page.getByRole("group", { name: "Press inclinado" }).getByLabel("Peso (kg) serie 1", { exact: true })).toHaveValue("62,5");
  });

  test("amigos (de ejemplo): actividad propia, ánimo, solicitud, ranking y rutina recibida", async ({ page }) => {
    await startFresh(page);
    await logSet(page, "Press inclinado", 1, "60", "8");
    await page.waitForTimeout(500);

    await page.getByRole("link", { name: "Amigos" }).click();
    await expect(page).toHaveURL(/\/friends/);
    await expect(page.getByTestId("friend-code")).toHaveText("DEMO2 026GL");

    // Actividad: mi entreno de hoy y el de Laura (con pesos); Marcos no comparte pesos
    const feed = page.getByTestId("feed");
    await expect(feed.getByText("Tú").first()).toBeVisible();
    await expect(feed.getByText("Laura").first()).toBeVisible();
    const cheer = feed.getByRole("listitem").filter({ hasText: "Laura" }).first().getByRole("button", { name: "Dar ánimo" });
    await expect(cheer).toHaveAttribute("aria-pressed", "false");
    await cheer.click();
    await expect(cheer).toHaveAttribute("aria-pressed", "true");

    // Rutina recibida → se guarda sin cambiar la activa
    await page.getByRole("button", { name: "Guardar rutina" }).click();
    await expect(page.getByText(/Rutina «Pierna de Laura» guardada/)).toBeVisible();

    // Ranking
    await page.getByRole("radio", { name: "Ranking" }).click();
    await expect(page.getByTestId("ranking").getByText("Laura")).toBeVisible();
    await expect(page.getByTestId("ranking").getByText("Tú")).toBeVisible();

    // Solicitud entrante
    await page.getByRole("radio", { name: /^Amigos/ }).click();
    await page.getByRole("button", { name: "Aceptar" }).click();
    await expect(page.getByText("Ahora eres amigo de Sergio")).toBeVisible();
    await expect(page.getByText("3 amigos")).toBeVisible();

    // Añadir por código (el teclado no se cierra al escribir)
    await page.getByRole("button", { name: "Añadir amigo" }).first().click();
    const input = page.getByTestId("friend-code-input");
    await input.pressSequentially("abcde12345");
    await expect(input).toBeFocused();
    await page.getByRole("button", { name: "Enviar solicitud" }).click();
    await expect(page.getByText("Solicitud enviada")).toBeVisible();
    await expect(page.getByText("Solicitudes enviadas")).toBeVisible();

    // La rutina recibida está en la lista de rutinas, y la activa sigue siendo la de antes
    await page.goto("/routine");
    await expect(page.getByText("Pierna de Laura")).toHaveCount(0);
  });
});
