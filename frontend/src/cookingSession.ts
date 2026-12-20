import { feedbackOptions, loadDemo } from "./demoCooking";
import type { Feedback } from "./demoCooking";
import type { KitchenProfile } from "./KitchenSettings";
import { exampleKitchen, examplePlan } from "./planExample";
import {
  dishTone,
  isNonnegativeInteger,
  isPlan,
  isRecord,
  stepKey,
} from "./plans";
import type { Plan, PlannedStep } from "./plans";

export type StepTimer = {
  startedAt: string;
  endsAt: string;
  completedAt: string | null;
  signaledFor?: string;
};

export type CookingSession = {
  version: 1;
  startedAt: string;
  plan: Plan;
  targetServingAt?: string;
  kitchen: KitchenProfile;
  timers: Record<string, StepTimer>;
  actions: number;
  feedback: Feedback | null;
  needsPlan: boolean;
  advanceAfterPlan?: true;
  undo?: {
    key: string;
    at: number;
    timers: Record<string, StepTimer>;
  };
  example?: true;
};

export type CookingAction =
  | { type: "complete" | "completeUntimed" | "start"; key: string }
  | { type: "extend"; key: string; minutes: number };

const isoTime = (value: number) => new Date(value).toISOString();

function isTimestamp(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function isStepTimer(value: unknown, sessionStart: string): value is StepTimer {
  return (
    isRecord(value) &&
    isTimestamp(value.startedAt) &&
    Date.parse(value.startedAt) >= Date.parse(sessionStart) &&
    isTimestamp(value.endsAt) &&
    Date.parse(value.endsAt) >= Date.parse(value.startedAt) &&
    (value.signaledFor === undefined || isTimestamp(value.signaledFor)) &&
    (value.completedAt === null ||
      (isTimestamp(value.completedAt) &&
        Date.parse(value.completedAt) >= Date.parse(value.startedAt)))
  );
}

function isKitchen(value: unknown): value is KitchenProfile {
  return (
    isRecord(value) &&
    isNonnegativeInteger(value.burners) &&
    value.burners >= 1 &&
    value.burners <= 6 &&
    isNonnegativeInteger(value.pots) &&
    isNonnegativeInteger(value.pans) &&
    typeof value.oven === "boolean"
  );
}

function isSession(value: unknown): value is CookingSession {
  if (
    !isRecord(value) ||
    value.version !== 1 ||
    !isTimestamp(value.startedAt) ||
    (value.targetServingAt !== undefined &&
      !isTimestamp(value.targetServingAt)) ||
    !isPlan(value.plan) ||
    !isKitchen(value.kitchen) ||
    !isRecord(value.timers) ||
    !isNonnegativeInteger(value.actions) ||
    (value.feedback !== null &&
      !feedbackOptions.some((option) => option === value.feedback)) ||
    typeof value.needsPlan !== "boolean" ||
    (value.advanceAfterPlan !== undefined && value.advanceAfterPlan !== true) ||
    (value.example !== undefined && value.example !== true)
  ) {
    return false;
  }
  const start = value.startedAt;
  const keys = new Set(value.plan.steps.map(stepKey));
  const validTimers = (timers: unknown) =>
    isRecord(timers) &&
    Object.entries(timers).every(
      ([key, timer]) => keys.has(key) && isStepTimer(timer, start),
    );
  const undo = value.undo;
  return (
    validTimers(value.timers) &&
    (undo === undefined ||
      (isRecord(undo) &&
        typeof undo.key === "string" &&
        keys.has(undo.key) &&
        isNonnegativeInteger(undo.at) &&
        validTimers(undo.timers)))
  );
}

export function decodeCooking(stored: string | null): CookingSession | null {
  try {
    if (stored !== null) {
      const saved: unknown = JSON.parse(stored);
      return isSession(saved) ? saved : null;
    }

    const legacy = loadDemo();
    if (!legacy) return null;
    const converted: CookingSession = {
      version: 1,
      startedAt: isoTime(legacy.startedAt),
      plan: examplePlan,
      kitchen: exampleKitchen,
      timers: Object.fromEntries(
        legacy.timers.map((timer, index) => [
          stepKey(examplePlan.steps[index]),
          {
            startedAt: isoTime(timer.startedAt),
            endsAt: isoTime(timer.endsAt),
            completedAt:
              timer.completedAt === null ? null : isoTime(timer.completedAt),
          },
        ]),
      ),
      actions: legacy.actions,
      feedback: legacy.feedback,
      needsPlan: true,
      example: true,
    };
    return { ...converted, needsPlan: !isFinished(converted) };
  } catch {
    return null;
  }
}

export function isFinished(session: CookingSession) {
  return session.plan.steps.every(
    (step) => !!session.timers[stepKey(step)]?.completedAt,
  );
}

export function plannedStart(session: CookingSession, step: PlannedStep) {
  return Date.parse(session.startedAt) + step.start_seconds * 1000;
}

function startStep(
  session: CookingSession,
  step: PlannedStep,
  now: number,
): CookingSession {
  const timer = {
    startedAt: isoTime(now),
    endsAt: isoTime(now + step.duration_seconds * 1000),
    completedAt: null,
  };
  return {
    ...session,
    timers: { ...session.timers, [stepKey(step)]: timer },
    needsPlan: true,
    advanceAfterPlan: true,
  };
}

export function nextStep(session: CookingSession) {
  return session.plan.steps.find((step) => !session.timers[stepKey(step)]);
}

export function cookingStepsAt(session: CookingSession, now: number) {
  const { plan, timers } = session;
  const running = plan.steps.filter(
    (step) => timers[stepKey(step)]?.completedAt === null,
  );
  const active = running.find((step) => step.active);
  const byDeadline = running.sort(
    (a, b) =>
      Date.parse(timers[stepKey(a)].endsAt) -
      Date.parse(timers[stepKey(b)].endsAt),
  );
  const soonest = byDeadline.at(0);
  const deadline = soonest
    ? Date.parse(timers[stepKey(soonest)].endsAt)
    : Infinity;
  const due = deadline <= now ? soonest : undefined;
  const next = nextStep(session);
  const scheduledAt = next ? plannedStart(session, next) : Infinity;
  const nextAt = next?.can_start && !session.needsPlan ? scheduledAt : Infinity;
  const current =
    due ?? active ?? (next && nextAt < deadline ? next : soonest) ?? next;
  return {
    current,
    byDeadline,
    due,
    next,
    scheduledAt,
    nextAt,
    busy: !!active,
  };
}

export function forecastNotice(
  session: CookingSession,
  now: number,
  failed: boolean,
) {
  const { due } = cookingStepsAt(session, now);
  if (due) {
    const dish = dishLabel(session.plan, due.recipe_id);
    return `Проверьте шаг «${due.name}» (${dish.name}). После подтверждения или продления уточним время подачи.`;
  }
  if (failed) return "План пока не пересчитан";
  if (session.needsPlan) return "Пересчитываем план…";
  if (
    !isFinished(session) &&
    Date.parse(session.startedAt) + session.plan.duration_seconds * 1000 <= now
  ) {
    return "План отстаёт. Продолжите готовку, чтобы уточнить время подачи.";
  }
  return "";
}

function dueStep(session: CookingSession, now: number, key?: string) {
  const step = nextStep(session);
  if (
    session.needsPlan ||
    !step?.can_start ||
    plannedStart(session, step) > now ||
    (key !== undefined && key !== stepKey(step))
  ) {
    return undefined;
  }
  return step;
}

export function startDueStep(
  session: CookingSession,
  now: number,
  key?: string,
) {
  const step = dueStep(session, now, key);
  return step ? startStep(session, step, now) : session;
}

export function newCooking(
  plan: Plan,
  kitchen: KitchenProfile,
  now: number,
  targetServingAt?: string,
): CookingSession {
  return startDueStep(
    {
      version: 1,
      startedAt: isoTime(now),
      targetServingAt,
      plan,
      kitchen,
      timers: {},
      actions: 0,
      feedback: null,
      needsPlan: false,
    },
    now,
  );
}

export function updateCooking(
  session: CookingSession,
  action: CookingAction,
  now: number,
): CookingSession {
  if (action.type === "start") {
    const update = startDueStep(session, now, action.key);
    return update === session
      ? session
      : { ...update, actions: session.actions + 1, undo: undefined };
  }

  let nextTimer: StepTimer;
  if (action.type === "completeUntimed") {
    if (!dueStep(session, now, action.key)?.active) return session;
    // Only the completion was observed. Record a point in the history.
    const at = isoTime(now);
    nextTimer = { startedAt: at, endsAt: at, completedAt: at };
  } else {
    const timer = session.timers[action.key];
    if (!timer || timer.completedAt !== null) return session;
    nextTimer =
      action.type === "extend"
        ? {
            ...timer,
            endsAt: isoTime(
              Math.max(now, Date.parse(timer.endsAt)) + action.minutes * 60_000,
            ),
          }
        : {
            ...timer,
            completedAt: isoTime(Math.max(now, Date.parse(timer.startedAt))),
          };
  }
  const next = {
    ...session,
    undo:
      action.type === "extend"
        ? undefined
        : {
            key: action.key,
            at: now,
            timers: session.timers,
          },
    timers: { ...session.timers, [action.key]: nextTimer },
    actions: session.actions + 1,
  };
  const needsPlan = !isFinished(next);
  return {
    ...next,
    needsPlan,
    advanceAfterPlan:
      needsPlan && (action.type !== "extend" || session.advanceAfterPlan)
        ? true
        : undefined,
  };
}

export const undoWindowMs = 10_000;

export function undoCompletion(
  session: CookingSession,
  expectedAction: number,
  now: number,
): CookingSession {
  const { undo } = session;
  if (
    !undo ||
    session.actions !== expectedAction ||
    now < undo.at ||
    now - undo.at >= undoWindowMs ||
    !session.timers[undo.key]?.completedAt
  )
    return session;

  // Only automatic starts may have occurred since the confirmation. Keep
  // notifications and deadlines of unrelated timers, including in other tabs.
  const timers = Object.fromEntries(
    Object.entries(undo.timers).map(([key, old]) => [
      key,
      key === undo.key ? old : (session.timers[key] ?? old),
    ]),
  );
  return {
    ...session,
    timers,
    undo: undefined,
    feedback: null,
    needsPlan: true,
    advanceAfterPlan: undefined,
    actions: session.actions + 1,
  };
}

export function progressForPlan(session: CookingSession) {
  return session.plan.steps.flatMap((step) => {
    const timer = session.timers[stepKey(step)];
    return timer
      ? [
          {
            recipe_id: step.recipe_id,
            id: step.id,
            started_at: timer.startedAt,
            expected_end_at: timer.endsAt,
            completed_at: timer.completedAt,
          },
        ]
      : [];
  });
}

export function dishLabel(plan: Plan, recipeId: string) {
  const index = plan.recipes.findIndex((dish) => dish.id === recipeId);
  return { name: plan.recipes[index].name, tone: dishTone(plan, index) };
}
