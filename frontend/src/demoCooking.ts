import { exampleSteps } from "./planExample";

type LegacyTimer = {
  startedAt: number;
  endsAt: number;
  completedAt: number | null;
};

export const feedbackOptions = ["Да", "Не все", "Нет"] as const;
export type Feedback = (typeof feedbackOptions)[number];

type DemoSession = {
  startedAt: number;
  timers: LegacyTimer[];
  actions: number;
  feedback: Feedback | null;
};

const storageKey = "k-stolu:demo-cooking:v1";

function isTimestamp(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= 8.64e15
  );
}

function validTimer(value: unknown): value is LegacyTimer {
  if (!value || typeof value !== "object") return false;
  const timer = value as Partial<LegacyTimer>;
  return (
    isTimestamp(timer.startedAt) &&
    isTimestamp(timer.endsAt) &&
    timer.endsAt > timer.startedAt &&
    (timer.completedAt === null ||
      (isTimestamp(timer.completedAt) && timer.completedAt >= timer.startedAt))
  );
}

export function loadDemo(): DemoSession | null {
  try {
    const value: unknown = JSON.parse(
      localStorage.getItem(storageKey) ?? "null",
    );
    if (!value || typeof value !== "object") return null;
    const saved = value as Partial<DemoSession>;
    if (
      !isTimestamp(saved.startedAt) ||
      !Array.isArray(saved.timers) ||
      !saved.timers.length ||
      saved.timers.length > exampleSteps.length ||
      !saved.timers.every(validTimer) ||
      saved.timers[0].startedAt !== saved.startedAt ||
      typeof saved.actions !== "number" ||
      !Number.isSafeInteger(saved.actions) ||
      saved.actions < 0 ||
      (saved.feedback !== null &&
        !feedbackOptions.includes(saved.feedback as Feedback))
    ) {
      return null;
    }
    return saved as DemoSession;
  } catch {
    return null;
  }
}
