import type { Equipment, Recipe } from "./useCatalog";

export type KitchenProfile = {
  burners: number;
  pots: number;
  pans: number;
  oven: boolean;
};

type KitchenCount = Exclude<keyof KitchenProfile, "oven">;

export const kitchenKey = "k-stolu:kitchen:v1";
const defaultKitchen: KitchenProfile = {
  burners: 4,
  pots: 2,
  pans: 1,
  oven: true,
};

export const equipment: {
  key: KitchenCount;
  label: string;
  minimum: number;
  maximum: number;
}[] = [
  { key: "burners", label: "Конфорки", minimum: 1, maximum: 6 },
  {
    key: "pots",
    label: "Кастрюли",
    minimum: 0,
    maximum: Number.MAX_SAFE_INTEGER,
  },
  {
    key: "pans",
    label: "Сковороды",
    minimum: 0,
    maximum: Number.MAX_SAFE_INTEGER,
  },
];

export function loadKitchen(): KitchenProfile {
  try {
    const stored: unknown = JSON.parse(
      localStorage.getItem(kitchenKey) ?? "null",
    );
    if (!stored || typeof stored !== "object") return defaultKitchen;

    const profile = { ...defaultKitchen };
    for (const { key, minimum, maximum } of equipment) {
      const amount = (stored as Partial<KitchenProfile>)[key];
      if (
        typeof amount === "number" &&
        Number.isSafeInteger(amount) &&
        amount >= minimum &&
        amount <= maximum
      ) {
        profile[key] = amount;
      }
    }
    if ("oven" in stored && typeof stored.oven === "boolean") {
      profile.oven = stored.oven;
    }
    return profile;
  } catch {
    return defaultKitchen;
  }
}

const equipmentNames: Record<Equipment, string> = {
  burner: "плита",
  pot: "кастрюля",
  pan: "сковорода",
  oven: "духовка",
};

export function describeTools(recipe: Recipe) {
  return recipe.equipment.map((item) => equipmentNames[item]).join(", ");
}

/** Чего из нужного блюду нет на кухне. Пустая строка — всё есть. */
export function missingEquipment(recipe: Recipe, kitchen: KitchenProfile) {
  const missing: Record<Equipment, boolean> = {
    burner: kitchen.burners < 1,
    pot: kitchen.pots < 1,
    pan: kitchen.pans < 1,
    oven: !kitchen.oven,
  };
  const lacking = recipe.equipment.filter((item) => missing[item]);
  return lacking.length
    ? `${lacking.length > 1 ? "Нужны" : "Нужна"} ${lacking.map((item) => equipmentNames[item]).join(" и ")}`
    : "";
}

export function sameKitchen(a: KitchenProfile, b: KitchenProfile) {
  return (
    a.burners === b.burners &&
    a.pots === b.pots &&
    a.pans === b.pans &&
    a.oven === b.oven
  );
}

export function incompatibleDishes(recipes: Recipe[], kitchen: KitchenProfile) {
  return recipes
    .filter((recipe) => missingEquipment(recipe, kitchen))
    .map(
      (recipe) =>
        `«${recipe.name}» — ${missingEquipment(recipe, kitchen).toLowerCase()}`,
    );
}
