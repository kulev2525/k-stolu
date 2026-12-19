import { ChartGantt, ChevronLeft, ChevronRight, Flag } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { dishTone, stepEnd, stepKey } from "./plans";
import type { Plan, PlannedStep } from "./plans";
import { clockText, durationText, elapsedClock } from "./timeText";
import "./timeline.css";

function splitTracks(steps: PlannedStep[]) {
  const tracks: PlannedStep[][] = [];
  for (const step of steps) {
    const track = tracks.find(
      (row) => stepEnd(row[row.length - 1]) <= step.start_seconds,
    );
    if (track) track.push(step);
    else tracks.push([step]);
  }
  return tracks;
}

function rulerTicks(duration: number) {
  const spacing =
    [15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 43200].find(
      (value) => value >= duration / 4,
    ) ?? Math.ceil(duration / 4);
  const ticks = [0];
  for (let at = spacing; at < duration * 0.79; at += spacing) ticks.push(at);
  if (duration > 0) ticks.push(duration);
  return ticks;
}

export function CookingTimeline({
  plan,
  origin,
  untimed,
  currentStep,
  elapsed,
}: {
  plan: Plan;
  origin: number;
  untimed: ReadonlyMap<string, number>;
  currentStep?: PlannedStep;
  elapsed?: number;
}) {
  const [wallClock, setWallClock] = useState(false);
  const [selection, select] = useState("");
  const chartId = useId();
  const lanes = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const node = lanes.current;
    if (!node) return;
    const measure = () => setWidth(node.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const selected =
    plan.steps.find((step) => stepKey(step) === selection) ??
    currentStep ??
    plan.steps[0];
  const index = plan.steps.indexOf(selected);
  const selectedDish = plan.recipes.findIndex(
    (recipe) => recipe.id === selected.recipe_id,
  );
  const duration = Math.max(plan.duration_seconds, elapsed ?? 0);
  const percent = (seconds: number) =>
    `${(100 * seconds) / Math.max(1, duration)}%`;
  const ticks = rulerTicks(duration);
  const time = (seconds: number) =>
    wallClock ? clockText(origin + seconds * 1000) : elapsedClock(seconds);
  const intervalLabel = (step: PlannedStep) =>
    untimed.has(stepKey(step))
      ? `Готово · ${time(stepEnd(step))}`
      : `${time(step.start_seconds)} → ${time(stepEnd(step))}`;
  const short = (step: PlannedStep) =>
    width > 0 && width * step.duration_seconds < 26 * Math.max(1, duration);
  const stepId = (step: PlannedStep) =>
    `${chartId}-step-${plan.steps.indexOf(step)}`;
  const lengthLabel = (step: PlannedStep) =>
    untimed.has(stepKey(step))
      ? "Готово"
      : durationText(step.duration_seconds, true);

  function control(step: PlannedStep, dish: string) {
    const text = short(step)
      ? `${time(step.start_seconds)} · ${lengthLabel(step)}`
      : lengthLabel(step);
    return (
      <button
        type="button"
        id={stepId(step)}
        key={step.id}
        className={short(step) ? "timeline-short" : "timeline-hit"}
        aria-label={`${text}. ${dish}. ${step.name}. ${intervalLabel(step)}`}
        aria-pressed={step === selected}
        aria-current={step === currentStep ? "step" : undefined}
        onClick={() => select(stepKey(step))}
      >
        <span>{text}</span>
      </button>
    );
  }

  return (
    <section className="plan-panel timeline" aria-labelledby="timeline-title">
      <div className="timeline-heading">
        <h2 id="timeline-title">
          <ChartGantt size={22} aria-hidden="true" />
          Шкала готовки
        </h2>
        <div className="timeline-mode" role="group" aria-label="Формат времени">
          {[false, true].map((clock) => (
            <button
              type="button"
              key={String(clock)}
              aria-pressed={clock === wallClock}
              onClick={() => setWallClock(clock)}
            >
              {clock ? "По часам" : "От старта"}
            </button>
          ))}
        </div>
      </div>
      <div className="timeline-key">
        <span>
          <i />
          Ваши действия
        </span>
        <span>
          <i className="hatched" />
          Готовится само
        </span>
      </div>
      <div className="timeline-chart">
        <div className="timeline-ruler" aria-hidden="true">
          {ticks.map((tick) => (
            <span key={tick} style={{ left: percent(tick) }}>
              {time(tick)}
            </span>
          ))}
        </div>
        <div className="timeline-lanes" ref={lanes}>
          {elapsed !== undefined && (
            <div
              className="timeline-now"
              style={{ "--now-position": percent(elapsed) } as CSSProperties}
            >
              <span className="timeline-now-label">
                Сейчас · {time(elapsed)}
              </span>
            </div>
          )}
          {plan.recipes.map((dish, slot) => {
            const steps = plan.steps.filter(
              (step) => step.recipe_id === dish.id,
            );
            const finish = Math.max(...steps.map(stepEnd));
            const compact = steps.filter(short);
            return (
              <div
                key={dish.id}
                className={`timeline-lane ${dishTone(plan, slot)}`}
              >
                <div className="timeline-lane-title">
                  <h3>
                    <i className="plan-dot" />
                    {dish.name}
                  </h3>
                  <span title="Готовность блюда">
                    <Flag size={13} aria-hidden="true" />
                    <span className="visually-hidden">Готовность блюда </span>
                    {time(finish)}
                  </span>
                </div>
                {splitTracks(steps).map((row) => (
                  <div className="timeline-track" key={row[0].id}>
                    {ticks.map((tick) => (
                      <i
                        aria-hidden="true"
                        className="timeline-gridline"
                        key={tick}
                        style={{ left: percent(tick) }}
                      />
                    ))}
                    {row.map((step) => (
                      <label
                        key={step.id}
                        htmlFor={stepId(step)}
                        data-selected={step === selected}
                        className={`timeline-step ${step.active ? "hands-on" : "hatched"}`}
                        style={
                          {
                            left: percent(step.start_seconds),
                            width: percent(step.duration_seconds),
                            "--at": step.start_seconds / Math.max(1, duration),
                          } as CSSProperties
                        }
                      >
                        {!short(step) && control(step, dish.name)}
                      </label>
                    ))}
                  </div>
                ))}
                {compact.length > 0 && (
                  <div className="timeline-compact">
                    <span>Короткие шаги</span>
                    {compact.map((step) => control(step, dish.name))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <div className={`timeline-detail ${dishTone(plan, selectedDish)}`}>
        <div aria-live="polite" aria-atomic="true">
          <div className="timeline-detail-meta">
            <span>{intervalLabel(selected)}</span>
            <span>
              {selected.active ? "Ваше действие" : "Готовится само"} ·{" "}
              {untimed.has(stepKey(selected))
                ? "Без таймера"
                : durationText(selected.duration_seconds)}
            </span>
          </div>
          <p>{selected.name}</p>
          <span className="timeline-detail-dish">
            {plan.recipes[selectedDish].name}
          </span>
        </div>
        <div className="timeline-controls">
          <button
            type="button"
            aria-label="Предыдущий шаг"
            disabled={index === 0}
            onClick={() => select(stepKey(plan.steps[index - 1]))}
          >
            <ChevronLeft />
          </button>
          <button
            type="button"
            aria-label="Следующий шаг"
            disabled={index === plan.steps.length - 1}
            onClick={() => select(stepKey(plan.steps[index + 1]))}
          >
            <ChevronRight />
          </button>
        </div>
      </div>
      {plan.notes.length > 0 && (
        <ul className="plan-notes">
          {plan.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
