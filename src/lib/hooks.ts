"use client";

import { useLiveQuery } from "dexie-react-hooks";
import type { DependencyList } from "react";

/** Consulta reactiva a IndexedDB: se actualiza sola al cambiar los datos. `undefined` mientras carga. */
export function useLive<T>(query: () => Promise<T> | T, deps: DependencyList = []): T | undefined {
  return useLiveQuery(query, deps as unknown[]) as T | undefined;
}
