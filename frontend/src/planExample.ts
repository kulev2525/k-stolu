import type { KitchenProfile } from "./KitchenSettings";
import type { Plan, PlannedStep } from "./plans";

const exampleDishes = [
  { id: "buckwheat", name: "Гречка с маслом" },
  { id: "fried-zucchini", name: "Жареные кабачки" },
];

export const exampleSteps: Omit<
  PlannedStep,
  "can_start" | "temperature_celsius"
>[] = [
  {
    id: "rinse",
    recipe_id: "buckwheat",
    name: "Промыть гречку и переложить в кастрюлю",
    start_seconds: 0,
    duration_seconds: 120,
    active: true,
  },
  {
    id: "boil",
    recipe_id: "buckwheat",
    name: "Добавить воду и соль, довести до кипения",
    start_seconds: 120,
    duration_seconds: 300,
    active: true,
  },
  {
    id: "simmer",
    recipe_id: "buckwheat",
    name: "Варить под крышкой на слабом огне до впитывания воды",
    start_seconds: 420,
    duration_seconds: 900,
    active: false,
  },
  {
    id: "slice",
    recipe_id: "fried-zucchini",
    name: "Нарезать кабачок кружками толщиной около 5 мм",
    start_seconds: 600,
    duration_seconds: 180,
    active: true,
  },
  {
    id: "fry",
    recipe_id: "fried-zucchini",
    name: "Разогреть масло и обжарить кабачки с обеих сторон до золотистой корочки",
    start_seconds: 780,
    duration_seconds: 480,
    active: true,
  },
  {
    id: "season",
    recipe_id: "fried-zucchini",
    name: "Переложить кабачки на тарелку и посолить",
    start_seconds: 1260,
    duration_seconds: 60,
    active: true,
  },
  {
    id: "finish",
    recipe_id: "buckwheat",
    name: "Снять с огня, добавить масло и перемешать",
    start_seconds: 1320,
    duration_seconds: 60,
    active: true,
  },
];

const equipment = {
  rinse: { pot: 1 },
  boil: { burner: 1, pot: 1 },
  simmer: { burner: 1, pot: 1 },
  finish: { pot: 1 },
  fry: { burner: 1, pan: 1 },
};

export const exampleKitchen: KitchenProfile = {
  burners: 2,
  pots: 1,
  pans: 1,
  oven: false,
};

// The old demo stored only timers, so its original recipes travel with the migration.
export const examplePlan: Plan = {
  recipes: exampleDishes.map((dish) => ({
    ...dish,
    ingredients: [],
    steps: exampleSteps
      .filter((step) => step.recipe_id === dish.id)
      .map((step, index, chain) => ({
        id: step.id,
        name: step.name,
        active: step.active,
        duration_seconds: step.duration_seconds,
        temperature_celsius: null,
        equipment: equipment[step.id as keyof typeof equipment] ?? {},
        depends_on: index > 0 ? [chain[index - 1].id] : [],
      })),
  })),
  steps: exampleSteps.map((step) => ({
    ...step,
    temperature_celsius: null,
    can_start: false,
  })),
  notes: [],
  duration_seconds: 1380,
};
