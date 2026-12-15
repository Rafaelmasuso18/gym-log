// Genera la migración de semilla MÁS RECIENTE del catálogo (supabase/migrations/*_exercises_seed.sql) a
// partir del catálogo TS. Las semillas antiguas ya están aplicadas en producción y no se tocan: si cambian
// las columnas del catálogo, se crea una migración nueva con este nombre y se regenera aquí.
// Uso: npm run gen:exercises   (tests/unit/domain.test.ts comprueba que el archivo está al día)
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { exercisesSeedSql } from "../src/lib/domain/catalog.ts";

export const LATEST_SEED = "20261216000011_exercises_seed.sql";

const out = fileURLToPath(new URL(`../supabase/migrations/${LATEST_SEED}`, import.meta.url));
writeFileSync(out, exercisesSeedSql());
console.log("Escrito", out);
