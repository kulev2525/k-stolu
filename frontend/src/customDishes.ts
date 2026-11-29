import { isRecipe } from "./useCatalog";
import type { Recipe } from "./useCatalog";

export const phases = [
  { id: "prep", label: "Подготовка", example: "Подготовить ингредиенты" },
  { id: "cook", label: "Готовка", example: "Приготовить блюдо" },
  { id: "serve", label: "Подача", example: "Разложить по тарелкам и подать" },
] as const;

export type CustomDish = Recipe & {
  instructions: Record<(typeof phases)[number]["id"], string>;
  temperature_celsius?: number;
};

export const maximumDishMinutes = 24 * 60;

const storageKey = "k-stolu:custom-dishes:v1";

export function isCustomDish(recipe: unknown): recipe is CustomDish {
  if (!isRecipe(recipe) || !("instructions" in recipe)) return false;
  const { instructions } = recipe;
  if (typeof instructions !== "object" || !instructions) return false;
  if (
    "temperature_celsius" in recipe &&
    (typeof recipe.temperature_celsius !== "number" ||
      !Number.isInteger(recipe.temperature_celsius) ||
      recipe.temperature_celsius < 1 ||
      recipe.temperature_celsius > 350 ||
      !recipe.equipment.includes("oven"))
  ) {
    return false;
  }
  return phases.every(
    ({ id }) =>
      typeof (instructions as Record<string, unknown>)[id] === "string",
  );
}

export function loadCustomDishes(): CustomDish[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    return Array.isArray(saved) ? saved.filter(isCustomDish) : [];
  } catch {
    return [];
  }
}

export function saveCustomDishes(dishes: CustomDish[]) {
  localStorage.setItem(storageKey, JSON.stringify(dishes));
}
