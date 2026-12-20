import { describe, expect, it, vi } from "vitest";
import {
  cookingStepsAt,
  decodeCooking,
  isFinished,
  newCooking,
  progressForPlan,
  updateCooking,
  undoCompletion,
  undoWindowMs,
  forecastNotice,
} from "./cookingSession";
import type { CookingSession } from "./cookingSession";
import { cookingStorageKey, saveCooking } from "./cookingStorage";
import { exampleKitchen, examplePlan } from "./planExample";
import { stepKey } from "./plans";
import type { Plan } from "./plans";

const start = Date.parse("2026-12-03T17:00:00.000Z");
const minute = 60_000;

// Сервер разрешает начать только первый шаг гречки.
const plan: Plan = {
  ...examplePlan,
  steps: examplePlan.steps.map((step) => ({
    ...step,
    can_start: step.id === "rinse",
  })),
};
const rinse = stepKey({ recipe_id: "buckwheat", id: "rinse" });
const boil = stepKey({ recipe_id: "buckwheat", id: "boil" });

function begin(): CookingSession {
  return newCooking(plan, exampleKitchen, start);
}

describe("отмена последнего подтверждения", () => {
  it("возвращает исходный таймер и не сдвигает параллельный", () => {
    const initial = begin();
    const other = stepKey(
      plan.steps.find((s) => s.recipe_id === "fried-zucchini")!,
    );
    initial.timers[other] = {
      ...initial.timers[rinse],
      endsAt: new Date(start + 300000).toISOString(),
    };
    const done = updateCooking(
      initial,
      { type: "complete", key: rinse },
      start + 500,
    );
    const restored = decodeCooking(JSON.stringify(done))!;
    const next = {
      ...restored,
      timers: { ...restored.timers, [boil]: initial.timers[rinse] },
    };
    const undo = undoCompletion(next, done.actions, start + 2000);
    expect(undo.timers).toEqual(initial.timers);
    expect(undo.needsPlan).toBe(true);
    expect(undo.undo).toBeUndefined();
  });

  it("отвергает устаревшую отмену и отмену после продления", () => {
    const done = updateCooking(
      begin(),
      { type: "complete", key: rinse },
      start,
    );
    expect(undoCompletion(done, done.actions, start + undoWindowMs)).toBe(done);
    expect(undoCompletion(done, done.actions - 1, start + 1)).toBe(done);
    const next = {
      ...done,
      timers: { ...done.timers, [boil]: begin().timers[rinse] },
    };
    const extended = updateCooking(
      next,
      { type: "extend", key: boil, minutes: 2 },
      start + 500,
    );
    expect(undoCompletion(extended, done.actions, start + 1200)).toBe(extended);
    expect(extended.undo).toBeUndefined();
  });

  it("не показывает просроченную подачу и называет задержанный шаг", () => {
    const notice = forecastNotice(
      { ...begin(), needsPlan: false },
      start + 30 * minute,
      false,
    );
    expect(notice).toContain(plan.steps[0].name);
    expect(notice).toContain(plan.recipes[0].name);
  });
});

describe("начало готовки", () => {
  it("сразу запускает таймер первого доступного шага", () => {
    const session = begin();

    expect(session.timers[rinse]).toEqual({
      startedAt: new Date(start).toISOString(),
      endsAt: new Date(start + 2 * minute).toISOString(),
      completedAt: null,
    });
    expect(session.needsPlan).toBe(true);
    expect(session.advanceAfterPlan).toBe(true);
  });

  it("не запускает шаг, который сервер не разрешил начать", () => {
    const session = { ...begin(), needsPlan: false };

    const update = updateCooking(
      session,
      { type: "start", key: boil },
      start + 10 * minute,
    );

    expect(update).toBe(session);
  });
});

describe("кнопки «Готово» и «+N мин» (F11)", () => {
  it("засчитывает повторное нажатие «Готово» один раз", () => {
    const at = start + minute;
    const once = updateCooking(begin(), { type: "complete", key: rinse }, at);
    const twice = updateCooking(once, { type: "complete", key: rinse }, at);

    expect(once.timers[rinse].completedAt).toBe(new Date(at).toISOString());
    expect(once.actions).toBe(1);
    expect(twice).toBe(once);
  });

  it("продлевает таймер от его окончания, пока оно не наступило", () => {
    const extended = updateCooking(
      begin(),
      { type: "extend", key: rinse, minutes: 2 },
      start + minute,
    );

    expect(extended.timers[rinse].endsAt).toBe(
      new Date(start + 4 * minute).toISOString(),
    );
  });

  it("продлевает истёкший таймер от текущего момента", () => {
    const now = start + 10 * minute;
    const extended = updateCooking(
      begin(),
      { type: "extend", key: rinse, minutes: 5 },
      now,
    );

    expect(extended.timers[rinse].endsAt).toBe(
      new Date(now + 5 * minute).toISOString(),
    );
  });

  it("после подтверждения шага запрашивает пересчёт плана", () => {
    const done = updateCooking(
      { ...begin(), needsPlan: false, advanceAfterPlan: undefined },
      { type: "complete", key: rinse },
      start + 2 * minute,
    );

    expect(done.needsPlan).toBe(true);
    expect(done.advanceAfterPlan).toBe(true);
  });
});

describe("текущий шаг", () => {
  it("показывает истёкший таймер первым, пока его не подтвердили", () => {
    const view = cookingStepsAt(begin(), start + 3 * minute);

    expect(view.due && stepKey(view.due)).toBe(rinse);
    expect(view.current && stepKey(view.current)).toBe(rinse);
  });
});

describe("сохранение и восстановление сессии (F13)", () => {
  it("восстанавливает сохранённую сессию без изменений", () => {
    const session = updateCooking(
      begin(),
      { type: "extend", key: rinse, minutes: 2 },
      start + minute,
    );

    expect(decodeCooking(JSON.stringify(session))).toEqual(session);
  });

  it.each([
    ["повреждённый JSON", "{"],
    ["неизвестная версия", JSON.stringify({ ...begin(), version: 2 })],
    [
      "таймер чужого шага",
      JSON.stringify({
        ...begin(),
        timers: { ...begin().timers, '["soup","boil"]': begin().timers[rinse] },
      }),
    ],
    [
      "таймер раньше начала ужина",
      JSON.stringify({
        ...begin(),
        timers: {
          [rinse]: {
            startedAt: new Date(start - minute).toISOString(),
            endsAt: new Date(start).toISOString(),
            completedAt: null,
          },
        },
      }),
    ],
  ])("отклоняет сохранение: %s", (_, stored) => {
    expect(decodeCooking(stored)).toBeNull();
  });

  it("передаёт серверу время начала и завершения шагов", () => {
    const done = updateCooking(
      begin(),
      { type: "complete", key: rinse },
      start + 2 * minute,
    );

    expect(progressForPlan(done)).toEqual([
      {
        recipe_id: "buckwheat",
        id: "rinse",
        started_at: new Date(start).toISOString(),
        expected_end_at: new Date(start + 2 * minute).toISOString(),
        completed_at: new Date(start + 2 * minute).toISOString(),
      },
    ]);
  });
});

describe("завершение ужина", () => {
  it("после прерывания не восстанавливает таймеры даже при наличии старой демосессии", () => {
    const data = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
    });
    try {
      data.set(
        "k-stolu:demo-cooking:v1",
        JSON.stringify({
          startedAt: start,
          timers: [
            { startedAt: start, endsAt: start + minute, completedAt: null },
          ],
          actions: 0,
          feedback: null,
        }),
      );
      const reload = () =>
        decodeCooking(localStorage.getItem(cookingStorageKey));
      expect(reload()?.example).toBe(true);
      saveCooking(begin());
      expect(reload()?.timers[rinse]).toBeDefined();
      saveCooking(null);
      expect(reload()).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("считает ужин законченным, когда подтверждены все шаги", () => {
    const at = new Date(start).toISOString();
    const timers = Object.fromEntries(
      plan.steps.map((step) => [
        stepKey(step),
        { startedAt: at, endsAt: at, completedAt: at },
      ]),
    );

    expect(isFinished(begin())).toBe(false);
    expect(isFinished({ ...begin(), timers })).toBe(true);
  });
});
