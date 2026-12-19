import { ChevronDown, Copy } from "lucide-react";
import { useState } from "react";
import { dishTone } from "./plans";
import type { Plan } from "./plans";

const missing = "Продукты не указаны";

export function DinnerIngredients({ plan }: { plan: Plan }) {
  const [result, setResult] = useState<"copied" | "manual" | null>(null);
  if (!plan.recipes.some((recipe) => recipe.ingredients.length)) return null;

  const list = plan.recipes
    .map(({ name, ingredients }) =>
      [name, ...(ingredients.length ? ingredients : [missing])].join("\n"),
    )
    .join("\n\n");

  async function copy() {
    try {
      await navigator.clipboard.writeText(list);
      setResult("copied");
    } catch {
      setResult("manual");
    }
  }

  return (
    <details
      className="plan-panel plan-actions ingredients"
      onToggle={() => setResult(null)}
    >
      <summary>
        Продукты на ужин
        <ChevronDown size={20} aria-hidden="true" />
      </summary>
      <div className="ingredients-groups">
        {plan.recipes.map(({ id, name, ingredients }, index) => (
          <section className={dishTone(plan, index)} key={id}>
            <h3 className="plan-dish">
              <span className="plan-dot" aria-hidden="true" />
              {name}
            </h3>
            {ingredients.length ? (
              <ul>
                {ingredients.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            ) : (
              <p className="plan-note">{missing}</p>
            )}
          </section>
        ))}
      </div>
      <button type="button" className="button" onClick={copy}>
        <Copy size={17} aria-hidden="true" />
        Скопировать список
      </button>
      <p className="plan-note" role="status">
        {result === "copied" && "Список скопирован."}
        {result === "manual" &&
          "Браузер запретил копирование. Выделите текст ниже и скопируйте вручную."}
      </p>
      {result === "manual" && (
        <label className="form-field">
          Список продуктов
          <textarea
            rows={5}
            readOnly
            value={list}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
      )}
    </details>
  );
}
