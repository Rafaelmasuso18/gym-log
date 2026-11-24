import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import es from "@/messages/es.json";
import en from "@/messages/en.json";

type Tree = { [k: string]: string | Tree };

function flatten(o: Tree, prefix = ""): string[] {
  return Object.entries(o).flatMap(([k, v]) => (typeof v === "string" ? [prefix + k] : flatten(v, `${prefix}${k}.`)));
}
function get(o: Tree, path: string): string | Tree | undefined {
  return path.split(".").reduce<string | Tree | undefined>((acc, k) => (acc && typeof acc !== "string" ? acc[k] : undefined), o);
}
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(p) ? [p] : [];
  });
}

describe("traducciones ES/EN", () => {
  it("ambos idiomas tienen exactamente las mismas claves", () => {
    expect(flatten(en as Tree).sort()).toEqual(flatten(es as Tree).sort());
  });

  it("no hay textos vacíos", () => {
    for (const k of flatten(es as Tree)) expect(get(es as Tree, k)).not.toBe("");
    for (const k of flatten(en as Tree)) expect(get(en as Tree, k)).not.toBe("");
  });

  it("todas las claves usadas en el código existen", () => {
    const missing: string[] = [];
    for (const file of walk(join(process.cwd(), "src"))) {
      const src = readFileSync(file, "utf8");
      const vars = new Map<string, string>();
      for (const m of src.matchAll(/const\s+(\w+)\s*=\s*useTranslations\(\s*"([\w.]+)"\s*\)/g)) vars.set(m[1], m[2]);
      for (const [v, ns] of vars) {
        const callRe = new RegExp(String.raw`(?<![\w.])` + v + String.raw`\(\s*(["\x60])([^"\x60]+)\1`, "g");
        for (const m of src.matchAll(callRe)) {
          const key = m[2];
          if (key.includes("${")) {
            const prefix = key.slice(0, key.indexOf("${")).replace(/\.$/, "");
            if (prefix && !get(es as Tree, `${ns}.${prefix}`)) missing.push(`${file}: ${ns}.${prefix}.*`);
          } else if (typeof get(es as Tree, `${ns}.${key}`) !== "string") {
            missing.push(`${file.replace(process.cwd(), "")}: ${ns}.${key}`);
          }
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it("los marcadores {x} coinciden entre idiomas", () => {
    const vars = (s: string) => [...s.matchAll(/\{(\w+)(?=[,}])/g)].map((m) => m[1]).sort();
    for (const k of flatten(es as Tree)) {
      expect(vars(get(en as Tree, k) as string), k).toEqual(vars(get(es as Tree, k) as string));
    }
  });
});
