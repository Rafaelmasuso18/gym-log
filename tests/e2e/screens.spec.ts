import { test, expect, type Page } from "@playwright/test";

/** Capturas de revisión del diseño (iPhone 13 Pro, claro y oscuro) → docs/screens/ */
const NOW = new Date("2026-11-24T18:30:00+01:00");

async function seeded(page: Page, theme: "light" | "dark") {
  await page.clock.setFixedTime(NOW);
  await page.emulateMedia({ colorScheme: theme });
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("__e2e_init")) {
      sessionStorage.setItem("__e2e_init", "1");
      indexedDB.databases?.().then((dbs) => dbs.forEach((d) => d.name && indexedDB.deleteDatabase(d.name)));
      localStorage.clear();
    }
  });
  await page.goto("/today");
  await page.getByRole("button", { name: /Usar la rutina inicial/ }).click();
  await expect(page.getByRole("heading", { name: "Hoy", level: 1 })).toBeVisible();
  await page.evaluate(() => (window as unknown as { __gym: { seed: () => Promise<void> } }).__gym.seed());
  await page.reload();
  await expect(page.getByRole("heading", { name: "Hoy", level: 1 })).toBeVisible();
}

// Solo cuando se piden (SCREENS=1, p. ej. en CI): regenerar las PNG en cada ejecución local ensuciaba git.
test.skip(!process.env.SCREENS, "capturas de diseño: ejecuta con SCREENS=1");

for (const theme of ["light", "dark"] as const) {
  test(`capturas ${theme}`, async ({ page }) => {
    await seeded(page, theme);
    const shot = async (name: string) => {
      await page.waitForTimeout(2500);
      await page.screenshot({ path: `docs/screens/${theme}-${name}.png`, fullPage: false });
    };

    // Hoy (martes sugerido tras el lunes entrenado); se rellena una serie para ver el estado "completada"
    await page.getByRole("tab", { name: /Lunes/ }).click();
    const card = page.getByRole("group", { name: "Press inclinado" });
    await card.getByLabel("Peso (kg) serie 1", { exact: true }).fill("65");
    await card.getByLabel("Repeticiones serie 1", { exact: true }).fill("8");
    await card.getByLabel("Repeticiones serie 1", { exact: true }).blur();
    await shot("today");
    await page.getByRole("group", { name: "Press inclinado" }).scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, 420));
    await shot("today-scrolled");

    await page.goto("/routine");
    await page.getByRole("button", { name: /Lunes · Pecho/ }).click();
    await shot("routine");

    await page.goto("/history");
    await page.getByRole("button", { name: /^2026-11-23/ }).click();
    await shot("history");

    await page.getByRole("link", { name: /Lunes · Pecho/ }).first().click();
    await shot("session");

    await page.goto("/progress");
    await shot("progress");
    await page.getByRole("radio", { name: "Peso", exact: true }).click();
    await shot("body");
    await page.getByRole("radio", { name: "Semana" }).click();
    await shot("week");

    await page.goto("/settings");
    await shot("settings");
  });
}
