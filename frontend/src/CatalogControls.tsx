import { Clock3, SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import type { DinnerDraft } from "./dinnerDraft";
import type { KitchenProfile } from "./kitchen";
import { quickDinners } from "./plans";
import { durationText } from "./timeText";
import {
  categoriesOf,
  initialFilters,
  type CatalogFilters,
  type Recipe,
} from "./useCatalog";

type QuickProps = Pick<DinnerDraft, "selected"> & {
  kitchen: KitchenProfile;
  recipes: Recipe[];
  onChoose: (pair: Recipe[]) => void;
};

function QuickDinners({ kitchen, recipes, selected, onChoose }: QuickProps) {
  const [pairs, setPairs] = useState<
    Awaited<ReturnType<typeof quickDinners>> | "error" | null
  >(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    quickDinners(kitchen, request.signal).then(
      (result) => {
        if (!request.signal.aborted) setPairs(result);
      },
      () => {
        if (!request.signal.aborted) setPairs("error");
      },
    );
    return () => request.abort();
  }, [kitchen, attempt]);

  if (!pairs) return <p role="status">Подбираем пары для вашей кухни…</p>;
  if (pairs === "error")
    return (
      <p role="status">
        Не удалось подобрать пары.{" "}
        <button
          className="button"
          type="button"
          onClick={() => {
            setPairs(null);
            setAttempt(attempt + 1);
          }}
        >
          Повторить
        </button>
      </p>
    );
  const options = pairs.flatMap(({ ids, duration_seconds }) => {
    const pair = recipes.filter((recipe) => ids.includes(recipe.id));
    if (pair.length !== 2) return [];
    const replace = selected.some((item) => !ids.includes(item.recipe.id));
    const chosen = !replace && selected.length === 2;
    return [
      <li key={ids.join("/")}>
        <button disabled={chosen} type="button" onClick={() => onChoose(pair)}>
          <span>{pair.map((recipe) => recipe.name).join(" + ")}</span>
          <strong>{durationText(duration_seconds, true)}</strong>
          <span>
            {chosen
              ? "Уже выбрано"
              : replace
                ? "Заменить состав ужина"
                : "Выбрать пару"}
          </span>
        </button>
      </li>,
    ];
  });
  return options.length ? (
    <>
      <p>Пары из всего каталога с учётом вашей кухни</p>
      <ul className="quick-pairs">{options}</ul>
    </>
  ) : (
    <p role="status">
      Для этой кухни нет пар, которые можно приготовить за 15 минут.
    </p>
  );
}

type Props = QuickProps & {
  filters: CatalogFilters;
  onChange: (filters: CatalogFilters) => void;
  count: number;
};

export function CatalogControls({ filters, onChange, count, ...quick }: Props) {
  const [panel, setPanel] = useState<"filters" | "quick" | null>(null);
  const tags = Array.from(new Set(quick.recipes.flatMap(categoriesOf)));
  const active =
    filters.categories.length +
    Number(filters.fast) +
    Number(filters.available) +
    Number(filters.order !== "catalog");
  function toggleCategory(tag: string) {
    const categories = filters.categories.includes(tag)
      ? filters.categories.filter((t) => t !== tag)
      : [...filters.categories, tag];
    onChange({ ...filters, categories });
  }
  return (
    <div className="catalog-controls">
      <div className="catalog-actions">
        <button
          type="button"
          className="button"
          aria-expanded={panel === "filters"}
          onClick={() => setPanel(panel === "filters" ? null : "filters")}
        >
          <SlidersHorizontal size={16} aria-hidden="true" />
          Фильтры{active > 0 && " · " + active}
        </button>
        <button
          type="button"
          className="button"
          aria-expanded={panel === "quick"}
          onClick={() => setPanel(panel === "quick" ? null : "quick")}
        >
          <Clock3 size={16} aria-hidden="true" />
          Ужин за 15 минут
        </button>
      </div>
      {panel === "quick" && (
        <div className="catalog-options">
          <QuickDinners
            key={JSON.stringify(quick.kitchen)}
            {...quick}
            onChoose={(pair) => {
              setPanel(null);
              quick.onChoose(pair);
            }}
          />
        </div>
      )}
      {panel === "filters" && (
        <div className="catalog-options">
          <p>Можно выбрать несколько категорий</p>
          <div
            className="filter-tags"
            role="group"
            aria-label="Назначение блюда"
          >
            {tags.map((tag) => (
              <button
                type="button"
                key={tag}
                className="button"
                aria-pressed={filters.categories.includes(tag)}
                onClick={() => toggleCategory(tag)}
              >
                {tag}
              </button>
            ))}
          </div>
          <div className="filter-tags" role="group" aria-label="Ограничения">
            <button
              type="button"
              className="button"
              aria-pressed={filters.fast}
              onClick={() => onChange({ ...filters, fast: !filters.fast })}
            >
              До 15 минут
            </button>
            <button
              type="button"
              className="button"
              aria-pressed={filters.available}
              onClick={() =>
                onChange({ ...filters, available: !filters.available })
              }
            >
              Для моей кухни
            </button>
          </div>
          <label className="catalog-order">
            Сортировка
            <select
              value={filters.order}
              onChange={(event) =>
                onChange({
                  ...filters,
                  order: event.target.value as CatalogFilters["order"],
                })
              }
            >
              <option value="catalog">Как в каталоге</option>
              <option value="time">Сначала быстрые</option>
              <option value="active">Меньше работы руками</option>
              <option value="name">По алфавиту</option>
            </select>
          </label>
        </div>
      )}
      {(active > 0 || panel === "filters") && (
        <div className="catalog-result">
          <span role="status">Найдено блюд — {count}</span>
          {active > 0 && (
            <button
              className="button"
              type="button"
              onClick={() => onChange(initialFilters)}
            >
              Сбросить фильтры
            </button>
          )}
        </div>
      )}
    </div>
  );
}
