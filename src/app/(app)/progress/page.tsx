"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { BodyWeight } from "@/components/progress/BodyWeight";
import { ExerciseProgress } from "@/components/progress/ExerciseProgress";
import { Goals } from "@/components/progress/Goals";
import { WeeklySummaryView } from "@/components/progress/WeeklySummaryView";
import { Page, PageHeader } from "@/components/Shell";
import { Segmented } from "@/components/ui";
import { refreshSummaries } from "@/lib/data/summary";

type Tab = "exercises" | "body" | "week" | "goals";

export default function ProgressPage() {
  const t = useTranslations("progress");
  const { db, userId, today } = useApp();
  const [tab, setTab] = useState<Tab>("exercises");

  // El resumen semanal se genera (y sincroniza) al abrir la app / esta pantalla.
  useEffect(() => {
    void refreshSummaries(db, userId, today).catch(() => undefined);
  }, [db, userId, today]);

  return (
    <>
      <PageHeader title={t("title")}>
        <Segmented<Tab>
          label={t("title")}
          value={tab}
          onChange={setTab}
          options={[
            { value: "exercises", label: t("tabExercises") },
            { value: "body", label: t("tabBody") },
            { value: "week", label: t("tabWeek") },
            { value: "goals", label: t("tabGoals") },
          ]}
        />
      </PageHeader>
      <Page>
        {tab === "exercises" && <ExerciseProgress />}
        {tab === "body" && <BodyWeight />}
        {tab === "week" && <WeeklySummaryView />}
        {tab === "goals" && <Goals />}
      </Page>
    </>
  );
}
