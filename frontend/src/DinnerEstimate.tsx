import { useEffect, useState } from "react";
import type { DinnerDraft } from "./dinnerDraft";
import type { KitchenProfile } from "./kitchen";
import { estimatePlan } from "./plans";
import { durationText } from "./timeText";

type Estimate = Awaited<ReturnType<typeof estimatePlan>>;
type Props = Pick<DinnerDraft, "selected"> & { kitchen: KitchenProfile };

function explanation({ selected, kitchen }: Props, estimate: Estimate) {
  const dishes = selected.map((item) => item.recipe);
  const longest = Math.max(...dishes.map((d) => d.total_minutes)) * 60;
  if (estimate.duration <= longest)
    return "Часть шагов можно делать параллельно.";
  if (
    kitchen.pans === 1 &&
    dishes.filter((d) => d.equipment.includes("pan")).length > 1
  )
    return "На одной сковороде готовим по очереди.";
  if (
    kitchen.pots === 1 &&
    dishes.filter((d) => d.equipment.includes("pot")).length > 1
  )
    return "В одной кастрюле готовим по очереди.";
  if (
    kitchen.burners === 1 &&
    dishes.filter((d) => d.equipment.includes("burner")).length > 1
  )
    return "На одной конфорке готовим по очереди.";
  return estimate.active > longest
    ? "Работа руками займёт " +
        durationText(estimate.active, true) +
        " без учёта ожидания."
    : "Активные шаги выполняются по очереди.";
}

export function DinnerEstimate({ selected, kitchen }: Props) {
  const [result, setResult] = useState<Estimate | "error" | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    const timeout = setTimeout(() => {
      estimatePlan(
        selected.map((item) => item.recipe),
        kitchen,
        request.signal,
      ).then(
        (estimate) => {
          if (!request.signal.aborted) setResult(estimate);
        },
        () => {
          if (!request.signal.aborted) setResult("error");
        },
      );
    }, 200);
    return () => {
      clearTimeout(timeout);
      request.abort();
    };
  }, [selected, kitchen, attempt]);

  return (
    <div className="dinner-status dinner-estimate" role="status">
      {!result ? (
        "Считаем время ужина…"
      ) : result === "error" ? (
        <>
          Прогноз недоступен.{" "}
          <button
            className="button"
            type="button"
            onClick={() => {
              setResult(null);
              setAttempt(attempt + 1);
            }}
          >
            Пересчитать
          </button>
        </>
      ) : (
        <>
          <strong>
            Весь ужин · около {durationText(result.duration, true)}
          </strong>
          <span>{explanation({ selected, kitchen }, result)}</span>
        </>
      )}
    </div>
  );
}
