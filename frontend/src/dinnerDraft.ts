import { isCustomDish } from "./customDishes";
import type { KitchenProfile } from "./kitchen";
import { missingEquipment, sameKitchen } from "./kitchen";
import { isPlan, isRecord } from "./plans";
import type { Plan } from "./plans";
import { isRecipe } from "./useCatalog";
import type { Recipe } from "./useCatalog";

type Selection = { recipe: Recipe; color: number };

export type DinnerDraft = {
  selected: Selection[];
  preview: Plan | null;
  servingInput: string | null;
};

export const emptyDinner: DinnerDraft = {
  selected: [],
  preview: null,
  servingInput: null,
};

// До запуска таймеров у каждой вкладки свой выбор блюд.
const storageKey = "k-stolu:dinner-draft:v1";

function isSelection(value: unknown): value is Selection {
  return (
    isRecord(value) &&
    isRecipe(value.recipe) &&
    (!value.recipe.id.startsWith("custom:") || isCustomDish(value.recipe)) &&
    (value.color === 1 || value.color === 2 || value.color === 3)
  );
}

export function loadDinnerDraft(kitchen: KitchenProfile): DinnerDraft {
  try {
    const saved: unknown = JSON.parse(
      sessionStorage.getItem(storageKey) ?? "null",
    );
    if (!isRecord(saved)) return emptyDinner;
    const { selected, preview, servingInput, kitchen: profile } = saved;
    if (
      !isRecord(profile) ||
      !Array.isArray(selected) ||
      selected.length < 1 ||
      selected.length > 3 ||
      !selected.every(isSelection) ||
      new Set(selected.map(({ recipe }) => recipe.id)).size !==
        selected.length ||
      new Set(selected.map(({ color }) => color)).size !== selected.length
    ) {
      return emptyDinner;
    }

    const compatible = selected.filter(
      ({ recipe }) => !missingEquipment(recipe, kitchen),
    );
    if (!compatible.length) return emptyDinner;
    const matches =
      sameKitchen(kitchen, profile as KitchenProfile) &&
      compatible.length === selected.length &&
      isPlan(preview) &&
      preview.recipes.length === selected.length &&
      selected.every(({ recipe, color }) =>
        preview.recipes.some(
          ({ id }) => id === recipe.id && preview.dishColors?.[id] === color,
        ),
      );
    return {
      selected: compatible,
      preview: matches ? preview : null,
      servingInput: typeof servingInput === "string" ? servingInput : null,
    };
  } catch {
    return emptyDinner;
  }
}

export function saveDinnerDraft(draft: DinnerDraft, kitchen: KitchenProfile) {
  try {
    if (draft.selected.length === 0) sessionStorage.removeItem(storageKey);
    else
      sessionStorage.setItem(storageKey, JSON.stringify({ ...draft, kitchen }));
  } catch {
    // Если хранилище недоступно, планом по-прежнему можно пользоваться в памяти.
  }
}
