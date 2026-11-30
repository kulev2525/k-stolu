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
  example?: true;
};

export type CookingAction =
  | { type: "complete" | "start"; key: string }
  | { type: "extend"; key: string; minutes: number };

const storageKey = "k-stolu:cooking:v1";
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
    (value.example !== undefined && value.example !== true)
  ) {
    return false;
  }
  const start = value.startedAt;
  const keys = new Set(value.plan.steps.map(stepKey));
  return Object.entries(value.timers).every(
    ([key, timer]) => keys.has(key) && isStepTimer(timer, start),
  );
}

export function loadCooking(): CookingSession | null {
  try {
    const stored = localStorage.getItem(storageKey);
    if (stored !== null) {
      const saved: unknown = JSON.parse(stored);
      return isSession(saved)
        ? { ...saved, needsPlan: !isFinished(saved) }
        : null;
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

export function saveCooking(session: CookingSession | null) {
  localStorage.setItem(storageKey, JSON.stringify(session));
}

export function isFinished(session: CookingSession) {
  return session.plan.steps.every(
    (step) => !!session.timers[stepKey(step)]?.completedAt,
  );
}

export function plannedStart(session: CookingSession, step: PlannedStep) {
  return Date.parse(session.startedAt) + step.start_seconds * 1000;
}

function startStep(session: CookingSession, step: PlannedStep, now: number) {
  const timer = {
    startedAt: isoTime(now),
    endsAt: isoTime(now + step.duration_seconds * 1000),
    completedAt: null,
  };
  return {
    ...session,
    timers: { ...session.timers, [stepKey(step)]: timer },
    needsPlan: true,
  };
}

export function nextStep(session: CookingSession) {
  return session.plan.steps.find((step) => !session.timers[stepKey(step)]);
}

export function startDueStep(
  session: CookingSession,
  now: number,
  key?: string,
) {
  const step = nextStep(session);
  if (
    session.needsPlan ||
    !step?.can_start ||
    plannedStart(session, step) > now ||
    (key !== undefined && key !== stepKey(step))
  ) {
    return session;
  }
  return startStep(session, step, now);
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
) {
  if (action.type === "start") {
    const update = startDueStep(session, now, action.key);
    return update === session
      ? session
      : { ...update, actions: session.actions + 1 };
  }

  const timer = session.timers[action.key];
  if (!timer || timer.completedAt !== null) return session;

  const nextTimer: StepTimer =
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
  const next = {
    ...session,
    timers: { ...session.timers, [action.key]: nextTimer },
    actions: session.actions + 1,
  };
  return { ...next, needsPlan: !isFinished(next) };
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
