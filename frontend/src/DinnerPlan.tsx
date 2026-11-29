import { ArrowLeft, ArrowRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CookingTimeline } from "./CookingTimeline";
import { dishTone, stepEnd, stepKey } from "./plans";
import type { Plan } from "./plans";
import {
  clockText,
  dayAndTime,
  durationText,
  elapsedClock,
  localMinute,
} from "./timeText";

export function DinnerPlan({
  plan,
  startedAt,
  targetServingAt,
  servingInput,
  onServingInput,
  example,
  updating,
  onBack,
  onCook,
  actionLabel,
}: {
  plan: Plan;
  startedAt?: string;
  targetServingAt?: string;
  servingInput: string | null;
  onServingInput: (value: string | null) => void;
  example?: boolean;
  updating?: boolean;
  onBack: () => void;
  onCook: (target?: string) => void;
  actionLabel: string;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const targetField = useRef<HTMLInputElement>(null);
  const scheduleButton = useRef<HTMLButtonElement>(null);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    title.current?.focus();
  }, []);

  useEffect(() => {
    if (startedAt) return;
    const ticker = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(ticker);
  }, [startedAt]);

  const lanes = plan.recipes.map((dish, index) => {
    const laneSteps = plan.steps.filter((step) => step.recipe_id === dish.id);
    return {
      ...dish,
      tone: dishTone(plan, index),
      steps: laneSteps,
      end: Math.max(...laneSteps.map(stepEnd)),
    };
  });
  const finishTimes = lanes.map((lane) => lane.end);
  const duration = plan.duration_seconds;
  const servingGap = duration - Math.min(...finishTimes);
  const active = plan.steps.reduce(
    (sum, step) => sum + (step.active ? step.duration_seconds : 0),
    0,
  );
  const dishInfo = new Map(lanes.map((lane) => [lane.id, lane]));
  const servingTime =
    (startedAt ? Date.parse(startedAt) : now) + duration * 1000;
  const scheduling = !startedAt && servingInput !== null;
  const parsed = servingInput ? Date.parse(servingInput) : NaN;
  const target =
    scheduling &&
    Number.isFinite(parsed) &&
    localMinute(parsed) === servingInput
      ? parsed
      : null;
  const idealStart = target === null ? null : target - duration * 1000;
  const origin = startedAt
    ? Date.parse(startedAt)
    : Math.max(now, idealStart ?? now);

  return (
    <main className="shell page plan-page">
      <button className="button plan-back" type="button" onClick={onBack}>
        <ArrowLeft size={18} aria-hidden="true" />К выбору блюд
      </button>

      <div className="intro plan-intro">
        <div>
          <h1 ref={title} tabIndex={-1}>
            {example ? "Пример плана ужина" : "План ужина"}
          </h1>
          <button
            className="button plan-cook"
            type="button"
            disabled={scheduling && target === null}
            onClick={() =>
              onCook(
                target === null ? undefined : new Date(target).toISOString(),
              )
            }
          >
            {scheduling && actionLabel === "Начать готовку"
              ? "Начать готовку сейчас"
              : actionLabel}
            <ArrowRight size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="plan-serving">
          {scheduling ? (
            <>
              <label htmlFor="serving-target">Подать к</label>
              <input
                ref={targetField}
                id="serving-target"
                type="datetime-local"
                value={servingInput ?? ""}
                onChange={(event) => onServingInput(event.currentTarget.value)}
                aria-describedby="serving-guidance"
              />
              <p id="serving-guidance" role="status">
                {idealStart === null
                  ? "Укажите дату и время подачи."
                  : idealStart < now - (now % 60_000)
                    ? `Если начать сейчас, ужин будет готов ${dayAndTime(servingTime, now)}. К выбранному времени уже не успеть.`
                    : `Начните готовить ${dayAndTime(idealStart, now)}.`}
              </p>
              <button
                type="button"
                className="serving-toggle"
                onClick={() => {
                  onServingInput(null);
                  requestAnimationFrame(() => scheduleButton.current?.focus());
                }}
              >
                Сбросить время
              </button>
            </>
          ) : (
            <>
              <p>
                {updating ? "Последний прогноз подачи" : "Примерная подача"}
              </p>
              <time dateTime={new Date(servingTime).toISOString()}>
                {clockText(servingTime)}
              </time>
              {targetServingAt && (
                <p>
                  Цель подачи — {dayAndTime(Date.parse(targetServingAt), now)}
                </p>
              )}
              {!startedAt && (
                <>
                  <p>Если начать сейчас</p>
                  <button
                    ref={scheduleButton}
                    type="button"
                    className="serving-toggle"
                    onClick={() => {
                      onServingInput(
                        localMinute(Math.ceil(servingTime / 900_000) * 900_000),
                      );
                      requestAnimationFrame(() => targetField.current?.focus());
                    }}
                  >
                    Задать время подачи
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>

      <div className="plan-overview">
        <CookingTimeline plan={plan} origin={origin} />

        <section className="plan-panel" aria-labelledby="duration-title">
          <div className="panel-heading">
            <h2 id="duration-title">Время готовки</h2>
          </div>
          <dl className="dinner-stats">
            <div>
              <dt>Весь ужин</dt>
              <dd>около {durationText(duration, true)}</dd>
            </div>
            <div>
              <dt>Работа руками</dt>
              <dd>около {durationText(active, true)}</dd>
            </div>
            <div>
              <dt>Между готовностью блюд</dt>
              <dd>{servingGap ? durationText(servingGap) : "Одновременно"}</dd>
            </div>
          </dl>
        </section>
      </div>

      <section
        className="plan-panel plan-actions"
        aria-labelledby="actions-title"
      >
        <div className="panel-heading">
          <h2 id="actions-title">Шаги по порядку</h2>
        </div>
        <p className="plan-note">Время указано от начала готовки.</p>
        <ol className="plan-steps">
          {plan.steps.map((step) => {
            const dish = dishInfo.get(step.recipe_id);
            return (
              <li
                className={`plan-step ${dish?.tone ?? ""}${step.active ? "" : " is-passive"}`}
                key={stepKey(step)}
              >
                <time dateTime={`PT${step.start_seconds}S`}>
                  {elapsedClock(step.start_seconds)}
                </time>
                <div>
                  <p className="plan-dish">
                    <span className="plan-dot" aria-hidden="true" />
                    {dish?.name}
                  </p>
                  <h3>{step.name}</h3>
                  <p className="plan-step-meta">
                    {durationText(step.duration_seconds)} ·{" "}
                    {step.active ? "Ваше действие" : "Готовится само"}
                    {step.temperature_celsius !== null &&
                      ` · ${step.temperature_celsius} °C`}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      </section>
    </main>
  );
}
