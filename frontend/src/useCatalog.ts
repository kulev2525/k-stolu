import { useEffect, useState } from "react";

export const equipmentKinds = ["burner", "pot", "pan", "oven"] as const;
export type Equipment = (typeof equipmentKinds)[number];

export function isEquipment(value: unknown): value is Equipment {
  return equipmentKinds.some((kind) => kind === value);
}

export type Recipe = {
  id: string;
  name: string;
  total_minutes: number;
  active_minutes: number;
  equipment: Equipment[];
  ingredients: string[];
};

type Catalog =
  | { status: "loading" }
  | { status: "ready"; recipes: Recipe[] }
  | { status: "error" };

export function isRecipe(value: unknown): value is Recipe {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    "name" in value &&
    typeof value.name === "string" &&
    "total_minutes" in value &&
    typeof value.total_minutes === "number" &&
    "active_minutes" in value &&
    typeof value.active_minutes === "number" &&
    "equipment" in value &&
    Array.isArray(value.equipment) &&
    value.equipment.every(isEquipment) &&
    "ingredients" in value &&
    Array.isArray(value.ingredients) &&
    value.ingredients.every((item) => typeof item === "string")
  );
}

export function useCatalog(search: string) {
  const query = search.trim();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    query: string;
    attempt: number;
    catalog: Catalog;
  }>();

  useEffect(() => {
    const request = new AbortController();
    const delay = window.setTimeout(
      async () => {
        try {
          const params = query ? `?${new URLSearchParams({ q: query })}` : "";
          const response = await fetch(`/api/recipes${params}`, {
            signal: request.signal,
          });
          if (!response.ok) throw new Error("Catalog request failed");
          const recipes: unknown = await response.json();
          if (!Array.isArray(recipes) || !recipes.every(isRecipe)) {
            throw new Error("Invalid catalog response");
          }
          if (!request.signal.aborted) {
            setResult({
              query,
              attempt,
              catalog: { status: "ready", recipes },
            });
          }
        } catch {
          if (!request.signal.aborted) {
            setResult({ query, attempt, catalog: { status: "error" } });
          }
        }
      },
      query ? 200 : 0,
    );

    return () => {
      window.clearTimeout(delay);
      request.abort();
    };
  }, [query, attempt]);

  const catalog: Catalog =
    result?.query === query && result.attempt === attempt
      ? result.catalog
      : { status: "loading" };

  return { catalog, retry: () => setAttempt((current) => current + 1) };
}
