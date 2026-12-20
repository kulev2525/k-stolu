import { missingEquipment, type KitchenProfile } from "./kitchen";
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
  categories?: string[];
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
    (!("categories" in value) ||
      (Array.isArray(value.categories) &&
        value.categories.every((item) => typeof item === "string"))) &&
    "ingredients" in value &&
    Array.isArray(value.ingredients) &&
    value.ingredients.every((item) => typeof item === "string")
  );
}

function searchText(text: string) {
  return text.normalize("NFC").toLocaleLowerCase("ru").replaceAll("ё", "е");
}

export type CatalogFilters = {
  categories: string[];
  fast: boolean;
  available: boolean;
  order: "catalog" | "time" | "active" | "name";
};
export const initialFilters: CatalogFilters = {
  categories: [],
  fast: false,
  available: false,
  order: "catalog",
};

export function categoriesOf(recipe: Recipe) {
  return recipe.id.startsWith("custom:") ? ["Свои"] : (recipe.categories ?? []);
}

export function filterRecipes(
  recipes: Recipe[],
  search: string,
  filters: CatalogFilters,
  kitchen: KitchenProfile,
) {
  const words = searchText(search).split(/\s+/).filter(Boolean);
  const matches = recipes.filter((recipe) => {
    if (filters.fast && recipe.total_minutes > 15) return false;
    if (filters.available && missingEquipment(recipe, kitchen)) return false;
    const tags = categoriesOf(recipe);
    if (
      filters.categories.length &&
      !tags.some((tag) => filters.categories.includes(tag))
    )
      return false;
    const normalized = searchText([recipe.name, ...tags].join(" "));
    return words.every((word) => normalized.includes(word));
  });
  switch (filters.order) {
    case "time":
      return matches.sort((a, b) => a.total_minutes - b.total_minutes);
    case "active":
      return matches.sort((a, b) => a.active_minutes - b.active_minutes);
    case "name":
      return matches.sort((a, b) => a.name.localeCompare(b.name, "ru"));
    default:
      return matches;
  }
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
