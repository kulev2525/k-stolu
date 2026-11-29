import { useCallback, useEffect, useRef, useState } from "react";
import {
  loadCooking,
  newCooking,
  progressForPlan,
  saveCooking,
  startDueStep,
  updateCooking,
} from "./cookingSession";
import type { CookingAction, CookingSession } from "./cookingSession";
import type { Feedback } from "./demoCooking";
import type { KitchenProfile } from "./KitchenSettings";
import { PlanRequestError, recalculatePlan } from "./plans";
import type { Plan } from "./plans";

export function useCooking() {
  const [session, setSession] = useState(loadCooking);
  const live = useRef(session);
  const advance = useRef<CookingSession | null>(null);
  const [storageError, setStorageError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState<{
    session: CookingSession;
    attempt: number;
    message: string;
  }>();

  const commit = useCallback((next: CookingSession | null) => {
    if (next === live.current) return;
    try {
      saveCooking(next);
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
    live.current = next;
    setSession(next);
  }, []);

  useEffect(() => {
    if (!session?.needsPlan) return;
    const controller = new AbortController();
    const { signal } = controller;
    const latestStart = Math.max(
      Date.parse(session.startedAt),
      ...Object.values(session.timers).map((timer) =>
        Date.parse(timer.completedAt ?? timer.startedAt),
      ),
    );
    void recalculatePlan(
      {
        recipes: session.plan.recipes,
        kitchen: session.kitchen,
        started_at: session.startedAt,
        now: new Date(Math.max(Date.now(), latestStart)).toISOString(),
        progress: progressForPlan(session),
      },
      signal,
    ).then(
      (plan) => {
        if (signal.aborted || live.current !== session) return;
        const updated = {
          ...session,
          plan: { ...plan, dishColors: session.plan.dishColors },
          needsPlan: false,
        };
        const shouldAdvance = advance.current === session;
        advance.current = null;
        commit(shouldAdvance ? startDueStep(updated, Date.now()) : updated);
      },
      (error: unknown) => {
        if (signal.aborted || live.current !== session) return;
        setFailure({
          session,
          attempt,
          message:
            error instanceof PlanRequestError
              ? error.message
              : "Проверьте подключение.",
        });
      },
    );
    return () => controller.abort();
  }, [session, attempt, commit]);

  function act(action: CookingAction, now: number) {
    const current = live.current;
    if (!current) return;
    const next = updateCooking(current, action, now);
    if (next === current) return;
    advance.current =
      action.type === "complete" && next.needsPlan ? next : null;
    commit(next);
  }

  function start(
    plan: Plan,
    kitchen: KitchenProfile,
    targetServingAt?: string,
  ) {
    advance.current = null;
    commit(newCooking(plan, kitchen, Date.now(), targetServingAt));
  }

  function leave() {
    advance.current = null;
    commit(null);
  }

  function setFeedback(feedback: Feedback) {
    const current = live.current;
    if (current && current.feedback !== feedback)
      commit({ ...current, feedback });
  }

  const planError =
    failure?.session === session && failure?.attempt === attempt
      ? failure.message
      : "";
  return {
    session,
    act,
    start,
    leave,
    setFeedback,
    storageError,
    planError,
    retryPlan: () => setAttempt((value) => value + 1),
  };
}
