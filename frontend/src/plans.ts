import { isCustomDish } from "./customDishes";
import type { KitchenProfile } from "./kitchen";
import { isEquipment } from "./useCatalog";
import type { Equipment, Recipe } from "./useCatalog";

type RecipeStep = {
  id: string;
  name: string | null;
  duration_seconds: number;
  active: boolean;
  temperature_celsius: number | null;
  equipment: Partial<Record<Equipment, number>>;
  depends_on: string[];
  immediate_followup?: string;
};

type RecipeSnapshot = Pick<Recipe, "id" | "name" | "ingredients"> & {
  steps: RecipeStep[];
};

export type PlannedStep = Pick<
  RecipeStep,
  "id" | "duration_seconds" | "active" | "temperature_celsius"
> & {
  recipe_id: string;
  name: string;
  start_seconds: number;
  can_start: boolean;
};

export type Plan = {
  dishColors?: Record<string, number>;
  recipes: RecipeSnapshot[];
  steps: PlannedStep[];
  notes: string[];
  duration_seconds: number;
};

export function dishTone(plan: Plan, index: number) {
  const color = plan.dishColors?.[plan.recipes[index].id];
  return `dish-tone-${color === 1 || color === 2 || color === 3 ? color : index + 1}`;
}

export function stepKey({
  recipe_id,
  id,
}: Pick<PlannedStep, "recipe_id" | "id">) {
  return JSON.stringify([recipe_id, id]);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isNonnegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isStringList(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

function isTemperature(value: unknown) {
  return (
    value === null || (isNonnegativeInteger(value) && value > 0 && value <= 350)
  );
}

function isRecipeStep(value: unknown): value is RecipeStep {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    (value.name === null || typeof value.name === "string") &&
    isNonnegativeInteger(value.duration_seconds) &&
    typeof value.active === "boolean" &&
    isTemperature(value.temperature_celsius) &&
    isRecord(value.equipment) &&
    Object.entries(value.equipment).every(
      ([kind, amount]) =>
        isEquipment(kind) && isNonnegativeInteger(amount) && amount > 0,
    ) &&
    isStringList(value.depends_on) &&
    (value.immediate_followup === undefined ||
      typeof value.immediate_followup === "string")
  );
}

function isSnapshot(value: unknown): value is RecipeSnapshot {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    isStringList(value.ingredients) &&
    Array.isArray(value.steps) &&
    value.steps.length > 0 &&
    value.steps.every(isRecipeStep)
  );
}

function isPlannedStep(value: unknown): value is PlannedStep {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.recipe_id === "string" &&
    typeof value.name === "string" &&
    isNonnegativeInteger(value.start_seconds) &&
    isNonnegativeInteger(value.duration_seconds) &&
    typeof value.active === "boolean" &&
    isTemperature(value.temperature_celsius) &&
    typeof value.can_start === "boolean"
  );
}

export function isPlan(value: unknown): value is Plan {
  if (
    !isRecord(value) ||
    !Array.isArray(value.recipes) ||
    value.recipes.length < 2 ||
    value.recipes.length > 3 ||
    !value.recipes.every(isSnapshot) ||
    !Array.isArray(value.steps) ||
    !value.steps.every(isPlannedStep) ||
    !isStringList(value.notes) ||
    !isNonnegativeInteger(value.duration_seconds)
  ) {
    return false;
  }
  const expected = value.recipes.flatMap((recipe) =>
    recipe.steps.map(({ id }) => stepKey({ recipe_id: recipe.id, id })),
  );
  const planned = new Set(value.steps.map(stepKey));
  return (
    new Set(value.recipes.map(({ id }) => id)).size === value.recipes.length &&
    new Set(expected).size === expected.length &&
    planned.size === value.steps.length &&
    planned.size === expected.length &&
    expected.every((key) => planned.has(key)) &&
    value.duration_seconds === Math.max(...value.steps.map(stepEnd))
  );
}

export function stepEnd(step: PlannedStep) {
  return step.start_seconds + step.duration_seconds;
}

export class PlanRequestError extends Error {}

const planRequestTimeout = 5000;

async function postJson(path: string, data: object, signal: AbortSignal) {
  // AbortSignal.any и AbortSignal.timeout нет в Safari до 17.4,
  // поэтому сигналы объединяются вручную.
  const request = new AbortController();
  const abort = () => request.abort();
  if (signal.aborted) abort();
  signal.addEventListener("abort", abort);
  const timeout = window.setTimeout(abort, planRequestTimeout);
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
      signal: request.signal,
    });
    const value: unknown = await response.json();
    if (!response.ok && isRecord(value) && typeof value.message === "string") {
      throw new PlanRequestError(value.message);
    }
    if (!response.ok) throw new Error("Invalid plan response");
    return value;
  } finally {
    window.clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
  }
}

async function postPlan(path: string, data: object, signal: AbortSignal) {
  const value = await postJson(path, data, signal);
  if (!isPlan(value)) throw new Error("Invalid plan response");
  return value;
}

function planRequest(dishes: Recipe[], kitchen: KitchenProfile) {
  return {
    dishes: dishes.map((dish) =>
      isCustomDish(dish)
        ? { ...dish, type: "custom" }
        : { id: dish.id, type: "catalog" },
    ),
    kitchen,
  };
}

export function createPlan(
  dishes: Recipe[],
  kitchen: KitchenProfile,
  signal: AbortSignal,
) {
  return postPlan("/api/plans", planRequest(dishes, kitchen), signal);
}

export async function estimatePlan(
  dishes: Recipe[],
  kitchen: KitchenProfile,
  signal: AbortSignal,
) {
  const value = await postJson(
    "/api/plans/estimate",
    planRequest(dishes, kitchen),
    signal,
  );
  if (
    !isRecord(value) ||
    !isNonnegativeInteger(value.duration_seconds) ||
    !value.duration_seconds ||
    !isNonnegativeInteger(value.active_seconds) ||
    value.active_seconds > value.duration_seconds
  )
    throw new Error("Invalid estimate");
  return { duration: value.duration_seconds, active: value.active_seconds };
}

type QuickDinner = { ids: [string, string]; duration_seconds: number };
function isQuickDinner(value: unknown): value is QuickDinner {
  return (
    isRecord(value) &&
    isStringList(value.ids) &&
    value.ids.length === 2 &&
    value.ids[0] !== value.ids[1] &&
    isNonnegativeInteger(value.duration_seconds) &&
    value.duration_seconds > 0 &&
    value.duration_seconds <= 900
  );
}

export async function quickDinners(
  kitchen: KitchenProfile,
  signal: AbortSignal,
) {
  const value = await postJson("/api/quick-dinners", kitchen, signal);
  if (!Array.isArray(value) || !value.every(isQuickDinner))
    throw new Error("Invalid quick dinners");
  return value;
}

export function recalculatePlan(
  data: {
    recipes: Plan["recipes"];
    kitchen: KitchenProfile;
    started_at: string;
    now: string;
    progress: {
      recipe_id: string;
      id: string;
      started_at: string;
      expected_end_at: string;
      completed_at: string | null;
    }[];
  },
  signal: AbortSignal,
) {
  return postPlan("/api/plans/recalc", data, signal);
}
