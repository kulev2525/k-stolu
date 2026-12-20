import { ArrowRight, ChevronDown, Clock3, Plus, Search, X } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { isFinished } from "./cookingSession";
import { CookingNow } from "./CookingNow";
import { CustomDishForm, SavedDishTemperature } from "./CustomDishForm";
import { DinnerComplete } from "./DinnerComplete";
import { emptyDinner, loadDinnerDraft, saveDinnerDraft } from "./dinnerDraft";
import { DinnerPlan } from "./DinnerPlan";
import { KitchenSettings } from "./KitchenSettings";
import type { KitchenProfile } from "./KitchenSettings";
import {
  isCustomDish,
  loadCustomDishes,
  phases,
  customDishesKey,
  storeCustomDish,
  stageMinutes,
} from "./customDishes";
import type { CustomDish } from "./customDishes";
import { DinnerPlate } from "./Plate";
import { createPlan, PlanRequestError } from "./plans";
import { enableTimerSound } from "./timerSound";
import { useDishDraft } from "./dishDraft";
import { CatalogControls } from "./CatalogControls";
import { DinnerEstimate } from "./DinnerEstimate";
import { useCatalog, filterRecipes, initialFilters } from "./useCatalog";
import type { Recipe } from "./useCatalog";
import { useCooking } from "./useCooking";
import { UndoCompletion } from "./UndoCompletion";

import {
  loadKitchen,
  kitchenKey,
  sameKitchen,
  describeTools,
  missingEquipment,
  incompatibleDishes,
} from "./kitchen";

const minimumDishes = 2;
const maximumDishes = 3;
type View = "catalog" | "custom" | "plan" | "session-plan" | "cooking";

export function App() {
  const [filters, setFilters] = useState(initialFilters);
  const [search, setSearch] = useState("");
  const [dinnerExpanded, setDinnerExpanded] = useState(false);
  const [kitchen, setKitchen] = useState(loadKitchen);
  const [kitchenNotice, setKitchenNotice] = useState("");
  const [customDishes, setCustomDishes] = useState(loadCustomDishes);
  const dishDraft = useDishDraft();
  const [opened, setOpened] = useState<string | null>(null);
  const cooking = useCooking();
  const { session, storageError } = cooking;
  const hasSession = session !== null;
  const [draft, setDraft] = useState(() =>
    hasSession ? emptyDinner : loadDinnerDraft(kitchen),
  );
  const { selected, preview, servingInput } = draft;
  const [view, setView] = useState<View>(
    hasSession ? "cooking" : preview ? "plan" : "catalog",
  );
  const [isPlanning, setIsPlanning] = useState(false);
  const [planError, setPlanError] = useState("");
  const request = useRef<AbortController | null>(null);
  const planButton = useRef<HTMLButtonElement>(null);
  const dinnerPanel = useRef<HTMLElement>(null);
  const customButton = useRef<HTMLButtonElement>(null);
  const catalogTitle = useRef<HTMLHeadingElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const { catalog, retry } = useCatalog();
  const syncKitchen = useEffectEvent(() => applyKitchen(loadKitchen(), true));

  useEffect(() => {
    function syncDishes(event: StorageEvent) {
      if (event.key === kitchenKey || event.key === null) syncKitchen();
      if (event.key === customDishesKey || event.key === null) {
        setCustomDishes(loadCustomDishes());
      }
    }
    window.addEventListener("storage", syncDishes);
    const refresh = () => syncKitchen();
    window.addEventListener("pageshow", refresh);
    return () => {
      window.removeEventListener("storage", syncDishes);
      window.removeEventListener("pageshow", refresh);
    };
  }, []);

  useEffect(() => {
    saveDinnerDraft(hasSession ? emptyDinner : draft, kitchen);
  }, [draft, kitchen, hasSession]);

  const count = selected.length;
  const longest = Math.max(
    0,
    ...selected.map(({ recipe }) => recipe.total_minutes),
  );
  const handsOn = selected.reduce(
    (sum, { recipe }) => sum + recipe.active_minutes,
    0,
  );
  const allRecipes = [
    ...customDishes,
    ...(catalog.status === "ready" ? catalog.recipes : []),
  ];
  const recipes = filterRecipes(allRecipes, search, filters, kitchen);

  function choosePair(pair: Recipe[]) {
    if (applyKitchen(loadKitchen(), true)) return;
    cancelPlanRequest();
    const next = selected.filter((item) =>
      pair.some((recipe) => item.recipe.id === recipe.id),
    );
    for (const recipe of pair) {
      if (next.some((item) => item.recipe.id === recipe.id)) continue;
      const color = [1, 2, 3].find(
        (slot) => !next.some((item) => item.color === slot),
      );
      if (color) next.push({ recipe, color });
    }
    setDraft({ ...draft, selected: next, preview: null });
    setSearch("");
    setFilters(initialFilters);
    setKitchenNotice("");
    setDinnerExpanded(true);
    requestAnimationFrame(() => planButton.current?.focus());
  }

  function toggleRecipe(recipe: Recipe) {
    setKitchenNotice("");
    cancelPlanRequest();
    const remaining = selected.filter((item) => item.recipe.id !== recipe.id);
    if (remaining.length < count) {
      setDraft({ ...draft, selected: remaining });
      return;
    }
    const color = [1, 2, 3].find(
      (slot) => !selected.some((item) => item.color === slot),
    );
    if (color)
      setDraft({ ...draft, selected: [...selected, { recipe, color }] });
  }

  function removeFromDinner(recipe: Recipe, slot: number) {
    toggleRecipe(recipe);
    requestAnimationFrame(() => {
      const remaining =
        dinnerPanel.current?.querySelectorAll<HTMLButtonElement>(
          ".dinner-list button",
        );
      const next = remaining?.[slot] ?? remaining?.[slot - 1];
      if (next) next.focus();
      else {
        const toggle =
          dinnerPanel.current?.querySelector<HTMLButtonElement>(
            ".dinner-toggle",
          );
        (toggle?.offsetWidth ? toggle : catalogTitle.current)?.focus();
      }
    });
  }

  function applyKitchen(profile: KitchenProfile, external = false) {
    if (sameKitchen(kitchen, profile)) return false;
    cancelPlanRequest();
    const removed = incompatibleDishes(
      selected.map((item) => item.recipe),
      profile,
    );
    const message = external
      ? "Кухня изменена в другой вкладке."
      : "Настройки кухни изменены.";
    setKitchenNotice(
      removed.length
        ? `${message} Выберите замену для ${removed.join(", ")}.`
        : view === "plan"
          ? `${message} Составьте план заново.`
          : "",
    );
    setKitchen(profile);
    setDraft((current) => ({
      ...current,
      preview: null,
      selected: current.selected.filter(
        ({ recipe }) => !missingEquipment(recipe, profile),
      ),
    }));
    if (view === "plan") setView("catalog");
    return true;
  }

  function clearSearch() {
    setSearch("");
    searchInput.current?.focus();
  }

  async function storeDish(dish: CustomDish) {
    try {
      setCustomDishes(await storeCustomDish(dish));
      return true;
    } catch {
      return false;
    }
  }

  async function addDish(dish: CustomDish) {
    if (!(await storeDish(dish))) return false;
    dishDraft.clear();
    setSearch("");
    setFilters(initialFilters);
    setOpened(dish.id);
    setView("catalog");
    requestAnimationFrame(() => customButton.current?.focus());
    return true;
  }

  // Готовку могли прервать в другой вкладке. Сбрасываем только открытый
  // экран сессии, сохраняя независимые черновики в каталоге и редакторе.
  if (!hasSession && (view === "cooking" || view === "session-plan")) {
    setDraft(emptyDinner);
    setDinnerExpanded(false);
    setSearch("");
    setFilters(initialFilters);
    setOpened(null);
    setView("catalog");
  }

  async function newDinner() {
    if (!(await cooking.leave())) return;
    requestAnimationFrame(() => catalogTitle.current?.focus());
  }

  function backToCatalog() {
    setDraft((current) => ({ ...current, preview: null }));
    setView("catalog");
    requestAnimationFrame(() =>
      (selected.length >= minimumDishes
        ? planButton
        : catalogTitle
      ).current?.focus(),
    );
  }

  function cancelPlanRequest() {
    request.current?.abort();
    request.current = null;
    setPlanError("");
    setIsPlanning(false);
  }

  async function buildPlan() {
    if (count < minimumDishes || request.current) return;
    if (applyKitchen(loadKitchen(), true)) return;
    const controller = new AbortController();
    request.current = controller;
    setIsPlanning(true);
    setPlanError("");
    try {
      const plan = await createPlan(
        selected.map(({ recipe }) => recipe),
        kitchen,
        controller.signal,
      );
      if (controller.signal.aborted || applyKitchen(loadKitchen(), true))
        return;
      setDraft({
        ...draft,
        preview: {
          ...plan,
          dishColors: Object.fromEntries(
            selected.map(({ recipe, color }) => [recipe.id, color]),
          ),
        },
      });
      setView("plan");
    } catch (error) {
      if (controller.signal.aborted) return;
      setPlanError(
        error instanceof PlanRequestError
          ? error.message
          : "Не удалось рассчитать план. Попробуйте ещё раз.",
      );
    } finally {
      if (request.current === controller) {
        request.current = null;
        setIsPlanning(false);
      }
    }
  }

  const header = (
    <header className="site-header">
      <div className="shell header-content">
        <span className="wordmark">К столу</span>
        <KitchenSettings
          key={JSON.stringify(kitchen)}
          profile={kitchen}
          selected={selected.map(({ recipe }) => recipe)}
          dinnerKitchen={
            view === "cooking" || view === "session-plan"
              ? session?.kitchen
              : undefined
          }
          onSave={applyKitchen}
        />
      </div>
    </header>
  );

  if (view === "custom") {
    return (
      <>
        {header}
        <CustomDishForm
          editor={dishDraft}
          onSave={addDish}
          onBack={() => {
            setView("catalog");
            requestAnimationFrame(() => customButton.current?.focus());
          }}
        />
      </>
    );
  }

  const reviewedSession = view === "session-plan" ? session : null;
  const plan = view === "session-plan" ? reviewedSession?.plan : preview;
  if ((view === "plan" || view === "session-plan") && plan) {
    return (
      <>
        {header}
        <DinnerPlan
          plan={plan}
          session={reviewedSession}
          planFailed={!!cooking.planError}
          servingInput={servingInput}
          onServingInput={(value) =>
            setDraft({ ...draft, servingInput: value })
          }
          actionLabel={
            reviewedSession
              ? "Продолжить готовку"
              : session && !isFinished(session)
                ? "Начать новый ужин"
                : "Начать готовку"
          }
          onCook={async (target) => {
            if (!reviewedSession && applyKitchen(loadKitchen(), true)) return;
            if (
              !reviewedSession &&
              session &&
              !isFinished(session) &&
              !window.confirm("Завершить текущую готовку и начать новый ужин?")
            ) {
              return;
            }
            enableTimerSound();
            if (!reviewedSession) {
              if (!(await cooking.start(plan, kitchen, target))) return;
              setDraft({ ...emptyDinner, selected });
            }
            setView("cooking");
          }}
          onBack={backToCatalog}
        />
      </>
    );
  }

  if (view === "cooking" && session) {
    return (
      <>
        {header}
        {isFinished(session) ? (
          <DinnerComplete
            session={session}
            storageError={storageError}
            onFeedback={cooking.setFeedback}
            onNew={newDinner}
          />
        ) : (
          <CookingNow
            session={session}
            storageError={storageError}
            planError={cooking.planError}
            onRetry={cooking.retryPlan}
            onAction={cooking.act}
            onBack={() => setView("session-plan")}
            onStop={newDinner}
          />
        )}
        {session.undo && (
          <UndoCompletion
            key={session.actions}
            session={session}
            onUndo={cooking.undo}
          />
        )}
      </>
    );
  }

  return (
    <>
      {header}
      <main className="shell page">
        <div className="intro catalog-intro">
          <div>
            <h1 ref={catalogTitle} tabIndex={-1}>
              Что готовим сегодня?
            </h1>
            <p>Выберите 2–3 блюда для ужина.</p>
          </div>
          <DinnerPlate
            className="catalog-plate"
            colors={selected.map(({ color }) => color)}
          />
        </div>

        <div className="workspace">
          <section
            aria-labelledby="catalog-title"
            className="catalog"
            onFocusCapture={(event) => {
              const target = event.target;
              if (!target.matches(":focus-visible")) return;
              requestAnimationFrame(() => {
                const panel = dinnerPanel.current;
                if (
                  !panel ||
                  target !== document.activeElement ||
                  getComputedStyle(panel).position !== "sticky"
                )
                  return;
                const dock = panel.getBoundingClientRect();
                const field = target.getBoundingClientRect();
                if (
                  field.right > dock.left &&
                  field.left < dock.right &&
                  field.bottom > dock.top &&
                  field.top < dock.bottom
                ) {
                  window.scrollBy(0, field.bottom - dock.top + 8);
                }
              });
            }}
          >
            <div className="panel-heading">
              <h2 id="catalog-title">Каталог блюд</h2>
              <button
                className="button add-dish-button"
                ref={customButton}
                type="button"
                onClick={() => {
                  cancelPlanRequest();
                  setView("custom");
                }}
              >
                <Plus size={18} aria-hidden="true" />
                Своё блюдо
              </button>
            </div>
            {dishDraft.changed && (
              <button
                className="button draft-resume"
                type="button"
                onClick={() => {
                  cancelPlanRequest();
                  setView("custom");
                }}
              >
                Продолжить черновик
                {dishDraft.draft.name.trim() &&
                  " · " + dishDraft.draft.name.trim()}
              </button>
            )}
            <div className="search-field">
              <Search size={18} strokeWidth={1.75} aria-hidden="true" />
              <input
                ref={searchInput}
                type="search"
                aria-label="Поиск блюд по названию или категории"
                placeholder="Название или категория"
                value={search}
                onChange={(event) => setSearch(event.currentTarget.value)}
              />
              {search && (
                <button
                  className="icon-button"
                  type="button"
                  aria-label="Очистить поиск"
                  onClick={clearSearch}
                >
                  <X size={18} strokeWidth={1.75} aria-hidden="true" />
                </button>
              )}
            </div>
            {catalog.status === "ready" && (
              <CatalogControls
                recipes={allRecipes}
                filters={filters}
                onChange={setFilters}
                count={recipes.length}
                selected={selected}
                kitchen={kitchen}
                onChoose={choosePair}
              />
            )}
            {kitchenNotice && (
              <p className="kitchen-impact" role="status">
                {kitchenNotice}
              </p>
            )}

            {catalog.status === "loading" && (
              <p className="catalog-message" role="status">
                Загружаем блюда…
              </p>
            )}
            {catalog.status === "error" && (
              <div className="catalog-message">
                <p role="alert">Не удалось загрузить каталог.</p>
                <button className="button" type="button" onClick={retry}>
                  Повторить
                </button>
              </div>
            )}
            {catalog.status === "ready" && recipes.length === 0 && (
              <p className="catalog-message" role="status">
                {filters.fast ||
                filters.available ||
                filters.categories.length > 0
                  ? "Нет блюд с такими условиями. Измените фильтры или поиск."
                  : search.trim()
                    ? "По этому запросу ничего не найдено. Попробуйте другое название."
                    : "В каталоге пока нет блюд."}
              </p>
            )}
            {recipes.length > 0 && (
              <ul className="recipe-list" aria-label="Результаты поиска">
                {recipes.map((recipe) => {
                  const color = selected.find(
                    (item) => item.recipe.id === recipe.id,
                  )?.color;
                  const added = color !== undefined;
                  const missing = missingEquipment(recipe, kitchen);
                  const isOpen = opened === recipe.id;
                  const detailsId = `details-${recipe.id}`;
                  const custom = isCustomDish(recipe) ? recipe : null;
                  const needsTemperature =
                    custom !== null &&
                    custom.equipment.includes("oven") &&
                    custom.temperature_celsius === undefined;
                  return (
                    <li
                      className={`recipe-item${added ? ` is-selected dish-tone-${color}` : ""}`}
                      key={recipe.id}
                    >
                      <div className="recipe-row">
                        <button
                          className="recipe"
                          type="button"
                          aria-pressed={added}
                          disabled={
                            !!missing ||
                            needsTemperature ||
                            (!added && count >= maximumDishes)
                          }
                          onClick={() => toggleRecipe(recipe)}
                        >
                          <span className="mark" aria-hidden="true">
                            {color ?? <Plus size={15} />}
                          </span>
                          <span className="recipe-text">
                            <span className="recipe-name">{recipe.name}</span>
                            <span className="recipe-meta">
                              <Clock3 size={14} aria-hidden="true" />
                              <strong>{recipe.total_minutes} мин</strong>{" "}
                              <span>{describeTools(recipe)}</span>
                            </span>
                            {missing && (
                              <span className="recipe-missing">{missing}</span>
                            )}
                            {needsTemperature && (
                              <span className="recipe-missing">
                                Укажите температуру духовки
                              </span>
                            )}
                          </span>
                        </button>
                        <button
                          className="icon-button expand-button"
                          type="button"
                          aria-expanded={isOpen}
                          aria-controls={detailsId}
                          aria-label={`${custom ? (recipe.ingredients.length ? "Шаги и продукты" : "Шаги") : "Продукты"}: ${recipe.name}`}
                          onClick={() => setOpened(isOpen ? null : recipe.id)}
                        >
                          <ChevronDown
                            size={20}
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </button>
                      </div>
                      {needsTemperature && (
                        <SavedDishTemperature
                          dish={custom}
                          onSave={storeDish}
                        />
                      )}
                      {isOpen && (
                        <div className="recipe-details" id={detailsId}>
                          {custom ? (
                            <>
                              <p className="details-title">
                                Своё блюдо · руками {recipe.active_minutes} мин
                              </p>
                              <ol className="custom-phases">
                                {custom.stages &&
                                  custom.stages.preheat_minutes > 0 && (
                                    <li>
                                      <strong>
                                        Разогрев духовки,{" "}
                                        {custom.stages.preheat_minutes}
                                        {"\u00a0"}мин
                                      </strong>
                                    </li>
                                  )}
                                {phases
                                  .filter(
                                    ({ id }) =>
                                      !custom.stages ||
                                      stageMinutes(custom.stages, id) > 0,
                                  )
                                  .map(({ id, label }) => (
                                    <li key={id}>
                                      <strong>
                                        {label}
                                        {custom.stages &&
                                          `, ${stageMinutes(custom.stages, id)}\u00a0мин`}
                                      </strong>
                                      <span>{custom.instructions[id]}</span>
                                    </li>
                                  ))}
                              </ol>
                            </>
                          ) : (
                            <p className="details-title">
                              {recipe.categories?.length
                                ? recipe.categories.join(" · ") + " · "
                                : ""}
                              Продукты · руками {recipe.active_minutes} мин
                            </p>
                          )}
                          {recipe.ingredients.length > 0 && (
                            <>
                              {custom && (
                                <p className="details-title">Продукты</p>
                              )}
                              <ul>
                                {recipe.ingredients.map((item, index) => (
                                  <li key={index}>{item}</li>
                                ))}
                              </ul>
                            </>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <aside
            ref={dinnerPanel}
            aria-labelledby="dinner-title"
            className="dinner"
          >
            <div className="panel-heading">
              <h2 id="dinner-title">Ваш ужин</h2>
              <div className="dinner-summary">
                <DinnerPlate
                  className="dock-plate"
                  colors={selected.map(({ color }) => color)}
                />
                <span className="count">
                  {count} из {maximumDishes}
                  <span className="visually-hidden"> блюд</span>
                </span>
                <button
                  type="button"
                  className="icon-button dinner-toggle"
                  aria-label={
                    dinnerExpanded
                      ? "Свернуть состав ужина"
                      : "Показать состав ужина"
                  }
                  aria-expanded={dinnerExpanded}
                  aria-controls="dinner-details"
                  onClick={() => setDinnerExpanded(!dinnerExpanded)}
                >
                  <ChevronDown size={18} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div
              id="dinner-details"
              className={`dinner-details${dinnerExpanded ? " is-open" : ""}`}
            >
              {count === 0 ? (
                <p className="empty-dinner">Здесь появятся выбранные блюда.</p>
              ) : (
                <ul className="dinner-list">
                  {selected.map(({ recipe, color }, slot) => (
                    <li key={recipe.id} className={`dish-tone-${color}`}>
                      <span className="mark" aria-hidden="true">
                        {color}
                      </span>
                      <span>{recipe.name}</span>
                      <button
                        className="icon-button"
                        type="button"
                        aria-label={`Убрать: ${recipe.name}`}
                        onClick={() => removeFromDinner(recipe, slot)}
                      >
                        <X size={18} strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {count > 0 && (
                <dl className="dinner-stats">
                  <div>
                    <dt>Самое долгое блюдо</dt>
                    <dd>около {longest} мин</dd>
                  </div>
                  <div>
                    <dt>Работа руками</dt>
                    <dd>около {handsOn} мин</dd>
                  </div>
                </dl>
              )}
            </div>
            {count >= minimumDishes ? (
              <DinnerEstimate
                key={JSON.stringify([
                  selected.map((item) => item.recipe.id),
                  kitchen,
                ])}
                selected={selected}
                kitchen={kitchen}
              />
            ) : (
              <p className="dinner-status" role="status">
                {count === 0
                  ? "Выберите хотя бы два блюда."
                  : "Добавьте ещё хотя бы одно блюдо."}
              </p>
            )}
            {planError && (
              <p className="error-message" role="alert">
                {planError}
              </p>
            )}
            <button
              ref={planButton}
              className="button primary-button plan-submit"
              type="button"
              disabled={count < minimumDishes || isPlanning}
              aria-busy={isPlanning}
              onClick={buildPlan}
            >
              {isPlanning ? "Составляем план…" : "Составить план"}
              {isPlanning ? (
                <span className="button-ring" aria-hidden="true" />
              ) : (
                <ArrowRight size={18} aria-hidden="true" />
              )}
            </button>
            {session && (
              <button
                className="button resume-button"
                type="button"
                onClick={() => {
                  cancelPlanRequest();
                  enableTimerSound();
                  setView("cooking");
                }}
              >
                {isFinished(session)
                  ? "Посмотреть итог готовки"
                  : "Продолжить готовку"}
              </button>
            )}
          </aside>
        </div>
      </main>
    </>
  );
}
