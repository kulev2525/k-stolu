import { useEffect, useRef } from "react";
import type { CookingSession } from "./cookingSession";
import { feedbackOptions } from "./demoCooking";
import { DinnerPlate } from "./Plate";
import { dishTone, stepKey } from "./plans";
import type { Feedback } from "./demoCooking";
import { clockText, durationText } from "./timeText";

export function DinnerComplete({
  session,
  storageError,
  onFeedback,
  onNew,
}: {
  session: CookingSession;
  storageError: boolean;
  onFeedback: (answer: Feedback) => void;
  onNew: () => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, []);

  // Блюдо готово, когда подтверждён его последний шаг.
  const dishReadyAt = session.plan.recipes.map((dish) =>
    Math.max(
      ...session.plan.steps
        .filter((step) => step.recipe_id === dish.id)
        .map((step) =>
          Date.parse(
            session.timers[stepKey(step)]?.completedAt ?? session.startedAt,
          ),
        ),
    ),
  );
  const completedAt = Math.max(...dishReadyAt);
  const servingGap = Math.floor(
    (completedAt - Math.min(...dishReadyAt)) / 1000,
  );
  const elapsed = Math.floor(
    (completedAt - Date.parse(session.startedAt)) / 1000,
  );

  return (
    <main className="shell page plan-page">
      <div className="intro screen-intro complete-intro">
        <div>
          <h1 ref={title} tabIndex={-1}>
            К столу!
          </h1>
          <p>{session.example ? "Демо-готовка завершена." : "Ужин готов."}</p>
        </div>
        <DinnerPlate
          className="complete-plate"
          full
          colors={session.plan.recipes.map((_, index) =>
            Number(dishTone(session.plan, index).slice(-1)),
          )}
        >
          <path className="plate-steam" d="M42 20c-6-8 6-12 0-20" />
          <path className="plate-steam is-second" d="M60 14c-6-8 6-12 0-20" />
          <path className="plate-steam is-third" d="M78 20c-6-8 6-12 0-20" />
          <path className="plate-check" pathLength="1" d="M46 61l10 10 19-21" />
        </DinnerPlate>
      </div>

      <div className="result-layout">
        <section
          className="plan-panel result-summary"
          aria-labelledby="result-title"
        >
          <div className="panel-heading">
            <h2 id="result-title">Итог готовки</h2>
          </div>
          <ul className="result-dishes">
            {session.plan.recipes.map((dish, index) => (
              <li
                key={dish.id}
                className={`plan-dish ${dishTone(session.plan, index)}`}
              >
                <span className="plan-dot" aria-hidden="true" />
                <span>{dish.name}</span>
                <time dateTime={new Date(dishReadyAt[index]).toISOString()}>
                  <span className="visually-hidden">готово в </span>
                  {clockText(dishReadyAt[index])}
                </time>
              </li>
            ))}
          </ul>
          <dl className="dinner-stats result-stats">
            <div className="result-gap">
              <dt>Между готовностью блюд</dt>
              <dd>{servingGap ? durationText(servingGap) : "Одновременно"}</dd>
            </div>
            <div>
              <dt>Завершено в</dt>
              <dd>{clockText(completedAt)}</dd>
            </div>
            <div>
              <dt>Длительность готовки</dt>
              <dd>{elapsed ? durationText(elapsed) : "Меньше секунды"}</dd>
            </div>
            <div>
              <dt>Шагов готово</dt>
              <dd>
                {session.plan.steps.length} из {session.plan.steps.length}
              </dd>
            </div>
            <div>
              <dt>Нажатий во время готовки</dt>
              <dd>{session.actions}</dd>
            </div>
          </dl>
        </section>

        <section
          className="plan-panel result-feedback"
          aria-labelledby="feedback-title"
        >
          <div className="panel-heading">
            <h2 id="feedback-title">Блюда были горячими к подаче?</h2>
          </div>
          <p className="plan-note">Ответ сохранится на этом устройстве.</p>
          <div
            className="result-answers"
            role="group"
            aria-labelledby="feedback-title"
          >
            {feedbackOptions.map((answer) => (
              <button
                className="button"
                key={answer}
                type="button"
                aria-pressed={session.feedback === answer}
                onClick={() => onFeedback(answer)}
              >
                {answer}
              </button>
            ))}
          </div>
          {storageError && (
            <p className="session-storage-error" role="alert">
              Браузер не смог сохранить данные на этом устройстве.
            </p>
          )}
        </section>
      </div>

      <div className="plan-start">
        <button className="button primary-button" type="button" onClick={onNew}>
          Новый ужин
        </button>
      </div>
    </main>
  );
}
