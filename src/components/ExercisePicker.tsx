"use client";

import { Plus, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { useApp } from "./AppProvider";
import { Button, Chip, Input, Sheet, cx } from "./ui";
import { useLive } from "@/lib/hooks";
import { useLocale } from "@/i18n/provider";
import { createCustomExercise, exerciseName } from "@/lib/data/repo";
import type { ExerciseRow } from "@/lib/data/types";
import { EQUIPMENT, MUSCLE_GROUPS, type Equipment, type MuscleGroup } from "@/lib/domain/catalog";

/** Busca en el catálogo (global + propios) o crea un ejercicio propio al vuelo. */
export function ExercisePicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (ex: ExerciseRow) => void }) {
  const t = useTranslations("picker");
  const tg = useTranslations("groups");
  const te = useTranslations("equipment");
  const { db, userId } = useApp();
  const { locale } = useLocale();
  const [q, setQ] = useState("");
  const [group, setGroup] = useState<MuscleGroup | "all">("all");
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newGroup, setNewGroup] = useState<MuscleGroup>("other");
  const [newUni, setNewUni] = useState(false);
  const [newEq, setNewEq] = useState<Equipment>("otro");
  const [newTimed, setNewTimed] = useState(false);

  const allLive = useLive(() => db.exercises.toArray(), []);
  const all = useMemo(() => allLive ?? [], [allLive]);
  const list = useMemo(() => {
    const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
    const nq = norm(q.trim());
    return all
      .filter((e) => !e.deleted_at)
      .filter((e) => group === "all" || e.grupo_muscular === group)
      .filter((e) => !nq || norm(`${e.nombre_es ?? ""} ${e.nombre_en ?? ""}`).includes(nq))
      .sort((a, b) => exerciseName(a, locale).localeCompare(exerciseName(b, locale), locale));
  }, [all, q, group, locale]);

  async function create() {
    const row = await createCustomExercise(db, userId, { nombre: newName || q, grupo: newGroup, unilateral: newUni, locale, equipo: newEq, medida: newTimed ? "tiempo" : "reps" });
    setCreating(false);
    setNewName("");
    setQ("");
    onPick(row);
    onClose();
  }

  return (
    <Sheet open={open} onClose={onClose} title={creating ? t("createTitle") : t("title")}>
      {creating ? (
        <div className="space-y-4 pb-2">
          <Input label={t("name")} value={newName || q} onChange={(e) => setNewName(e.target.value)} autoFocus />
          <div>
            <p className="mb-1.5 text-sm font-semibold">{t("group")}</p>
            <div className="flex flex-wrap gap-2">
              {MUSCLE_GROUPS.map((g) => (
                <button key={g} type="button" onClick={() => setNewGroup(g)} aria-pressed={newGroup === g} className={cx("min-h-10 rounded-full px-3.5 text-sm font-semibold", newGroup === g ? "bg-accent text-white" : "bg-surface-2 text-muted")}>
                  {tg(g)}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1.5 text-sm font-semibold">{t("equipment")}</p>
            <div className="flex flex-wrap gap-2">
              {EQUIPMENT.map((q2) => (
                <button key={q2} type="button" onClick={() => setNewEq(q2)} aria-pressed={newEq === q2} className={cx("min-h-10 rounded-full px-3.5 text-sm font-semibold", newEq === q2 ? "bg-accent text-white" : "bg-surface-2 text-muted")}>
                  {te(q2)}
                </button>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-3 rounded-2xl bg-surface-2 p-3.5 text-sm font-semibold">
            <input type="checkbox" checked={newUni} onChange={(e) => setNewUni(e.target.checked)} className="size-5 accent-[var(--accent)]" />
            {t("unilateral")}
          </label>
          <label className="flex items-center gap-3 rounded-2xl bg-surface-2 p-3.5 text-sm font-semibold">
            <input type="checkbox" checked={newTimed} onChange={(e) => setNewTimed(e.target.checked)} className="size-5 accent-[var(--accent)]" />
            {t("timed")}
          </label>
          <div className="grid grid-cols-2 gap-3">
            <Button variant="secondary" onClick={() => setCreating(false)}>
              {t("back")}
            </Button>
            <Button onClick={create} disabled={!(newName || q).trim()}>
              {t("create")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="pb-2">
          <div className="relative">
            <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
            <Input aria-label={t("search")} placeholder={t("search")} value={q} onChange={(e) => setQ(e.target.value)} className="pl-11" />
          </div>
          <div className="scroll-hide -mx-5 mt-3 flex gap-2 overflow-x-auto px-5">
            {(["all", ...MUSCLE_GROUPS] as const).map((g) => (
              <button key={g} type="button" onClick={() => setGroup(g)} aria-pressed={group === g} className={cx("min-h-9 shrink-0 rounded-full px-3.5 text-sm font-semibold", group === g ? "bg-accent text-white" : "bg-surface-2 text-muted")}>
                {g === "all" ? t("all") : tg(g)}
              </button>
            ))}
          </div>
          <ul className="mt-3 divide-y divide-border">
            {list.map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  onClick={() => {
                    onPick(e);
                    onClose();
                  }}
                  className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl px-1 py-2 text-left active:bg-surface-2"
                >
                  <span className="font-semibold">{exerciseName(e, locale)}</span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {e.owner_id && <Chip tone="neutral">{t("custom")}</Chip>}
                    <Chip tone="neutral">{tg(e.grupo_muscular)}</Chip>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Button variant="soft" full className="mt-4" onClick={() => setCreating(true)}>
            <Plus size={18} /> {q.trim() ? t("createNamed", { name: q.trim() }) : t("createNew")}
          </Button>
        </div>
      )}
    </Sheet>
  );
}
