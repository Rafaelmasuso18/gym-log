// Genera supabase/migrations/20261124000004_exercises_seed.sql a partir del catálogo TS.
// Uso: npm run gen:exercises   (el test unit/catalog.test.ts comprueba que el archivo está al día)
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { exercisesSeedSql } from "../src/lib/domain/catalog.ts";

const out = fileURLToPath(
  new URL("../supabase/migrations/20261124000004_exercises_seed.sql", import.meta.url),
);
writeFileSync(out, exercisesSeedSql());
console.log("Escrito", out);
