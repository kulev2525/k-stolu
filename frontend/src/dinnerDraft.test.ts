import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyDinner, loadDinnerDraft, saveDinnerDraft } from "./dinnerDraft";
import type { DinnerDraft } from "./dinnerDraft";
import { exampleKitchen, examplePlan } from "./planExample";

const draft: DinnerDraft = {
  selected: examplePlan.recipes.map(({ id, name, ingredients }, index) => ({
    recipe: {
      id,
      name,
      ingredients,
      equipment: [],
      total_minutes: 20,
      active_minutes: 5,
    },
    color: index + 2,
  })),
  preview: {
    ...examplePlan,
    dishColors: { buckwheat: 2, "fried-zucchini": 3 },
  },
  servingInput: "2026-12-17T19:30",
};

describe("ужин до начала готовки", () => {
  beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("сохраняет выбор ещё до расчёта плана", () => {
    const choice = { ...emptyDinner, selected: draft.selected.slice(0, 1) };
    saveDinnerDraft(choice, exampleKitchen);
    expect(loadDinnerDraft(exampleKitchen)).toEqual(choice);
  });

  it("восстанавливает шаги, цвета блюд и желаемое время подачи", () => {
    saveDinnerDraft(draft, exampleKitchen);
    expect(loadDinnerDraft(exampleKitchen)).toEqual(draft);
  });

  it("отбрасывает план для другого набора блюд", () => {
    const changed = { ...draft, selected: draft.selected.slice(1) };
    saveDinnerDraft(changed, exampleKitchen);
    expect(loadDinnerDraft(exampleKitchen)).toEqual({
      ...changed,
      preview: null,
    });
  });

  it("не открывает план для прежнего профиля кухни", () => {
    saveDinnerDraft(draft, exampleKitchen);
    expect(loadDinnerDraft({ ...exampleKitchen, pots: 0 }).preview).toBeNull();
  });

  it("не восстанавливает ужин после сброса", () => {
    saveDinnerDraft(draft, exampleKitchen);
    saveDinnerDraft(emptyDinner, exampleKitchen);
    expect(loadDinnerDraft(exampleKitchen)).toEqual(emptyDinner);
  });

  it("игнорирует повреждённое сохранение", () => {
    vi.spyOn(sessionStorage, "getItem").mockReturnValue("{");
    expect(loadDinnerDraft(exampleKitchen)).toEqual(emptyDinner);
  });
});
