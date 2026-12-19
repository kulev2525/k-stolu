import { useState } from "react";
import { isEquipment } from "./useCatalog";
import type { Equipment } from "./useCatalog";
import { isRecord } from "./plans";

export type Minutes = Record<"preheat" | "prep" | "cook" | "serve", string>;

type DishDraft = {
  name: string;
  ingredients: string;
  equipment: Equipment[];
  temperature: string;
  minutes: Minutes;
  cookActive: boolean;
  instructions: Record<"prep" | "cook" | "serve", string>;
};

const storageKey = "k-stolu:dish-draft:v1";
const initial: DishDraft = {
  name: "",
  ingredients: "",
  equipment: [],
  temperature: "",
  minutes: { preheat: "10", prep: "", cook: "", serve: "1" },
  cookActive: false,
  instructions: { prep: "", cook: "", serve: "" },
};

function validFields(value: unknown, fields: string[]) {
  return (
    isRecord(value) && fields.every((field) => typeof value[field] === "string")
  );
}

export function loadDishDraft(): DishDraft {
  try {
    const saved: unknown = JSON.parse(
      sessionStorage.getItem(storageKey) ?? "null",
    );
    if (
      isRecord(saved) &&
      typeof saved.name === "string" &&
      typeof saved.ingredients === "string" &&
      typeof saved.cookActive === "boolean" &&
      typeof saved.temperature === "string" &&
      Array.isArray(saved.equipment) &&
      saved.equipment.every(isEquipment) &&
      validFields(saved.minutes, Object.keys(initial.minutes)) &&
      validFields(saved.instructions, Object.keys(initial.instructions))
    ) {
      return saved as DishDraft;
    }
  } catch {
    // При недоступном хранилище редактируем в памяти вкладки.
  }
  return initial;
}

// Форма размонтируется при переходе к каталогу, поэтому состояние живёт в App.
export function useDishDraft() {
  const [draft, setDraft] = useState(loadDishDraft);
  const [storageError, setStorageError] = useState(false);

  function save(next: DishDraft) {
    setDraft(next);
    try {
      if (next === initial) sessionStorage.removeItem(storageKey);
      else sessionStorage.setItem(storageKey, JSON.stringify(next));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }

  return {
    draft,
    changed: draft !== initial,
    storageError,
    update: (patch: Partial<DishDraft>) => save({ ...draft, ...patch }),
    clear: () => save(initial),
  };
}
