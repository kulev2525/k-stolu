import { ArrowLeft, Check, ChevronDown, Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent } from "react";
import { dishLabel, nextStep, plannedStart } from "./cookingSession";
import type { CookingAction, CookingSession } from "./cookingSession";
import { CountdownRing } from "./Plate";
import { stepKey } from "./plans";
import type { PlannedStep } from "./plans";
import { clockText, dayAndTime, durationText, elapsedClock } from "./timeText";
import { enableTimerSound, signalCook, vibrate } from "./timerSound";
import { KeepScreenOn } from "./KeepScreenOn";

function secondsUntil(timestamp: number, now: number) {
  return Math.max(0, Math.ceil((timestamp - now) / 1000));
}

function blockRepeat(event: KeyboardEvent<HTMLButtonElement>) {
  if (event.repeat) event.preventDefault();
}

function DishTag({ dish }: { dish: ReturnType<typeof dishLabel> }) {
  return <span className={`cook-dish-tag ${dish.tone}`}>{dish.name}</span>;
}

function StepDuration({ step }: { step: PlannedStep }) {
  return (
    <p className="cook-duration">
      {step.active ? "Займёт" : "Готовится само"}{" "}
      <strong>{durationText(step.duration_seconds)}</strong>
    </p>
  );
}

function StepTemperature({ step }: { step: PlannedStep }) {
  if (step.temperature_celsius === null) return null;
  return (
    <p className="cook-temperature">Духовка · {step.temperature_celsius} °C</p>
  );
}

function StepStartTime({
  at,
  now,
  canStart,
  countdown = true,
}: {
  at: number;
  now: number;
  canStart: boolean;
  countdown?: boolean;
}) {
  if (at <= now) {
    return canStart ? null : (
      <p className="cook-step-start">После завершения предыдущего шага</p>
    );
  }
  const when =
    new Date(at).toDateString() === new Date(now).toDateString()
      ? `в ${clockText(at)}`
      : dayAndTime(at, now);
  return (
    <p className="cook-step-start">
      <span>
        {canStart ? "Начать" : "По плану"}{" "}
        <time dateTime={new Date(at).toISOString()}>{when}</time>
      </span>
      {countdown && (
        <span role="timer" aria-label="До начала по плану">
          · через {elapsedClock(secondsUntil(at, now))}
        </span>
      )}
    </p>
  );
}

type Act = (
  event: MouseEvent<HTMLButtonElement>,
  action: CookingAction,
) => void;

const maximumExtension = 60;

function ExtendTimer({ step, onAction }: { step: PlannedStep; onAction: Act }) {
  const [custom, setCustom] = useState(1);
  return (
    <div className="cook-extend">
      {([2, 5] as const).map((minutes) => (
        <button
          className="button"
          key={minutes}
          type="button"
          onKeyDown={blockRepeat}
          onClick={(event) =>
            onAction(event, { type: "extend", key: stepKey(step), minutes })
          }
        >
          +{minutes} мин
        </button>
      ))}
      <div className="cook-custom" role="group" aria-label="Другое время">
        <button
          className="icon-button"
          type="button"
          aria-label="На минуту меньше"
          disabled={custom <= 1}
          onClick={() => setCustom(custom - 1)}
        >
          <Minus size={18} aria-hidden="true" />
        </button>
        <output aria-live="polite">{custom} мин</output>
        <button
          className="icon-button"
          type="button"
          aria-label="На минуту больше"
          disabled={custom >= maximumExtension}
          onClick={() => setCustom(custom + 1)}
        >
          <Plus size={18} aria-hidden="true" />
        </button>
        <button
          className="button"
          type="button"
          onKeyDown={blockRepeat}
          onClick={(event) =>
            onAction(event, {
              type: "extend",
              key: stepKey(step),
              minutes: custom,
            })
          }
        >
          Добавить
        </button>
      </div>
    </div>
  );
}

export function CookingNow({
  session,
  storageError,
  planError,
  onRetry,
  onAction,
  onBack,
}: {
  session: CookingSession;
  storageError: boolean;
  planError: string;
  onRetry: () => void;
  onAction: (action: CookingAction, now: number) => void;
  onBack: () => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const lastAction = useRef(-Infinity);
  const sounded = useRef(new Map<string, string>());
  const announced = useRef(new Map<string, "waiting" | "soon" | "now">());
  const [now, setNow] = useState(Date.now);
  const { plan, timers } = session;

  useEffect(() => {
    title.current?.focus();
    const ticker = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(ticker);
  }, []);

  useEffect(() => {
    let expired = false;
    for (const [key, timer] of Object.entries(timers)) {
      if (
        timer.completedAt === null &&
        timer.startedAt !== timer.endsAt &&
        Date.parse(timer.endsAt) <= now &&
        sounded.current.get(key) !== timer.endsAt
      ) {
        sounded.current.set(key, timer.endsAt);
        expired = true;
      }
    }
    if (expired) signalCook("timer");
  }, [now, timers]);

  const running = plan.steps.filter(
    (step) => timers[stepKey(step)]?.completedAt === null,
  );
  const active = running.find((step) => step.active);
  const byDeadline = [...running].sort(
    (a, b) =>
      Date.parse(timers[stepKey(a)].endsAt) -
      Date.parse(timers[stepKey(b)].endsAt),
  );
  const soonest = byDeadline[0];
  const deadline = soonest
    ? Date.parse(timers[stepKey(soonest)].endsAt)
    : Infinity;
  const due = deadline <= now ? soonest : undefined;
  const next = nextStep(session);
  const scheduledAt = next ? plannedStart(session, next) : Infinity;
  const nextAt = next?.can_start && !session.needsPlan ? scheduledAt : Infinity;
  const nextKey = next ? stepKey(next) : "";
  const busy = active !== undefined;

  // Сигнал о шаге нужен, только если человек его ждал. Начатое сразу не дублируем.
  useEffect(() => {
    if (!nextKey || busy || !Number.isFinite(nextAt)) return;
    const left = nextAt - now;
    const stage = announced.current.get(nextKey);
    if (left > 60_000) announced.current.set(nextKey, "waiting");
    else if (left > 0 && stage === undefined)
      announced.current.set(nextKey, "soon");
    else if (left > 0 && stage === "waiting") {
      announced.current.set(nextKey, "soon");
      signalCook("soon");
    } else if (left <= 0 && stage !== undefined && stage !== "now") {
      announced.current.set(nextKey, "now");
      signalCook("now");
    }
  }, [nextKey, nextAt, now, busy]);

  const current =
    due ?? active ?? (next && nextAt < deadline ? next : soonest) ?? next;
  if (!current) return null;

  const currentKey = stepKey(current);
  const timer = timers[currentKey];
  const dish = dishLabel(plan, current.recipe_id);
  const readyToStart = !timer && nextAt <= now;
  const waitingForStep = !timer && !readyToStart;
  const cookingItself = timer && !current.active && !due;
  const expired =
    timer &&
    timer.endsAt !== timer.startedAt &&
    Date.parse(timer.endsAt) <= now;
  const heading = waitingForStep
    ? Number.isFinite(nextAt)
      ? "Пока можно подождать"
      : "Подождите с началом шага"
    : cookingItself
      ? "Дождитесь таймера"
      : expired && !current.active
        ? "Проверьте готовность"
        : current.name;
  // Если дальше шаг идёт сам, показываем и ближайшее действие человека.
  const ownAction =
    next && !next.active
      ? plan.steps.find((step) => step.active && !timers[stepKey(step)])
      : undefined;
  const upcoming = [next, ownAction].filter(
    (step): step is PlannedStep => step !== undefined && step !== current,
  );
  const others = byDeadline.filter((step) => step !== current);
  const confirms = Object.values(timers).filter(
    (timer) => timer.completedAt,
  ).length;
  // Кольцо ожидания отсчитывает время от последней отметки до начала шага.
  const waitingSince = Math.max(
    Date.parse(session.startedAt),
    ...Object.values(timers).map((timer) =>
      Date.parse(timer.completedAt ?? timer.startedAt),
    ),
  );
  const servingTime =
    Date.parse(session.startedAt) + plan.duration_seconds * 1000;

  function act(event: MouseEvent<HTMLButtonElement>, action: CookingAction) {
    const eventTime = performance.now();
    if (event.detail > 1 || eventTime - lastAction.current < 400) return;
    lastAction.current = eventTime;
    enableTimerSound();
    vibrate(20);
    const actual = Date.now();
    setNow(actual);
    onAction(action, actual);
  }

  return (
    <main className="shell page plan-page cooking-page">
      <div className="cook-layout">
        <section
          className={`cook-current${expired ? " is-due" : ""}`}
          aria-labelledby="current-step"
        >
          <div className="cook-meta">
            <p>Сейчас {!waitingForStep && <DishTag dish={dish} />}</p>
          </div>
          <div className="cook-meta cook-progress">
            {plan.steps.map((step, index) => (
              <i
                key={stepKey(step)}
                className={index < confirms ? "is-done" : undefined}
                aria-hidden="true"
              />
            ))}
            <span>
              Готово {confirms} из {plan.steps.length}
            </span>
          </div>
          <h1 id="current-step" ref={title} tabIndex={-1} aria-live="polite">
            <span className="step-title" key={`${currentKey} ${heading}`}>
              {heading}
            </span>
          </h1>
          {waitingForStep ? (
            <p className="cook-instruction">
              <strong>
                Дальше <DishTag dish={dish} />
              </strong>
              {current.name}
            </p>
          ) : (
            (cookingItself || (expired && !current.active)) && (
              <p className="cook-instruction">{current.name}</p>
            )
          )}
          {!timer && <StepDuration step={current} />}
          <StepTemperature step={current} />
          {waitingForStep && !session.needsPlan && next && (
            <StepStartTime
              at={scheduledAt}
              now={now}
              canStart={next.can_start}
              countdown={!Number.isFinite(nextAt)}
            />
          )}
          {waitingForStep && Number.isFinite(nextAt) && (
            <CountdownRing
              key={`wait ${currentKey}`}
              seconds={secondsUntil(nextAt, now)}
              total={(nextAt - waitingSince) / 1000}
              label="до начала шага"
              tone={dish.tone}
              expired={false}
            />
          )}
          {timer && timer.endsAt !== timer.startedAt && (
            <CountdownRing
              key={`ring ${currentKey}`}
              seconds={secondsUntil(Date.parse(timer.endsAt), now)}
              total={
                (Date.parse(timer.endsAt) - Date.parse(timer.startedAt)) / 1000
              }
              label={
                expired
                  ? "время вышло"
                  : cookingItself
                    ? "до проверки готовности"
                    : "по таймеру"
              }
              tone={dish.tone}
              expired={expired === true}
            />
          )}
          {expired && current.active && (
            <p className="cook-instruction">
              Время вышло. Завершите шаг или продлите таймер.
            </p>
          )}
          {timer ? (
            <div className="cook-controls" key={currentKey}>
              {!cookingItself && (
                <button
                  className="button cook-primary cook-done"
                  type="button"
                  onKeyDown={blockRepeat}
                  onClick={(event) =>
                    act(event, { type: "complete", key: currentKey })
                  }
                >
                  <Check size={20} aria-hidden="true" />
                  {!current.active && expired
                    ? "Подтвердить готовность"
                    : "Готово"}
                </button>
              )}
              <details className="cook-options">
                <summary>
                  {cookingItself ? "Управление таймером" : "Изменить таймер"}{" "}
                  <ChevronDown size={16} aria-hidden="true" />
                </summary>
                <ExtendTimer step={current} onAction={act} />
                {cookingItself && (
                  <button
                    className="button cook-early"
                    type="button"
                    onKeyDown={blockRepeat}
                    onClick={(event) =>
                      act(event, { type: "complete", key: currentKey })
                    }
                  >
                    Уже готово
                  </button>
                )}
              </details>
            </div>
          ) : (
            readyToStart && (
              <button
                className="button cook-primary cook-start"
                type="button"
                onKeyDown={blockRepeat}
                onClick={(event) =>
                  act(event, { type: "start", key: currentKey })
                }
              >
                Начать шаг
              </button>
            )
          )}
        </section>

        {(others.length > 0 || upcoming.length > 0) && (
          <div className="cook-sidebar">
            {others.map((step) => {
              const key = stepKey(step);
              const remaining = secondsUntil(
                Date.parse(timers[key].endsAt),
                now,
              );
              const backgroundDish = dishLabel(plan, step.recipe_id);
              const startedAt = Date.parse(timers[key].startedAt);
              const total = (Date.parse(timers[key].endsAt) - startedAt) / 1000;
              const elapsed = total > 0 ? 1 - remaining / total : 1;
              return (
                <details
                  className={`cook-background ${backgroundDish.tone}${remaining === 0 ? " is-due" : ""}`}
                  key={key}
                >
                  <summary>
                    <span>
                      <small>
                        {remaining === 0
                          ? "Требует проверки"
                          : step.active
                            ? "В работе"
                            : "Готовится само"}
                      </small>
                      <strong>
                        <DishTag dish={backgroundDish} />
                      </strong>
                      <span className="cook-background-step">{step.name}</span>
                    </span>
                    <span
                      className="cook-remaining"
                      role="timer"
                      aria-label={`Осталось: ${backgroundDish.name}`}
                    >
                      {elapsedClock(remaining)}
                    </span>
                    <ChevronDown size={18} aria-hidden="true" />
                    <span className="cook-background-bar" aria-hidden="true">
                      <i style={{ width: `${100 * Math.max(0, elapsed)}%` }} />
                    </span>
                  </summary>
                  <div className="cook-background-body">
                    <StepTemperature step={step} />
                    <button
                      className="button"
                      type="button"
                      onKeyDown={blockRepeat}
                      onClick={(event) => act(event, { type: "complete", key })}
                    >
                      Подтвердить готовность
                    </button>
                    <ExtendTimer step={step} onAction={act} />
                  </div>
                </details>
              );
            })}
            {upcoming.map((step) => {
              const key = stepKey(step);
              const alongside =
                step === ownAction &&
                next !== undefined &&
                step.start_seconds < next.start_seconds + next.duration_seconds;
              return (
                <section
                  className="cook-next"
                  aria-labelledby={`next-${step.recipe_id}-${step.id}`}
                  key={key}
                >
                  <h2 id={`next-${step.recipe_id}-${step.id}`}>
                    {step === next
                      ? "Дальше"
                      : alongside
                        ? "В это время"
                        : "Затем"}{" "}
                    <DishTag dish={dishLabel(plan, step.recipe_id)} />
                  </h2>
                  <p>{step.name}</p>
                  <StepDuration step={step} />
                  <StepTemperature step={step} />
                  {!session.needsPlan && (
                    <StepStartTime
                      at={plannedStart(session, step)}
                      now={now}
                      canStart={step.can_start}
                    />
                  )}
                  {step === next && nextAt <= now && (
                    <button
                      className="button cook-start"
                      type="button"
                      onKeyDown={blockRepeat}
                      onClick={(event) => act(event, { type: "start", key })}
                    >
                      Начать шаг
                    </button>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>

      {planError && (
        <div className="plan-panel cook-plan-error">
          <p className="error-message" role="alert">
            {planError}
          </p>
          <button className="button" type="button" onClick={onRetry}>
            Повторить расчёт
          </button>
        </div>
      )}
      <p className="cook-forecast" role="status">
        {planError
          ? "План пока не пересчитан"
          : session.needsPlan
            ? "Пересчитываем план…"
            : due
              ? "Уточним время подачи после проверки готовности"
              : `Подача около ${clockText(servingTime)}`}
      </p>
      <div className="cook-toolbar">
        <button className="button plan-back" type="button" onClick={onBack}>
          <ArrowLeft size={18} aria-hidden="true" />К плану
        </button>
        <KeepScreenOn sessionId={session.startedAt} />
      </div>
      {storageError && (
        <p className="session-storage-error" role="alert">
          Браузер не смог сохранить ход готовки.
        </p>
      )}
    </main>
  );
}
