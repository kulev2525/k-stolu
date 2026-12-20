import { useCallback, useEffect, useRef, useState } from "react";
import {
  decodeCooking,
  isFinished,
  newCooking,
  progressForPlan,
  startDueStep,
  undoCompletion,
  updateCooking,
} from "./cookingSession";
import type {
  CookingAction,
  CookingSession,
  StepTimer,
} from "./cookingSession";
import {
  cookingStorageKey,
  saveCooking,
  withStorageLock,
} from "./cookingStorage";
import type { Feedback } from "./demoCooking";
import type { KitchenProfile } from "./KitchenSettings";
import { PlanRequestError, recalculatePlan } from "./plans";
import type { Plan } from "./plans";
import { enableTimerSound, signalCook } from "./timerSound";

type Snapshot = {
  stored: string | null;
  session: CookingSession | null;
};

function awaitingSignal(timer: StepTimer) {
  return (
    timer.completedAt === null &&
    timer.endsAt !== timer.startedAt &&
    timer.signaledFor !== timer.endsAt
  );
}

function openCooking(): Snapshot {
  try {
    const stored = localStorage.getItem(cookingStorageKey);
    const saved = decodeCooking(stored);
    return {
      stored,
      session: saved ? { ...saved, needsPlan: !isFinished(saved) } : null,
    };
  } catch {
    return { stored: null, session: null };
  }
}

export function useCooking() {
  const [snapshot, setSnapshot] = useState(openCooking);
  const { session } = snapshot;
  const live = useRef(snapshot);
  const [storageError, setStorageError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState<{
    session: CookingSession;
    attempt: number;
    message: string;
  }>();

  const publish = useCallback((next: Snapshot) => {
    live.current = next;
    setSnapshot(next);
  }, []);

  const syncStored = useCallback(() => {
    const stored = localStorage.getItem(cookingStorageKey);
    if (stored !== live.current.stored) {
      publish({ stored, session: decodeCooking(stored) });
    }
  }, [publish]);

  const commit = useCallback(
    (change: (current: CookingSession | null) => CookingSession | null) =>
      withStorageLock(cookingStorageKey, (locked) => {
        let canSave = locked;
        try {
          syncStored();
        } catch {
          canSave = false;
        }
        const current = live.current;
        const next = change(current.session);
        if (next === current.session) return false;
        let stored = current.stored;
        if (canSave) {
          try {
            stored = saveCooking(next);
          } catch {
            canSave = false;
          }
        }
        setStorageError(!canSave);
        publish({ stored, session: next });
        return true;
      }),
    [publish, syncStored],
  );

  useEffect(() => {
    function sync(event?: StorageEvent) {
      if (event && event.key !== cookingStorageKey && event.key !== null)
        return;
      try {
        syncStored();
      } catch {
        // The current tab can still keep the session in memory.
      }
    }
    window.addEventListener("storage", sync);
    sync();
    return () => window.removeEventListener("storage", sync);
  }, [syncStored]);

  const timers = session?.timers;
  const sessionStart = session?.startedAt;
  useEffect(() => {
    if (!timers) return;
    const deadlines = Object.values(timers)
      .filter(awaitingSignal)
      .map((timer) => Date.parse(timer.endsAt));
    if (!deadlines.length) return;
    let active = true;
    let timeout: number;
    function check() {
      if (!active) return;
      window.clearTimeout(timeout);
      const now = Date.now();
      const next = Math.min(...deadlines.filter((at) => at > now));
      if (Number.isFinite(next))
        timeout = window.setTimeout(check, Math.min(next - now, 2_147_483_647));
      if (deadlines.every((at) => at > now)) return;
      void commit((current) => {
        if (!active || !current || current.startedAt !== sessionStart)
          return current;
        const checkedAt = Date.now();
        const due = Object.entries(current.timers).filter(
          ([, timer]) =>
            awaitingSignal(timer) && Date.parse(timer.endsAt) <= checkedAt,
        );
        if (!due.length || !signalCook("timer")) return current;
        const updated = { ...current.timers };
        for (const [key, timer] of due) {
          updated[key] = { ...timer, signaledFor: timer.endsAt };
        }
        return { ...current, timers: updated };
      });
    }
    function onGesture() {
      void enableTimerSound().then(check);
    }
    check();
    window.addEventListener("pageshow", check);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pointerup", onGesture, true);
    window.addEventListener("keydown", onGesture, true);
    return () => {
      active = false;
      window.clearTimeout(timeout);
      window.removeEventListener("pageshow", check);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pointerup", onGesture, true);
      window.removeEventListener("keydown", onGesture, true);
    };
  }, [timers, sessionStart, commit]);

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
      (plan) =>
        commit((current) => {
          if (signal.aborted || current !== session) return current;
          const updated = {
            ...session,
            plan: { ...plan, dishColors: session.plan.dishColors },
            needsPlan: false,
            advanceAfterPlan: undefined,
          };
          return session.advanceAfterPlan
            ? startDueStep(updated, latestStart)
            : updated;
        }),
      (error: unknown) => {
        if (signal.aborted || live.current.session !== session) return;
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
    void commit((current) =>
      current && current.startedAt === session?.startedAt
        ? updateCooking(current, action, now)
        : current,
    );
  }

  function start(
    plan: Plan,
    kitchen: KitchenProfile,
    targetServingAt?: string,
  ) {
    return commit((current) =>
      current?.startedAt === session?.startedAt
        ? newCooking(plan, kitchen, Date.now(), targetServingAt)
        : current,
    );
  }

  function leave() {
    return commit((current) =>
      current?.startedAt === session?.startedAt ? null : current,
    );
  }

  function undo() {
    return commit((current) =>
      session && current?.startedAt === session.startedAt
        ? undoCompletion(current, session.actions, Date.now())
        : current,
    );
  }

  function setFeedback(feedback: Feedback) {
    void commit((current) =>
      current &&
      current.startedAt === session?.startedAt &&
      current.feedback !== feedback
        ? { ...current, feedback, undo: undefined }
        : current,
    );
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
    undo,
    setFeedback,
    storageError,
    planError,
    retryPlan: () => setAttempt((value) => value + 1),
  };
}
