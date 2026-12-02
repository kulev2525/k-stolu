import { ChartGantt, ChevronLeft, ChevronRight, Flag } from "lucide-react";
import { useState } from "react";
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
        <div className="timeline-lanes">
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
                      <button
                        type="button"
                        key={step.id}
                        className={`timeline-step ${step.active ? "hands-on" : "hatched"}`}
                        style={
                          {
                            left: percent(step.start_seconds),
                            width: percent(step.duration_seconds),
                            "--at": step.start_seconds / Math.max(1, duration),
                          } as CSSProperties
                        }
                        aria-label={`${dish.name}. ${step.name}. ${intervalLabel(step)}`}
                        aria-pressed={step === selected}
                        aria-current={step === currentStep ? "step" : undefined}
                        onClick={() => select(stepKey(step))}
                      >
                        <span aria-hidden="true">
                          {untimed.has(stepKey(step))
                            ? "Готово"
                            : durationText(step.duration_seconds, true)}
                        </span>
                      </button>
                    ))}
                  </div>
                ))}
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
