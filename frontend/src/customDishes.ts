import { withStorageLock } from "./cookingStorage";
import { isRecipe } from "./useCatalog";
import type { Recipe } from "./useCatalog";

export const phases = [
  { id: "prep", label: "Подготовка", example: "Подготовить ингредиенты" },
  { id: "cook", label: "Готовка", example: "Приготовить блюдо" },
  { id: "serve", label: "Подача", example: "Разложить по тарелкам и подать" },
] as const;

export type Stages = {
  preheat_minutes: number;
  prep_minutes: number;
  cook_minutes: number;
  cook_active: boolean;
  serve_minutes: number;
};

export type CustomDish = Recipe & {
  stages?: Stages;
  instructions: Record<(typeof phases)[number]["id"], string>;
  temperature_celsius?: number;
};

export const maximumDishMinutes = 24 * 60;

// Как на сервере: включить духовку — 30 секунд, поставить блюдо — минута.
const turnOnMinutes = 0.5;
const loadMinutes = 1;

export function stageTotals(stages: Stages) {
  const preheats = stages.preheat_minutes > 0;
  const turnOn = preheats ? turnOnMinutes : 0;
  const load = preheats && !stages.cook_active ? loadMinutes : 0;
  const handsOn =
    turnOn +
    stages.prep_minutes +
    load +
    (stages.cook_active ? stages.cook_minutes : 0) +
    stages.serve_minutes;
  const total =
    turnOn +
    Math.max(stages.prep_minutes, stages.preheat_minutes) +
    load +
    stages.cook_minutes +
    stages.serve_minutes;
  return { total: Math.ceil(total), active: Math.ceil(handsOn) };
}

export function stageMinutes(
  stages: Stages,
  phase: (typeof phases)[number]["id"],
) {
  return {
    prep: stages.prep_minutes,
    cook: stages.cook_minutes,
    serve: stages.serve_minutes,
  }[phase];
}

function isStages(value: unknown): value is Stages {
  if (typeof value !== "object" || !value) return false;
  const stages = value as Record<string, unknown>;
  const isMinutes = (minutes: unknown, least: number) =>
    typeof minutes === "number" &&
    Number.isSafeInteger(minutes) &&
    minutes >= least &&
    minutes <= maximumDishMinutes;
  return (
    isMinutes(stages.preheat_minutes, 0) &&
    isMinutes(stages.prep_minutes, 0) &&
    isMinutes(stages.cook_minutes, 1) &&
    isMinutes(stages.serve_minutes, 0) &&
    typeof stages.cook_active === "boolean"
  );
}

export const customDishesKey = "k-stolu:custom-dishes:v1";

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
  if (
    "stages" in recipe &&
    recipe.stages !== undefined &&
    (!isStages(recipe.stages) ||
      (recipe.stages.preheat_minutes > 0 && !recipe.equipment.includes("oven")))
  ) {
    return false;
  }
  return phases.every(
    ({ id }) =>
      typeof (instructions as Record<string, unknown>)[id] === "string",
  );
}

function readDishes() {
  const saved: unknown = JSON.parse(
    localStorage.getItem(customDishesKey) ?? "[]",
  );
  if (!Array.isArray(saved)) throw new Error("Invalid dish list");
  return saved;
}

export function loadCustomDishes(): CustomDish[] {
  try {
    return readDishes().filter(isCustomDish);
  } catch {
    return [];
  }
}

// Не записываем поверх изменений, сделанных с момента открытия другой вкладки.
export function storeCustomDish(dish: CustomDish) {
  return withStorageLock(customDishesKey, () => {
    const saved = readDishes();
    const index = saved.findIndex(
      (item) => isCustomDish(item) && item.id === dish.id,
    );
    if (index < 0) saved.unshift(dish);
    else saved[index] = dish;
    localStorage.setItem(customDishesKey, JSON.stringify(saved));
    return saved.filter(isCustomDish);
  });
}
