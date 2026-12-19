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

function searchText(text: string) {
  return text.normalize("NFC").toLocaleLowerCase("ru").replaceAll("ё", "е");
}

export function filterRecipes(recipes: Recipe[], search: string) {
  const words = searchText(search).split(/\s+/).filter(Boolean);
  if (!words.length) return recipes;
  return recipes.filter(({ name }) => {
    const normalized = searchText(name);
    return words.every((word) => normalized.includes(word));
  });
}

// Весь каталог уже нужен для первого экрана. Поиск по нему не требует сети.
export function useCatalog() {
  const [attempt, setAttempt] = useState(0);
  const [catalog, setCatalog] = useState<Catalog>({ status: "loading" });

  useEffect(() => {
    const request = new AbortController();
    const timeout = window.setTimeout(() => request.abort(), 8000);
    let active = true;

    async function load() {
      try {
        const response = await fetch("/api/recipes", {
          signal: request.signal,
        });
        if (!response.ok) throw new Error("Catalog request failed");
        const recipes: unknown = await response.json();
        if (!Array.isArray(recipes) || !recipes.every(isRecipe)) {
          throw new Error("Invalid catalog response");
        }
        if (active) setCatalog({ status: "ready", recipes });
      } catch {
        if (active) setCatalog({ status: "error" });
      } finally {
        window.clearTimeout(timeout);
      }
    }
    void load();
    return () => {
      active = false;
      window.clearTimeout(timeout);
      request.abort();
    };
  }, [attempt]);

  function retry() {
    setCatalog({ status: "loading" });
    setAttempt((value) => value + 1);
  }
  return { catalog, retry };
}
